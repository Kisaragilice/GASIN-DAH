#!/usr/bin/env python3
"""Proxy & monitoring ringan untuk llama.cpp server (layanan inference).

Tugas:
1. Meneruskan seluruh request HTTP dari port publik container (5000) ke
   llama.cpp internal (127.0.0.1:5001).
2. Memperkaya GET /health dengan metrik nyata (GPU/VRAM, CPU, RAM host, RSS &
   CPU proses inference, status tidur model, kebijakan idle) yang dibaca dari
   /sys/class/drm, /proc, dan /sys/fs/cgroup. Tidak pernah mengarang nilai:
   metrik yang tidak tersedia dikembalikan null / available:false.
3. Menyediakan GET/POST /admin/idle-policy agar admin dapat menahan model di
   VRAM (`keep_loaded: true`) atau membiarkan llama.cpp melepasnya otomatis
   setelah `--sleep-idle-seconds`. Saat ditahan, thread latar mengirim
   keep-alive inference minimal (1 token) sebelum batas idle agar model tidak
   pernah tidur; kebijakan tersimpan di volume status.
4. Menjadi supervisor proses llama.cpp: bila anak keluar, container berhenti
   dan Docker me-restart-nya.

Dijalankan oleh inference/start-inference.sh dengan argumen setelah `--`
berupa perintah lengkap llama-server.
"""
from __future__ import annotations

import glob
import http.client
import json
import os
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LISTEN_HOST = os.environ.get("INFERENCE_LISTEN_HOST", "0.0.0.0")
LISTEN_PORT = int(os.environ.get("INFERENCE_LISTEN_PORT", "5000"))
UPSTREAM_HOST = "127.0.0.1"
UPSTREAM_PORT = int(os.environ.get("INFERENCE_UPSTREAM_PORT", "5001"))
IDLE_SECONDS = int(os.environ.get("INFERENCE_IDLE_SECONDS", "300") or "300")
POLICY_FILE = os.environ.get("INFERENCE_POLICY_FILE", "/status/idle-policy.json")
RUNTIME_FILE = os.environ.get("INFERENCE_STATUS_FILE", "/status/runtime.json")
MODEL_ALIAS_ENV = os.environ.get("LLAMA_ALIAS", "")

PASSTHROUGH_SKIP_HEADERS = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailer", "transfer-encoding", "upgrade", "content-length",
}
MONITOR_PATHS = ("/health", "/props", "/slots", "/metrics", "/admin/")
INFERENCE_MARKERS = ("/chat/completions", "/completion", "/completions", "/embeddings", "/embedding")

_print_lock = threading.Lock()


def log(message: str) -> None:
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with _print_lock:
        print(f"[inference-proxy {stamp}] {message}", flush=True)


def iso_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def read_text(path: str, default: str | None = None) -> str | None:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            return handle.read().strip()
    except OSError:
        return default


def read_int(path: str) -> int | None:
    raw = read_text(path)
    if raw is None:
        return None
    try:
        return int(raw.strip())
    except ValueError:
        return None


def read_json_file(path: str) -> dict | None:
    raw = read_text(path)
    if not raw:
        return None
    try:
        data = json.loads(raw)
        return data if isinstance(data, dict) else None
    except ValueError:
        return None


def parse_json(data: bytes | str | None) -> dict | list | None:
    if data is None:
        return None
    try:
        return json.loads(data.decode("utf-8", "replace") if isinstance(data, bytes) else data)
    except ValueError:
        return None


# --------------------------------------------------------------------------
# Kebijakan idle-unload (disimpan di volume status agar tahan restart)
# --------------------------------------------------------------------------
class IdlePolicy:
    def __init__(self, path: str, idle_seconds: int):
        self.path = path
        self.idle_seconds = idle_seconds
        self.lock = threading.Lock()
        self.keep_loaded = False
        self.updated_at: str | None = None
        data = read_json_file(path)
        if data:
            self.keep_loaded = bool(data.get("keep_loaded"))
            updated = data.get("updated_at")
            self.updated_at = updated if isinstance(updated, str) else None

    def snapshot(self) -> dict:
        with self.lock:
            return self._snapshot_locked()

    def _snapshot_locked(self) -> dict:
        return {
            "available": True,
            "keep_loaded": self.keep_loaded,
            "auto_unload": (not self.keep_loaded) and self.idle_seconds > 0,
            "idle_unload_seconds": self.idle_seconds if self.idle_seconds > 0 else None,
            "updated_at": self.updated_at,
            "source": "inference-proxy",
        }

    def set_keep_loaded(self, value: bool) -> dict:
        with self.lock:
            was_keep_loaded = self.keep_loaded
            self.keep_loaded = bool(value)
            self.updated_at = iso_now()
            snapshot = self._snapshot_locked()
        # Saat beralih dari tahan-VRAM ke otomatis, mulai ulang dasar countdown
        # untuk mencegah unload tergantung timestamp lama atau restart. Jika
        # model baru saja menerima permintaan, `/props` tetap menjadi kebenaran
        # utama apakah model sudah benar-benar tidur.
        if was_keep_loaded and not self.keep_loaded:
            state.reset_idle_activity()

            payload = {"keep_loaded": self.keep_loaded, "updated_at": self.updated_at}
        try:
            directory = os.path.dirname(self.path)
            if directory:
                os.makedirs(directory, exist_ok=True)
            tmp = f"{self.path}.tmp.{os.getpid()}"
            with open(tmp, "w", encoding="utf-8") as handle:
                json.dump(payload, handle)
            os.replace(tmp, self.path)
        except OSError as error:
            log(f"gagal menyimpan kebijakan idle ke {self.path}: {error}")
        return snapshot


policy = IdlePolicy(POLICY_FILE, IDLE_SECONDS)


# --------------------------------------------------------------------------
# Metrik sistem/GPU/proses (dibaca dari /sys dan /proc)
# --------------------------------------------------------------------------
def gpu_inventory() -> list[dict]:
    cards = []
    for device in sorted(glob.glob("/sys/class/drm/card*/device")):
        total = read_int(os.path.join(device, "mem_info_vram_total"))
        if not total:
            continue
        vendor = read_text(os.path.join(device, "vendor")) or ""
        product = read_text(os.path.join(device, "product_name")) or ""
        device_id = read_text(os.path.join(device, "device")) or ""
        pci_id = ""
        uevent = read_text(os.path.join(device, "uevent")) or ""
        for line in uevent.splitlines():
            if line.startswith("PCI_ID="):
                pci_id = line.split("=", 1)[1].strip().lower()
        if not pci_id and vendor and device_id:
            pci_id = f"{vendor.replace('0x', '')}:{device_id.replace('0x', '')}".lower()
        driver_path = os.path.realpath(os.path.join(device, "driver"))
        driver = os.path.basename(driver_path) if driver_path and driver_path != "/" else None
        name = product
        if not name:
            known = {"1002:73ff": "AMD Radeon RX 6600 XT"}
            name = known.get(pci_id.lower())
        if not name and pci_id:
            vendor_label = "AMD" if pci_id.startswith("1002:") else pci_id.split(":")[0]
            name = f"{vendor_label} GPU ({pci_id})"
        cards.append({
            "device_path": device,
            "name": name or "GPU",
            "pci_id": pci_id or None,
            "driver": driver,
            "vram_total_bytes": total,
        })
    return cards


GPU_CARDS = gpu_inventory()


def collect_gpu() -> dict:
    if not GPU_CARDS:
        return {
            "available": False,
            "source": "sysfs",
            "note": "Perangkat GPU tidak terdeteksi di /sys/class/drm (mode CPU-only atau /dev/dri tidak tersedia).",
            "name": None,
            "vram_used_gb": None,
            "vram_allocated_gb": None,
            "vram_reserved_gb": None,
            "vram_total_gb": None,
            "vram_free_gb": None,
            "vram_percent": None,
            "utilization_percent": None,
            "mem_utilization_percent": None,
            "temperature_c": None,
            "power_w": None,
            "fan_rpm": None,
            "pci_id": None,
            "driver": None,
        }
    card = GPU_CARDS[0]
    device = card["device_path"]
    total = card["vram_total_bytes"] or read_int(os.path.join(device, "mem_info_vram_total")) or 0
    used = read_int(os.path.join(device, "mem_info_vram_used"))
    gpu_busy = read_int(os.path.join(device, "gpu_busy_percent"))
    mem_busy = read_int(os.path.join(device, "mem_busy_percent"))
    temp_mc = None
    power_uw = None
    fan_rpm = None
    for hwmon in sorted(glob.glob(os.path.join(device, "hwmon", "hwmon*"))):
        if temp_mc is None:
            temp_mc = read_int(os.path.join(hwmon, "temp1_input"))
        if power_uw is None:
            power_uw = read_int(os.path.join(hwmon, "power1_average"))
        if fan_rpm is None:
            fan_rpm = read_int(os.path.join(hwmon, "fan1_input"))
    used_gb = round(used / 1024 / 1024 / 1024, 3) if used is not None else None
    total_gb = round(total / 1024 / 1024 / 1024, 3) if total else None
    free_gb = round((total - used) / 1024 / 1024 / 1024, 3) if (used is not None and total) else None
    percent = round(used / total * 100, 1) if (used is not None and total) else None
    return {
        "available": True,
        "source": "sysfs",
        "name": card["name"],
        "pci_id": card["pci_id"],
        "driver": card["driver"],
        "vram_used_gb": used_gb,
        "vram_allocated_gb": used_gb,
        "vram_reserved_gb": None,
        "vram_total_gb": total_gb,
        "vram_free_gb": free_gb,
        "vram_percent": percent,
        "utilization_percent": gpu_busy,
        "mem_utilization_percent": mem_busy,
        "temperature_c": round(temp_mc / 1000, 1) if temp_mc is not None else None,
        "power_w": round(power_uw / 1_000_000, 1) if power_uw is not None else None,
        "fan_rpm": fan_rpm if (fan_rpm is not None and fan_rpm > 0) else None,
    }


class HostMetrics:
    """Menyimpan sampel sebelumnya untuk menghitung persentase CPU."""

    def __init__(self):
        self.lock = threading.Lock()
        self.prev_cpu = None
        self.prev_proc = None
        self.prev_time = None
        self.snapshot: dict = {"gpu": collect_gpu(), "system": {"available": False}}
        self.clock_ticks = os.sysconf("SC_CLK_TCK")

    def read_cpu_times(self) -> tuple[int, int] | None:
        raw = read_text("/proc/stat")
        if not raw:
            return None
        first = raw.splitlines()[0].split()
        if not first or first[0] != "cpu":
            return None
        try:
            values = [int(item) for item in first[1:]]
        except ValueError:
            return None
        if len(values) < 4:
            return None
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        total = sum(values)
        return total, idle

    def read_cpu_per_core(self) -> list[dict] | None:
        # Persentase per inti butuh delta; disimpan terpisah dari agregat.
        return None

    def read_proc_stat(self, pid: int) -> tuple[int, int, float, int] | None:
        raw = read_text(f"/proc/{pid}/stat")
        if not raw:
            return None
        try:
            close = raw.rfind(")")
            if close < 0:
                return None
            rest = raw[close + 2:].split()
            # rest[0] = state (field 3) -> utime field 14 = rest[11]
            utime = int(rest[11])
            stime = int(rest[12])
            threads = int(rest[17])
            start_ticks = int(rest[19])
            return utime + stime, threads, start_ticks / self.clock_ticks, 0
        except (IndexError, ValueError):
            return None

    def read_process(self, pid: int | None, now_mono: float) -> dict:
        if not pid:
            return {"available": False, "note": "Proses inference tidak ditemukan."}
        status = read_text(f"/proc/{pid}/status")
        if not status:
            return {"available": False, "note": "Proses inference tidak ditemukan."}
        fields: dict[str, str] = {}
        for line in status.splitlines():
            if ":" in line:
                key, value = line.split(":", 1)
                fields[key.strip()] = value.strip()
        rss_kb = None
        hwm_kb = None
        try:
            rss_kb = int(fields.get("VmRSS", "").split()[0]) if fields.get("VmRSS") else None
            hwm_kb = int(fields.get("VmHWM", "").split()[0]) if fields.get("VmHWM") else None
        except (ValueError, IndexError):
            pass
        proc = self.read_proc_stat(pid)
        cpu_percent = None
        threads = int(fields.get("Threads", "0")) if fields.get("Threads", "").isdigit() else None
        process_uptime = None
        if proc and self.prev_proc is not None and self.prev_time is not None:
            ticks, threads_stat, start_seconds, _ = proc
            elapsed = now_mono - self.prev_time
            if elapsed > 0:
                delta_ticks = max(0, ticks - self.prev_proc)
                cpu_percent = round((delta_ticks / self.clock_ticks) / elapsed * 100, 1)
            threads = threads_stat
        if proc:
            start_seconds = proc[2]
            uptime_raw = read_text("/proc/uptime")
            if uptime_raw:
                try:
                    uptime = float(uptime_raw.split()[0])
                    process_uptime = round(max(0.0, uptime - start_seconds), 1)
                except (ValueError, IndexError):
                    pass
        return {
            "available": True,
            "pid": pid,
            "rss_mb": round(rss_kb / 1024, 1) if rss_kb is not None else None,
            "rss_hwm_mb": round(hwm_kb / 1024, 1) if hwm_kb is not None else None,
            "cpu_percent": cpu_percent,
            "threads": threads,
            "uptime_s": process_uptime,
        }

    def collect(self, pid: int | None) -> dict:
        now_mono = time.monotonic()
        gpu = collect_gpu()
        meminfo = {}
        raw_mem = read_text("/proc/meminfo") or ""
        for line in raw_mem.splitlines():
            if ":" in line:
                key, value = line.split(":", 1)
                parts = value.strip().split()
                if parts and parts[0].isdigit():
                    meminfo[key] = int(parts[0]) * 1024
        mem_total = meminfo.get("MemTotal")
        mem_avail = meminfo.get("MemAvailable", meminfo.get("MemFree"))
        mem_free = meminfo.get("MemFree")
        mem_used = (mem_total - mem_avail) if (mem_total is not None and mem_avail is not None) else None
        swap_total = meminfo.get("SwapTotal")
        swap_free = meminfo.get("SwapFree")
        swap_used = (swap_total - swap_free) if (swap_total is not None and swap_free is not None) else None

        load_avg = None
        raw_load = read_text("/proc/loadavg")
        if raw_load:
            try:
                load_avg = [float(x) for x in raw_load.split()[:3]]
            except ValueError:
                load_avg = None
        uptime_s = None
        raw_uptime = read_text("/proc/uptime")
        if raw_uptime:
            try:
                uptime_s = round(float(raw_uptime.split()[0]), 1)
            except (ValueError, IndexError):
                pass

        cpu_percent = None
        cpu_times = self.read_cpu_times()
        if cpu_times and self.prev_cpu is not None:
            total_delta = cpu_times[0] - self.prev_cpu[0]
            idle_delta = cpu_times[1] - self.prev_cpu[1]
            if total_delta > 0:
                cpu_percent = round(max(0.0, min(100.0, (1 - idle_delta / total_delta) * 100)), 1)
        if cpu_times:
            self.prev_cpu = cpu_times

        process = self.read_process(pid, now_mono)
        if pid:
            proc_stat = self.read_proc_stat(pid)
            if proc_stat:
                if self.prev_proc is not None and self.prev_time is not None:
                    pass
                self.prev_proc = proc_stat[0]
                self.prev_time = now_mono

        system = {
            "available": True,
            "source": "proc+sysfs",
            "cpu_count": os.cpu_count(),
            "cpu_percent": cpu_percent,
            "load_avg": load_avg,
            "ram_total_gb": round(mem_total / 1024 / 1024 / 1024, 2) if mem_total is not None else None,
            "ram_used_gb": round(mem_used / 1024 / 1024 / 1024, 2) if mem_used is not None else None,
            "ram_available_gb": round(mem_avail / 1024 / 1024 / 1024, 2) if mem_avail is not None else None,
            "ram_free_gb": round(mem_free / 1024 / 1024 / 1024, 2) if mem_free is not None else None,
            "ram_percent": round(mem_used / mem_total * 100, 1) if (mem_used is not None and mem_total) else None,
            "swap_total_gb": round(swap_total / 1024 / 1024 / 1024, 2) if swap_total is not None else None,
            "swap_used_gb": round(swap_used / 1024 / 1024 / 1024, 2) if swap_used is not None else None,
            "swap_percent": round(swap_used / swap_total * 100, 1) if (swap_used is not None and swap_total) else None,
            "uptime_s": uptime_s,
            "process": process,
        }
        return {"gpu": gpu, "system": system}


metrics = HostMetrics()


def metrics_loop() -> None:
    # Beri waktu singkat agar delta CPU pertama tersedia.
    time.sleep(1.0)
    while True:
        try:
            # PID diisi oleh main lewat global CHILD_PID.
            snapshot = metrics.collect(CHILD_PID)
            with metrics_state_lock:
                metrics.snapshot = snapshot
        except Exception as error:  # pragma: no cover - penjaga runtime
            log(f"gagal mengumpulkan metrik: {error}")
        time.sleep(2.0)


metrics_state_lock = threading.Lock()
CHILD_PID: int | None = None
CHILD: subprocess.Popen | None = None
LLAMA_ARGV: list[str] = []
UNLOAD_REQUESTED = False


# --------------------------------------------------------------------------
# Komunikasi ke llama.cpp upstream
# --------------------------------------------------------------------------
def unload_llama() -> bool:
    """Uninstall model process on idle threshold.

    llama.cpp upstream should sleep on its own, but its sleep timer is not
    reliable across all builds/GPU states. Terminating/restarting the child is
    the only deterministic way to guarantee VRAM release on this host. Proxy
    stays alive, so `/health` remains available and reports `idle`.
    """
    global CHILD, CHILD_PID, UNLOAD_REQUESTED
    child = CHILD
    if child is None:
        return True
    try:
        if child.poll() is None:
            UNLOAD_REQUESTED = True
            child.terminate()
            try:
                child.wait(timeout=12)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=5)
    except Exception:
        pass
    finally:
        CHILD = None
        CHILD_PID = None
    log("model process dihentikan untuk melepas VRAM (auto-unload fallback)")
    state.update_model_status("idle")
    return True


def spawn_llama() -> tuple[bool, str | None]:
    """Start llama-server lazily after it was unloaded deterministically."""
    global CHILD, CHILD_PID, UNLOAD_REQUESTED
    UNLOAD_REQUESTED = False
    if CHILD is not None and CHILD.poll() is None:
        return True, None
    if not LLAMA_ARGV:
        return False, "Perintah llama-server tidak tersimpan"
    try:
        child = subprocess.Popen(LLAMA_ARGV)
        CHILD = child
        CHILD_PID = child.pid
    except Exception as error:
        return False, str(error)
    deadline = time.monotonic() + 120.0
    while time.monotonic() < deadline:
        if child.poll() is not None:
            return False, f"llama-server berhenti saat muat (kode {child.returncode})"
        try:
            status, _, data = upstream_request("GET", "/health", timeout=1.5)
            if status == 200:
                return True, None
        except Exception:
            pass
        time.sleep(0.25)
    return False, "llama-server tidak siap dalam 120 detik"


def upstream_request(method: str, path: str, body: bytes | None = None,
                     headers: dict | None = None, timeout: float = 300.0) -> tuple[int, list[tuple[str, str]], bytes]:
    conn = http.client.HTTPConnection(UPSTREAM_HOST, UPSTREAM_PORT, timeout=timeout)
    try:
        forward_headers = {}
        for key, value in (headers or {}).items():
            if key.lower() in PASSTHROUGH_SKIP_HEADERS:
                continue
            forward_headers[key] = value
        if body is not None:
            forward_headers["Content-Length"] = str(len(body))
        conn.request(method, path, body=body, headers=forward_headers)
        response = conn.getresponse()
        data = response.read()
        response_headers = response.getheaders()
        return response.status, response_headers, data
    finally:
        conn.close()


def upstream_json(path: str, timeout: float = 2.0) -> tuple[int, dict | list | None]:
    try:
        status, _, data = upstream_request("GET", path, timeout=timeout)
        return status, parse_json(data)
    except Exception:
        return 0, None


# --------------------------------------------------------------------------
# Status model & health terperkaya
# --------------------------------------------------------------------------
class RuntimeState:
    def __init__(self):
        self.lock = threading.Lock()
        self.status = None
        self.load_started_at = time.monotonic()
        self.loaded_at: str | None = None
        self.load_seconds: float | None = None
        self.requests = 0
        self.errors = 0
        self.last_error: str | None = None
        # Waktu aktivitas proxy untuk countdown idle. Semua request inference
        # nyata (completion/chat/embedding) dan keep-alive menolak ulang timer;
        # GET /health, /props, /slots dan endpoint admin tidak dihitung sebagai
        # permintaan model sehingga tidak dapat menunda unload secara tidak sengaja.
        self.last_activity = time.monotonic()
        self.last_activity_at = iso_now()

    def note_inference(self, path: str, status: int, body: bytes) -> None:
        if not any(marker in path for marker in INFERENCE_MARKERS):
            return
        with self.lock:
            self.requests += 1
            if status >= 400:
                self.errors += 1
                text = body.decode("utf-8", "replace").strip()
                self.last_error = text[:300] or f"HTTP {status}"
            self.last_activity = time.monotonic()
            self.last_activity_at = iso_now()

    def mark_keepalive_activity(self) -> None:
        with self.lock:
            self.last_activity = time.monotonic()
            self.last_activity_at = iso_now()

    def reset_idle_activity(self) -> None:
        with self.lock:
            self.last_activity = time.monotonic()
            self.last_activity_at = iso_now()

    def seconds_since_activity(self) -> float:
        with self.lock:
            return time.monotonic() - self.last_activity

    def idle_snapshot(self, idle_seconds: int, sleeping: bool) -> dict:
        with self.lock:
            since_s = max(0.0, time.monotonic() - self.last_activity)
            if sleeping:
                remaining = 0
            elif idle_seconds > 0:
                remaining = max(0, int(idle_seconds - since_s))
            else:
                remaining = None
            return {
                "sleeping": sleeping,
                "idle_unload_seconds": idle_seconds if idle_seconds > 0 else None,
                "idle_since_s": int(since_s),
                "idle_remaining_s": remaining,
                "last_activity_at": self.last_activity_at,
            }

    def update_model_status(self, status: str) -> dict:
        now = time.monotonic()
        with self.lock:
            previous = self.status
            if status == "loading" and previous != "loading":
                self.load_started_at = now
            if status == "ready" and previous != "ready":
                self.loaded_at = iso_now()
                if previous == "loading":
                    self.load_seconds = round(now - self.load_started_at, 2)
                elif previous is None:
                    self.load_seconds = None
            if status in ("idle", "loading"):
                self.loaded_at = None
            self.status = status
            return {
                "loaded_at": self.loaded_at if status == "ready" else None,
                "load_seconds": self.load_seconds if status == "ready" else None,
            }


state = RuntimeState()


def build_health() -> tuple[int, dict]:
    if CHILD is None:
        with state.lock:
            requests = state.requests
            errors = state.errors
            last_error = state.last_error
        idle_snapshot = policy.snapshot()
        idle_state = state.idle_snapshot(IDLE_SECONDS, True)
        idle_snapshot.update({
            "idle_since_s": idle_state["idle_since_s"],
            "idle_remaining_s": 0,
            "last_activity_at": idle_state["last_activity_at"],
        })
        with metrics_state_lock:
            snapshot = metrics.snapshot
        return 200, {
            "status": "idle",
            "model": MODEL_ALIAS_ENV or None,
            "model_alias": MODEL_ALIAS_ENV or None,
            "is_sleeping": True,
            "sleeping": True,
            "model_loaded": False,
            "loaded_at": None,
            "load_seconds": None,
            "requests": requests,
            "errors": errors,
            "last_error": last_error,
            "gpu": snapshot.get("gpu"),
            "system": snapshot.get("system"),
            "queue": {"active": 0, "waiting": 0, "concurrency": 1},
            "idle": idle_state,
            "idle_policy": idle_snapshot,
        }
    if CHILD is not None and CHILD.poll() is not None:
        return 503, {"status": "unavailable", "error": "Proses llama-server berhenti."}
    try:
        health_status, _, health_data = upstream_request("GET", "/health", timeout=2.0)
        health_body = parse_json(health_data) or {}
    except Exception as error:
        return 503, {"status": "unavailable", "error": f"llama-server tidak terjangkau: {error}"}

    props_status, props_body = upstream_json("/props", timeout=2.0)
    props = props_body if isinstance(props_body, dict) and props_status == 200 else {}
    is_sleeping = props.get("is_sleeping")
    llama_status = health_body.get("status") if isinstance(health_body, dict) else None
    health_text = str(health_body).lower()
    if is_sleeping is True:
        status = "idle"
    elif health_status == 503 or (health_status != 200 and ("loading" in health_text or "sleep" in health_text)):
        status = "loading"
    elif health_status == 200 and (llama_status in (None, "ok", "ready")):
        status = "ready"
    else:
        status = llama_status or "ready"

    model_info = state.update_model_status(status)
    active_slots = 0
    if status == "ready":
        slots_status, slots_body = upstream_json("/slots", timeout=1.5)
        if slots_status == 200 and isinstance(slots_body, list):
            active_slots = sum(1 for slot in slots_body if isinstance(slot, dict) and slot.get("is_processing"))
    with metrics_state_lock:
        snapshot = metrics.snapshot
    with state.lock:
        requests = state.requests
        errors = state.errors
        last_error = state.last_error

    idle_snapshot = policy.snapshot()
    idle_state = state.idle_snapshot(IDLE_SECONDS, status == "idle")
    idle_snapshot.update({
        "idle_since_s": idle_state["idle_since_s"],
        "idle_remaining_s": idle_state["idle_remaining_s"],
        "last_activity_at": idle_state["last_activity_at"],
    })
    body = {
        "status": status,
        "model": props.get("model_alias") or MODEL_ALIAS_ENV or None,
        "model_alias": props.get("model_alias") or MODEL_ALIAS_ENV or None,
        "is_sleeping": status == "idle",
        "sleeping": status == "idle",
        "model_loaded": status == "ready",
        "loaded_at": model_info["loaded_at"],
        "load_seconds": model_info["load_seconds"],
        "requests": requests,
        "errors": errors,
        "last_error": last_error,
        "max_new_tokens": None,
        "max_prompt_tokens": None,
        "cuda": None,
        "device": None,
        "gpu": snapshot.get("gpu"),
        "system": snapshot.get("system"),
        "queue": {"active": active_slots, "waiting": 0, "concurrency": 1},
        "idle": idle_state,
        "idle_policy": idle_snapshot,
        "runtime": None,
    }
    return 200, body


# --------------------------------------------------------------------------
# Keep-alive saat admin menahan model di VRAM
# --------------------------------------------------------------------------
def auto_unload_loop() -> None:
    """Fallback unload mandiri: aman bila timer upstream tidak tidur.

    Loop ini menghentikan proses llama-server deterministik setelah batas idle
    proxy tercapai. Ini menjamin proses GPU dilepas tanpa menunggu /props atau
    sleep-state upstream. GET health/props/slots tidak pernah memperbarui
    last_activity, sedangkan completion/chat/embedding meresetnya.
    """
    while True:
        time.sleep(2.0)
        try:
            current = policy.snapshot()
            if current["keep_loaded"]:
                continue
            if CHILD is None:
                continue
            idle_seconds = IDLE_SECONDS
            if idle_seconds <= 0:
                continue
            if state.seconds_since_activity() < idle_seconds:
                continue
            props_status, props_body = upstream_json("/slots", timeout=1.5)
            if props_status == 200 and isinstance(props_body, list):
                if any(isinstance(slot, dict) and slot.get("is_processing") for slot in props_body):
                    continue
            unload_llama()
        except Exception as error:
            log(f"auto-unload fallback error: {error}")


def keepalive_loop() -> None:
    if IDLE_SECONDS <= 0:
        return
    interval = max(5, min(120, int(IDLE_SECONDS * 0.4)))
    while True:
        time.sleep(2.0)
        try:
            current = policy.snapshot()
            if not current["keep_loaded"]:
                continue
            if state.seconds_since_activity() < interval:
                continue
            props_status, props_body = upstream_json("/props", timeout=1.5)
            if props_status != 200 or not isinstance(props_body, dict):
                continue
            if props_body.get("is_sleeping") is True:
                # Jangan memuat model hanya karena sakelar dinyalakan;
                # penahanan berlaku setelah model aktif.
                continue
            slots_status, slots_body = upstream_json("/slots", timeout=1.5)
            if slots_status == 200 and isinstance(slots_body, list):
                if any(isinstance(slot, dict) and slot.get("is_processing") for slot in slots_body):
                    continue
            payload = json.dumps({
                "prompt": "a",
                "n_predict": 1,
                "temperature": 0,
                "stream": False,
            }).encode("utf-8")
            started = time.monotonic()
            status_code, _, _ = upstream_request(
                "POST", "/completion", body=payload,
                headers={"Content-Type": "application/json"}, timeout=60.0,
            )
            state.mark_keepalive_activity()
            if status_code == 200:
                log(f"keep-alive VRAM dikirim ({(time.monotonic() - started) * 1000:.0f} ms)")
            else:
                log(f"keep-alive VRAM gagal HTTP {status_code}")
        except Exception as error:  # pragma: no cover - penjaga runtime
            log(f"keep-alive error: {error}")


# --------------------------------------------------------------------------
# HTTP proxy server
# --------------------------------------------------------------------------
class ProxyHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    server_version = "RumahTumbuhInferenceProxy"

    def log_message(self, format, *args):  # noqa: A002 - signature dari stdlib
        return

    def _read_body(self) -> bytes | None:
        length = self.headers.get("Content-Length")
        if length:
            try:
                return self.rfile.read(int(length))
            except (ValueError, OSError):
                return b""
        return None

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _handle_idle_policy(self, method: str) -> None:
        if method == "GET":
            self._send_json(200, policy.snapshot())
            return
        if method == "POST":
            raw = self._read_body() or b"{}"
            body = parse_json(raw)
            if not isinstance(body, dict) or not isinstance(body.get("keep_loaded"), bool):
                self._send_json(422, {"error": "keep_loaded (boolean) wajib diisi", "reason": "keep_loaded (boolean) wajib diisi"})
                return
            snapshot = policy.set_keep_loaded(body["keep_loaded"])
            log(f"kebijakan idle diubah: keep_loaded={snapshot['keep_loaded']}")
            self._send_json(200, snapshot)
            return
        self._send_json(405, {"error": "Method tidak didukung"})

    def _proxy(self, method: str) -> None:
        body = self._read_body()
        # After deterministic unload, a real inference request restarts
        # llama-server lazily and waits until /health is ready.
        if any(marker in self.path.split("?", 1)[0] for marker in INFERENCE_MARKERS):
            if CHILD is None:
                state.reset_idle_activity()
                ready, error = spawn_llama()
                if not ready:
                    self._send_json(503, {
                        "status": "loading",
                        "error": error or "llama-server sedang memuat model",
                    })
                    return
        headers = {key: value for key, value in self.headers.items()}
        try:
            status, response_headers, data = upstream_request(method, self.path, body=body, headers=headers, timeout=600.0)
        except Exception as error:
            self._send_json(503, {
                "error": {"code": 503, "message": f"llama-server tidak terjangkau: {error}", "type": "unavailable_error"},
            })
            return
        state.note_inference(self.path, status, data)
        self.send_response(status)
        for key, value in response_headers:
            if key.lower() in PASSTHROUGH_SKIP_HEADERS:
                continue
            if key.lower() in ("server", "date"):
                continue
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if method != "HEAD":
            self.wfile.write(data)

    def _dispatch(self, method: str) -> None:
        path_only = self.path.split("?", 1)[0]
        if path_only == "/health" and method == "GET":
            status, payload = build_health()
            self._send_json(status, payload)
            return
        if path_only == "/admin/idle-policy":
            self._handle_idle_policy(method)
            return
        if path_only == "/admin/unload" and method == "POST":
            self._send_json(409, {
                "released": False,
                "reason": "llama.cpp hanya melepas model lewat timer idle; matikan sakelar 'Tahan model di VRAM' lalu tunggu batas idle.",
            })
            return
        self._proxy(method)

    def do_GET(self):  # noqa: N802
        self._dispatch("GET")

    def do_POST(self):  # noqa: N802
        self._dispatch("POST")

    def do_PUT(self):  # noqa: N802
        self._dispatch("PUT")

    def do_PATCH(self):  # noqa: N802
        self._dispatch("PATCH")

    def do_DELETE(self):  # noqa: N802
        self._dispatch("DELETE")

    def do_OPTIONS(self):  # noqa: N802
        self._dispatch("OPTIONS")

    def do_HEAD(self):  # noqa: N802
        self._dispatch("HEAD")


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> int:
    global CHILD_PID, CHILD, LLAMA_ARGV
    argv = sys.argv[1:]
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    if not argv:
        log("perintah llama-server tidak diberikan setelah '--'")
        return 2

    LLAMA_ARGV = list(argv)

    runtime = read_json_file(RUNTIME_FILE)
    if runtime and runtime.get("mode"):
        log(f"mode runtime: {runtime.get('mode')} · model: {runtime.get('model')}")

    child = subprocess.Popen(argv)
    CHILD = child
    CHILD_PID = child.pid
    snapshot = policy.snapshot()
    log(
        f"listen :{LISTEN_PORT} -> llama-server :{UPSTREAM_PORT} · "
        f"idle_unload={IDLE_SECONDS}s · keep_loaded={snapshot['keep_loaded']}"
    )

    server = ReusableThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), ProxyHandler)
    stop_event = threading.Event()

    def handle_signal(signum, _frame):
        stop_event.set()
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, handle_signal)
    signal.signal(signal.SIGINT, handle_signal)

    threading.Thread(target=metrics_loop, daemon=True).start()
    threading.Thread(target=keepalive_loop, daemon=True).start()
    threading.Thread(target=auto_unload_loop, daemon=True).start()

    def watch_child():
        code = child.wait()
        if not stop_event.is_set() and not UNLOAD_REQUESTED:
            log(f"llama-server berhenti (kode {code}); menghentikan container")
            stop_event.set()
            threading.Thread(target=server.shutdown, daemon=True).start()

    threading.Thread(target=watch_child, daemon=True).start()

    try:
        server.serve_forever()
    finally:
        try:
            server.server_close()
        except OSError:
            pass
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                child.kill()
    return child.poll() or 0


if __name__ == "__main__":
    sys.exit(main() or 0)

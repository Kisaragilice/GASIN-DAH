#!/usr/bin/env bash
# Pemulihan GPU AMD (RX 580 / Polaris) yang "jatuh dari bus" PCI tanpa reboot.
#
# Gejala di dmesg: `amdgpu ring comp_1.3.0 timeout`, `PCI error: detected
# callback`, `device lost from bus`, `pci_channel_io_perm_failure`. Perangkat
# hilang dari /sys/bus/pci/devices sehingga kontainer inference macet dan
# `/health` tidak menjawab. Skrip ini melepas fungsi GPU + audio HDMI dari bus
# PCI, memindai ulang bus, lalu menyalakan ulang kontainer inference Vulkan.
#
# Pemakaian (wajib root):
#   sudo ./inference/recover-gpu.sh            # pulihkan sekali
#   sudo ./inference/recover-gpu.sh --watch    # pantau & pulihkan otomatis
#
# Variabel opsional:
#   GPU_PCI=0000:03:00.0        BDF GPU (default: deteksi otomatis vendor 1002)
#   CONTAINER=gasin-dah-inference-vulkan
#   GGUF_MODEL_DIR=/home/server/models/gasin-dah
#   WATCH_INTERVAL=20           detik antar cek health
#   FAIL_THRESHOLD=3            jumlah gagal berturut-turut sebelum pulihkan
#   COOLDOWN=180                detik jeda setelah percobaan pemulihan
#
# Skrip tidak menyentuh kontainer proyek lain. Pastikan tidak ada proses GPU
# lain yang bergantung pada kartu yang sama saat pemulihan dijalankan.
set -u -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONTAINER="${CONTAINER:-gasin-dah-inference-vulkan}"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.vulkan.yml"
GGUF_MODEL_DIR="${GGUF_MODEL_DIR:-/home/server/models/gasin-dah}"
WATCH_INTERVAL="${WATCH_INTERVAL:-20}"
FAIL_THRESHOLD="${FAIL_THRESHOLD:-3}"
COOLDOWN="${COOLDOWN:-180}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:5001/health}"

log() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
die() { log "GAGAL: $*"; exit 1; }

as_root() {
  if [ "$(id -u)" -ne 0 ]; then
    die "jalankan sebagai root (sudo $0 $*)"
  fi
}

detect_gpu() {
  if [ -n "${GPU_PCI:-}" ]; then
    echo "$GPU_PCI"
    return 0
  fi
  local dev
  for dev in /sys/bus/pci/devices/*; do
    [ -f "$dev/vendor" ] || continue
    if [ "$(cat "$dev/vendor" 2>/dev/null)" = "0x1002" ] \
      && [ "$(cat "$dev/class" 2>/dev/null)" = "0x030000" ]; then
      basename "$dev"
      return 0
    fi
  done
  return 1
}

health_ok() {
  local body
  body="$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null || true)"
  [ -n "$body" ] && printf '%s' "$body" | grep -qiE '"status"\s*:\s*"(ok|ready)"'
}

container_running() {
  [ "$(docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || echo false)" = "true" ]
}

stop_container() {
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then
    log "Menghentikan kontainer $CONTAINER"
    # Proses yang macet di state D bisa membuat stop menunggu; jangan gantung.
    timeout 20 docker stop -t 3 "$CONTAINER" >/dev/null 2>&1 || true
    timeout 10 docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  fi
}

start_container() {
  log "Menyalakan ulang kontainer $CONTAINER"
  if docker inspect "$CONTAINER" >/dev/null 2>&1; then
    docker start "$CONTAINER" >/dev/null 2>&1 || true
  fi
  if ! container_running; then
    GGUF_MODEL_DIR="$GGUF_MODEL_DIR" docker compose -f "$COMPOSE_FILE" up -d >/dev/null 2>&1 || true
  fi
  local waited=0
  while [ "$waited" -lt 180 ]; do
    if health_ok; then
      log "Inference sehat kembali setelah ${waited}s."
      return 0
    fi
    sleep 3
    waited=$((waited + 3))
  done
  log "PERINGATAN: /health belum sehat setelah 180s; periksa 'docker logs $CONTAINER'."
  return 1
}

pci_reset_one() {
  local bdf="$1"
  local dev="/sys/bus/pci/devices/$bdf"
  [ -d "$dev" ] || return 0

  local driver_link="$dev/driver"
  if [ -L "$driver_link" ]; then
    local driver_name
    driver_name="$(basename "$(readlink -f "$driver_link")")"
    log "Unbind $bdf dari driver $driver_name"
    printf '%s' "$bdf" > "/sys/bus/pci/drivers/$driver_name/unbind" 2>/dev/null || true
  fi

  # Coba reset fungsi PCI dulu (hanya ada pada fungsi utama). Bila perangkat
  # sudah hilang dari bus, file reset bisa tidak ada / gagal; lanjut remove.
  if [ -e "$dev/reset" ]; then
    log "Mencoba PCI reset untuk $bdf"
    printf '1' > "$dev/reset" 2>/dev/null || true
    sleep 1
  fi

  if [ -d "$dev" ]; then
    log "Melepas $bdf dari bus PCI"
    printf '1' > "$dev/remove" 2>/dev/null || true
    sleep 1
  fi
}

recover() {
  as_root
  local gpu
  gpu="$(detect_gpu || true)"
  if [ -z "$gpu" ]; then
    # Perangkat sudah hilang dari sysfs (device lost from bus). Cari slot dari
    # variabel atau gunakan slot default yang tercatat di dokumentasi.
    gpu="${GPU_PCI:-0000:03:00.0}"
    log "GPU tidak terdeteksi di sysfs; mencoba slot $gpu"
  else
    log "GPU terdeteksi di $gpu"
  fi

  local audio="${gpu%.*}.1"

  stop_container

  # Pastikan modul amdgpu siap dipindai ulang.
  pci_reset_one "$gpu"
  pci_reset_one "$audio"

  # Bila perangkat belum kembali, coba muat ulang modul amdgpu (hanya berhasil
  # jika tidak ada pemakai lain; jangan paksa matikan kontainer proyek lain).
  if [ ! -d "/sys/bus/pci/devices/$gpu" ]; then
    log "Memindai ulang bus PCI"
    printf '1' > /sys/bus/pci/rescan 2>/dev/null || true
    sleep 2
  fi
  if [ ! -d "/sys/bus/pci/devices/$gpu" ]; then
    log "Perangkat belum muncul; mencoba reload modul amdgpu"
    modprobe -r amdgpu >/dev/null 2>&1 || true
    sleep 1
    printf '1' > /sys/bus/pci/rescan 2>/dev/null || true
    modprobe amdgpu >/dev/null 2>&1 || true
    sleep 3
  fi

  if [ -d "/sys/bus/pci/devices/$gpu" ]; then
    log "Perangkat kembali di bus: $(cat "/sys/bus/pci/devices/$gpu/vendor" 2>/dev/null || echo '?')"
  else
    log "PERINGATAN: perangkat $gpu masih tidak terlihat di bus PCI"
  fi

  # Kembalikan izin TTY/aplikasi bila driver sempat dilepas; tidak menyentuh
  # konfigurasi proyek lain.
  if command -v udevadm >/dev/null 2>&1; then
    udevadm settle >/dev/null 2>&1 || true
  fi

  local render
  render="$(ls /dev/dri/renderD* 2>/dev/null | head -1 || true)"
  if [ -n "$render" ]; then
    log "Node render tersedia: $render"
  else
    log "PERINGATAN: /dev/dri/renderD* belum tersedia"
  fi

  start_container
}

watch_loop() {
  as_root
  local failures=0 last_attempt=0
  log "Watchdog GPU aktif (interval ${WATCH_INTERVAL}s, ambang ${FAIL_THRESHOLD} gagal, jeda ${COOLDOWN}s)."
  while true; do
    if container_running; then
      if health_ok; then
        failures=0
      else
        failures=$((failures + 1))
        log "Health gagal (${failures}/${FAIL_THRESHOLD})"
        local now
        now="$(date +%s)"
        if [ "$failures" -ge "$FAIL_THRESHOLD" ] && [ $((now - last_attempt)) -ge "$COOLDOWN" ]; then
          log "Memicu pemulihan GPU otomatis"
          last_attempt="$now"
          failures=0
          recover || log "Pemulihan otomatis gagal; akan dicoba lagi setelah jeda."
        fi
      fi
    else
      failures=0
    fi
    sleep "$WATCH_INTERVAL"
  done
}

case "${1:-}" in
  --watch)
    watch_loop
    ;;
  ""|--once)
    recover
    ;;
  *)
    echo "Pemakaian: sudo $0 [--watch]" >&2
    exit 2
    ;;
esac

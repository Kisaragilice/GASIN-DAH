#!/usr/bin/env bash
# Pemeriksaan/ pemulihan kontainer inference GPU Vulkan (opsional, eksperimental).
#
# PENTING: sejak Iterasi 21 (20 Des 2026) jalur AI default adalah CPU
# (`inference/docker-compose.cpu.yml`) dan TIDAK memakai GPU. Skrip ini hanya
# untuk bila seseorang sengaja menyalakan lagi mode Vulkan.
#
# Bila GPU benar-benar jatuh dari bus PCIe, kernel mencatat:
#   amdgpu ...: PCI error: detected callback!!
#   amdgpu ...: pci_channel_io_perm_failure
#   amdgpu ...: device lost from bus!
#   pcieport ...: AER: device recovery failed
# Dalam kondisi itu link PCIe sudah mati dan TIDAK bisa dipulihkan dari
# userspace. Menulis ke /sys/.../remove atau /sys/.../reset justru bisa
# menggantung di state D. Satu-satunya pemulihan adalah reboot host.
#
# Pemakaian (wajib root):
#   sudo ./inference/recover-gpu.sh            # cek & restart kontainer Vulkan
#   sudo ./inference/recover-gpu.sh --watch    # pantau health (opsional)
#
# Variabel opsional:
#   GPU_PCI=0000:03:00.0
#   CONTAINER=gasin-dah-inference-vulkan
#   GGUF_MODEL_DIR=/home/server/models/gasin-dah
#   HEALTH_URL=http://127.0.0.1:5001/health
#   WATCH_INTERVAL=20
#   FAIL_THRESHOLD=3
#   COOLDOWN=180
#
# Skrip tidak pernah menulis ke sysfs PCI dan tidak menyentuh kontainer proyek
# lain. Semua operasi Docker dibatasi dengan `timeout` agar tidak menggantung.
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
    die "jalankan sebagai root (sudo $0 ${1:-})"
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

container_exists() {
  timeout 10 docker inspect "$CONTAINER" >/dev/null 2>&1
}

container_running() {
  [ "$(timeout 10 docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null || echo false)" = "true" ]
}

# Deteksi kondisi link PCIe yang sudah tidak bisa dipulihkan dari userspace.
bus_failure() {
  local gpu="$1"

  # Perangkat hilang dari sysfs = link sudah putus.
  [ -d "/sys/bus/pci/devices/$gpu" ] || return 0

  # Log kernel boot ini menunjukkan kegagalan AER fatal / device lost.
  if command -v dmesg >/dev/null 2>&1; then
    if dmesg 2>/dev/null | grep -qE \
      "amdgpu $gpu:.*(pci_channel_io_perm_failure|device lost from bus)|pcieport.*AER: device recovery failed"; then
      return 0
    fi
  fi

  # Node render hilang meski perangkat ada di sysfs juga indikasi link mati.
  if ! ls /dev/dri/renderD* >/dev/null 2>&1; then
    return 0
  fi

  return 1
}

stop_container() {
  if ! container_exists; then
    return 0
  fi
  log "Menghentikan kontainer $CONTAINER (dengan batas waktu)"
  # Proses GPU yang macet di state D tidak bisa dimatikan; jangan sampai
  # perintah pemulihan ikut menggantung menunggunya.
  timeout 20 docker stop -t 3 "$CONTAINER" >/dev/null 2>&1 || true
  timeout 15 docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
}

start_container() {
  log "Menyalakan ulang kontainer Vulkan (opsional/eksperimental)"
  if container_exists; then
    timeout 20 docker start "$CONTAINER" >/dev/null 2>&1 || true
  fi
  if ! container_running; then
    timeout 120 env GGUF_MODEL_DIR="$GGUF_MODEL_DIR" \
      docker compose -f "$COMPOSE_FILE" up -d >/dev/null 2>&1 || true
  fi

  local waited=0
  while [ "$waited" -lt 120 ]; do
    if health_ok; then
      log "Inference sehat kembali setelah ${waited}s."
      return 0
    fi
    sleep 3
    waited=$((waited + 3))
  done
  return 1
}

reboot_required() {
  log "PERINGATAN: GPU jatuh dari bus PCIe / link tidak pulih."
  log "Kondisi ini TIDAK bisa diperbaiki dengan restart kontainer atau reset sysfs."
  log "Satu-satunya pemulihan yang aman: reboot host."
  log "Jalankan: sudo reboot"
  log "Setelah reboot, gunakan mode CPU (default) agar pengujian AI tidak menyentuh GPU:"
  log "  docker compose -f inference/docker-compose.cpu.yml up -d"
  return 3
}

recover() {
  as_root "$*"

  if health_ok; then
    log "Inference sudah sehat; tidak ada tindakan."
    return 0
  fi

  local gpu
  gpu="$(detect_gpu || true)"
  if [ -z "$gpu" ]; then
    gpu="${GPU_PCI:-0000:03:00.0}"
    log "GPU tidak terdeteksi di sysfs (slot $gpu)."
    reboot_required
    return $?
  fi
  log "GPU terdeteksi di $gpu"

  if bus_failure "$gpu"; then
    reboot_required
    return $?
  fi

  stop_container
  if start_container; then
    return 0
  fi

  log "Kontainer tidak sehat setelah restart; penyebab kemungkinan driver/GPU macet."
  reboot_required
  return $?
}

watch_loop() {
  as_root "--watch"
  local failures=0 last_attempt=0
  log "Watchdog Vulkan aktif (interval ${WATCH_INTERVAL}s, ambang ${FAIL_THRESHOLD} gagal)."

  while true; do
    if health_ok; then
      failures=0
    elif container_running; then
      failures=$((failures + 1))
      log "Health gagal (${failures}/${FAIL_THRESHOLD})"
      local now
      now="$(date +%s)"
      if [ "$failures" -ge "$FAIL_THRESHOLD" ] && [ $((now - last_attempt)) -ge "$COOLDOWN" ]; then
        last_attempt="$now"
        failures=0
        if ! recover; then
          log "Pemulihan otomatis berhenti; perlu reboot host. Hentikan watchdog."
          exit 3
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
    recover "$@"
    ;;
  *)
    echo "Pemakaian: sudo $0 [--watch]" >&2
    exit 2
    ;;
esac

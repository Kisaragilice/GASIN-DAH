#!/usr/bin/env bash
# Menjalankan Rumah Tumbuh AI dengan SATU perintah:
#
#   ./up.sh            # jalankan (deteksi GPU -> pilih inference GPU/CPU)
#   ./up.sh --build    # build ulang image lalu jalankan
#   ./up.sh down       # matikan semua container
#
# Tidak ada konfigurasi yang perlu diketik: GPU AMD yang terdeteksi dipakai
# otomatis (llama.cpp Vulkan); tanpa GPU, fallback ke CPU-only. Model GGUF
# diunduh otomatis dari Hugging Face saat pertama kali (~3,2 GB).
set -euo pipefail
cd "$(dirname "$0")"

# ------------------------------------------------------------------ preflight
# backend/.env wajib ada (dipakai env_file compose). Salin dari example bila
# belum ada dan beri JWT_SECRET acak agar tidak gagal di NODE_ENV=production.
if [ ! -f backend/.env ]; then
  if [ -f backend/.env.example ]; then
    cp backend/.env.example backend/.env
    SECRET="$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    if [ -n "$SECRET" ]; then
      sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$SECRET|" backend/.env
    fi
    echo "backend/.env dibuat dari example (JWT_SECRET acak). Sesuaikan bila perlu."
  else
    echo "backend/.env.example tidak ditemukan — salin manual dari dokumentasi." >&2
    exit 1
  fi
fi

# --------------------------------------------------------------- deteksi GPU
# GPU AMD usable = perangkat PCI vendor 0x1002 class 0x030000 + render node
# yang masih bisa dibaca (tidak hilang dari bus / state D).
# Override manual: FORCE_CPU=1 ./up.sh  atau  FORCE_GPU=1 ./up.sh
has_amd_gpu() {
  local found=0
  local dev
  for dev in /sys/bus/pci/devices/*; do
    if [ "$(cat "$dev/vendor" 2>/dev/null)" = "0x1002" ] \
      && [ "$(cat "$dev/class" 2>/dev/null)" = "0x030000" ]; then
      found=1
      break
    fi
  done
  [ "$found" = 1 ] || return 1
  local node
  for node in /dev/dri/renderD*; do
    [ -r "$node" ] || return 1
  done
  return 0
}

PROFILE="cpu-inference"
if [ "${FORCE_GPU:-0}" = "1" ]; then
  PROFILE="gpu-inference"
elif [ "${FORCE_CPU:-0}" != "1" ] && has_amd_gpu; then
  PROFILE="gpu-inference"
fi

# ---------------------------------------------------------------------- down
if [ "${1:-}" = "down" ]; then
  shift
  exec docker compose --profile "$PROFILE" down "$@"
fi

# --------------------------------------------------------------------- model
# Pastikan model GGUF sudah ada sebelum inference start (idempoten; unduhan
# pertama ±3,2 GB dari Hugging Face). `run --rm` menjalankan job sinkron.
echo "Memeriksa model AI (unduhan pertama ±3,2 GB)..."
docker compose --profile "$PROFILE" run --rm model-init

# ------------------------------------------------------------------------ up
BUILD_ARGS=()
if [ "${1:-}" = "--build" ]; then
  shift
  BUILD_ARGS+=(--build)
fi

echo "Menjalankan web + backend + inference ($PROFILE)..."
exec docker compose --profile "$PROFILE" up -d "${BUILD_ARGS[@]}" "$@"
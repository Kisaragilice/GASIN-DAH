#!/usr/bin/env bash
# Pembungkus singkat (opsional) untuk `docker compose`.
#
#   ./up.sh            # unduh model bila belum ada lalu jalankan semua service
#   ./up.sh --build    # build ulang image lalu jalankan
#   ./up.sh down       # matikan semua container (data tetap di volume)
#
# Mode AI (GPU Vulkan atau CPU-only) dipilih otomatis oleh layanan inference;
# perintah `docker compose up -d` biasa juga sudah bekerja tanpa skrip ini.
set -euo pipefail
cd "$(dirname "$0")"

if [ "${1:-}" = "down" ]; then
  shift
  exec docker compose down "$@"
fi

# Unduh model GGUF dari Hugging Face bila belum ada (idempoten; progres
# terlihat). Compose juga menjalankan model-init otomatis lewat depends_on.
echo "Memeriksa model AI (unduhan pertama ±3,2 GB dari Hugging Face)..."
docker compose run --rm model-init

BUILD_ARGS=()
if [ "${1:-}" = "--build" ]; then
  shift
  BUILD_ARGS+=(--build)
fi

echo "Menjalankan web + backend + AI (GPU/CPU dipilih otomatis)..."
exec docker compose up -d "${BUILD_ARGS[@]}" "$@"

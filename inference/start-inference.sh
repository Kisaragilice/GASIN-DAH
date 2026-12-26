#!/bin/sh
# Entrypoint layanan AI (llama.cpp).
#
# Memilih mode otomatis tanpa konfigurasi:
# - GPU AMD terdeteksi (node /dev/dri/renderD* bisa diakses) -> Vulkan,
#   semua lapisan di-offload ke GPU.
# - Tidak ada GPU / GPU dicabut dari bus -> CPU-only (--n-gpu-layers 0).
#
# Image server-vulkan menyertakan backend CPU juga, jadi satu service yang
# sama melayani kedua kondisi. `docker compose up -d` cukup untuk keduanya.
set -eu

MODEL="${LLAMA_MODEL_PATH:-/models/qwen35-4b-base-b12342-Q5_K_M.gguf}"
LORA="${LLAMA_LORA_PATH:-/models/qwen35-4b-pupr-lora.gguf}"
ALIAS="${LLAMA_ALIAS:-qwen3.5-4b-pupr-lora}"
THREADS="${LLAMA_CPU_THREADS:-24}"
CTX="${LLAMA_CTX_SIZE:-8192}"
SLEEP="${LLAMA_SLEEP_IDLE_SECONDS:-300}"

GPU_LAYERS=0
MODE="CPU-only"
RUNTIME_MODE="cpu"
DEVICE=""
for node in /dev/dri/renderD*; do
  if [ -r "$node" ] && [ -w "$node" ]; then
    GPU_LAYERS=99
    MODE="GPU (Vulkan) via $node"
    RUNTIME_MODE="gpu"
    DEVICE="$node"
    break
  fi
done

echo "[inference] mode: $MODE"
echo "[inference] model: $MODEL"

# Tulis status mode runtime (CPU/GPU) ke volume bersama agar dashboard admin
# backend dapat menampilkan mode yang benar-benar dipakai inference.
STATUS_FILE="${INFERENCE_STATUS_FILE:-/status/runtime.json}"
if mkdir -p "$(dirname "$STATUS_FILE")" 2>/dev/null; then
  NOW="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  TMP="$STATUS_FILE.tmp.$$"
  printf '{"mode":"%s","device":"%s","gpu_layers":%s,"threads":%s,"model":"%s","updated_at":"%s"}\n' \
    "$RUNTIME_MODE" "$DEVICE" "$GPU_LAYERS" "$THREADS" "$ALIAS" "$NOW" > "$TMP" \
    && mv "$TMP" "$STATUS_FILE" \
    || rm -f "$TMP"
fi
exec /app/llama-server \
  --model "$MODEL" \
  --lora "$LORA" \
  --alias "$ALIAS" \
  --n-gpu-layers "$GPU_LAYERS" \
  --threads "$THREADS" \
  --ctx-size "$CTX" \
  --batch-size 2048 \
  --ubatch-size 512 \
  --reasoning-budget 0 \
  --parallel 1 \
  --host 0.0.0.0 \
  --port 5000 \
  --sleep-idle-seconds "$SLEEP"

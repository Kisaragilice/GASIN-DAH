# Fase 2 — Inference service untuk Qwen3.5-4B + adapter LoRA PUPR/AHSP.
# BASE harus image yang sama dengan training (rocm/pytorch, pinned digest
# dari Dockerfile training) supaya versi torch/ROCm identik.
# Pin versi sama dengan training: transformers 5.27.1 sudah punya arsitektur
# qwen3_5 (Qwen3_5ForConditionalGeneration).
FROM rocm/pytorch@sha256:fe66c7b7b2d746d028471685eab44b399c8a31b89a66bf5ca6c6473cd5432fb1
ENV PYTHONUNBUFFERED=1 \
    TOKENIZERS_PARALLELISM=false

RUN python3 -m pip install --no-cache-dir \
        "transformers==5.27.1" \
        "peft==0.22.0" \
        "accelerate==1.16.0" \
        "bitsandbytes==0.51.0" \
        "safetensors" \
        "sentencepiece" \
        "fastapi" \
        "uvicorn" \
        "pyyaml"

WORKDIR /app
COPY server.py ./

# GPU AMD diakses lewat /dev/kfd + /dev/dri; group device di-set lewat
# docker compose (group_add), bukan di image.
EXPOSE 5000

CMD ["python3", "server.py"]

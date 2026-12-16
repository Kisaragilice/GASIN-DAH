#!/usr/bin/env python3
"""Inference service lokal: Qwen3.5-4B Base + adapter LoRA PUPR/AHSP.

Kontrak API setara OpenAI-compatible:
  GET  /health               status service (siap / loading / error)
  GET  /v1/models            daftar model yang dimuat
  POST /v1/chat/completions  generasi chat (non-streaming)

Semua konfigurasi lewat environment variable; tidak ada path model yang
di-hardcode. Endpoint TIDAK pernah berpura-pura sukses saat model belum
siap: /v1/* mengembalikan 503 dengan pesan status yang jelas.

Model, tokenizer, dan adapter di-referensi lewat volume mount read-only,
mengikuti pola direktori training di ~/qwen-training (sumber tidak diubah).
"""

from __future__ import annotations

import os
import signal
import threading
import time
from contextlib import asynccontextmanager

import torch
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

MODEL_PATH = os.environ.get("MODEL_PATH", "/work/models/Qwen3.5-4B-Base")
ADAPTER_PATH = os.environ.get("ADAPTER_PATH", "/work/output/qwen35-4b-qlora-pupr-school/adapter")
DEVICE = os.environ.get("DEVICE", "cuda")
MAX_NEW_TOKENS = int(os.environ.get("MAX_NEW_TOKENS", "768"))
MAX_PROMPT_TOKENS = int(os.environ.get("MAX_PROMPT_TOKENS", "6144"))
TEMPERATURE = float(os.environ.get("TEMPERATURE", "0.2"))
REPETITION_PENALTY = float(os.environ.get("REPETITION_PENALTY", "1.1"))
API_TOKEN = os.environ.get("API_TOKEN", "")
HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "5000"))

MODEL_ID = os.environ.get("MODEL_ID", "qwen3.5-4b-pupr-lora")

# Lock generasi: satu request sekaligus. ROCm di VRAM 8 GB dengan
# fallback referensi (causal-conv1d / flash-linear-attention tidak ada di
# gfx1032) berarti request paralelit akan tworsting VRAM dan saling memperlambat.
GENERATE_LOCK = threading.Lock()
QUEUE_LOCK = threading.Lock()

_state = {
    "queue_active": 0,
    "queue_waiting": 0,
    "status": "loading",       # loading | ready | error
    "detail": None,
    "loaded_at": None,
    "load_seconds": None,
    "requests": 0,
    "errors": 0,
    "last_error": None,
}

model = None
tokenizer = None


def log(msg: str) -> None:
    print(f"[inference] {msg}", flush=True)


def read_meminfo_gb() -> dict | None:
    """Baca RAM host dari /proc/meminfo; None bila tidak tersedia (bukan Linux)."""
    try:
        values = {}
        with open("/proc/meminfo", encoding="utf-8") as handle:
            for line in handle:
                key, _, rest = line.partition(":")
                parts = rest.split()
                if parts:
                    values[key] = int(parts[0])  # kB
        total = values.get("MemTotal")
        available = values.get("MemAvailable", values.get("MemFree"))
        if total is None:
            return None
        return {
            "ram_total_gb": round(total / 1024 / 1024, 2),
            "ram_available_gb": round(available / 1024 / 1024, 2) if available is not None else None,
            "cpu_count": os.cpu_count(),
            "source": "proc_meminfo",
        }
    except Exception:  # noqa: BLE001
        return None


def gpu_metrics() -> dict | None:
    """Metrik GPU nyata dari PyTorch ROCm/CUDA. None bila GPU tidak tersedia."""
    try:
        if not torch.cuda.is_available():
            return None
        props = torch.cuda.get_device_properties(0)
        return {
            "name": torch.cuda.get_device_name(0),
            "vram_allocated_gb": round(torch.cuda.memory_allocated(0) / 1e9, 2),
            "vram_reserved_gb": round(torch.cuda.memory_reserved(0) / 1e9, 2),
            "vram_total_gb": round(props.total_memory / 1e9, 2),
            "torch": torch.__version__,
            "source": "torch.cuda",
        }
    except Exception:  # noqa: BLE001
        return None


def load_model() -> None:
    global model, tokenizer
    from peft import PeftModel
    from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig

    t0 = time.time()
    tokenizer = AutoTokenizer.from_pretrained(MODEL_PATH)
    if tokenizer.pad_token is None:
        tokenizer.pad_token = tokenizer.eos_token

    bnb = BitsAndBytesConfig(
        load_in_4bit=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16,
        bnb_4bit_use_double_quant=True,
    )
    # use_kernels=False wajib: kernel mamba-ssm prebuilt tidak mendukung
    # gfx1032 (RX 6600 XT) dan akan crash saat load.
    base = AutoModelForCausalLM.from_pretrained(
        MODEL_PATH,
        quantization_config=bnb,
        dtype=torch.bfloat16,
        device_map={"": 0},
        use_kernels=False,
    )
    if ADAPTER_PATH and os.path.isdir(ADAPTER_PATH):
        # attach ili dari_pretrained: qwen3_5 + peft tertentu tidak stabil
        # dengan PeftModel.from_pretrained; try attach dulu.
        try:
            model = PeftModel.from_pretrained(base, ADAPTER_PATH)
        except Exception:  # noqa: BLE001
            log("PeftModel.from_pretrained gagal; mencoba load_state_dict")
            base.load_adapter(ADAPTER_PATH)
            model = base
        log(f"adapter LoRA dimuat: {ADAPTER_PATH}")
    else:
        model = base
        log("adapter tidak dikonfigurasi; memakai base model saja")
    model.eval()
    _state["status"] = "ready"
    _state["loaded_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    _state["load_seconds"] = round(time.time() - t0, 1)
    mem = torch.cuda.memory_allocated() / 1e9 if torch.cuda.is_available() else 0
    log(f"siap dalam {_state['load_seconds']}s; VRAM {mem:.2f} GB")


def background_load() -> None:
    try:
        load_model()
    except Exception as exc:  # noqa: BLE001 - service harus tetap hidup untuk health check
        _state["status"] = "error"
        _state["last_error"] = f"{type(exc).__name__}: {exc}"
        log(f"GAGAL memuat model: {_state['last_error']}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    thread = threading.Thread(target=background_load, daemon=True)
    thread.start()
    yield


app = FastAPI(title="GASIN-DAH Inference", version="1.0.0", lifespan=lifespan, docs_url=None, redoc_url=None)


def check_auth(request: Request) -> None:
    if not API_TOKEN:
        return
    header = request.headers.get("authorization", "")
    if header != f"Bearer {API_TOKEN}":
        raise HTTPException(status_code=401, detail="Token tidak valid")


def require_ready():
    if _state["status"] == "loading":
        raise HTTPException(status_code=503, detail="Model masih dimuat; coba lagi sebentar")
    if _state["status"] == "error":
        raise HTTPException(status_code=503, detail=f"Model gagal dimuat: {_state['last_error']}")


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    model: str = MODEL_ID
    messages: list[ChatMessage]
    max_tokens: int | None = Field(default=None, ge=1, le=4096)
    temperature: float | None = Field(default=None, ge=0, le=2)
    stream: bool = False


@app.get("/health")
def health():
    body = {
        "status": _state["status"],
        "model": MODEL_ID,
        "model_path": MODEL_PATH,
        "adapter_path": ADAPTER_PATH if ADAPTER_PATH and os.path.isdir(ADAPTER_PATH) else None,
        "loaded_at": _state["loaded_at"],
        "load_seconds": _state["load_seconds"],
        "requests": _state["requests"],
        "errors": _state["errors"],
        "last_error": _state["last_error"],
        "max_new_tokens": MAX_NEW_TOKENS,
        "max_prompt_tokens": MAX_PROMPT_TOKENS,
        "cuda": torch.cuda.is_available(),
        "device": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
        # Metrik nyata; null bila sumbernya tidak tersedia (tidak pernah dikarang).
        "gpu": gpu_metrics(),
        "system": read_meminfo_gb(),
        "queue": {
            "active": _state["queue_active"],
            "waiting": _state["queue_waiting"],
            "concurrency": 1,
        },
    }
    # /health selalu 200 (pola Docker healthcheck); status internal di body.
    return JSONResponse(status_code=200, content=body)


@app.get("/v1/models")
def models():
    return {
        "object": "list",
        "data": [{
            "id": MODEL_ID,
            "object": "model",
            "created": int(time.time()),
            "owned_by": "gasin-dah",
            "ready": _state["status"] == "ready",
            "status": _state["status"],
        }],
    }


@app.post("/v1/chat/completions")
def chat(request: Request, body: ChatRequest):
    check_auth(request)
    require_ready()
    if body.stream:
        raise HTTPException(status_code=400, detail="Streaming belum didukung; pakai stream=false")

    messages = [{"role": m.role, "content": m.content} for m in body.messages]
    try:
        text = tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"Chat template gagal: {exc}") from exc

    inputs = tokenizer(text, return_tensors="pt").to(DEVICE)
    if inputs["input_ids"].shape[1] > MAX_PROMPT_TOKENS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Prompt {inputs['input_ids'].shape[1]} token melebihi batas "
                f"MAX_PROMPT_TOKENS={MAX_PROMPT_TOKENS}"
            ),
        )

    max_new = min(body.max_tokens or MAX_NEW_TOKENS, MAX_NEW_TOKENS)
    t0 = time.time()
    with QUEUE_LOCK:
        _state["queue_waiting"] += 1
    try:
        GENERATE_LOCK.acquire()
    finally:
        with QUEUE_LOCK:
            _state["queue_waiting"] = max(0, _state["queue_waiting"] - 1)
            _state["queue_active"] += 1
    try:
        with torch.inference_mode():
            generated = model.generate(
                **inputs,
                max_new_tokens=max_new,
                do_sample=body.temperature is not None and body.temperature > 0,
                temperature=body.temperature if body.temperature and body.temperature > 0 else None,
                repetition_penalty=REPETITION_PENALTY,
                pad_token_id=tokenizer.pad_token_id,
                eos_token_id=tokenizer.eos_token_id,
            )
    finally:
        with QUEUE_LOCK:
            _state["queue_active"] = max(0, _state["queue_active"] - 1)
        GENERATE_LOCK.release()
    completion = tokenizer.decode(generated[0, inputs["input_ids"].shape[1]:], skip_special_tokens=True)
    prompt_tokens = int(inputs["input_ids"].shape[1])
    completion_tokens = int(generated.shape[1] - inputs["input_ids"].shape[1])
    _state["requests"] += 1
    return {
        "id": f"chatcmpl-{int(t0 * 1000)}",
        "object": "chat.completion",
        "created": int(t0),
        "model": MODEL_ID,
        "choices": [{
            "index": 0,
            "message": {"role": "assistant", "content": completion.strip()},
            "finish_reason": "length" if completion_tokens >= max_new else "stop",
        }],
        "usage": {
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
        },
        "timings": {"seconds": round(time.time() - t0, 2)},
    }


@app.exception_handler(Exception)
def unhandled(request: Request, exc: Exception):  # noqa: ARG001
    _state["errors"] += 1
    _state["last_error"] = f"{type(exc).__name__}: {exc}"
    log(_state["last_error"])
    return JSONResponse(status_code=500, content={"error": {"message": _state["last_error"]}})


if __name__ == "__main__":
    uvicorn.run(app, host=HOST, port=PORT, log_level="info")

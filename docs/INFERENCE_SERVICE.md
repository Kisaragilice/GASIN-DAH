# Local AI Inference Service (Fase 2)

> **Pembaruan terbaru (22 Des 2026):** jalur default root
> `docker-compose.yml` kini **satu perintah** `docker compose up -d`: service
> `inference` (llama.cpp `server-vulkan` yang juga punya backend CPU) memilih
> GPU Vulkan atau CPU-only secara otomatis dari `/dev/dri`, dan model GGUF +
> LoRA diunduh dari
> [Hugging Face `kisaragilice/qwen35-4b-pupr`](https://huggingface.co/kisaragilice/qwen35-4b-pupr)
> oleh service `model-init` (~3,2 GB, sekali saja). Isi dokumen di bawah
> menjelaskan jalur ROCm/PyTorch dan eksperimen sebelumnya; semuanya tetap
> tersimpan sebagai referensi, tetapi bukan lagi jalur default.

Service inference lokal untuk Qwen3.5-4B Base + adapter LoRA hasil training
PUPR (`~/qwen-training/output/qwen35-4b-qlora-pupr-school/adapter`), dengan
integrasi Construction Knowledge Engine Fase 1.

```text
User / GASIN-DAH
  │ POST /api/knowledge/ask
  ▼
Backend API (Express, backend/src/routes/knowledge.js)
  │ 1. retrieve: getKnowledgeEngine().search() + kategori per intent
  │ 2. cek answerable + data_currency
  │ 3. susun prompt (system + konteks + metadata sumber)
  ▼
Inference Service (inference/server.py, FastAPI, port 5000 loopback)
  │ Qwen3.5-4B Base 4-bit NF4 + LoRA, ROCm/HIP di RX 6600 XT
  ▼
Jawaban + referensi sumber (citation, sheet/baris, work_code, data_currency)
```

## Runtime yang dipilih dan alasannya

| Opsi | Status di mesin ini |
| --- | --- |
| **ROCm PyTorch + Transformers + PEFT** (dipakai) | Base image `rocm/pytorch` sudah terbukti dipakai untuk training 15 jam; `torch 2.15.0+rocm10.2.0` mendeteksi RX 6600 XT (gfx1032); arsitektur `qwen3_5` didukung `transformers 5.27.1`; adapter LoRA termuat tanpa konversi |
| llama.cpp / GGUF | Butuh konversi model + GGUF LoRA; arsitektur hybrid linear-attention (mamba-like) `qwen3_5` sangat baru untuk jalur konversi; tambahan titik gagal tanpa keuntungan terukur |
| vLLM ROCm | Image besar, mendukung ROCm resmi terbatas; gfx1032 tidak dijamin |
| Ollama | Bundel GGUF-nya sendiri; tidak ada keuntungan di atas ROCm langsung untuk adapter PEFT |

Keputusan: pakai stack yang **sama dengan training** (image di-pin ke digest
yang sama), sehingga tidak ada konversi model sama sekali. Direktori training
di-mount **read-only**; model, adapter, dan dataset tidak diubah.

## Cara model dimuat

- Base: `AutoModelForCausalLM.from_pretrained(MODEL_PATH, quantization_config=4bit NF4,
  dtype=bfloat16, device_map={"":0}, use_kernels=False)`.
- Adapter: `PeftModel.from_pretrained(base, ADAPTER_PATH)`; fallback
  `base.load_adapter()` bila dari_pretrained bermasalah.
- `use_kernels=False` **wajib**: kernel mamba-ssm prebuilt tidak mendukung
  gfx1032 dan crash saat load (terverifikasi di audit).
- Tokenizer memakai `apply_chat_template(..., enable_thinking=False)`.
- Load total ±40 detik; VRAM peak ±3,3 GB dari 8 GB tersedia.

## Menjalankan

```bash
# sekali: build image (base image training, ~6 GB layer pip)
docker network create gasin-inference   # bila belum ada
cd inference
docker compose up -d --build

# cek
curl http://127.0.0.1:5000/health
curl http://127.0.0.1:5000/v1/models
```

Arahkan backend ke service (backend/.env):

```env
AI_BASE_URL=http://127.0.0.1:5000/v1
AI_MODEL=qwen3.5-4b-pupr-lora
```

Compose backend (`docker-compose.yml`) sudah terhubung ke network
`gasin-inference` yang sama, sehingga di dalam Docker backend dapat memakai
`AI_BASE_URL=http://inference:5000/v1`.

Port hanya terikat `127.0.0.1:5000` — tidak terekspos ke publik. Bila akses
LAN dibutuhkan, isi `INFERENCE_API_TOKEN` agar `/v1/*` menuntut
`Authorization: Bearer <token>`.

## Kontrak API

### `GET /health`

Selalu 200; status internal di body (`loading | ready | idle | error`). Tidak
pernah mengklaim `ready` sebelum model benar-benar termuat.

```json
{ "status": "ready", "model": "qwen3.5-4b-pupr-lora",
  "adapter_path": "/work/output/qwen35-4b-qlora-pupr-school/adapter",
  "load_seconds": 39.9, "cuda": true, "device": "AMD Radeon RX 6600 XT",
  "idle": { "unload_after_seconds": 300, "last_request_at": "2026-12-16T22:01:00Z",
            "idle_since": null, "unloads": 0, "last_unload_reason": null,
            "model_resident": true } }
```

### Idle unload (VRAM)

Model dilepas dari VRAM + RAM setelah `IDLE_UNLOAD_SECONDS` (default **300 s**)
tanpa permintaan. Alasannya praktis: RX 6600 XT hanya 8 GB, dan model 4-bit +
adapter menahan sebagian besar VRAM saat menganggur.

- Monitor idle berjalan di thread sendiri dan **melewati** lantai saat ada
  generasi berjalan atau menunggu di antrean.
- Pelepasan memakai lock generasi yang sama, jadi tidak pernah memotong request
  aktif; bila lock tidak didapat dalam 0,1 s, unload ditunda ke putaran
  berikutnya.
- Setelah dilepas, `status` menjadi `idle`, model = `None`, dan
  `torch.cuda.empty_cache()` + `ipc_collect()` dipanggil.
- Permintaan `/v1/chat/completions` berikutnya memuat ulang model otomatis
  (menunggu maksimal `RELOAD_WAIT_SECONDS`, default 180 s) lalu melanjutkan
  normal. Bila muat ulang gagal, jawabannya `503`, bukan jawaban palsu.
- Healthcheck compose menganggap `ready` **dan** `idle` sehat; backend
  (`LLMClient.inferenceHealth`) melaporkan `idle` sebagai `available: true`.
- Pelepasan manual: `POST /admin/unload` di service, atau lewat backend
  `POST /api/admin/inference/unload` (admin). Bila masih ada permintaan
  berjalan/menunggu, jawabannya `409` dengan `released: false`.
- Set `IDLE_UNLOAD_SECONDS=0` untuk mematikan perilaku ini (model tetap di VRAM).
  Konsekuensi yang perlu diketahui: request pertama setelah idle membayar waktu
  muat ulang (±30–40 s), jadi jangan set terlalu pendek untuk demo.

### `GET /v1/models`

Daftar model OpenAI-compatible dengan field `ready`/`status`.

### `POST /v1/chat/completions`

Setara OpenAI. Batas: `MAX_NEW_TOKENS=768` (override per request ≤ 4096
tetap dipotong), `MAX_PROMPT_TOKENS=6144` (400 → 400 error eksplisit, bukan
truncate diam-diam). Tidak mendukung streaming (`stream=true` → 400).
Respons menyertakan `usage` dan `timings.seconds`.

Saat model belum siap: `503` dengan pesan status yang jelas ("Model masih
dimuat" / "Model gagal dimuat: ..."). Service tidak pernah mengembalikan
jawaban pura-pura.

## Konfigurasi (environment)

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `MODEL_PATH` | `/work/models/Qwen3.5-4B-Base` | direktori base model |
| `ADAPTER_PATH` | `/work/output/qwen35-4b-qlora-pupr-school/adapter` | direktori adapter LoRA |
| `MODEL_ID` | `qwen3.5-4b-pupr-lora` | id model di API |
| `MAX_NEW_TOKENS` | `768` | batas token generasi |
| `MAX_PROMPT_TOKENS` | `6144` | batas panjang prompt |
| `TEMPERATURE` | `0.2` | sampling default |
| `API_TOKEN` | kosong | bila diisi, `/v1/*` wajib Bearer |
| `IDLE_UNLOAD_SECONDS` | `300` | lepas model dari VRAM setelah idle; `0` = mati |
| `RELOAD_WAIT_SECONDS` | `180` | lama menunggu muat ulang sebelum 503 |
| `HOST`/`PORT` | `0.0.0.0`/`5000` | bind (port publik diatur compose) |
| `QWEN_TRAINING_DIR` | `/home/server/qwen-training` | mount models+output (read-only) |

## Integrasi dengan Knowledge Engine

Modul `backend/src/ai/rag.js` — tidak ada RAG kedua; memakai `getKnowledgeEngine()`,
`formatContext()`, `answerable`, dan `data_currency` dari Fase 1.

Alur `POST /api/knowledge/ask` (butuh JWT):

1. `detectIntent()` + `resolveCategories()`:
   - pertanyaan menyebut proyek/RAB/WBS → kategori `project_*`;
   - intent `ahsp` → `ahsp_coefficient` + `project_ahsp`;
   - intent `cost` → `price` + `project_price` + AHSP + RAB;
   - intent `technical` → regulasi + tabel + OCR.
2. `engine.search()` → hasil + `answerable` + `data_currency`.
3. System prompt disusun: identitas Rumah Tumbuh AI, aturan anti-karang,
   kewajiban sitasi `[n]`, pemisahan fakta/asumsi/tidak tersedia.
   - `answerable=false` → model **dilarang** menyusun angka; backend
     mempertahankan `answerable:false` di respons apa pun kata-kata model.
   - `price_status=unknown` → model dilarang menyebut harga sebagai terkini.
4. Prompt dikirim ke inference service; jawaban + `sources` (citation,
   kategori, work_code, score, data_currency) dikembalikan.

### `POST /api/knowledge/ask`

Request:

```json
{ "query": "volume Pemancangan Tiang Pancang di proyek sekolah",
  "intent": "project", "limit": 8, "max_tokens": 500 }
```

Respons:

```json
{ "success": true, "data": {
  "answer": "...", "answerable": true, "confidence": "high",
  "usage": { "...": "..." },
  "retrieval": { "intent": "project", "categories": ["project_volume", "..."], "hits": 8 },
  "sources": [ { "id": "...", "citation": "RAB Gedung Sekolah — ..., tabel 264",
                 "category": "project_ahsp", "work_code": "A.4.6.1.6",
                 "score": 0.61, "data_currency": { "...": "..." } } ],
  "model": "qwen3.5-4b-pupr-lora"
} }
```

Inference service mati → `503` dengan `error.code=LLM_UNAVAILABLE` dan
`details.retrieval` tetap terisi (retrieval hidup tanpa model).

## Aturan angka (WAJIB dibaca Fase 3+)

- Angka untuk **perhitungan** hanya boleh dari `knowledge_items`
  (`GET /api/knowledge/items`), bukan dari parsing teks jawaban model.
- Model hanya menghasilkan **narasi**; angka dan perhitungan tetap milik
  engine deterministik.
- Jawaban model menyertakan angka dari konteks; itu boleh untuk penjelasan,
  tapi tidak menjadi sumber input kalkulasi.

## Pengujian dan evaluasi

```bash
cd backend
npm test                                   # termasuk 13 test RAG (tests/rag.test.js)
node scripts/ai-eval.mjs --limit 14        # butuh inference service hidup
```

`ai-eval.mjs` membandingkan **tanpa konteks vs dengan konteks RAG** pada QA
validasi proyek (dataset asli hanya dibaca), plus 3 pertanyaan di luar domain
sebagai uji penolakan. Metrik: `number_overlap` (proporsi angka jawaban yang
ada di konteks), `citation_rate`, `refusal_ok_rate`,
`out_of_domain_refusal_rate`.

Hasil 15 Des 2026 (n=14 QA proyek + 3 di luar domain, laporan
`backend/knowledge/ai-eval-report.json`):

| Metrik | RAG | Tanpa konteks |
| --- | --- | --- |
| number_overlap (rerata) | **0,964** | 0,304 |
| citation_rate | 1,000 | — |
| refusal_ok_rate | 1,000 | — |
| out_of_domain_refusal_rate | 3/3 menolak | — |

Contoh nyata: "harga Sealant" dijawab `Rp35.000 per tube, tabel Basic price,
baris 320` dengan RAG (cocok dengan sumber), sedangkan tanpa konteks model
mengarang angka lain (`Rp15000`). Pertanyaan di luar domain ("resep nasi
goreng") dijawab "Data tidak tersedia" karena `answerable=false`.

Smoke test end-to-end (backend → service nyata, 15 Des 2026): "Berapa harga
Keramik 60/60 Warna Polished pada proyek?" dijawab `Rp244.750 per m2, kode
B-130, sheet Basic price +10%, baris 155, tahun berlaku tidak tercatat` —
angka cocok dengan `knowledge_items` (varian `increase`), penanda tahun
dipatuhi, dan 4 sumber tersitasi. Total 16 s termasuk retrieval.

## Audit koneksi Qwen dari website (15 Des 2026)

Audit nyata lewat website menghasilkan dua kegagalan berbeda. Keduanya sudah
diperbaiki dan diuji ulang.

### Temuan 1 — `AI_BASE_URL` menunjuk host yang mati

Gejala di UI: setiap kartu specialist menulis "Narasi LLM gagal: Gagal
menghubungi AI server: fetch failed".

Penyebab: `backend/.env` berisi `AI_BASE_URL=http://192.168.100.67:1234/v1`
(alamat LM Studio di mesin lain). Dari dalam container alamat itu
`ECONNREFUSED`, sementara inference service yang sehat justru ada di network
`gasin-inference` dengan nama `inference:5000`.

Bukti:

```text
docker inspect rumah-tumbuh-backend  -> AI_BASE_URL=http://192.168.100.67:1234/v1
node -e fetch('http://inference:5000/health')               -> 200
node -e fetch('http://192.168.100.67:1234/v1/models')       -> ECONNREFUSED
```

Perbaikan: `AI_BASE_URL=http://inference:5000/v1` dan
`AI_MODEL=qwen3.5-4b-pupr-lora` di `backend/.env` (sesuai
`backend/.env.example`). Setelah restart, `/api/health` melaporkan
`reachable: true`, `model_available: true`.

Catatan: inference service mengabaikan nama model pada request (menerima
`qwen3.5-4b` maupun `qwen3.5-4b-pupr-lora`), tetapi memakai nama yang benar
tetap penting agar `/api/health.model_available` bermakna.

### Temuan 2 — prompt narasi melebihi batas token

Gejala: setelah koneksi benar, `house_planning` berhasil tetapi
`cost_estimation` gagal dengan:

```text
AI server menolak permintaan (400):
{"detail":"Prompt 36707 token melebihi batas MAX_PROMPT_TOKENS=6144"}
```

Penyebab: `narrate()` mengirim `JSON.stringify(facts)` dengan
`result` utuh. Untuk RAB 72 baris, `result` berisi setiap baris beserta
`trace` per baris → 101.144 karakter ≈ 36.707 token. Batas service 6.144.

Perbaikan (`backend/src/ai/specialists/runtime.js`):

- `compactResult()` membuang `trace`/`source_variance` per baris dan memotong
  array menjadi `NARRATION_LIMITS.maxArrayItems` (6) sambil mencatat
  `<key>_total_items`.
- `buildNarrationFacts()` membatasi asumsi (8), informasi kurang (10),
  peringatan (8), lalu memotong payload per karakter (`maxChars: 12000`) dengan
  fallback bertingkat: buang `result`, lalu potong `summary_seed`.
- Angka ringkasan (`total`, `counts`, dll.) tetap ikut; angka lengkap tetap ada
  di envelope untuk UI. Tools-first tidak berubah: LLM tetap hanya menerima
  fakta dan tidak pernah menghitung.

Hasil: payload turun ke ~3,9 KB (≈1.214 token). Setelah perbaikan kedua
specialist menghasilkan narasi (`llm.status = "ok"`,
`usage.prompt_tokens = 1499`).

### Temuan 3 — narasi tidak tampil di UI

Backend mengembalikan `narration`, tetapi `components/orchestrator.ts` tidak
merendernya. Ditambahkan blok narasi berlabel "Penjelasan AI — bukan sumber
angka" dengan pembatas visual kuning, agar pengguna tidak salah mengira narasi
sebagai sumber nilai.

### Temuan 4 — 404 mengotori console

`project-detail.ts` selalu memanggil `/api/projects/:id/analysis`. Untuk proyek
yang belum pernah dianalisis endpoint membalas 404. Sekarang panggilan dilewati
bila `project.latest_analysis_id` kosong.

### Bukti uji

| Skenario | Hasil |
| --- | --- |
| `/health` & `/v1/models` inference | `ready`, model `qwen3.5-4b-pupr-lora`, GPU RX 6600 XT |
| `/api/health` backend | `reachable: true`, `model_available: true` |
| Orkestrasi `narrate:true` (curl) | `llm.status=ok` untuk planning & cost, `unverified_numbers=[]` |
| Orkestrasi lewat browser (`narrate` dicentang) | 2 blok narasi dirender, metrik RAB dari tools |
| Request ke service | `requests` naik, `errors: 0`, `last_error: null` |
| Angka halusinasi | model menulis "baris 321" → ditandai `unverified_numbers`, tidak dipakai |
| Inference dimatikan | 2 peringatan "Narasi AI gagal; hasil perhitungan tetap lengkap", RAB & metrik tetap tampil, tanpa error console |
| Regresi | backend 167/167, E2E 3/3 (1440 & 390 px) |

Catatan operasional: dengan GPU 8 GB service melayani satu generasi sekaligus.
Dua orkestrasi paralel dengan `narrate:true` masing-masing butuh ~63–85 detik
(antre). UI harus terus menampilkan status berjalan; jangan menurunkan
`AI_TIMEOUT_MS` di bawah ~120000 saat narasi aktif.

### Perbaikan: narasi timeout (15 Des 2026, lanjutan)

Gejala di UI: `Narasi LLM gagal: Gagal menghubungi AI server: The operation was
aborted due to timeout`, lalu circuit breaker mematikan LLM untuk agen-agen
berikutnya (`llm_disabled_after_error: true`).

Penyebab terukur (bukan tebakan — diukur langsung ke service):

| Pengukuran | Hasil |
| --- | --- |
| Throughput | ±10 token/detik (12,8 tok/s decode, diukur via `app.js` timing) |
| Prefill prompt 3.353 token | 10,0 s |
| Narasi sederhana (`max_tokens=220`) | 26,5 s, 127 token |
| Generasi panjang (`max_tokens=768`) | 77 s, 389 token, `finish_reason: stop` |
| Default lama | `AI_MAX_TOKENS=1200` tanpa batas narasi → ±120 s |

Tiga cacat yang bertumpuk:

1. **`narrate()` tidak mengirim `max_tokens`**, sehingga `AI_MAX_TOKENS=1200`
   berlaku. Model 4B menulis ±1.200 token (≈120 s) padahal prompt narasi
   meminta maksimal 6 kalimat.
2. **`AI_TIMEOUT_MS=60000`** memutus panggilan itu di detik ke-60 → muncul
   pesan "aborted due to timeout". `AbortSignal.timeout` melempar `TimeoutError`
   yang oleh `LLMClient` diterjemahkan sebagai "Gagal menghubungi AI server",
   menyesatkan ke arah masalah jaringan.
3. **Deadline diperiksa setelah panggilan**, bukan sebelum. Narasi yang sudah
   melewati `ANALYSIS_BUDGET_MS` tetap dijalankan, lalu peringatannya menimpa
   peringatan yang benar.

Perbaikan:

- `narrate()` mengirim `maxTokens: AI_NARRATION_MAX_TOKENS` (default 220) dan
  `timeoutMs: AI_NARRATION_TIMEOUT_MS` (default 180000); `chat()` meneruskan
  `timeoutMs` per panggilan ke `request()`.
- `LLMClient.request()` membedakan timeout dari kegagalan jaringan:
  `AI server tidak merespons dalam N detik (timeout)`.
- `runAgentWithNarration()` memeriksa deadline sebelum memanggil model.
- Default naik: `AI_TIMEOUT_MS` 60 s → 180 s, `ANALYSIS_BUDGET_MS` 90 s → 300 s
  (4 narasi berurutan).
- Klien frontend: `ORCHESTRATOR_TIMEOUT_MS=420000` untuk `POST /api/orchestrator`
  dan batas poll analisis 3 → 6 menit. Sebelumnya request UI putus di 60 s
  walau backend masih sehat.

Hasil sesudah perbaikan (orkestrasi nyata lewat `POST /api/orchestrator`,
`narrate:true`, proyek 32): total 100 s, `house_planning` 191 token,
`cost_estimation` 130 token, `quality_assurance` 136 token — ketiganya
`llm.status` terisi tanpa timeout. `quality_assurance` ditandai
`unverified_numbers` (model menyebut angka yang tidak ada di fakta), yang
memang perilaku yang diinginkan: narasi ditandai, angka tetap dari tool.

## Keterbatasan

1. Generasi lambat: ±20–40 s per jawaban di RX 6600 XT (gfx1032) karena
   `causal_conv1d`/`flash-linear-attention` falling back ke implementasi
   referensi PyTorch. Cukup untuk demo dan pertanyaan satuan; tidak untuk
   throughput tinggi.
2. Satu generasi berjalan serentak (lock); request paralelit akan saling
   memperlambat dan berisiko VRAM.
3. Konteks 6.144 token batas prompt; dataset besar dipecah per retrieval.
4. Model 4B tetap bisa keliru menafsirkan konteks; `number_overlap` 0,964
   bukan 1,000. Angka untuk kalkulasi tetap dari `knowledge_items`.
5. Healthcheck Docker `start_period` 180 s; load model ±40 s tapi cold start
   image baru bisa lebih lama.
6. Belum ada autentikasi default (`API_TOKEN` kosong); aman karena port hanya
   loopback. Isi token bila dibuka ke jaringan.

## Status mode runtime untuk dashboard admin

`inference/start-inference.sh` mendeteksi GPU (`/dev/dri/renderD*` yang bisa
dibaca+ditolak tulis) lalu memilih GPU (Vulkan, `--n-gpu-layers 99`) atau
CPU-only (`--n-gpu-layers 0`). Skrip menulis `runtime.json` (`mode`: `gpu`/`cpu`,
`device`, `gpu_layers`, `threads`, `updated_at`) ke volume
`rumah-tumbuh-inference-status` yang di-mount read-only ke backend di
`/app/inference-status/runtime.json` (`INFERENCE_STATUS_PATH`). Backend
membacanya di `readInferenceRuntime()` dan menampilkannya di
`GET /api/admin/overview` (`ai.runtime`) serta halaman admin sebagai
"Mode komputasi AI" (mis. `GPU (Vulkan) — /dev/dri/renderD128` atau
`CPU-only — 24 thread`). Bila file belum ada, mode dilaporkan `unknown`
(tidak dikarang).

## Mode default: llama.cpp CPU-only (stabil, tanpa GPU)

Sejak 20 Des 2026, jalur inference default adalah **CPU-only**:
`inference/docker-compose.cpu.yml`. Container ini tidak me-mount `/dev/dri`
maupun `/dev/kfd`, sehingga proses AI tidak bisa menyentuh GPU sama sekali.

```bash
docker compose -f inference/docker-compose.cpu.yml up -d
curl http://127.0.0.1:5001/health
docker logs --tail 20 gasin-dah-inference-cpu
```

Keputusan ini diambil setelah RX 580 (Polaris/gfx803) dua kali jatuh dari bus
PCIe saat menjalankan llama.cpp Vulkan: AER fatal di root port, `device lost
from bus`, lalu `pci_channel_io_perm_failure`. Pada kondisi itu fan berputar
maksimum, `vulkaninfo`/btop macet di state `D`, dan link PCIe tidak dapat
dipulihkan dari userspace — satu-satunya jalan adalah reboot host.

Performa terukur di Xeon E5-2680 v4 (24 thread, Q5_K_M + LoRA):

| Metrik | Hasil |
| --- | --- |
| Generation | ±4,8 token/detik |
| Prompt | ±30 token/detik (prompt pendek; batch lebih cepat) |
| Jawaban RAG 91 token + 2.044 token konteks | ±46 detik |
| RAM container (rss/cache) | ±0,7–3,3 GB |
| VRAM terpakai | **0 MB — GPU tidak disentuh** |

Waktu generation masih di bawah `AI_NARRATION_TIMEOUT_MS=180000` dan
`ANALYSIS_BUDGET_MS=300000`; narasi ±220 token selesai sekitar 45–60 detik.
Jangan menurunkan timeout di bawah 120 detik. Kelebihan mode ini: tidak ada
risiko GPU jatuh dari bus, tidak berebut GPU dengan container proyek lain, dan
tidak membutuhkan driver ROCm/Vulkan. Kekurangan: lebih lambat dari Vulkan
(±57 t/s) tetapi cukup untuk narasi dan RAG.

## Opsional/eksperimental: llama.cpp Vulkan (Q5_K_M + adapter LoRA GGUF)

Jalur ini **tidak dipakai default** dan hanya untuk eksperimen. Service
berbasis llama.cpp, berdiri sendiri, dan tidak menggantikan service PyTorch di
atas. Compose: `inference/docker-compose.vulkan.yml`.

Server ini memiliki dua GPU: RX 580 (gfx803/Polaris) dan RX 6600 XT
(gfx1032/Navi23). **Nomor Vulkan device berubah-ubah** tergantung GPU mana
yang terdeteksi saat boot — setelah RX 580 dicabut dari bus, RX 6600 XT
menjadi `Vulkan0`. Karena itu compose Vulkan **tidak lagi hardcode
`--device`**: secara default tidak ada `--device` yang dikirim sehingga
llama.cpp memakai semua GPU Vulkan yang terdeteksi (auto-detect). Kalau
RX 6600 XT dicabut atau terpasang kembali, tidak ada yang perlu diubah —
cukup `docker compose up -d` / `down`.

RX 580 tidak dipakai untuk komputasi AI karena pernah memicu `device lost
from bus` dan membutuhkan reboot host. Bila ia terpasang kembali dan ikut
terdeteksi, set `LLAMA_VULKAN_DEVICE` eksplisit (mis. `Vulkan1`) di `.env`
untuk memaksa RX 6600 XT.

```bash
# Hentikan inference CPU/PyTorch dulu: satu alias network & satu port.
docker compose -f inference/docker-compose.cpu.yml down
docker compose -f inference/docker-compose.vulkan.yml up -d
curl http://127.0.0.1:5001/health
# Daftar device yang terlihat container:
docker exec gasin-dah-inference-vulkan /app/llama-server --list-devices
```

Multi-GPU (`Vulkan0,Vulkan1`) secara teknis bisa dicoba lewat
`LLAMA_VULKAN_DEVICE`, tetapi **tidak disarankan**: arsitektur berbeda, model
4B (Q5_K_M ±3 GB) sudah muat penuh di RX 6600 XT 8 GB, dan RX 580 tidak stabil
untuk komputasi Vulkan.

### Mengapa base dibuat dengan konverter lama

Konverter base llama.cpp menyatukan tensor Qwen3.5 sejak commit `3ba1ce0e2`
("qwen3.5: merge tensors on convert also", #32102) menjadi `attn_qkv_gate` dan
`ssm_beta_alpha`. `convert_lora_to_gguf.py` tidak punya pemetaan `qwen3_5`,
sehingga adapter selalu menghasilkan nama terpisah (`attn_qkv`+`attn_gate`,
`ssm_beta`+`ssm_alpha`). Hasilnya: 496 tensor LoRA gagal diaplikasikan.

Runtime master **menerima kedua varian** (`src/models/qwen35.cpp` memakai
`TENSOR_NOT_REQUIRED`), jadi yang perlu diselaraskan hanya konverternya:

| Komponen | Versi |
| --- | --- |
| Konverter base | tag `b12342` (`0fb8f1577`) — belum menyatukan tensor |
| Konverter LoRA | master (tetap) |
| Runtime | master Vulkan (`server-vulkan`) |

Base `b12342` menghasilkan 441 tensor (vs 393 di master) dan **nol** nama LoRA
tanpa pasangan. Q5_K_M mempertahankan nama terpisah, jadi hasil quantize tetap
kompatibel.

### Ukuran dan performa terukur

RX 6600 XT 8 GB, konteks 8192, semua layer di GPU:

| Metrik | PyTorch (Fase 2) | llama.cpp Vulkan |
| --- | --- | --- |
| Ukuran model | ±4,2 GB (4-bit NF4) | 3,0 GB (Q5_K_M) |
| VRAM terpakai | 3,92 GB | 3,53 GB |
| Generation | ±2–4 t/s (warm 8 s/jawaban) | **57,5 t/s** |
| Prompt | ±30 t/s | **41,1 t/s** |
| Latency (RAG, 4 pertanyaan) | 9,6–18,0 s | **2,6–6,8 s** |
| CPU (`-ngl 0`) pembanding | — | 2,0 t/s (pengukuran lama) · 4,8 t/s pada Xeon 24 thread (20 Des 2026) |

Keduanya tidak boleh berjalan bersamaan: total VRAM 7,45 GB dari 8,57 GB.

### Thinking harus dimatikan

Backend hanya membaca `choices[0].message.content` (`backend/src/ai/rag.js`).
Bila thinking aktif, model menulis penalaran ke `reasoning_content` dan
`content` menjadi **string kosong**. Service PyTorch memaksa
`enable_thinking=False`; llama.cpp perlu `--reasoning-budget 0` (atau
`--chat-template-kwargs '{"enable_thinking":false}'`). Dengan budget 0, payload
OpenAI standar dari backend tetap menghasilkan `content` terisi.

### Kontrak yang harus tetap terpenuhi

- `POST /v1/chat/completions` — dipakai `LLMClient.chat()`.
- `GET /v1/models` harus memuat `AI_MODEL` sebagai `data[].id`. llama.cpp
  memakai path file sebagai id, jadi wajib `--alias qwen3.5-4b-pupr-lora`.
  Tanpa alias, `/api/health` melaporkan `model_available: false`.
- `GET /health` mengembalikan `{"status":"ok"}` untuk healthcheck.

### Hasil uji end-to-end (kode produksi asli)

`RagChatService.ask()` + `LLMClient` terhadap service Vulkan:

| Pertanyaan | Ground truth | Jawaban | Latency |
| --- | --- | --- | --- |
| Koefisien pekerja 3.6.4.1 | 0,1667 OH | 0,1667 OH ✓ | 6,8 s |
| Mortar perekat 3.6.4.1 | 2,571 kg | 2,571 kg ✓ | 3,9 s |
| Kode AHSP bata ringan 10 cm | 3.6.4.2 | 3.6.4.2 ✓ | 3,9 s |
| Harga semen Palu "bulan ini" | tidak tersedia | `answerable: false` ✓ | 2,6 s |

Sumber, `work_code`, `citation`, dan `answerable` terbawa sampai hasil akhir.
Paritas akurasi dengan PyTorch saat konteks tersedia; pada pertanyaan harga
PyTorch justru mengarang nomor, Vulkan menolak.

### Network backend (CPU maupun Vulkan)

Compose CPU dan Vulkan sama-sama bergabung ke network `rumah-tumbuh-ai` dengan
alias `inference`, sehingga backend root (`AI_BASE_URL=http://inference:5000/v1`)
langsung memakainya **tanpa mengubah env**. Hanya satu service yang boleh hidup
pada satu waktu karena ketiganya memakai alias dan port loopback 5001.

```bash
# default/stabil
docker compose -f inference/docker-compose.cpu.yml up -d

# eksperimental (jangan bersamaan dengan CPU/PyTorch)
docker compose -f inference/docker-compose.cpu.yml down
docker compose -f inference/docker-compose.vulkan.yml up -d
curl -s http://127.0.0.1:5001/v1/models
```

Healthcheck kontainer memakai `/health`; pastikan `docker ps` menunjukkan
`healthy` sebelum menguji fitur narasi/RAG dari website.

### Idle unload VRAM (Vulkan, setara PyTorch)

`inference/docker-compose.vulkan.yml` menjalankan llama-server dengan
`--sleep-idle-seconds` (default `300`, atur lewat `LLAMA_SLEEP_IDLE_SECONDS`).
Setelah 5 menit tanpa permintaan, model dilepas dari VRAM (terukur turun dari
±3,3 GB ke ±17 MB) dan permintaan chat berikutnya memuat ulang otomatis
(±10 s untuk 4B Q5_K_M di RX 580). `/health` tetap `200 {"status":"ok"}` saat
tidur; seandainya versi llama.cpp membalas `503 Loading model`, healthcheck
kontainer dan `LLMClient.inferenceHealth()` menganggapnya sehat (`status:
idle`, `available: true`), bukan mati.

### Rollback

Rollback ke jalur PyTorch RX 6600 XT =
`docker compose -f inference/docker-compose.vulkan.yml down` lalu
`docker compose --env-file .env.docker.example up -d --build inference`
(image PyTorch lama sudah dihapus saat pembersihan image proyek). Setelah
kontainer Vulkan berhenti, `AI_BASE_URL` tidak perlu diubah.

### Jika GPU RX 580 jatuh dari bus (PCI error)

Pada 19 dan 20 Des 2026, `amdgpu` mencatat `ring comp_1.x timeout`,
`PCI error: detected callback`, `device lost from bus`, lalu
`pci_channel_io_perm_failure`; root port melaporkan `AER: device recovery
failed`. Fan berputar maksimum, proses yang menyentuh GPU (`vulkaninfo`,
`llama-server`) tertahan di state `D`, `/health` tidak menjawab, dan backend
melaporkan `ai.reachable: false` (`fetch failed`). `docker restart` **tidak
memulihkan** karena link PCIe sudah mati.

**Pemulihan tanpa reboot TIDAK mungkin** untuk kegagalan link PCIe ini.
Menulis ke `/sys/.../remove` atau `/sys/.../reset` dapat menggantung di state
`D` dan membuat perintah pemulihan ikut macet. Satu-satunya pemulihan yang
aman adalah reboot host.

`inference/recover-gpu.sh` (opsional, root) sekarang sengaja **tidak menulis
ke sysfs PCI**. Skrip memeriksa apakah perangkat hilang / ada `AER: device
recovery failed`; bila ya, ia langsung berhenti dan menyuruh reboot alih-alih
menggantung. Bila perangkat masih ada, skrip hanya me-restart kontainer Vulkan
dengan batas waktu.

```bash
sudo ./inference/recover-gpu.sh            # cek; restart container atau sarankan reboot
sudo ./inference/recover-gpu.sh --watch    # watchdog opsional; berhenti bila perlu reboot

# opsional (hanya bila memakai jalur Vulkan):
sudo cp inference/gpu-recover.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now gpu-recover.service
```

Untuk penggunaan normal, jangan jalankan Vulkan lagi: gunakan
`inference/docker-compose.cpu.yml`. Selama GPU bermasalah, alur deterministik
(`construction/`, take-off, RAB) tetap berfungsi penuh tanpa GPU.

## Proxy inference & monitoring admin (service `inference` root compose)

Sejak iterasi 1 Jan 2027, service `inference` di root `docker-compose.yml`
menjalankan `inference/inference-proxy.py` (Python stdlib, tanpa dependensi)
sebagai pintu masuk port 5000; llama-server berjalan internal di loopback
`127.0.0.1:5001`. Proxy meneruskan semua request (termasuk `/v1/*`) dan
memperkaya `GET /health` untuk dashboard admin:

- `status`: `ready`, `idle` (model tidur — dibaca dari `/props`
  `is_sleeping`, karena `/health` llama.cpp selalu `ok` walau tidur), atau
  `loading`.
- `gpu`: VRAM terpakai/total, utilisasi GPU/VRAM, suhu, daya, kipas — dari
  `/sys/class/drm/card*/device/*` (sysfs amdgpu). `available: false` bila
  tidak ada GPU (mode CPU-only).
- `system`: CPU%, load, RAM/swap, uptime host, serta `process` (RSS, RSS
  puncak, CPU proses, jumlah thread, uptime PID llama-server) — dari `/proc`.
- `idle_policy`, `is_sleeping`, `model_loaded`, `requests`, `errors`.

Endpoint tambahan di port 5000:

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/admin/idle-policy` | `{ available, keep_loaded, auto_unload, idle_unload_seconds, updated_at, source }` |
| POST | `/admin/idle-policy` | `{ keep_loaded: boolean }`; disimpan di `/status/idle-policy.json` (volume `gasin-dah-inference-status`). Saat `true`, thread keep-alive mengirim `POST /completion` `n_predict:1` sebelum batas idle agar model tidak pernah tidur. Jika model sudah tidur saat sakelar dinyalakan, keep-alive tidak memaksa muat ulang; model ditahan setelah aktif kembali. |
| POST | `/admin/unload` | Selalu `409` dengan alasan: llama.cpp hanya melepas model lewat timer idle. |

### Fallback unload deterministik

Jika build llama.cpp upstream tidak benar-benar menandai `is_sleeping: true`
atau VRAM tidak turun meski countdown 300 detik habis, proxy menjalankan
fallback mandiri: setelah batas idle dan tidak ada slot aktif, proses
llama-server dihentikan oleh proxy. Ini benar-benar melepas VRAM dan membuat
`/health` membalas `idle`/`model_loaded:false`. Permintaan inference berikutnya
memulai ulang llama-server secara lazy, menunggu `/health` ready, lalu memproses
permintaan. Ini menghindari ketergantungan pada fitur sleep upstream yang
belum andal di beberapa build Vulkan. Uji pada 15 detik: VRAM turun dari
3.280 GB menjadi ±15 MB; permintaan berikutnya mengembalikan model ke ready.

### Countdown unload otomatis

Pada kebijakan `keep_loaded: false`, `/health` dan `idle_policy` membawa
`idle_since_s`, `idle_remaining_s`, `last_activity_at`, serta `sleeping`.
Countdown menghitung hanya permintaan inference nyata (completion/chat/embedding)
dan keep-alive; `GET /health`, `/props`, `/slots`, serta endpoint kebijakan
tidak menambah atau menunda waktu idle. Dashboard menampilkan countdown per
detik pada mode otomatis, tetapi tidak menampilkannya saat model ditahan.

Backend mengekspos kebijakan ini lewat `PUT /api/admin/inference/idle-policy`
(khusus admin) dan menampilkannya sebagai sakelar di `/admin`. Catatan:
file compose standalone lama (`inference/docker-compose.cpu.yml`,
`inference/docker-compose.vulkan.yml`) masih menjalankan llama-server langsung
tanpa proxy, sehingga metrik terperinci/kebijakan idle hanya tersedia pada
jalur root compose (`docker compose up -d`).

Verifikasi cepat:

```bash
curl -s http://127.0.0.1:5001/health | jq '{status,is_sleeping,gpu,system,idle_policy}'
curl -s -X POST -H 'Content-Type: application/json' \
  -d '{"keep_loaded":true}' http://127.0.0.1:5001/admin/idle-policy
```

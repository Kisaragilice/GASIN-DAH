# Rumah Tumbuh AI — Backend + AI Agent

Backend **Node.js 24+ / Express** dengan SQLite bawaan (`node:sqlite`), JWT, dan
orchestrator **4 agen AI** yang memanggil tool nyata (database query, kalkulasi,
dan aksi tulis). Mendukung API **OpenAI-compatible** sehingga bisa memakai
LM Studio / Ollama / vLLM di server lokal.

## Mulai Cepat
#
```bash
cd backend
cp .env.example .env      # isi AI_API_KEY dan sesuaikan AI_MODEL
npm install
npm start                 # http://localhost:4000
```

Akun demo (dibuat otomatis saat database pertama kali diinisialisasi):

```text
email:    demo@rumahtumbuh.ai
password: demo123
```

Database, katalog material, dan proyek contoh dibuat otomatis di
`backend/data/rumah-tumbuh.db`. Untuk menginisialisasi manual:

```bash
npm run seed
```

## Konfigurasi `.env`

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `4000` | Port API |
| `APP_ORIGIN` | `*` | Origin CORS, pisahkan dengan koma bila lebih dari satu |
| `JWT_SECRET` | dev-secret | **Ganti di produksi** |
| `DATABASE_PATH` | `./data/rumah-tumbuh.db` | SQLite; gunakan `:memory:` untuk test |
| `AI_BASE_URL` | `http://192.168.100.67:1234/v1` | Endpoint OpenAI-compatible |
| `AI_API_KEY` | - | API key LM Studio/Ollama (boleh dummy bila auth dimatikan) |
| `AI_MODEL` | `qwen3.5-4b` | Harus sama dengan `id` dari `GET /v1/models` |
| `AI_TEMPERATURE` | `0.2` | Rendah agar tool calling stabil |
| `AI_MAX_TOKENS` | `1200` | Batas output per panggilan |
| `AI_TIMEOUT_MS` | `180000` | Timeout per panggilan LLM |
| `AI_NARRATION_MAX_TOKENS` | `220` | Batas token narasi (maks. 6 kalimat) |
| `AI_NARRATION_TIMEOUT_MS` | `180000` | Timeout khusus panggilan narasi |
| `AI_MAX_STEPS` | `3` | Maksimum langkah tool per agen |
| `ANALYSIS_BUDGET_MS` | `300000` | Batas total waktu analisis (4 narasi berurutan) |
| `AGENT_MODE` | `auto` | `auto` (LLM + fallback) atau `deterministic` (tanpa LLM) |
| `AI_COST_*_PER_1M` | `0` | Isi 0 untuk model lokal |

Cek koneksi model:

```bash
curl -H "Authorization: Bearer $AI_API_KEY" http://192.168.100.67:1234/v1/models
curl http://localhost:4000/api/meta/llm
```

## Arsitektur Agen

```text
POST /api/projects/:id/analyze
  └─ Orchestrator
       ├─ House Planning Agent      → calculateArea, checkZoningRules, generateLayout, optimizeSpace
       ├─ Cost Estimation Agent     → calculateMaterialQuantity, lookupMaterialPrice, estimateLaborCost, applyInflation
       ├─ Budget Optimization Agent → compareSupplierPrices, identifyCostSavings, calculateROI
       └─ Quality Assurance Agent   → validateSpecifications, checkCompliance, generateInspectionReport, riskAssessment
            └─ Approval gate (Human-in-the-Loop) → keputusan manusia
```

- **Tool calling nyata**: setiap pemanggilan tool dicatat di tabel `tool_calls`
  (argumen, hasil, status, durasi) dan dapat dilihat lewat
  `GET /api/analyses/:id/tools`.
- **Reasoning/decomposition**: orchestrator menjalankan agen berurutan; tiap
  agen punya subset tool dan skema output JSON.
- **Human-in-the-Loop**: temuan kritis atau RAB melebihi anggaran membuat
  `approvals` dengan status `pending`. Analisis berhenti di
  `waiting_approval` sampai diputuskan.
- **Fallback deterministik**: jika LLM tidak tersedia, lambat, atau gagal
  menghasilkan JSON/tool call, pipeline tetap menyelesaikan analisis memakai
  tool yang sama. Ini juga menjadi *circuit breaker* agar analisis tidak
  menggantung.
- **Cost tracking**: token input/output, biaya, dan jumlah tool call per agen
  disimpan di `analysis_results.cost_tracking`.

Lihat detail di:

- [`docs/AGENT_ARCHITECTURE.md`](../docs/AGENT_ARCHITECTURE.md)
- [`docs/TOOL_SPECS.md`](../docs/TOOL_SPECS.md)
- [`docs/HUMAN_IN_THE_LOOP.md`](../docs/HUMAN_IN_THE_LOOP.md)
- [`docs/COST_TRACKING.md`](../docs/COST_TRACKING.md)
- [`docs/LOCAL_LLM.md`](../docs/LOCAL_LLM.md)
- [`docs/API_REFERENCE.md`](../docs/API_REFERENCE.md)

## Endpoint Utama

| Method | Path | Fungsi |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Registrasi |
| `POST` | `/api/auth/login` | Login JWT |
| `GET` | `/api/auth/me` | Profil |
| `POST` | `/api/auth/verify-status` | Verifikasi pelajar/mahasiswa |
| `GET/POST` | `/api/projects` | Daftar / buat proyek |
| `GET/PUT/DELETE` | `/api/projects/:id` | Detail / ubah / hapus |
| `PATCH` | `/api/projects/:id/status` | Status & progres |
| `POST` | `/api/projects/:id/step1..4` | Simpan wizard |
| `POST` | `/api/projects/:id/analyze` | Jalankan 4 agen (`?wait=1` untuk sinkron) |
| `GET` | `/api/projects/:id/analysis` | Hasil analisis terbaru |
| `GET` | `/api/projects/:id/agents` | Status agen |
| `GET` | `/api/projects/:id/budget` | RAB & utilisasi anggaran |
| `POST` | `/api/projects/:id/budget/estimate` | Estimasi RAB langsung |
| `POST` | `/api/projects/:id/budget/optimization` | Optimasi anggaran |
| `GET` | `/api/projects/:id/timeline` | Timeline konstruksi |
| `POST` | `/api/projects/:id/timeline/update` | Update progres |
| `GET` | `/api/projects/:id/phases` | Fase konstruksi |
| `POST/GET` | `/api/projects/:id/files` | Unggah / daftar file |
| `DELETE` | `/api/projects/:id/files/:fileId` | Hapus file |
| `GET` | `/api/analyses/:id` | Analisis + agen + tool calls + approval |
| `GET` | `/api/analyses/:id/tools` | Jejak tool calling |
| `GET` | `/api/analyses/:id/cost` | Cost tracking |
| `POST` | `/api/analyses/:id/approvals/:approvalId/decision` | Keputusan HITL |
| `GET` | `/api/notifications` | Notifikasi |
| `GET` | `/api/dashboard` | Ringkasan dashboard pengguna |
| `GET` | `/api/live` | Liveness ringan untuk Docker healthcheck |
| `GET` | `/api/health` | Status DB + LLM + knowledge engine |
| `GET` | `/api/knowledge/status` | Status indeks RAG (publik, tanpa path filesystem) |
| `GET` | `/api/knowledge/search` | Pencarian hybrid pengetahuan konstruksi |
| `GET` | `/api/knowledge/works/:code` | Koefisien AHSP terstruktur per kode |
| `GET` | `/api/knowledge/documents/:id` | Dokumen pengetahuan + metadata sumber |
| `GET` | `/api/knowledge/items` | Butir terstruktur (volume/harga/koefisien/durasi) |
| `GET` | `/api/knowledge/categories` | Jumlah dokumen per kategori |
| `GET` | `/api/docs` | Swagger UI |

Semua respons memakai format:

```json
{ "success": true, "data": {}, "message": "…", "timestamp": "…" }
```

Error:

```json
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [] }, "timestamp": "…" }
```

## Contoh Alur

```bash
# login
TOKEN=$(curl -s -X POST http://localhost:4000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@rumahtumbuh.ai","password":"demo123"}' | jq -r .data.token)

# analisis sinkron (cocok untuk demo)
curl -X POST "http://localhost:4000/api/projects/1/analyze?wait=1" \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"mode":"deterministic"}'

# analisis async + polling
curl -X POST http://localhost:4000/api/projects/1/analyze \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
curl http://localhost:4000/api/projects/1/analysis -H "Authorization: Bearer $TOKEN"
```

## Testing

```bash
cd backend
npm test
```

Test mencakup: health/auth guard, alur proyek → wizard → analisis → approval →
budget → timeline, validasi 422, loop tool calling LLM dengan mock client,
fallback saat output LLM tidak valid, dashboard, liveness check, serta
Construction Knowledge Engine (lookup kode AHSP, metadata, filter kategori,
API search). Test knowledge memakai `EMBEDDING_PROVIDER=hash` sehingga tidak
membutuhkan model/GPU.

Knowledge Engine:

```bash
npm run knowledge:model     # unduh model embedding ke backend/models (sekali)
npm run knowledge:snapshot  # snapshot data proyek dari ~/qwen-training (bila berubah)
npm run knowledge:build     # bangun backend/data/knowledge.db
npm run knowledge:eval      # evaluasi retrieval -> knowledge/eval-report.json
npm run knowledge:eval -- --all --strip-code  # -> eval-report-semantic.json
npm run knowledge:eval:project                # -> eval-report-project.json
npm run ai:eval                               # evaluasi RAG vs no-RAG (butuh inference service)
```

Detail: [`docs/KNOWLEDGE_ENGINE.md`](../docs/KNOWLEDGE_ENGINE.md).

## Catatan Keamanan

- Password di-hash bcrypt; JWT kedaluwarsa 7 hari.
- Input divalidasi dengan Zod; query memakai prepared statement.
- Rate limit global dan khusus auth.
- Upload dibatasi tipe file dan ukuran (default 10 MB), path download diverifikasi.
- Jangan commit `.env`; gunakan `.env.example`.

## Batasan

- SQLite cukup untuk demo kompetisi; untuk produksi pertimbangkan PostgreSQL.
- Approval bersifat simulasi alur (tidak menjalankan pekerjaan fisik).
- Harga material berasal dari katalog seed; siap diganti API supplier nyata.

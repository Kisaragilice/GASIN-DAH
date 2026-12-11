# Rumah Tumbuh AI

Asisten perencanaan rumah berbasis **4 agen AI** untuk membantu masyarakat
merancang rumah yang layak, terjangkau, dan aman. Pengguna memilih lahan,
menentukan kebutuhan ruang dan anggaran, lalu sistem menjalankan analisis
multi-agen: zonasi, estimasi RAB, optimasi anggaran, dan quality assurance —
dengan keputusan kritis yang tetap berada di tangan manusia
(*human-in-the-loop*).

> Tech League / Software Development Competition — prototipe Fase 1.
> Frontend statis + backend Express + SQLite + LLM lokal (OpenAI-compatible).

## Demo

| Item | Nilai |
| --- | --- |
| Web (development) | `http://localhost:5500` |
| API | `http://localhost:4000/api` |
| Swagger UI | `http://localhost:4000/api/docs` |
| Akun demo | `demo@rumahtumbuh.ai` / `demo123` |

Alur demo yang disarankan:

1. Masuk dengan akun demo.
2. Isi prompt di hero (*"Lahan 120 m² di Bogor, budget 450 juta"*) atau isi
   wizard 3 langkah.
3. Klik **Buat & analisis** — orkestrator menjalankan 4 agen dan mencatat
   setiap tool call.
4. Tinjau kartu agen, timeline, dan ringkasan RAB yang terisi dari API.
5. Buka **Approval** saat analisis meminta keputusan (mis. RAB melebihi
   anggaran), lalu pilih tindakan.
6. Cek notifikasi di ikon lonceng dan aktivitas terbaru di dashboard.

## Fitur Utama

- **Dashboard terhubung API** — statistik proyek, total anggaran, progres,
  jumlah analisis, kuota, dan aktivitas terbaru.
- **Wizard 3 langkah** — data lahan, kebutuhan ruang, dan anggaran; membuat
  proyek nyata lewat `POST /api/projects` lalu memicu analisis.
- **4 agen spesialis** — House Planning, Cost Estimation, Budget Optimization,
  dan Quality Assurance.
- **15 tool deterministik** — kalkulasi area, kebutuhan material, harga
  supplier, validasi spesifikasi, penyusunan RAB/timeline, dan lainnya.
- **LLM + fallback** — agen memakai model OpenAI-compatible (llama.cpp/Qwen),
  dengan *circuit breaker* dan fallback deterministik bila LLM gagal/timeout.
- **Human-in-the-loop** — approval anggaran dan kualitas dengan opsi
  setujui/sesuaikan/tolak; keputusan tercatat dan mengubah status analisis.
- **Audit & biaya** — log tool call, durasi, token, dan estimasi biaya per agen.
- **Timeline, RAB, notifikasi, pencarian, dan filter proyek**.
- **Aksesibilitas** — ARIA, fokus modal, `prefers-reduced-motion`, dan fallback
  tanpa GSAP.

## Arsitektur

```text
Browser
  │  HTML + CSS + vanilla JS + GSAP (tanpa build step)
  ▼
Frontend statis ──(dev: http://host:4000/api)──┐
  │                                           ▼
  │                                   Express API (Node 24+)
  │                                     ├── JWT auth + rate limit
  │                                     ├── projects / wizard / files
  │                                     ├── analyses / approvals
  │                                     ├── notifications / dashboard
  │                                     ├── SQLite (node:sqlite)
  │                                     └── AI orchestrator
  │                                            ├── 4 agents
  │                                            ├── 15 tools
  │                                            └── OpenAI-compatible LLM
  ▼
Production: nginx menyajikan frontend dan mem-proxy /api ke backend
```

Detail: [`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md),
[`docs/TOOL_SPECS.md`](docs/TOOL_SPECS.md),
[`docs/HUMAN_IN_THE_LOOP.md`](docs/HUMAN_IN_THE_LOOP.md),
[`docs/API_REFERENCE.md`](docs/API_REFERENCE.md).

## Tech Stack

| Layer | Teknologi |
| --- | --- |
| Frontend | HTML, CSS, JavaScript (ES2020), GSAP 3.12.5 + ScrollTrigger (vendored) |
| Backend | Node.js 24+, Express 4 |
| Database | SQLite via `node:sqlite` (`DatabaseSync`) |
| Auth | JWT (`jsonwebtoken`) + bcrypt |
| AI | OpenAI-compatible chat completions, tool calling, llama.cpp/Qwen |
| Validasi | Zod |
| Dokumentasi API | Swagger UI + OpenAPI 3 |
| Deployment | Docker, Docker Compose, nginx |

## Prasyarat

- Node.js **24 atau lebih baru** (butuh `node:sqlite`).
- npm.
- Server LLM OpenAI-compatible (llama.cpp, LM Studio, Ollama, dsb.) — opsional
  untuk mode deterministik.
- Docker + Docker Compose — hanya untuk deployment.

## Menjalankan di Lokal

### 1. Backend

```bash
cd backend
cp .env.example .env
# isi AI_BASE_URL, AI_API_KEY, AI_MODEL sesuai server LLM
npm install
npm start
```

Backend berjalan di `http://localhost:4000`. Cek:

```bash
curl http://localhost:4000/api/health
curl http://localhost:4000/api/meta/llm
```

### 2. Frontend

```bash
cd frontend
python3 -m http.server 5500 --bind 0.0.0.0
# buka http://localhost:5500
```

`frontend/config.js` otomatis memakai `http://<host>:4000/api` saat halaman
disajikan dari port `5500`.

### 3. Tanpa LLM

Set `AGENT_MODE=deterministic` di `backend/.env` (atau kirim
`{"mode":"deterministic"}` saat analisis) untuk menjalankan seluruh alur tanpa
memanggil model. Berguna untuk demo offline dan pengujian.

## Environment Variables

Salin [`backend/.env.example`](backend/.env.example) menjadi `backend/.env`.
Jangan commit file `.env`.

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `4000` | Port API |
| `NODE_ENV` | `development` | `production` saat deploy |
| `JWT_SECRET` | dev secret | **Wajib diganti** di produksi |
| `JWT_EXPIRES_IN` | `7d` | Masa berlaku token |
| `DATABASE_PATH` | `./data/rumah-tumbuh.db` | Lokasi SQLite |
| `UPLOAD_DIR` | `./uploads` | Folder unggahan |
| `APP_ORIGIN` | `*` | Origin CORS (dev) |
| `AI_BASE_URL` | `http://127.0.0.1:1234/v1` | Endpoint OpenAI-compatible |
| `AI_API_KEY` | — | API key LLM |
| `AI_MODEL` | `qwen3.5-4b` | Nama model (harus cocok `/v1/models`) |
| `AI_TIMEOUT_MS` | `60000` | Timeout satu panggilan LLM |
| `ANALYSIS_BUDGET_MS` | `90000` | Batas total satu analisis |
| `AI_MAX_STEPS` | `3` | Maksimum langkah tool-calling per agen |
| `AGENT_MODE` | `auto` | `auto` / `llm` / `deterministic` |

## Pengujian

```bash
cd backend
npm test
```

Test mencakup health check, auth guard, alur proyek → analisis deterministik →
approval → budget/timeline, validasi input, loop tool calling dengan mock LLM,
fallback output LLM tidak valid, dashboard, dan liveness check.

## Deployment

Panduan lengkap: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

```bash
cp backend/.env.example backend/.env   # isi secret + konfigurasi LLM
cp .env.docker.example .env            # port web (pastikan .env valid)
docker compose up -d --build
```

- Web: `http://<host>:8080`
- API & Swagger lewat origin yang sama: `/api`, `/api/docs`
- Data persisten: volume `rumah-tumbuh-data` dan `rumah-tumbuh-uploads`.

> Jika root `.env` berisi catatan bebas (bukan format `KEY=VALUE`), Docker
> Compose akan gagal membacanya. Gunakan
> `docker compose --env-file .env.docker.example up -d --build` atau rapikan
> file `.env` terlebih dahulu.

## Struktur Repo

```text
frontend/   UI, GSAP, klien API, nginx config, Dockerfile
backend/    Express API, SQLite, orkestrator AI, tools, tests, Dockerfile
docs/       Arsitektur, API, HITL, biaya, LLM lokal, deployment
references/ Prototipe UI/UX asli (HTML/CSS) dan dokumen referensi
prompts/    Prompt pengerjaan per tahap
docker-compose.yml
```

## Batasan & Rencana Lanjutan

- Perhitungan RAB memakai katalog harga contoh; produksi perlu integrasi harga
  supplier real-time per daerah.
- SQLite cukup untuk demo satu server; skala produksi dapat pindah ke
  PostgreSQL.
- Belum ada multi-tenant/organisasi, pembayaran, atau integrasi kontraktor.
- Model 4B lokal cepat untuk demo, tetapi kualitas reasoning masih di bawah
  model besar; fallback deterministik menjaga hasil tetap konsisten.
- Rencana lanjutan: ekspor PDF RAB/denah, kolaborasi tim, notifikasi email,
  dan marketplace kontraktor.

## Lisensi & Kredit

MIT License. Dibangun dengan Express, GSAP, dan model Qwen yang dijalankan
melalui llama.cpp. Lihat `package.json` dan `frontend/vendor/` untuk detail
dependensi.

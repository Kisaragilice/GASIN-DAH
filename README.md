# Rumah Tumbuh AI

Asisten perencanaan rumah berbasis **4 agen AI** untuk membantu masyarakat
merancang rumah yang layak, terjangkau, dan aman. Pengguna menuliskan
kebutuhannya dalam bahasa bebas, sistem mengubahnya menjadi form dinamis
sesuai jenis bangunan, lalu menjalankan analisis multi-agen: zonasi, estimasi
RAB, optimasi anggaran, dan quality assurance — dengan keputusan kritis yang
tetap berada di tangan manusia (*human-in-the-loop*). Anggaran tidak diinput
pengguna; RAB dihitung sistem.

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
2. Tulis prompt di dashboard (*"Rumah 2 lantai 10x12 di Bogor, 3 kamar tidur,
   material premium"*) — sistem menyusun form sesuai jenis bangunan.
3. Sesuaikan ruang, kualitas (kombinasi hemat/standar/premium per kelompok),
   prioritas, dan timeline (opsional); lalu klik **Buat & analisis** —
   orkestrator menjalankan 4 agen dan mencatat setiap tool call.
4. Tinjau kartu agen, timeline, dan ringkasan RAB yang terisi dari API.
5. Buka **Approval** saat analisis meminta keputusan (mis. RAB melebihi
   anggaran), lalu pilih tindakan.
6. Cek notifikasi di ikon lonceng dan aktivitas terbaru di dashboard.

## Fitur Utama

- **Dashboard terhubung API** — statistik proyek, total anggaran, progres,
  jumlah analisis, kuota, dan aktivitas terbaru.
- **Prompt → form dinamis** — prompt bebas diubah menjadi skema form
  (`POST /api/planning/form`, deterministik tanpa LLM). Jenis bangunan tidak
  dibatasi kategori tetap; ruang mengikuti jenis bangunan dan bisa ditambah
  atau dihapus. Tanpa input anggaran, karena RAB dihitung sistem.
- **Form 3 langkah** — lahan & jenis, kebutuhan ruang, kualitas & prioritas;
  membuat proyek nyata lewat `POST /api/projects` lalu memicu analisis.
- **4 agen spesialis** — House Planning, Cost Estimation, Budget Optimization,
  dan Quality Assurance.
- **15 tool deterministik** — kalkulasi area, kebutuhan material, harga
  supplier, validasi spesifikasi, penyusunan RAB/timeline, dan lainnya.
- **Construction Knowledge Engine (RAG)** — indeks lokal dokumen PUPR/AHSP,
  pencarian hybrid (embedding e5-small + BM25 SQLite FTS5), metadata sumber
  (halaman, tahun, kode, satuan, lokasi), dan lookup kode pekerjaan.
- **LLM + fallback** — agen memakai model OpenAI-compatible (llama.cpp/Qwen),
  dengan *circuit breaker* dan fallback deterministik bila LLM gagal/timeout.
- **Human-in-the-loop** — approval anggaran dan kualitas dengan opsi
  setujui/sesuaikan/tolak; keputusan tercatat dan mengubah status analisis.
- **Audit & biaya** — log tool call, durasi, token, dan estimasi biaya per agen.
- **Timeline opsional** — pengguna dapat memilih tanpa jadwal konstruksi;
  fase tetap dihitung untuk progres tetapi ditandai `timeline.enabled=false`.
- **Hapus proyek** — dialog konfirmasi (nama proyek harus diketik) yang
  menghapus analisis, approval, langkah, dan berkas terunggah.
- **Timeline, RAB, notifikasi, pencarian, dan filter proyek**.
- **Aksesibilitas** — ARIA, fokus modal, `prefers-reduced-motion`, dan fallback
  tanpa GSAP.

## Arsitektur

```text
Browser
  │  TypeScript + esbuild → /dist statis + GSAP (vendored)
  ▼
Frontend statis ──(dev: http://host:4000/api)──┐
  │                                           ▼
  │                                   Express API (Node 24+)
  │                                     ├── JWT auth + rate limit
  │                                     ├── projects / wizard / files
  │                                     ├── analyses / approvals
  │                                     ├── notifications / dashboard
  │                                     ├── SQLite (node:sqlite)
  │                                     ├── Knowledge Engine (SQLite FTS5 + vektor)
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
[`docs/KNOWLEDGE_ENGINE.md`](docs/KNOWLEDGE_ENGINE.md),
[`docs/DETERMINISTIC_TOOLS.md`](docs/DETERMINISTIC_TOOLS.md),
[`docs/SPECIALISTS.md`](docs/SPECIALISTS.md),
[`docs/ORCHESTRATOR.md`](docs/ORCHESTRATOR.md),
[`docs/FRONTEND_INTEGRATION.md`](docs/FRONTEND_INTEGRATION.md),
[`docs/API_REFERENCE.md`](docs/API_REFERENCE.md).

## Tech Stack

| Layer | Teknologi |
| --- | --- |
| Frontend | TypeScript (strict) + esbuild, CSS design system, GSAP 3.12.5 + ScrollTrigger (vendored) |
| Backend | Node.js 24+, Express 4 |
| Database | SQLite via `node:sqlite` (`DatabaseSync`) |
| Auth | JWT (`jsonwebtoken`) + bcrypt |
| AI | OpenAI-compatible chat completions, tool calling, llama.cpp/Qwen |
| RAG | Transformers.js + ONNX `multilingual-e5-small`, SQLite FTS5 + vektor Float32 |
| Validasi | Zod |
| Dokumentasi API | Swagger UI + OpenAPI 3 |
| Deployment | Docker, Docker Compose, nginx |

## Riwayat Pengerjaan

| Tahap | Fokus | Hasil |
| --- | --- | --- |
| 1 | Frontend | Dashboard statis interaktif: hero prompt, 4 statistik, kartu proyek, 4 agen, timeline, RAB, wizard 3 langkah, modal approval. GSAP + ScrollTrigger, responsive, `prefers-reduced-motion`, fallback tanpa GSAP. |
| 2 | Backend | Express API, SQLite (`node:sqlite`), JWT + bcrypt, rate limit, validasi Zod, proyek/wizard/analisis/RAB/timeline/files/notifikasi, Swagger/OpenAPI, dan test otomatis. |
| 3 | AI | 4 agen (House Planning, Cost Estimation, Budget Optimization, QA), 15 tool deterministik, orkestrator tool-calling, log audit, cost tracking, approval HITL, dan fallback deterministik saat LLM gagal. |
| 4 | Integrasi & deploy | Frontend memakai API nyata (auth, dashboard, proyek, agen, RAB, timeline, approval, notifikasi), polling analisis async, Dockerfile + nginx + Docker Compose, dokumentasi deployment, dan test tambahan. |
| 4+ | Dokumentasi & handoff | README server/port, riwayat pengerjaan, `AGENTS.md` untuk agen berikutnya, dan `prompts/` diarsipkan dari repo. |
| 5 | Construction Knowledge Engine (Fase 1) | Snapshot dataset PUPR, indeks SQLite FTS5 + vektor e5-small, pencarian hybrid, lookup kode AHSP, API `/api/knowledge`, CLI build/eval, test, dan dokumentasi. |

Detail commit:

```bash
git log --oneline --decorate
```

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
npm install
npm run build          # hasil ke frontend/dist/
python3 -m http.server 5500 --bind 0.0.0.0
# buka http://localhost:5500
```

Saat pengembangan aktif, jalankan `npm run dev` (esbuild watch) di terminal
lain. `npm run typecheck` memeriksa seluruh TypeScript.

`frontend/src/config.ts` otomatis memakai `http://<host>:4000/api` saat halaman
disajikan dari port `5500` (juga `3000`, `5173`, `5174`, `4173`).

Jika memakai port frontend lain, set base API sebelum bundle dimuat:

```html
<script>window.RT_CONFIG = { API_BASE: 'http://localhost:4000/api' };</script>
```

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

## Menjalankan di Server (Docker)

Panduan rinci dan troubleshooting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
Arsitektur produksi: browser → nginx (`:80` di container) → `/api` → backend
Express → SQLite/LLM. Hanya port web yang dibuka ke luar; backend tidak
di-expose.

### 1. Prasyarat server

- Docker Engine 24+ dan Docker Compose v2 (`docker compose version`).
- Git.
- Port web yang akan dipakai (default `8080`) terbuka di firewall.
- Server LLM OpenAI-compatible (llama.cpp/LM Studio/Ollama) — opsional jika
  ingin memakai mode deterministik.
- RAM minimal ±1 GB untuk web+backend; model LLM berjalan terpisah.

```bash
sudo apt update && sudo apt install -y git
git clone <URL_REPO> rumah-tumbuh-ai
cd rumah-tumbuh-ai
```

### 2. Konfigurasi backend

```bash
cp backend/.env.example backend/.env
nano backend/.env
```

Nilai minimum untuk produksi:

```env
NODE_ENV=production
JWT_SECRET=ganti-dengan-string-acak-panjang
APP_ORIGIN=*

# LLM OpenAI-compatible. Contoh server LLM di LAN:
AI_BASE_URL=http://192.168.100.67:1234/v1
AI_API_KEY=isi-api-key-llm
AI_MODEL=qwen3.5-4b
AI_TIMEOUT_MS=60000
ANALYSIS_BUDGET_MS=90000
AGENT_MODE=auto
```

Buat secret acak:

```bash
openssl rand -hex 32
```

Jika llama.cpp berjalan di **mesin yang sama** dengan Docker, tambahkan ke
service `backend` di `docker-compose.yml`:

```yaml
extra_hosts:
  - "host.docker.internal:host-gateway"
```

lalu set `AI_BASE_URL=http://host.docker.internal:1234/v1`.

### 3. Konfigurasi port web

```bash
cp .env.docker.example .env
nano .env
```

```env
WEB_PORT=8080
```

`WEB_PORT` adalah port publik di server. Port internal nginx tetap `80` dan
backend tetap `4000` (hanya di jaringan Docker).

### 4. Build dan jalankan

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

Cek kesehatan:

```bash
curl http://localhost:8080/api/health
curl http://localhost:8080/api/live
```

Buka:

- Web: `http://<IP-SERVER>:8080`
- Swagger: `http://<IP-SERVER>:8080/api/docs`
- Login demo: `demo@rumahtumbuh.ai` / `demo123`

Buka firewall (contoh UFW):

```bash
sudo ufw allow 8080/tcp
```

### 5. Cara mengganti port

**Rekomendasi: ubah port web saja.** Semua akses memakai origin yang sama,
jadi frontend tidak perlu diubah.

1. Edit `.env` di root repo:

   ```env
   WEB_PORT=9000
   ```

2. Terapkan ulang container web:

   ```bash
   docker compose up -d
   docker compose ps
   ```

3. Pastikan port terbuka dan tidak bentrok:

   ```bash
   ss -ltnp | grep :9000
   sudo ufw allow 9000/tcp   # jika memakai UFW
   ```

4. Akses `http://<IP-SERVER>:9000`.

Alternatif tanpa mengedit file:

```bash
WEB_PORT=9000 docker compose up -d
```

Jika root `.env` tidak bisa dipakai (mis. berisi catatan bebas), gunakan:

```bash
WEB_PORT=9000 docker compose --env-file .env.docker.example up -d
```

Mau port 80 langsung? Set `WEB_PORT=80`, lalu `docker compose up -d`. Pastikan
tidak ada web server lain yang memakai port 80.

**Mengganti port backend (`4000`) tidak disarankan** karena hanya dipakai di
jaringan internal. Jika tetap perlu, ubah bersamaan:

1. `backend/.env` → `PORT=4100`
2. `docker-compose.yml` → `environment.PORT: "4100"`, healthcheck, dan
   `expose`
3. `frontend/nginx.conf` → `proxy_pass http://backend:4100;`
4. `backend/Dockerfile` → `EXPOSE` dan healthcheck (opsional, untuk build
   mandiri)

lalu `docker compose up -d --build`.

### 6. Operasional

```bash
# lihat log
docker compose logs -f backend
docker compose logs -f web

# restart satu service
docker compose restart backend

# update kode
git pull
docker compose up -d --build

# hentikan (data tetap aman di volume)
docker compose down

# hentikan + hapus data (HATI-HATI)
docker compose down -v
```

Backup database SQLite:

```bash
docker run --rm -v rumah-tumbuh-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/rumah-tumbuh-data-$(date +%F).tar.gz -C /data .
```

### 7. Domain & HTTPS

Letakkan reverse proxy (Caddy/Traefik/Nginx Proxy Manager) di depan
`127.0.0.1:${WEB_PORT}`. Aplikasi memakai path relatif `/api`, jadi tidak perlu
mengubah konfigurasi frontend.

```caddyfile
rumah-tumbuh.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

### 8. Troubleshooting singkat

| Gejala | Penyebab / solusi |
| --- | --- |
| `key cannot contain a space` | Root `.env` bukan format `KEY=VALUE`; pakai `--env-file .env.docker.example` atau rapikan `.env` |
| Web terbuka tetapi data kosong | Cek `docker compose logs backend` dan `/api/live` |
| `401 Invalid API Key` | `AI_API_KEY` harus sama dengan key server LLM |
| `model_available=false` | `AI_MODEL` harus sama dengan `id` di `GET /v1/models` |
| Analisis lambat | Model 4B + tool loop; gunakan `AGENT_MODE=deterministic` untuk demo cepat |
| Port bentrok | Ganti `WEB_PORT`, lalu `docker compose up -d` |
| Container backend restart | Cek log dan pastikan volume `rumah-tumbuh-data` dapat ditulis |

## Struktur Repo

```text
frontend/   TypeScript (src/), esbuild, GSAP, nginx config, Dockerfile
backend/    Express API, SQLite, orkestrator AI, tools, knowledge engine, tests, Dockerfile
docs/       Arsitektur, API, HITL, biaya, LLM lokal, knowledge engine, deployment, kompetisi
references/ Prototipe UI/UX asli (HTML/CSS) dan dokumen referensi
AGENTS.md   Handoff & catatan untuk AI agent berikutnya
docker-compose.yml
```

`prompts/` berisi prompt pengerjaan per tahap. Folder ini sudah **tidak
digunakan** dan masuk `.gitignore`; file lama tetap tersimpan lokal tetapi tidak
lagi dilacak Git.

## Catatan untuk AI Agent Berikutnya

Baca [`AGENTS.md`](AGENTS.md) sebelum mengubah kode. Isinya: kondisi repo saat
ini, peta file penting, perintah aman, konvensi kode, batasan yang diketahui,
prioritas pengembangan berikutnya, dan aturan agar tidak membocorkan secret.
Untuk konteks arsitektur, lanjutkan ke
[`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md); untuk deployment,
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Batasan & Rencana Lanjutan

- Perhitungan RAB memakai katalog harga contoh; produksi perlu integrasi harga
  supplier real-time per daerah.
- SQLite cukup untuk demo satu server; skala produksi dapat pindah ke
  PostgreSQL.
- Belum ada multi-tenant/organisasi, pembayaran, atau integrasi kontraktor.
- Navigasi kini memakai History API per halaman; server statis wajib memakai
  fallback SPA (`try_files ... /index.html`, sudah diatur di `frontend/nginx.conf`).
- Model 4B lokal cepat untuk demo, tetapi kualitas reasoning masih di bawah
  model besar; fallback deterministik menjaga hasil tetap konsisten.
- Rencana lanjutan: ekspor PDF RAB/denah, kolaborasi tim, notifikasi email,
  dan marketplace kontraktor.

## Lisensi & Kredit

MIT License. Dibangun dengan Express, GSAP, dan model Qwen yang dijalankan
melalui llama.cpp. Lihat `package.json` dan `frontend/vendor/` untuk detail
dependensi.

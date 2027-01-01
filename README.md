# Rumah Tumbuh AI

Asisten perencanaan rumah dan bangunan berbasis **4 agen AI** untuk membantu
masyarakat merancang bangunan yang layak, terjangkau, dan aman. Pengguna
menuliskan kebutuhannya dalam bahasa bebas, sistem mengubahnya menjadi form
dinamis sesuai jenis bangunan, lalu menjalankan analisis multi-agen: zonasi,
estimasi RAB, optimasi anggaran, dan quality assurance — dengan keputusan
kritis yang tetap berada di tangan manusia (*human-in-the-loop*). Anggaran
tidak diinput pengguna; RAB dihitung sistem. Setiap proyek punya **denah 2D
interaktif yang bisa dikustomisasi** dan **visualisasi 3D** yang terhubung
dengan data denah tersebut.

> Tech League / Software Development Competition — prototipe.
> Frontend statis TypeScript + backend Express + SQLite + LLM lokal
> (OpenAI-compatible) + Knowledge Engine RAG + inference service GPU.

## Engineering Engine

Modul rekayasa konstruksi internal berada di `backend/src/engineering/` dan
service solver OpenSeesPy terisolasi di `engineering/` (CPU-only, service
`engineering-solver` pada Docker Compose root). `docker compose up -d` sudah
menjalankan solver bersama web, backend, dan AI.

- **Satu Building Model** untuk level, grid, ruang, material, penampang, node,
  kolom, balok, pelat, fondasi, tumpuan, beban, dan load case eksplisit
  (satuan SI eksplisit). Denah, gambar kerja, volume, dan RAB memakai geometri
  yang sama.
- **Analisis** rangka bidang 2D elastis linier lewat OpenSeesPy terisolasi,
  dengan load case D/L/Lr/W/E, kombinasi SNI 1720/1727, envelope, dan validasi.
- **Desain deterministik** 12 modul SNI: beton bertulang (balok, kolom, pelat,
  tangga, fondasi dangkal/pile cap), baja (balok, kolom, tarik, tekan,
  sambungan baut/las), gording dan kuda-kuda atap. Data kurang dilaporkan
  `required_data`, bukan dikarang.
- **Koordinasi** arsitektur–struktur–MEP dan **pipeline otomatis**
  Building Model → koordinasi → solver → desain → sinkronisasi gambar/RAB,
  dengan narasi Qwen opsional yang tidak pernah menjadi sumber angka.
- **Tab Rekayasa** memakai alur sederhana 1) lengkapi data struktur lewat
  formulir (bahan, ukuran penampang, rangka/tumpuan/beban, kebutuhan tulangan),
  2) jalankan perhitungan, 3) lihat & unduh gambar kerja. Data lama yang tidak
  diedit tetap dipertahankan dan data tambahan engineer tetap tersedia di bagian
  terlipat, bukan sebagai jalur input utama.
- Semua hasil membawa `safety_verified: false`; bukan pernyataan aman atau
  sertifikasi SNI dan wajib ditinjau engineer. Gambar kerja diunduh dari record
  proyek yang dihitung.
- Contoh: `engineering/examples/simple_frame.json`; API:
  `GET /api/engineering/status`, `GET /api/engineering/capabilities`,
  `POST /api/engineering/frame/analyze`, `POST /api/engineering/design`,
  `POST /api/engineering/design/batch`,
  `GET /api/engineering/projects/:id/model`,
  `POST /api/engineering/projects/:id/analyze`,
  `POST /api/engineering/projects/:id/coordination`,
  `POST /api/engineering/projects/:id/pipeline`.

Panduan lengkap: [`docs/ENGINEERING_ENGINE.md`](docs/ENGINEERING_ENGINE.md).

## Demo

| Item | Nilai |
| --- | --- |
| Web (development) | `http://localhost:5500` |
| API | `http://localhost:4000/api` |
| Swagger UI | `http://localhost:4000/api/docs` |
| Akun demo | `demo@rumahtumbuh.ai` / `demo123` |
| Docker Compose | port publik default `8235` (`WEB_PORT` di `.env`) |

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
6. Buka tab **Denah**: denah lantai dibuat otomatis dari data proyek. Klik
   **Kustomisasi** untuk menggeser/mengubah ukuran ruang, menambah ruang, lalu
   **Simpan denah**; klik **Lihat 3D** untuk massa bangunan interaktif.
7. Cek notifikasi di ikon lonceng dan aktivitas terbaru di dashboard.

## Menjalankan dengan Satu Perintah (Docker)

Clone repo lalu jalankan — cukup satu perintah, tanpa mengatur GPU, tanpa
menyalin `.env` terlebih dahulu:

```bash
git clone https://github.com/Kisaragilice/GASIN-DAH.git
cd GASIN-DAH
docker compose up -d
```

Perintah itu melakukan semuanya otomatis:

1. **Build image** web + backend (build pertama mengunduh model embedding dan
   membangun indeks pengetahuan, butuh internet sekali, ±10–15 menit di CPU).
2. **Pilih GPU atau CPU otomatis** — container AI memeriksa `/dev/dri` saat
   start: bila GPU AMD tersedia, llama.cpp berjalan di GPU (Vulkan); bila GPU
   dicabut/tidak ada, otomatis CPU-only. Tidak ada konfigurasi yang perlu
   diubah — setelah GPU dipasang/dicabut cukup jalankan ulang
   `docker compose up -d`.
3. **Unduh model AI** — model Qwen3.5-4B + adapter LoRA diunduh dari
   [Hugging Face: kisaragilice/qwen35-4b-pupr](https://huggingface.co/kisaragilice/qwen35-4b-pupr)
   (~3,2 GB, hanya saat pertama kali) ke volume Docker.
4. **Jalankan web + backend + AI** — buka `http://<IP-SERVER>:8235`, login
   dengan akun demo (`demo@rumahtumbuh.ai` / `demo123`).

Perintah sehari-hari:

```bash
docker compose up -d            # jalankan / terapkan perubahan konfigurasi
docker compose up -d --build    # build ulang image setelah update kode
docker compose down             # matikan semua (data tetap aman di volume)
```

`./up.sh`, `./up.sh --build`, dan `./up.sh down` tersedia sebagai pembungkus
singkat yang menampilkan progres unduhan model.

Model AI juga tersedia di Hugging Face:
[`kisaragilice/qwen35-4b-pupr`](https://huggingface.co/kisaragilice/qwen35-4b-pupr)
(base GGUF + adapter LoRA, Apache-2.0).

Catatan: setelah build dan unduhan pertama selesai, runtime sepenuhnya offline.

## Fitur Utama

- **Dashboard terhubung API** — statistik proyek, total anggaran, progres,
  jumlah analisis, kuota, dan aktivitas terbaru.
- **Prompt → form dinamis** — prompt bebas diubah menjadi skema form
  (`POST /api/planning/form`, deterministik tanpa LLM). Jenis bangunan tidak
  dibatasi kategori tetap; ruang mengikuti jenis bangunan dan bisa ditambah
  atau dihapus. Tanpa input anggaran, karena RAB dihitung sistem.
- **Form 3 langkah** — lahan & jenis (termasuk **luas lahan** yang bisa diisi
  langsung dari sertifikat/denah), kebutuhan ruang, kualitas & prioritas;
  membuat proyek nyata lewat `POST /api/projects` lalu memicu analisis.
- **Konsultasi anggaran di Asisten AI** — sebut nominal seperti "100 juta" atau
  "Rp 150 jt"; sistem menilai kecukupan terhadap RAB deterministik dan data
  lahan, lalu menyarankan rumah tumbuh/penyesuaian luas yang dihitung ulang
  lewat calculator RAB yang sama. Bukan jaminan biaya: harga acuan belum
  mencantumkan tahun berlaku dan batas KDB/KLB wilayah tidak dikarang.
- **Export RAB + gambar kerja** — tombol **Export Excel** menghasilkan satu
  workbook berisi Ringkasan, RAB, Rekap Bagian, Rekap Harga Dasar, Temuan
  (label manusia + penjelasan + solusi + bukti terbaca), Validasi & Riwayat,
  **Timeline**, **Denah**, dan **Glosarium** (singkatan bertanda `*` seperti
  WBS, AHSP, MEP, KDB, KLB, PPN dijelaskan di bawah Ringkasan dan sheet
  Glosarium; tab RAB website juga memuat daftar yang sama). Tombol **Gambar kerja (PDF)** terpisah menghasilkan berkas PDF
  vektor A4 landscape bergaya gambar teknik (kop gambar, daftar gambar, denah
  tiap lantai dengan as/grid, dimensi berantai, dinding terarsir, bukaan pintu/
  jendela & tangga yang diturunkan dari satu model bangunan, tampak depan/
  belakang/samping dengan bukaan fasad yang sama, potongan A-A/B-B, rencana
  atap, rencana pondasi & sloof, rencana struktur tiap lantai, rencana rangka
  atap, detail konstruksi skematik, lembar validasi model & konsistensi, dan
  catatan/asumsi). Elemen struktur hanya grid/penanda tanpa dimensi atau
  tulangan yang dikarang; status dokumen **BUKAN DED TERVALIDASI** dan
  perbedaan luas dengan RAB dilaporkan sebagai peringatan. Tabel volume, harga,
  dan jadwal volume tidak digambar di gambar kerja — keduanya ada di dokumen
  RAB. Skematik, wajib diverifikasi arsitek/engineer.
- **Temuan yang bisa dipahami** — kode temuan RAB dan QA (internal) diterjemahkan
  menjadi label, arti, penyebab, dan solusi; kode mesin tidak ditampilkan
  mentah di web maupun Excel. Baris yang belum/parsial dihitung diringkas
  beserta langkah perbaikannya.
- **Denah 2D interaktif + kustomisasi** — tab **Denah** pada detail proyek
  menampilkan denah per lantai yang digenerate deterministik dari data proyek
  (lahan, jumlah lantai, daftar ruang). Ruang bisa digeser/diubah ukurannya
  (drag), ditambahkan, diganti nama/kategori, dan disimpan per lantai
  (`PUT /api/projects/:id/floors/:index`). Luas yang tidak tercatat dari data
  proyek ditandai sebagai turunan, bukan dikarang.
- **Visualisasi 3D** — hanya lantai yang dipilih di tab Denah yang ditampilkan
  (tidak menumpuk lantai lain), dengan ruang sebagai pelat warna kategori dan
  **dinding partisi 3D** (dinding luar lebih tebal, dinding antar-ruang lebih
  tipis, tanpa plafon agar interior terlihat). Three.js r160 dimuat lazy;
  drag kiri memutar, roda/pinch zoom, drag kanan/Shift menggeser, klik ruang
  memunculkan detail. Render on-demand dan seluruh resource di-dispose saat
  pindah rute.
- **Ganti kata sandi** — di halaman Pengaturan dengan validasi keamanan:
  minimal 8 karakter, huruf + angka/karakter khusus, konfirmasi cocok, dan
  tidak sama dengan kata sandi lama (`POST /api/auth/password`).
- **4 agen spesialis** — House Planning, Cost Estimation, Budget Optimization,
  dan Quality Assurance.
- **15 tool deterministik** — kalkulasi area, kebutuhan material, harga
  supplier, validasi spesifikasi, penyusunan RAB/timeline, dan lainnya.
- **Construction Knowledge Engine (RAG)** — indeks lokal dokumen PUPR/AHSP,
  pencarian hybrid (embedding e5-small + BM25 SQLite FTS5), metadata sumber
  (halaman, tahun, kode, satuan, lokasi), dan lookup kode pekerjaan.
- **LLM + fallback** — agen memakai model OpenAI-compatible (llama.cpp/Qwen),
  dengan *circuit breaker* dan fallback deterministik bila LLM gagal/timeout.
- **Human-in-the-loop** — approval anggaran, kualitas, dan validasi akhir RAB
  dengan pertanyaan kontekstual (bukan template berulang), opsi
  setujui/sesuaikan/tolak, kolom catatan keputusan, dan riwayat audit; approval
  lama dari analisis sebelumnya ditandai `superseded` saat analisis baru agar
  tidak menumpuk.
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
  │  TypeScript + esbuild → /dist statis + GSAP (vendored) + Three.js (vendor, lazy chunk)
  ▼
Frontend statis ──(dev: http://host:4000/api)──┐
  │                                           ▼
  │                                   Express API (Node 24+)
  │                                     ├── JWT auth + rate limit
  │                                     ├── projects / wizard / files / floors (denah)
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

Detail: [`docs/TAHAP4.md`](docs/TAHAP4.md) (login, ganti kata sandi, denah,
3D), [`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md),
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
| Frontend | TypeScript (strict) + esbuild, CSS design system, GSAP 3.12.5 + ScrollTrigger (vendored), Three.js r160 (vendored, lazy chunk) |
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
| 6 | Tahap 3 — Infrastruktur AI & Admin | Antrean AI in-process, kuota harian per pengguna, peran user/demo/admin, dashboard admin + monitoring, nginx timeout 480 s, Docker Compose root satu perintah. |
| 7 | Tahap 4 — UI/UX, akun & visualisasi | Redesign login, ganti kata sandi dengan validasi keamanan, tab Denah (generate otomatis + kustomisasi 2D interaktif), visualisasi 3D Three.js lazy-loaded, bundle di-split (app 269 KB + chunk 3D terpisah), README diperbarui. |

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

### Backend (`backend/.env`)

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `PORT` | `4000` | Port API |
| `NODE_ENV` | `development` | `production` saat deploy |
| `JWT_SECRET` | dev secret | **Wajib diganti** di produksi (min. 32 karakter) |
| `JWT_EXPIRES_IN` | `7d` | Masa berlaku token |
| `DATABASE_PATH` | `./data/rumah-tumbuh.db` | Lokasi SQLite |
| `UPLOAD_DIR` | `./uploads` | Folder unggahan |
| `APP_ORIGIN` | `*` | Origin CORS (dev) |
| `AI_BASE_URL` | `http://127.0.0.1:1234/v1` | Endpoint OpenAI-compatible |
| `AI_API_KEY` | — | API key LLM |
| `AI_MODEL` | `qwen3.5-4b` | Nama model (harus cocok `/v1/models`) |
| `AI_TIMEOUT_MS` | `180000` | Timeout satu panggilan LLM |
| `AI_NARRATION_TIMEOUT_MS` | `180000` | Timeout narasi specialist |
| `ANALYSIS_BUDGET_MS` | `300000` | Batas total satu analisis |
| `AI_MAX_STEPS` | `3` | Maksimum langkah tool-calling per agen |
| `AGENT_MODE` | `auto` | `auto` / `llm` / `deterministic` |
| `ADMIN_EMAILS` | — | Email yang dipromosikan jadi admin saat startup |

### Docker Compose (root)

File [`docker-compose.yml`](docker-compose.yml) menjalankan **web + backend +
AI** dengan satu perintah `docker compose up -d`. Service `inference` memilih
GPU (Vulkan) atau CPU-only secara otomatis dari `/dev/dri` host, dan service
`model-init` mengunduh model GGUF dari Hugging Face bila belum ada. Backend
memanggil AI lewat network internal (alias `inference`), jadi tidak perlu
konfigurasi tambahan. `backend/.env` opsional; tanpa file itu `JWT_SECRET`
dibuat otomatis dan disimpan di volume data. Nilai lain dapat diatur lewat
environment shell atau `--env-file` (mis. `.env.docker.example`):

| Variabel | Default | Keterangan |
| --- | --- | --- |
| `WEB_PORT` | `8235` | Port publik web (nginx) |
| `AI_BASE_URL` | `http://inference:5000/v1` | Endpoint LLM untuk container backend |
| `AI_MODEL` | `qwen3.5-4b-pupr-lora` | Model yang disajikan layanan AI |
| `INFERENCE_API_TOKEN` | — | Bearer token opsional untuk `/v1/*` |
| `ADMIN_EMAILS` | — | Bootstrap admin |
| `LLAMA_CPU_THREADS` | `24` | Jumlah thread saat berjalan CPU-only |
| `LLAMA_SLEEP_IDLE_SECONDS` | `300` | Lepas model dari VRAM setelah idle (detik) |
| `RENDER_GID` / `VIDEO_GID` | `987` / `983` | GID host untuk akses GPU `/dev/dri` |

## Pengujian

### Backend (wajib sebelum commit)

```bash
cd backend
npm test          # 202 test, tidak memanggil LLM asli
```

Test memakai `DATABASE_PATH=:memory:` dan `AGENT_MODE=deterministic`. Cakupan:
health check, auth guard, alur proyek → analisis deterministik → approval →
budget/timeline, validasi input, loop tool calling dengan mock LLM, fallback
output LLM tidak valid, dashboard, liveness, knowledge engine, specialist,
orchestrator, export RAB, dokumen, antrean/kuota AI, admin, ganti kata sandi,
dan generator/API denah (`tests/tahap4.test.js`).

### Frontend

```bash
cd frontend
npm run typecheck   # tsc --noEmit (strict)
npm run build       # esbuild → dist/app.js + dist/chunks/ + styles.css
npm run check       # typecheck + build
```

### Uji browser (E2E)

Ada di `frontend/e2e/` sebagai paket terpisah (`planning`, `orchestrator`,
`tahap4`). Butuh server hidup:

```bash
cd frontend/e2e
npm install
npm run install:browsers
BASE_URL=http://localhost:8235 npm test
```

Di host yang tidak bisa menjalankan Chromium (mis. tanpa `libasound2`),
jalankan lewat image Playwright:

```bash
docker run --rm --network host \
  -v "$PWD/frontend/e2e:/e2e" -w /e2e \
  -e BASE_URL=http://localhost:8235 \
  mcr.microsoft.com/playwright:v1.66.0-jammy \
  node --test --test-concurrency=1 ./tahap4.e2e.mjs
```

`tahap4.e2e.mjs` menguji redesign login (termasuk toggle kata sandi di
desktop/mobile), penolakan kata sandi lama salah di Pengaturan, serta tab
Denah: generate otomatis, tambah ruang + simpan, dan canvas 3D yang bisa
di-orbit.

## Menjalankan di Server (Docker)

Panduan rinci dan troubleshooting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
Arsitektur produksi: browser → nginx (`:80` di container) → `/api` → backend
Express → SQLite/LLM. Hanya port web yang dibuka ke luar; backend tidak
di-expose.

### 1. Prasyarat server

- Docker Engine 24+ dan Docker Compose v2 (`docker compose version`).
- Git.
- Port web yang akan dipakai (default `8235`) terbuka di firewall.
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

Catatan: `docker-compose.yml` root sudah men-set `AI_BASE_URL`/`AI_MODEL`
menuju service **inference** internal (`http://inference:5000/v1`), jadi nilai
LLM di `backend/.env` terutama dipakai saat menjalankan backend di luar Docker.
Service `inference` memilih GPU (Vulkan) atau CPU-only secara otomatis dari
node `/dev/dri` host; jalur manual/eksperimental di `inference/` tetap tersedia
(lihat `docs/INFERENCE_SERVICE.md`).

Nilai minimum untuk produksi:

```env
NODE_ENV=production
JWT_SECRET=ganti-dengan-string-acak-panjang
APP_ORIGIN=*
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
WEB_PORT=8235
```

`WEB_PORT` adalah port publik di server (default di `.env.docker.example`).
Port internal nginx tetap `80` dan backend tetap `4000` (hanya di jaringan
Docker).

### 4. Build dan jalankan

Cara termudah (Cukup satu perintah):

```bash
docker compose up -d          # GPU/CPU dipilih otomatis + model diunduh
docker compose up -d --build  # setelah update kode
```

`./up.sh` (atau `./up.sh --build`, `./up.sh down`) adalah pembungkus singkat
opsional dengan progres unduhan model.

Cek status dan log:

```bash
docker compose ps
docker compose logs -f backend
docker compose logs -f inference
```

Tanpa `--env-file` juga bisa selama root `.env` berformat `KEY=VALUE`.

Cek kesehatan:

```bash
curl http://localhost:8235/api/health
curl http://localhost:8235/api/live
```

Buka:

- Web: `http://<IP-SERVER>:8235`
- Swagger: `http://<IP-SERVER>:8235/api/docs`
- Login demo: `demo@rumahtumbuh.ai` / `demo123`

Buka firewall (contoh UFW):

```bash
sudo ufw allow 8235/tcp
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
  reverse_proxy 127.0.0.1:8235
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
| Tab Denah kosong / "Denah tidak dapat dimuat" | Pastikan `/api/projects/:id/floors` merespons 200; backend lama tanpa `routes/floors.js` harus di-rebuild |
| Tombol **Lihat 3D** gagal | Butuh WebGL. Browser/GPU headless tanpa WebGL menampilkan pesan; chunk 3D diunduh saat tombol pertama ditekan |
| Build web gagal `Could not resolve "three"` | `frontend/Dockerfile` harus `COPY vendor ./vendor` sebelum `npm run build` (alias esbuild mengarah ke `vendor/three.module.min.js`) |
| `Cannot find module 'three'` di `tsc` | Pastikan `src/three.d.ts` ada; tidak perlu memasang `@types/three` |

## Struktur Repo

```text
frontend/
  index.html                shell SPA + sprite SVG + boot screen
  src/main.ts               bootstrap, guard sesi, dispatch rute
  src/router.ts             History API routing
  src/lifecycle.ts          registry cleanup per rute (timer/poll/animasi)
  src/api.ts                klien fetch bertipe + JWT + timeout
  src/types.ts              tipe data API (termasuk FloorPlan/FloorRoom)
  src/animations.ts         GSAP context, animasi halaman & landing
  src/components/           brand, ui, orchestrator, floorplan, viewer3d
  src/pages/                landing, login, dashboard, projects, project-detail,
                            agents, planning, budget, timeline, settings, admin
  src/styles/               design system CAT (base/shell/components/pages/landing/responsive)
  src/three.d.ts            deklarasi minimal Three.js (typecheck strict)
  vendor/                   GSAP + ScrollTrigger + three.module.min.js (vendored)
  scripts/build.mjs         esbuild (splitting: app + chunk 3D lazy)
  e2e/                      uji browser Playwright (paket terpisah)
backend/
  src/server.js             bootstrap Express + mount route
  src/db.js                 schema SQLite + seed + migrasi kolom
  src/routes/               auth, projects, floors, files, analyses, knowledge,
                            tools, specialists, orchestrator, planning, ai, admin, misc
  src/ai/                   orchestrator, pipeline, rag, specialists, llm, queue, tools
  src/construction/         calculator deterministik + floors.js (generator denah)
  src/knowledge/            Knowledge Engine (embedder, dataset, store, retrieve)
  src/export/               penulis XLSX + export RAB
  src/planning/             prompt-to-form
  src/docs/openapi.js       spesifikasi Swagger
  tests/                    test API, tahap 2/3/4, specialists, orchestrator, knowledge
  Dockerfile
inference/                  FastAPI/ROCm inference service (Qwen3.5-4B + LoRA)
docs/                       arsitektur, API, HITL, knowledge engine, tools, deployment
references/                 prototipe UI/UX asli dan dokumen referensi
AGENTS.md                   handoff & catatan untuk AI agent berikutnya
docker-compose.yml          web + backend (+ inference GPU via profil opt-in)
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
- **Denah adalah tata letak blok (strip layout), bukan gambar arsitek.** Ruang
  tidak berbentuk L atau memiliki bukaan; generator hanya menempatkan pita
  berukuran sesuai luas. Lantai di atas lantai 1 disalin dari lantai 1 saat
  pertama dibuat (bisa dikustomisasi terpisah). Jenis pondasi tidak dimodelkan
  karena data proyek tidak memuat desain pondasi.
- **Kustomisasi denah belum mengubah angka RAB.** Denah disimpan terpisah di
  tabel `project_floors`; volume dan harga tetap dari take-off/RAB
  deterministik. Menyambungkan perubahan denah ke perhitungan butuh aturan
  konversi geometri → volume pekerjaan yang belum ada.
- **3D adalah sketsa massa & partisi ruang, bukan render arsitektural.** Tidak
  ada material PBR, bayangan real-time, tekstur, atau bukaan pintu/jendela 3D;
  tujuannya memberi konteks ruang lantai terpilih. Perangkat tanpa WebGL akan
  melihat pesan kegagalan, bukan crash.
- Gambar kerja tersedia langsung sebagai **PDF vektor** (terpisah dari Excel
  RAB; skematik, monokrom, dengan kop gambar dan daftar ruang); rencana
  lanjutan: ekspor PDF RAB, denah dengan bukaan/pintu nyata, kolaborasi
  tim, notifikasi email, dan marketplace kontraktor.

## Lisensi & Kredit

Apache-2.0 license. Dibangun dengan Express, GSAP, dan model Qwen yang dijalankan
melalui llama.cpp. Lihat `package.json` dan `frontend/vendor/` untuk detail
dependensi.

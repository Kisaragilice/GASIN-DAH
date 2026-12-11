# AGENTS.md — Handoff untuk AI Agent

Dokumen ini untuk **AI coding agent berikutnya** (atau developer baru) yang
melanjutkan proyek ini di server. Baca file ini lebih dulu, lalu dokumen yang
disebut di bagian “Baca Dulu”.

## Status Proyek

- Nama: **Rumah Tumbuh AI** — asisten perencanaan rumah dengan 4 agen AI.
- Branch aktif: `main`.
- Tahap 1–4 selesai: frontend, backend, AI orchestration, integrasi, Docker.
- Commit terakhir saat handoff: `1d6db20` (Stage 4). Dokumen ini ditambahkan
  setelahnya.
- Kondisi saat handoff: seluruh test backend lulus (6/6), UI sudah diuji
  headless, dan stack Docker sudah diuji jalan.
- Folder `prompts/` **sudah tidak dipakai** dan diabaikan Git. Jangan
  mengembalikannya ke repo.

## Baca Dulu

| File | Isi |
| --- | --- |
| [`README.md`](README.md) | Gambaran produk, cara jalan, deployment, port |
| [`docs/AGENT_ARCHITECTURE.md`](docs/AGENT_ARCHITECTURE.md) | Alur 4 agen & orkestrator |
| [`docs/TOOL_SPECS.md`](docs/TOOL_SPECS.md) | 15 tool deterministik |
| [`docs/HUMAN_IN_THE_LOOP.md`](docs/HUMAN_IN_THE_LOOP.md) | Approval & keputusan manusia |
| [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) | Endpoint dan format respons |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment, backup, HTTPS, troubleshooting |
| [`docs/COMPETITION.md`](docs/COMPETITION.md) | Checklist lomba & skrip demo |
| [`backend/README.md`](backend/README.md) | Detail backend dan env |
| [`frontend/README.md`](frontend/README.md) | Integrasi frontend dan file |

## Peta File Penting

```text
backend/src/server.js              bootstrap Express + route mounting
backend/src/config.js              semua env & default
backend/src/db.js                  schema SQLite + seed demo
backend/src/http.js                envelope sukses/error
backend/src/middleware/auth.js     verifikasi JWT
backend/src/routes/projects.js     proyek, wizard, analyze, budget, timeline
backend/src/routes/analyses.js     detail analisis, tool trace, approval
backend/src/routes/misc.js         health, live, dashboard, notifications, meta
backend/src/ai/orchestrator.js     lifecycle analisis + loop LLM + fallback
backend/src/ai/agents.js           4 agen: prompt, tools, fallback
backend/src/ai/tools.js            registry 15 tool deterministik
backend/src/ai/llm.js              klien OpenAI-compatible + timeout
backend/src/docs/openapi.js        spesifikasi Swagger

frontend/index.html                shell dashboard + modal
frontend/app.js                    seluruh integrasi UI ↔ API
frontend/api.js                    klien fetch + JWT
frontend/config.js                 deteksi base API dev/produksi
frontend/animations.js             GSAP untuk elemen statis saja
frontend/styles.css                token, komponen, state dinamis

docker-compose.yml                 web (nginx) + backend + volume
frontend/nginx.conf                serve statis + proxy /api → backend:4000
backend/Dockerfile                 image Node 24
frontend/Dockerfile                image nginx
```

## Menjalankan

### Development (laptop)

```bash
# backend
cd backend
cp .env.example .env        # sekali; isi AI_BASE_URL/AI_API_KEY/AI_MODEL
npm install
npm start                   # http://localhost:4000

# frontend (terminal lain)
cd frontend
python3 -m http.server 5500 --bind 0.0.0.0
# http://localhost:5500
```

`frontend/config.js` otomatis memakai `http://<host>:4000/api` pada port 5500.
Restart backend setelah mengubah `.env`.

### Docker (server / laptop ini)

```bash
cp backend/.env.example backend/.env   # isi secret + LLM
cp .env.docker.example .env            # WEB_PORT (default 8080)
docker compose up -d --build
docker compose ps
```

Cek:

```bash
curl http://localhost:8080/api/live
curl http://localhost:8080/api/health
```

Jika root `.env` berisi catatan bebas (bukan `KEY=VALUE`), Compose gagal dengan
`key cannot contain a space`. Gunakan:

```bash
WEB_PORT=8090 docker compose --env-file .env.docker.example up -d --build
```

Catatan laptop dev saat handoff: stack berjalan di **port 8090** karena 8080
dipakai project lain. Di server, cek dulu port yang bebas.

### Port

- Web publik: `WEB_PORT` di root `.env` (default `8080`) → ganti lalu
  `docker compose up -d`.
- Backend internal: `4000`, tidak di-expose. Jangan ubah kecuali juga mengubah
  `docker-compose.yml` dan `frontend/nginx.conf`.
- Dev: frontend `5500`, backend `4000`.

## Perintah Penting

```bash
# test backend (wajib sebelum commit)
cd backend && npm test

# cek sintaks frontend
cd frontend
for f in config.js utils.js api.js app.js animations.js; do node --check "$f"; done

# log & status docker
docker compose --env-file .env.docker.example ps
docker compose --env-file .env.docker.example logs -f backend

# update di server
git pull
docker compose up -d --build
```

Test backend memakai `DATABASE_PATH=:memory:` dan `AGENT_MODE=deterministic`;
tidak memanggil LLM asli.

## Konvensi Kode

- Frontend **tanpa framework/build step**: HTML + CSS + JS vanilla + GSAP
  vendored. Jangan menambah bundler tanpa alasan kuat.
- Semua respons API memakai envelope:
  `{ success, data, message, timestamp }`; error:
  `{ success: false, error: { code, message, details? } }`.
- Route backend memakai `wrap()`, validasi Zod, dan prepared statement SQLite.
- Tool baru: daftarkan di `backend/src/ai/tools.js`, tambahkan ke agen di
  `agents.js`, dokumentasikan di `docs/TOOL_SPECS.md`, dan tambahkan test.
- Perubahan endpoint wajib memperbarui `backend/src/docs/openapi.js`.
- Jangan menaruh data dinamis ke `animations.js`; animasi hanya untuk elemen
  statis. Konten dinamis memakai transisi CSS agar aman saat re-render.
- Pertahankan `prefers-reduced-motion`, fallback tanpa GSAP, label ARIA, dan
  modal yang bisa ditutup.
- Bahasa UI dan dokumentasi: Indonesia. Kode/identifier: Inggris.

## Aturan Secret & Keamanan

- **Jangan pernah commit** `.env`, `backend/.env`, API key, token, atau data
  pengguna. `.gitignore` sudah menutup `.env`, database, dan upload.
- `JWT_SECRET` wajib diganti di produksi (`openssl rand -hex 32`).
- Jangan expose port LLM (`1234`) ke internet; cukup jaringan internal.
- Jangan jalankan `docker compose down -v` tanpa backup — volume berisi SQLite
  dan upload.
- Akun demo (`demo@rumahtumbuh.ai` / `demo123`) hanya untuk demo; nonaktifkan
  atau ganti password jika publik.
- Jangan force-push `main` dan jangan menulis ulang history tanpa instruksi.

## Batasan & Masalah yang Diketahui

1. **LLM bisa timeout** pada model 4B. Orkestrator memakai circuit breaker:
   jika satu agen gagal, agen berikutnya langsung deterministik
   (`llmDisabled = true`). Ini disengaja. Jika ingin setiap agen mencoba LLM,
   ubah `backend/src/ai/orchestrator.js` dan uji ulang.
2. **Validasi output LLM** hanya skema minimum. Output aneh tetap bisa lolos
   jika field wajib terisi; pertimbangkan validasi lebih ketat.
3. **Timeline** awalnya 0% sampai ada update progres lewat
   `POST /api/projects/:id/timeline/update`.
4. **UI belum punya upload file**, meski endpoint backend tersedia.
5. **Belum ada ekspor PDF**, peta interaktif, atau halaman detail terpisah.
6. **SQLite** cukup untuk satu server/demo; belum multi-tenant.
7. **Harga material** masih katalog seed, bukan API supplier real-time.
8. **Root `.env` di laptop dev** berisi catatan bebas dan membuat Compose biasa
   gagal. Jangan hapus tanpa konfirmasi; gunakan `--env-file`.
9. **Docker tidak hot reload**. Setelah mengubah kode, rebuild:
   `docker compose up -d --build`.
10. **Test browser belum otomatis** di repo. Jika menambah fitur UI, uji manual
    atau tambahkan Playwright.

## Prioritas Pengembangan Berikutnya

Urutan yang disarankan:

1. **Stabilitas LLM**: timeout per agen, retry terkontrol, dan opsi streaming
   (SSE) agar UI tidak perlu polling.
2. **Upload dokumen di UI**: gunakan endpoint `POST /api/projects/:id/files`
   yang sudah ada, tampilkan daftar file dan validasi tipe/ukuran.
3. **Ekspor PDF** RAB/denah/laporan QA untuk kebutuhan demo dan pengguna.
4. **Harga material nyata** per kota + riwayat harga; ganti katalog seed.
5. **Test end-to-end** (Playwright) untuk login → wizard → analisis →
   approval.
6. **PostgreSQL** dan migrasi bila akan dipakai lebih dari satu server.
7. **Observability**: log terstruktur, request ID, metrik durasi agen.
8. **Keamanan produksi**: nonaktifkan akun demo, HTTPS, rotasi secret,
   pembatasan rate per pengguna.

## Definition of Done

Sebelum commit:

- [ ] `cd backend && npm test` lulus.
- [ ] `node --check` untuk file frontend yang diubah.
- [ ] UI diuji di browser (login, proyek, analisis/approval bila relevan).
- [ ] `docker compose build` (atau `up -d --build`) berhasil jika menyentuh
      Docker/nginx/env.
- [ ] Dokumentasi terkait diperbarui (`README`, `docs/`, `AGENTS.md`).
- [ ] Tidak ada secret/data baru yang ikut ter-stage (`git status`, `git diff`).
- [ ] Commit kecil dan pesan jelas, mis. `fix(ui): ...`, `feat(api): ...`.

## Checklist Handoff di Server

1. `git status` bersih; `git log --oneline -5` sesuai harapan.
2. `cp backend/.env.example backend/.env` lalu isi secret & LLM.
3. `cp .env.docker.example .env` lalu set `WEB_PORT`.
4. `docker compose up -d --build`; tunggu status `healthy`.
5. `curl http://localhost:$WEB_PORT/api/live` → `status: ok`.
6. `curl http://localhost:$WEB_PORT/api/health` → database & LLM sesuai.
7. Login demo di browser; buat satu proyek dan jalankan analisis.
8. Catat port final dan IP server di laporan handoff.
9. Backup volume sebelum perubahan besar.

Jika ada konflik antara dokumen ini dan kode, **kode adalah sumber kebenaran**;
perbarui dokumen setelah memverifikasi.

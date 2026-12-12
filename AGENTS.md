# AGENTS.md — Handoff untuk AI Agent

Dokumen ini untuk **AI coding agent berikutnya** (atau developer baru) yang
melanjutkan proyek ini di server. Baca file ini lebih dulu, lalu dokumen yang
disebut di bagian “Baca Dulu”.

## Status Proyek

- Nama: **Rumah Tumbuh AI** — asisten perencanaan rumah dengan 4 agen AI.
- Branch aktif: `main`.
- Tahap 1–4 selesai: frontend, backend, AI orchestration, integrasi, Docker.
- Commit terakhir saat handoff: `3f76d1b` (docs server/port + `AGENTS.md`).
- Kondisi saat audit (12 Des 2026): test backend lulus **6/6**, UI pernah diuji
  headless, stack Docker pernah diuji jalan.
- Folder `prompts/` **sudah tidak dipakai** dan diabaikan Git. Jangan
  mengembalikannya ke repo.
- `graphify-out/` (hasil audit graph) saat ini **untracked**. Lihat bagian
  “Working Tree” sebelum commit.

## Arah Pengembangan Aktif (12 Des 2026)

Instruksi pemilik proyek mengubah prioritas. Patuhi ini sebelum rencana lama:

1. **Fokus non-AI dulu.** Jangan mengerjakan integrasi AI lebih lanjut
   (orkestrator, prompt, tool, LLM) sampai ada instruksi lanjutan. Kode AI
   yang ada dipertahankan dan tidak boleh rusak.
2. **Redesain UI/UX bertema CAT** (Caterpillar): kuning = aksen utama, hitam =
   kontras/elemen visual, putih = dasar. Kesan: modern, profesional, kokoh,
   terpercaya.
3. **Rapikan navigasi/menu**: hierarki, konsistensi komponen, responsivitas,
   tipografi, spacing, UX. **✅ SELESAI** - Sistem navigasi SPA sudah diimplementasikan.
4. **TypeScript = standar frontend.** Migrasi dari vanilla JS harus
   direncanakan; lihat batasan di bawah.
5. **GSAP** hanya untuk animasi/interaksi yang perlu, dengan lifecycle bersih
   (tanpa memory leak).
6. **Audit & optimasi backend** (performa + implementasi).
7. Jangan mengambil keputusan besar / mengubah fitur utama tanpa arahan.
   Jangan menghapus kode, fitur, dokumen, atau info teknis yang masih relevan.
8. **Instruksi pemilik terpotong** pada bagian 4 setelah kata "Periksa …".
   Jangan menebak; minta kelengkapan instruksi sebelum mengerjakan item itu.

## Audit Baseline (12 Des 2026)

Kondisi terukur sebelum perubahan apa pun:

- **Frontend**: vanilla JS tanpa build step. `index.html` (494 baris), `app.js`
  (1.160 baris), `styles.css` (752 baris), `api.js` (173), `utils.js` (146),
  `config.js` (30), `animations.js` (119). GSAP + ScrollTrigger di-vendor di
  `frontend/vendor/`. Tidak ada `package.json`, `tsconfig`, atau tipe.
- **Navigasi bermasalah**: tautan sidebar `#planning` dan `#settings` tidak
  memiliki elemen target; `#agents` dan `#timeline` adalah bagian dalam satu
  halaman, bukan halaman terpisah. Breadcrumb hanya diperbarui saat detail
  proyek dibuka; selain itu selalu “Dashboard”. Ini sumber kesan menu
  “berantakan”.
- **Halaman**: satu halaman panjang berisi hero (`#dashboard`), stats, split
  agen/timeline, split budget/aktivitas, proyek, wizard. Belum ada routing
  per-halaman.
- **Backend**: Express 4 + `node:sqlite` (`DatabaseSync`), JWT, Zod, multer,
  express-rate-limit, Swagger. Modul inti: `server.js`, `config.js`, `db.js`,
  `routes/*`, `ai/*`. `express.json` limit 1 MB.
- **Database**: SQLite, schema di `backend/src/db.js`, seed demo.
- **Test**: `backend/tests/api.test.js`, 6 test, semuanya lulus pada audit.
- **Risiko regresi utama**: `app.js` memegang seluruh integrasi UI–API dan
  selektor DOM langsung; migrasi TypeScript harus menjaga ID/struktur HTML
  atau memperbarui keduanya bersamaan.
- **Temuan graphify**: god node `getDb()`, `loadDashboard()`, `runAnalysis()`;
  `app.js` (Frontend App Logic) kohesi rendah (0.124) → kandidat dipecah saat
  migrasi TS. Banyak edge “GSAP internals” adalah artefak fungsi minified
  (`r()`, `s()`, `Bc()`), bukan arsitektur aplikasi. Graph dibangun dari commit
  `3f76d1b`; jalankan `graphify update .` setelah perubahan struktur.

### Temuan audit yang belum diperbaiki

Frontend:

1. `stopPolling()` tidak efektif: `state.pollTimer` tidak pernah di-set, dan
   `pollAnalysis()` memakai loop `sleep`. Logout tidak membatalkan polling
   yang sedang berjalan (bisa sampai 3 menit).
2. Modal tidak punya *focus trap* dan tidak mengembalikan fokus ke pemicu
   setelah ditutup.
3. `index.html` memakai navigasi anchor; `#planning` dan `#settings` tanpa
   target. Breadcrumb statis.
4. `animations.js` tidak menyimpan referensi tween/ScrollTrigger untuk
   `kill()`; aman untuk elemen statis, tetapi perlu lifecycle saat konten
   dinamis mulai dianimasikan.

Backend:

1. `node:sqlite` (`DatabaseSync`) sinkron → memblokir event loop saat query
   berat/analisis. Cukup untuk demo satu server, bukan untuk konkurensi tinggi.
2. Index minim: hanya 5 index. Belum ada index untuk
   `notifications(user_id, is_read)`, `project_files(project_id)`,
   `projects(status)`, `approvals(status)`, `analysis_results(status)`.
3. Belum ada `helmet`, belum ada transaksi DB untuk operasi multi-tulis,
   belum ada request ID/log terstruktur.
4. `JWT_SECRET` punya fallback `dev-secret-ganti-di-produksi`; wajib di-override
   di produksi. CORS default `*` bila `APP_ORIGIN` kosong.
5. Pemeriksaan path upload memakai `startsWith()` (lemah terhadap prefiks
   serupa); `file_path` berasal dari DB sehingga risiko rendah, tapi sebaiknya
   diganti pemeriksaan relatif yang ketat.
6. Pesan error internal dikirim ke klien saat `NODE_ENV !== 'production'`
   (disengaja untuk debugging, jangan sampai aktif di produksi).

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

## Perbaikan Navigasi SPA (12 Des 2026)

**Status**: ✅ **SELESAI**

Perbaikan navigasi SPA telah diimplementasikan untuk mengatasi masalah navigasi yang sebelumnya berantakan:

### Yang Telah Diperbaiki

1. **Sistem routing berbasis hash**: 
   - Router di `frontend/app.js` dengan fungsi `router.navigate()` dan `handleHashChange()`
   - Support untuk back/forward browser (via hash change event)
   - URL hash: `#dashboard`, `#projects`, `#agents`, `#planning`, `#budget`, `#timeline`, `#settings`

2. **Event listener di setiap halaman SPA**:
   - Setiap halaman memiliki `bindPageNav()` yang meng-handle navigasi
   - `bindDashboard()`, `bindProjects()`, `bindAgents()`, `bindPlanning()`, `bindBudget()`, `bindTimeline()`, `bindSettings()`
   - Navigasi sidebar dan brand link berfungsi di semua halaman

3. **Breadcrumb dinamis**:
   - Breadcrumb diperbarui otomatis berdasarkan halaman aktif
   - Label berbeda untuk setiap halaman (Dashboard, Proyek, AI Agents, dll)

4. **Halaman terpisah untuk setiap menu sidebar**:
   - `frontend/pages/dashboard.html` - Dashboard utama
   - `frontend/pages/projects.html` - Daftar proyek
   - `frontend/pages/agents.html` - AI Agents
   - `frontend/pages/planning.html` - Perencanaan
   - `frontend/pages/budget.html` - Budget & RAB
   - `frontend/pages/timeline.html` - Timeline
   - `frontend/pages/settings.html` - Pengaturan
   - `frontend/pages/planning.html` - Perencanaan (layout master)

### Cara Kerja

1. Navigasi SPA menggunakan hash URL (`#dashboard`, `#projects`, dll)
2. Event listener `hashchange` mendeteksi perubahan URL
3. Router update navigation state dan breadcrumb secara otomatis
4. Event listener di sidebar mengarahkan ke hash yang sesuai

### Testing

Untuk test navigasi:
```bash
cd frontend
python3 -m http.server 5500 --bind 0.0.0.0
# http://localhost:5500
```

Pastikan backend juga berjalan:
```bash
cd backend
npm start
# http://localhost:4000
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

- Frontend saat ini **tanpa framework/build step**: HTML + CSS + JS vanilla +
  GSAP vendored. Target baru adalah **TypeScript**; jangan menambah bundler
  besar tanpa rencana migrasi yang disetujui. Selama transisi, setiap file
  Typescript harus punya `tsconfig` dan pipeline build yang jelas agar output
  statis tetap bisa dilayani nginx.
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

## Working Tree (per 12 Des 2026)

- `git status` bersih kecuali `graphify-out/` yang untracked.
- `graphify-out/` berisi `graph.html`, `GRAPH_REPORT.md`, `graph.json`,
  `cost.json`. Putuskan bersama pemilik apakah di-commit, di-`.gitignore`, atau
  dibuang. Jangan commit artefak ini diam-diam.
- `prompts/` ada di disk tetapi di-`.gitignore`; jangan dihapus tanpa konfirmasi.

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

## Perbaikan Navigasi SPA (12 Des 2026)

**Status**: ✅ Selesai

Perbaikan navigasi telah dilakukan untuk mengatasi masalah navigasi yang sebelumnya berantakan:

### Yang Telah Diperbaiki

1. **Halaman terpisah untuk setiap menu sidebar**:
   - `frontend/pages/dashboard.html` - Dashboard utama
   - `frontend/pages/projects.html` - Daftar proyek
   - `frontend/pages/agents.html` - AI Agents
   - `frontend/pages/planning.html` - Perencanaan
   - `frontend/pages/budget.html` - Budget & RAB
   - `frontend/pages/timeline.html` - Timeline
   - `frontend/pages/settings.html` - Pengaturan

2. **Sistem routing sederhana berbasis hash**:
   - Routing tanpa reload halaman menggunakan `window.location.hash`
   - Router di `frontend/app.js` dengan fungsi `router.navigate()` dan `handleHashChange()`
   - Support untuk back/forward browser (via hash change event)

3. **Navigasi sidebar yang aktif**:
   - Event listener untuk setiap `.nav-item` di semua halaman
   - Brand link navigasi kembali ke dashboard
   - State management untuk highlight halaman aktif

4. **Breadcrumb dinamis**:
   - Breadcrumb diperbarui otomatis berdasarkan halaman aktif
   - Label berbeda untuk setiap halaman (Dashboard, Proyek, AI Agents, dll)

### Cara Kerja

1. Navigasi SPA menggunakan hash URL (`#dashboard`, `#projects`, dll)
2. Event listener `hashchange` mendeteksi perubahan URL
3. Router update navigation state dan breadcrumb secara otomatis
4. Event listener di sidebar mengarahkan ke hash yang sesuai

### Testing

Untuk test navigasi:
```bash
cd frontend
python3 -m http.server 5500 --bind 0.0.0.0
# http://localhost:5500
```

Pastikan backend juga berjalan:
```bash
cd backend
npm start
# http://localhost:4000
```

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

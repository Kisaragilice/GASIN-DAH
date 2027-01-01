# Tahap 3 — AI Infrastructure & Admin Monitoring

## Ringkasan

- **Antrean AI** (`backend/src/ai/queue.js`): in-process queue dengan
  konkurensi default 1 (sesuai GPU 8 GB yang hanya satu generasi serentak),
  batas antrean `AI_QUEUE_MAX_PENDING` (default 20), timeout tunggu
  `AI_QUEUE_TIMEOUT_MS` (default 420 s), prioritas `admin > demo > user`,
  FIFO di dalam prioritas. Admin selalu langsung dijalankan tanpa menunggu
  antrean/slot dan tidak terkena batas antrean; demo didahulukan dari user
  biasa. Error terklasifikasi: `AI_QUEUE_FULL` (503),
  `AI_QUEUE_TIMEOUT` (504). Setiap permintaan tercatat di tabel `ai_usage`.
- **Kuota harian per pengguna**: `AI_DAILY_LIMIT_USER` (30),
  `AI_DAILY_LIMIT_ADMIN` (0 = tanpa batas); akun demo selalu tanpa batas.
  Melebihi kuota → `429 AI_QUOTA_EXCEEDED`. Endpoint yang dibungkus:
  `POST /api/orchestrator/:projectId`, `POST /api/specialists/:name`,
  `POST /api/knowledge/ask`, `POST /api/projects/:id/analyze` dan
  `/analysis/re-run`.
- **Peran akun**: `user`, `demo`, `admin`. Akun demo seed ber-role `demo`.
  Admin dibuat lewat `npm run admin:create -- email "kata-sandi"` dan/atau
  dipromosikan saat login bila email ada di `ADMIN_EMAILS`.
  Registrasi publik untuk email demo/admin selalu ditolak (`409`); pesan login
  tetap generik; `/api/meta/llm` wajib login dan `base_url`/`models` hanya
  untuk admin; kredensial demo dihapus dari halaman login.
- **Dashboard admin** `/admin` + API `/api/admin/overview`, `/api/admin/users`,
  `/api/admin/logs`, `DELETE /api/admin/users/:id` (authRequired + adminOnly):
  status server & database, antrean AI per pengguna (nama/email, posisi, waktu
  tunggu, ringkasan `by_user`), hapus akun beserta data & berkas turunannya
  (pengaman: tidak bisa hapus diri sendiri / admin terakhir). Pembatalan
  permintaan antrean karena proyek/analisis dihapus dicatat `cancelled` + log
  `info`, bukan error.
  status model/inference/Knowledge Engine, antrean & permintaan aktif,
  penggunaan AI per pengguna, permintaan terbaru, log error & aktivitas.
- **Mode komputasi AI (CPU/GPU)**: dashboard admin menampilkan apakah layanan
  inference saat ini berjalan **GPU (Vulkan)** atau **CPU-only** berdasarkan
  status yang ditulis entrypoint inference (lihat `docs/INFERENCE_SERVICE.md`).
  Metrik VRAM tetap hanya ditampilkan bila dilaporkan service.
- **Metrik GPU/VRAM/RAM**: hanya ditampilkan bila inference service benar-benar
  melaporkannya di `/health` (`gpu`, `system`, `queue`). Proxy
  `inference/inference-proxy.py` (dipakai service `inference` root compose)
  membaca metrik nyata dari sysfs/proc: VRAM terpakai/total (`/sys/class/drm`),
  utilisasi GPU, suhu/daya, CPU host, RAM/swap, load, serta RSS/CPU/thread/
  uptime proses llama-server. Status tidur dibaca dari `/props` (`is_sleeping`).
  Bila service mati atau nilai tidak tersedia, UI/API menyatakan
  `available: false` — tidak ada klaim metrik karangan.
- **Kebijakan tahan-VRAM**: `PUT /api/admin/inference/idle-policy`
  `{ keep_loaded: boolean }` → proxy `POST /admin/idle-policy`. Saat aktif,
  proxy mengirim keep-alive inference minimal (1 token) sebelum batas idle
  sehingga model tidak dilepas; saat nonaktif, llama.cpp melepas model setelah
  `LLAMA_SLEEP_IDLE_SECONDS` (default 300 s). Kebijakan tersimpan di volume
  `gasin-dah-inference-status` (`/status/idle-policy.json`) agar tahan restart.
  `POST /api/admin/inference/unload` tetap ada tetapi proxy membalas `409`
  dengan alasan (llama.cpp hanya melepas lewat timer idle).
- **Pengguna online**: modul in-memory `backend/src/presence.js`. Setiap
  request terautentikasi (`authRequired`) memperbarui `last_seen`; frontend
  mengirim `POST /api/auth/heartbeat` tiap 15 detik saat tab terlihat dan
  memanggil `POST /api/auth/logout` saat keluar. Pengguna dianggap **online**
  bila aktif dalam 60 detik terakhir (`ONLINE_TTL_MS`). `/api/admin/overview`
  memuat `presence` (`total_users`, `online_count`, `online_users`, `users`);
  `/api/admin/users` dan `usage_per_user` membawa `online` + `last_seen_at`.
  Presence hanya per proses (restart backend mengosongkan status online sampai
  heartbeat berikutnya) — cukup untuk deployment single-server.
- **Dashboard admin `/admin`**: refresh otomatis tiap **5 detik**, tombol
  **Muat ulang** manual, kartu total pengguna & online, daftar pengguna online,
  status online/offline di samping nama pengguna (daftar pengguna & pemakaian),
  panel sumber daya ala btop (CPU/RAM/GPU-VRAM/proses inference), dan sakelar
  **Tahan model AI di VRAM**.
- **Komunikasi AI & timeout**: `LLMError.code` (`AI_TIMEOUT`, `AI_UNREACHABLE`,
  `AI_NOT_READY`, `AI_HTTP_ERROR`), pesan 503 inference lebih jelas,
  `LLMClient.inferenceHealth()`, timeout nginx dinaikkan ke 480 s (di atas
  timeout antrean/orchestrator), timeout klien orchestrator 450 s.
- **UI**: panel orchestrator kini mendukung pilihan tahap (`auto`, `all`,
  `stages`), panel "Panggil specialist langsung" di halaman AI Agents
  (`POST /api/specialists/:name`), kuota AI harian di sidebar, dan halaman
  `/admin` untuk admin.
- **Docker Compose**: root `docker-compose.yml` menjalankan `web` + `backend`
  (`docker compose --env-file .env.docker.example up -d --build`). Inference AI
  default adalah CPU-only (`inference/docker-compose.cpu.yml`) yang dijalankan
  terpisah dan terhubung lewat network internal `rumah-tumbuh-ai` dengan alias
  `inference` (`http://inference:5000/v1`), sehingga port inference tidak
  dipublikasikan ke host. Service `inference` GPU/ROCm di root compose bersifat
  opt-in (`--profile gpu-inference`) dan tidak boleh berjalan bersamaan dengan
  CPU/PyTorch/Vulkan.

## Pengujian

- `cd backend && npm test` — 262/262 lulus (termasuk test Tahap 3 di
  `backend/tests/tahap3.test.js` dan monitoring presence/kebijakan VRAM di
  `backend/tests/iterasi23.test.js`: antrean, kuota, privilege admin/demo/user,
  privasi akun, dashboard admin, log, klasifikasi timeout/503 LLM).
- `cd frontend && npm run check` — typecheck + build lulus.
- `docker compose --env-file .env.docker.example config -q` — konfigurasi valid.
- Endpoint monitoring tidak pernah mengembalikan `password_hash`, path
  filesystem model, atau data pengguna lain ke non-admin.

## Catatan operasional

- Antrean bersifat in-process: jika backend dijalankan lebih dari satu replika,
  antrean dan batas konkurensi perlu dipindah ke store bersama (mis. Redis).
- Kuota dihitung per hari UTC dari tabel `ai_usage` (status != `cancelled`).
- Inference `use_kernels=False` tetap wajib untuk RX 6600 XT (gfx1032).
- Untuk membuat admin: `cd backend && npm run admin:create -- admin@domain "password-panjang"`,
  lalu tambahkan email ke `ADMIN_EMAILS` bila ingin promosi otomatis saat login.

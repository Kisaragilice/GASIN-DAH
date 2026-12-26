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
  melaporkannya di `/health` (`gpu`, `system`, `queue` dari PyTorch/CUDA dan
  `/proc/meminfo`). Bila service mati atau nilai tidak tersedia, UI/API
  menyatakan `available: false` — tidak ada klaim metrik karangan.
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

- `cd backend && npm test` — 198/198 lulus (termasuk 8 test Tahap 3 di
  `backend/tests/tahap3.test.js`: antrean, kuota, privilege admin/demo/user,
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

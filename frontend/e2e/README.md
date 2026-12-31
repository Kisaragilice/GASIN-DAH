# Uji E2E (Fase 6, Tahap 1, Tahap 4)

Uji browser end-to-end untuk alur AI Orchestrator: login → proyek → orkestrasi →
hasil tiap specialist → riwayat/kelanjutan percakapan, di desktop (1440) dan
mobile (390), tanpa error console dan tanpa overflow horizontal.

Paket ini sengaja dipisah dari `frontend/package.json` agar `npm ci` di Docker
build frontend tidak mengunduh browser.

Berkas tes:

- `orchestrator.e2e.mjs` — alur Fase 6 (orkestrasi penuh) + guard rute privat.
- `planning.e2e.mjs` — Tahap 1: prompt dashboard → form dinamis (jenis bangunan
  bebas, ruang dinamis, kualitas kombinasi, prioritas ganda, timeline opsional,
  tanpa input anggaran) → proyek → hapus dengan konfirmasi nama, di 1440, 768,
  dan 390 px; plus sesi yang tetap hidup setelah kembali dari tab lain.
- `tahap4.e2e.mjs` — Tahap 4: halaman login (segmented Masuk/Daftar, toggle kata
  sandi) di 1440 dan 390 px; ganti kata sandi menolak sandi lama salah di
  Pengaturan; tab Denah (generate otomatis, tambah ruang, simpan, status
  terkustomisasi) dan canvas 3D yang bisa di-orbit; tanpa overflow horizontal.
- `engineering.e2e.mjs` — tab Rekayasa: menjalankan pipeline Engineering Engine
  dengan desain balok eksplisit, memeriksa status tahap, hasil deterministik,
  peringatan `safety_verified: false`, dan sinkronisasi gambar kerja di 1440
  dan 390 px.
- `showcase3d.e2e.mjs` — 3D Pameran di tab Denah: gaya rumah (atap miring),
  gedung (atap datar) untuk jenis "Sekolah …", dan bangunan lain (hall lengkung)
  untuk "Masjid …"; jumlah lantai dan bukaan fasad dipakai dari Building Model
  yang sama dengan gambar kerja (posisi, jumlah, ukuran, jendela/pintu), orbit/zoom,
  390 px tanpa overflow/error.
- `iterasi31.e2e.mjs` — landing mobile memakai sticky native (tanpa pin fixed)
  dan tahap scene maju saat scroll; proyek aktif terbawa lintas Perencanaan,
  Budget & RAB, dan Timeline di 390 px.

Catatan: `tahap4.e2e.mjs` menganggap error "Failed to load resource" (mis.
respons 422 dari uji kata sandi salah) sebagai bagian alur yang diharapkan dan
hanya menggagalkan tes pada error JavaScript nyata.

## Menjalankan

```bash
# 1. Server harus hidup (Docker atau dev)
docker compose --env-file .env.docker.example up -d --build

# 2. Pasang dependensi + browser (sekali)
cd frontend/e2e
npm install
npx playwright install chromium      # butuh ~130 MB

# 3. Jalankan
BASE_URL=http://localhost:8235 npm test
```

Bila host tanpa `libasound2` (Chromium gagal start dengan
`libasound.so.2: cannot open shared object file`), jalankan lewat image
Playwright resmi:

```bash
cd frontend/e2e
docker run --rm --network host -v "$PWD:/e2e" -w /e2e \
  -e BASE_URL=http://localhost:8235 \
  mcr.microsoft.com/playwright:v1.66.0-jammy \
  bash -lc "node --test --test-concurrency=1 ./*.e2e.mjs"
```

Versi image harus sama dengan `playwright` di `package.json`; kalau berbeda,
Chromium tidak ditemukan.

Variabel lingkungan: `BASE_URL`, `E2E_EMAIL`, `E2E_PASSWORD`.
Default memakai akun demo. Tes membuat proyek baru sendiri; tes hapus proyek
menghapus proyek yang ia buat sendiri, bukan data lama.

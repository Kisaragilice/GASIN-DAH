# Rumah Tumbuh AI — Frontend

Frontend dashboard yang terhubung ke backend: autentikasi, proyek, wizard,
analisis 4 agen, RAB, timeline, approval human-in-the-loop, dan notifikasi.
Dibangun dengan **HTML + CSS + JavaScript murni + GSAP 3.12.5** (tanpa framework
atau build step). GSAP dan ScrollTrigger di-vendor di `vendor/`.

## Menjalankan

Backend harus berjalan lebih dulu (lihat `../backend/README.md`).

```bash
cd frontend
python3 -m http.server 5500 --bind 0.0.0.0
# buka http://localhost:5500
```

`config.js` memilih base API secara otomatis:

| Disajikan dari | Base API |
| --- | --- |
| `localhost:5500` (dev) | `http://<host>:4000/api` |
| `file://` | `http://localhost:4000/api` |
| Origin lain (nginx produksi) | `/api` (same-origin) |

Override manual bila perlu:

```html
<script>window.RT_CONFIG = { API_BASE: 'https://api.example.com' };</script>
<script src="config.js"></script>
```

## File

| File | Isi |
| --- | --- |
| `index.html` | Shell dashboard, hero, statistik, agen, timeline, budget, aktivitas, grid proyek, wizard, modal approval & auth. |
| `styles.css` | Token desain, komponen, modal, toast, state dinamis, auth, responsive, dan `prefers-reduced-motion`. |
| `config.js` | Deteksi base URL API untuk dev/produksi. |
| `api.js` | Klien fetch + penyimpanan JWT, error terstruktur, dan timeout. |
| `app.js` | Seluruh integrasi: sesi, dashboard, render proyek/agen/timeline/RAB, wizard, polling analisis, approval, notifikasi, pencarian, filter. |
| `utils.js` | Helper query, format `id-ID`, toast, animasi angka, debounce. |
| `animations.js` | GSAP untuk elemen statis: preloader, hero entrance, reveal saat scroll. |
| `vendor/` | GSAP + ScrollTrigger 3.12.5. |
| `favicon.svg` | Ikon aplikasi. |
| `nginx.conf` | Sajikan aset statis dan proxy `/api/` ke backend. |
| `Dockerfile` | Image nginx untuk deployment. |

## Alur Integrasi

1. **Sesi** — token JWT di `localStorage`; `GET /api/auth/me` memvalidasi sesi
   saat halaman dibuka. Tanpa sesi, modal login tampil dan dashboard memakai
   empty state.
2. **Dashboard** — `GET /api/dashboard` + `GET /api/projects` +
   `GET /api/notifications` dimuat paralel.
3. **Pilih proyek** — `GET /api/projects/:id` dan
   `GET /api/projects/:id/analysis` mengisi kartu agen, timeline, dan RAB.
4. **Wizard** — `POST /api/projects` lalu `POST /api/projects/:id/analyze`.
   UI melakukan polling `GET .../analysis` sampai status tidak lagi
   `queued`/`running`.
5. **Approval** — `GET /api/analyses/:id/approvals` dan
   `POST /api/analyses/:id/approvals/:approvalId/decision`, dengan dukungan
   beberapa keputusan berurutan.
6. **Notifikasi** — lonceng mengambil daftar, menampilkan toast, lalu
   `POST /api/notifications/read-all`.

Analisis bisa memakan puluhan detik pada model lokal. Indikator agen, pill
status, dan tombol approval memberi umpan balik selama proses berjalan.

## Animasi & Aksesibilitas

- Preloader, hero entrance, dan reveal kartu via GSAP/ScrollTrigger.
- Konten dinamis memakai transisi CSS agar tidak konflik saat re-render.
- Menghormati `prefers-reduced-motion`; fallback tanpa GSAP membuat semua
  konten langsung terlihat.
- Modal memakai `role="dialog"`, `aria-modal`, label, dan tombol tutup.
- Diuji headless pada lebar 1440, 1024, dan 390 px tanpa overflow horizontal.

## Pengujian Manual

1. Buka halaman tanpa login → modal auth muncul.
2. Klik **Gunakan akun demo** → dashboard terisi proyek dan RAB.
3. Cari proyek, ganti filter, klik kartu → kartu agen/timeline/RAB berubah.
4. Isi wizard dengan budget kecil (mis. Rp220 jt) → analisis meminta approval
   anggaran; pilih **Setujui** dan pastikan status berubah.
5. Muat ulang halaman → sesi tetap aktif sampai logout.

## Build & Deploy

```bash
docker build -t rumah-tumbuh-web .
# atau dari root repo:
docker compose up -d --build
```

Nginx menyajikan `/` dari image dan mem-proxy `/api/` ke service `backend`,
sehingga tidak ada masalah CORS di produksi.

## Batasan

- Satu halaman dashboard; halaman detail terpisah belum ada.
- Belum ada unggah dokumen dari UI (endpoint backend tersedia).
- Belum ada ekspor PDF atau peta interaktif.

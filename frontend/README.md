# Rumah Tumbuh AI — Frontend

Frontend TypeScript untuk workspace perencanaan rumah: autentikasi, dashboard,
proyek, wizard, analisis 4 agen, RAB, timeline, approval human-in-the-loop,
dokumen, dan pengaturan. Dibangun tanpa framework UI, dibundel dengan **esbuild**
ke aset statis `dist/`, memakai **GSAP 3.12.5** (vendored) untuk animasi masuk
halaman.

## Arsitektur

- **Routing per halaman** memakai History API: `/dashboard`, `/projects`,
  `/projects/new`, `/projects/:id`, `/agents`, `/planning`, `/budget`,
  `/timeline`, `/settings`, `/login`. Back/Forward dan refresh langsung bekerja
  melalui fallback nginx.
- **Satu shell** (sidebar hitam, topbar putih, breadcrumb dinamis, popover
  notifikasi/akun) dirender sekali; setiap perubahan rute hanya mengganti isi
  `#view`.
- **State sesi** disimpan di `localStorage` (`rt_token`, `rt_user`). Rute privat
  tanpa token diarahkan ke `/login?next=…`.
- **Data nyata** dari API: dashboard, proyek CRUD, wizard, analisis, approval,
  RAB/optimasi, timeline, notifikasi, profil, dan unggah/unduh/hapus dokumen.
  Tidak ada fitur yang disimulasikan.
- **GSAP lifecycle**: setiap halaman membuat `gsap.context` dan
  `cleanupAnimations()` me-revert tween/ScrollTrigger saat pindah rute.
- **Polling analisis** memakai `setTimeout` yang dilacak dan dibatalkan saat
  rute berubah; tidak ada loop tidur yang tak bisa dihentikan.

## Menjalankan

Backend harus berjalan lebih dulu (lihat `../backend/README.md`).

```bash
cd frontend
npm install
npm run build      # hasil: dist/app.js + dist/styles.css
python3 -m http.server 5500 --bind 0.0.0.0
# buka http://localhost:5500
```

Pengembangan:

```bash
npm run dev        # esbuild watch
npm run typecheck  # tsc --noEmit
npm run check      # typecheck + build
```

`src/config.ts` memilih base API otomatis:

| Disajikan dari | Base API |
| --- | --- |
| `localhost:5500` (dev) | `http://<host>:4000/api` |
| `file://` | `http://localhost:4000/api` |
| Origin lain (nginx produksi) | `/api` (same-origin) |

Override manual sebelum bundle dimuat:

```html
<script>window.RT_CONFIG = { API_BASE: 'https://api.example.com' };</script>
```

## Struktur

| Path | Isi |
| --- | --- |
| `index.html` | Shell statis: sprite SVG, `#app`, `#dialog-root`, toast, preload GSAP lalu `/dist/app.js`. |
| `src/main.ts` | Bootstrap, guard sesi, dispatch rute, halaman 404. |
| `src/router.ts` | Parser path, `navigate()`, intersepsi tautan internal, URL builder. |
| `src/layout.ts` | Shell sidebar/topbar, breadcrumb, popover notifikasi, badge approval, kuota. |
| `src/api.ts` | Klien fetch bertipe, JWT, timeout/abort, envelope error. |
| `src/types.ts` | Tipe data API (proyek, analisis, RAB, timeline, approval, file, meta). |
| `src/utils.ts` | Escape HTML, format `id-ID`, tanggal relatif, toast, dialog + focus trap, skeleton, empty/error state. |
| `src/animations.ts` | GSAP context, animasi halaman, counter angka, cleanup. |
| `src/components/ui.ts` | Header halaman, kartu statistik/proyek, pemilih proyek, alur analisis, dialog approval. |
| `src/pages/*.ts` | Halaman: login, dashboard, projects, project-new, project-detail, agents, planning, budget, timeline, settings. |
| `src/styles/*.css` | Design system CAT: `base`, `shell`, `components`, `pages`, `responsive`. |
| `scripts/build.mjs` | Konfigurasi esbuild (bundle ESM + CSS, sourcemap). |
| `vendor/` | GSAP + ScrollTrigger 3.12.5. |
| `nginx.conf` | Sajikan statis, fallback SPA, header keamanan, proxy `/api/`. |
| `Dockerfile` | Multi-stage: Node build → nginx. |

## Design System CAT

- Kuning `#FFC400` sebagai aksen utama (tombol primer, indikator aktif, garis
  fokus), hitam `#111111` untuk sidebar/kontras, putih sebagai dasar.
- Skala tipografi dan spacing konsisten; kartu, tabel, form, badge, dialog,
  toast, skeleton, empty/error state, dan responsive 1440 → 390 px.
- `prefers-reduced-motion` dihormati; tanpa GSAP konten langsung terlihat.
- Modal punya focus trap, `Escape`, dan mengembalikan fokus ke pemicu.

## Verifikasi

```bash
npm run typecheck
npm run build
```

Uji browser (Playwright, viewport 1440 & 390): login, seluruh rute, back/forward,
breadcrumb, active menu, wizard → analisis, RAB, timeline update, unggah/unduh
dokumen, pengaturan, logout, dan redirect rute privat. Tidak ada error console
maupun overflow horizontal.

## Build & Deploy

```bash
docker build -t rumah-tumbuh-web .
# atau dari root repo:
docker compose up -d --build
```

Nginx menyajikan `/` dari image hasil build dan mem-proxy `/api/` ke service
`backend`, sehingga tidak ada masalah CORS di produksi.

## Batasan

- Ekspor PDF dan peta interaktif belum tersedia.
- Perubahan email akun belum didukung backend (input email read-only).
- Model AI lokal tidak diaktifkan pada tahap ini; analisis tetap berjalan
  deterministik dan seluruh UI tetap dapat diuji.

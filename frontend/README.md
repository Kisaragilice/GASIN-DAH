# Rumah Tumbuh AI — Frontend

Frontend TypeScript untuk workspace perencanaan rumah: autentikasi, dashboard,
proyek, wizard, analisis 4 agen, RAB, timeline, approval human-in-the-loop,
dokumen, dan pengaturan. Dibangun tanpa framework UI, dibundel dengan **esbuild**
ke aset statis `dist/`, memakai **GSAP 3.12.5** (vendored) untuk animasi masuk
halaman.

## Arsitektur

- **Routing per halaman** memakai History API: `/` (landing publik), `/login`,
  `/dashboard`, `/projects`, `/projects/new`, `/projects/:id`, `/agents`,
  `/planning`, `/budget`, `/timeline`, `/settings`. Back/Forward dan refresh
  langsung bekerja melalui fallback nginx. Landing selalu dapat dibuka, termasuk
  oleh pengguna yang sudah login (aksi header berubah menjadi Workspace/Proyek
  baru); klien tidak menghapus sesi saat pengguna membuka `/`. `/login`
  menangani masuk dan daftar (`?tab=register`).
- **Satu shell** (sidebar hitam, topbar putih, breadcrumb dinamis, popover
  notifikasi/akun) dirender sekali; setiap perubahan rute hanya mengganti isi
  `#view`.
- **State sesi** terpusat di `src/state/session.ts` (`rt_token`, `rt_user`);
  `api.ts` hanya mengekspor ulang helper lama demi kompatibilitas. Rute privat
  tanpa token diarahkan ke `/login?next=…`. Proyek aktif lintas halaman
  disimpan di `src/state/active-project.ts` (query `?project=` tetap prioritas).
- **Landing 3D mobile** memakai section sticky native + progres rAF (tanpa pin
  fixed ScrollTrigger) dan kanvas opaque `preserveDrawingBuffer`; desktop tetap
  memakai ScrollTrigger scrub. Detail ada di `AGENTS.md`/`src/animations.ts`.
- **Data nyata** dari API: dashboard, proyek CRUD, wizard, analisis, approval,
  RAB/optimasi, timeline, notifikasi, profil, dan unggah/unduh/hapus dokumen.
  Tidak ada fitur yang disimulasikan.
- **GSAP lifecycle**: setiap halaman membuat `gsap.context` dan
  `cleanupAnimations()` me-revert tween/ScrollTrigger saat pindah rute.
  Landing memakai timeline hero, reveal per kelompok dengan ScrollTrigger,
  counter fakta, dan parallax ringan khusus desktop; semuanya hanya
  `transform`/`opacity` dan dimatikan saat `prefers-reduced-motion`.
- **Polling analisis** memakai `setTimeout` yang dilacak dan dibatalkan saat
  rute berubah; tidak ada loop tidur yang tak bisa dihentikan. Timer/poll/loop
  async per halaman didaftarkan lewat `onRouteCleanup()` di `src/lifecycle.ts`,
  yang dijalankan saat rute berganti dan saat logout.
- **Landing publik** di `/` memuat cerita produk yang padat: masalah
  perencanaan, alur lima langkah, empat agen beserta 15 tool, pemeriksaan
  zonasi (KDB/KLB/KDH/setback), RAB & optimasi, QA, approval
  human-in-the-loop, hasil analisis, dan CTA. Semua klaim mengacu pada kode
  backend; tidak ada statistik atau testimoni karangan.
- **Logo resmi**: `assets/logo-on-light.webp` (kotak gelap) untuk permukaan
  terang dan `assets/logo-on-dark.webp` (transparan) untuk sidebar, footer,
  login, dan boot screen. Komponen `src/components/brand.ts` merender kedua
  varian; seluruh tautan logo menuju `/`. Saat sudah berada di landing, klik
  logo hanya menggulir ke atas tanpa render ulang dan tanpa menghapus sesi.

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
| `src/router.ts` | Parser path, `navigate()`, intersepsi tautan internal, gulir-ke-atas untuk logo di landing, URL builder. |
| `src/lifecycle.ts` | Registry cleanup per rute: timer, poll, dan loop async per halaman. |
| `src/layout.ts` | Shell sidebar/topbar, breadcrumb, popover notifikasi, badge approval, kuota. |
| `src/state/session.ts` | Satu-satunya modul penyimpan sesi (`getToken`, `getUser`, `setSession`, `clearSession`). |
| `src/state/active-project.ts` | Proyek aktif bersama lintas Perencanaan/Budget/Timeline (localStorage + sinkronisasi query). |
| `src/api.ts` | Klien fetch bertipe, JWT, timeout/abort, envelope error. |
| `src/types.ts` | Tipe data API (proyek, analisis, RAB, timeline, approval, file, meta). |
| `src/utils.ts` | Escape HTML, format `id-ID`, tanggal relatif, toast, dialog + focus trap, skeleton, empty/error state. |
| `src/animations.ts` | GSAP context, animasi halaman, timeline landing + ScrollTrigger, counter angka, cleanup. |
| `src/components/brand.ts` | Logo resmi dua varian + tautan beranda; dipakai landing, login, sidebar, dan boot screen. |
| `src/components/ui.ts` | Header halaman, kartu statistik/proyek, pemilih proyek, alur analisis, dialog approval. |
| `src/components/building-showcase.ts` | 3D Pameran eksterior eksperimental di tab Denah (3 gaya: rumah/gedung/bangunan lain, jumlah lantai mengikuti proyek). |
| `src/pages/*.ts` | Halaman: landing, login, dashboard, projects, project-new, project-detail, agents, planning, budget, timeline, settings. |
| `src/styles/*.css` | Design system CAT: `base`, `shell`, `components`, `pages`, `landing`, `responsive`. |
| `assets/` | Logo WebP teroptimasi (512 px) dan favicon PNG; disalin ke image nginx. |
| `scripts/build.mjs` | Konfigurasi esbuild (bundle ESM + CSS, sourcemap). |
| `vendor/` | GSAP + ScrollTrigger 3.12.5. |
| `nginx.conf` | Sajikan statis, fallback SPA, header keamanan, proxy `/api/`. |
| `Dockerfile` | Multi-stage: Node build → nginx, menyalin `index.html`, `vendor/`, dan `assets/`. |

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

Uji browser (Playwright, viewport 1440 & 390): landing publik → login/daftar,
guard rute privat, redirect pengguna login dari `/`, dashboard (idle tanpa
request latar), seluruh rute, back/forward, breadcrumb, active menu, wizard →
analisis, pembatalan poll saat pindah rute, RAB, timeline update, unggah/unduh
dokumen, pengaturan, logout. Tidak ada error console maupun overflow horizontal.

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

# Prototype UI/UX — Rumah Tumbuh AI

Prototipe visual untuk seluruh layar Rumah Tumbuh AI. Dibuat dengan **HTML dan
CSS murni** — tanpa JavaScript, React, build step, atau dependency eksternal.
Prototipe ini menjadi acuan tampilan untuk implementasi di aplikasi Next.js,
bukan aplikasi produksi.

- Aplikasi nyata: [`../README.md`](../README.md)
- Topologi & status backend: [`../docs/topologi-fitur.md`](../docs/topologi-fitur.md)
- Prototipe: [`uiux-prototype.html`](uiux-prototype.html)
- Layar masuk: [`login.html`](login.html)

## Mulai

Buka `design/uiux-prototype.html` langsung di browser. Seluruh aset (CSS dan SVG
icon sprite) bersifat lokal, jadi tidak perlu server.

Jika ingin memakai server statis:

```bash
cd design
python3 -m http.server 8080
# buka http://localhost:8080/uiux-prototype.html
```

Tidak ada perintah `npm install` atau build untuk prototipe ini.

## Isi Folder

| File | Isi |
| --- | --- |
| `uiux-prototype.html` | Semua layar aplikasi dalam satu dokumen; navigasi berbasis hash. |
| `login.html` | Layar masuk, daftar, dan lupa kata sandi. |
| `uiux.css` | Token desain, shell, sidebar/topbar, tipografi, tombol, kartu, badge, form, dan dashboard. |
| `uiux-pages.css` | Gaya per halaman, tabel, wizard, denah, AI workspace, budget, laporan, auth, dan responsive rules. |
| `README.md` | Dokumen ini. |

## Peta Layar

Buka file utama lalu tambahkan hash pada URL, atau klik sidebar. Tanpa hash,
layar Dashboard yang tampil.

| Hash | Layar | Isi utama |
| --- | --- | --- |
| `#dashboard` | Dashboard | 4 statistik, hero prompt AI, 3 proyek terbaru, 4 agen AI, 3 fase, aktivitas, ringkasan anggaran. |
| `#projects` | Daftar proyek | Pencarian, filter status, sort, 6 kartu proyek, kartu buat proyek, pagination. |
| `#new-project` | Proyek baru | Wizard 4 langkah: info dasar, lahan & kebutuhan, anggaran, review. |
| `#project-detail` | Detail proyek | Header proyek, 4 fakta, 6 tab: Ringkasan, Denah, RAB, Timeline, AI Insights, Dokumen. |
| `#ai-workspace` | AI Workspace | Daftar percakapan, thread chat, kartu hasil, composer, status agen. |
| `#house-plan` | House Plan | Fakta lahan, switch Lantai 1/2, denah SVG, daftar ruang, spesifikasi, unduhan. |
| `#budget` | Budget & RAB | Total anggaran, kesehatan anggaran, komposisi RAB, optimasi AI, tabel realisasi. |
| `#construction` | Construction | Statistik progres, Gantt 3 fase, kartu fase, galeri dokumentasi, catatan lapangan, risiko. |
| `#reports` | Reports | Laporan terbaru, daftar laporan, pratinjau A4, jadwal otomatis. |
| `#notifications` | Notifikasi | Daftar notifikasi, filter, ringkasan, preferensi. |
| `#settings` | Profile & Settings | Profil, preferensi, notifikasi, keamanan, danger zone. |
| `login.html` | Auth | Login demo; state `#daftar` dan `#lupa` ada di file yang sama. |

Contoh deep link:

```text
design/uiux-prototype.html#house-plan
design/uiux-prototype.html#project-detail
design/login.html#daftar
```

## Interaksi Tanpa JavaScript

Semua state memakai fitur bawaan HTML/CSS:

| Interaksi | Mekanisme |
| --- | --- |
| Pindah layar | `:target` pada `.view`, dengan Dashboard sebagai tampilan default. |
| Menu aktif & breadcrumb | `body:has(.view:target)` memilih nav item dan label breadcrumb. |
| Wizard 4 langkah | Radio `wstep-1..4` + label; panel `wpanel-1..4` ditampilkan lewat `:checked`. |
| Tab detail proyek | Radio `dt-1..6` + label; panel `dp-1..6`. |
| Switch lantai denah | Radio `floor-1..2` + label; panel `fp-1..2`. |
| Popover notifikasi & akun | Elemen `<details>` / `<summary>`. |
| Drawer mobile | Checkbox `#nav-toggle`; tombol hamburger, backdrop, dan tombol tutup adalah `<label>`. |
| Pilihan & switch pengaturan | Input radio/checkbox asli, visual lewat `:checked` dan `:has`. |
| State login | `:has(.auth-alt-view:target)` menukar tampilan login/daftar/lupa. |

Konsekuensi yang perlu diketahui:

- Reload halaman mengembalikan wizard, tab detail, dan lantai ke state awal.
- Deep link hanya bisa ke layar (`#budget`), belum ke tab atau langkah wizard.
- Beberapa form hanya visual; tidak ada pengiriman data atau validasi di klien.
- Status baca notifikasi dan data lain **tidak** berubah di prototipe ini.

## Struktur CSS

`uiux.css` berisi fondasi yang dipakai semua layar:

1. Token warna, radius, shadow, dan lebar sidebar.
2. Reset ringan dan tipografi dasar (Inter dengan fallback sistem).
3. Shell aplikasi: sidebar, topbar, breadcrumb, pencarian, popover.
4. Komponen: tombol, kartu, badge, progress, stat, tabel, form, avatar.
5. Gaya khusus dashboard: hero prompt, kartu proyek, agen, timeline.

`uiux-pages.css` berisi gaya yang lebih spesifik per layar, termasuk wizard,
tab detail, denah, chat, budget, Gantt, laporan, notifikasi, settings, auth, dan
semua media query.

### Token utama

| Token | Nilai | Pemakaian |
| --- | --- | --- |
| `--navy` | `#102a43` | Judul, sidebar aktif, hero gelap. |
| `--navy-2` | `#243b53` | Teks gelap sekunder. |
| `--brand` | `#16a36a` | Tombol utama, progres, aksen. |
| `--brand-strong` | `#0f7a4f` | Teks hijau yang perlu kontras. |
| `--brand-soft` | `#e8f5ee` | Latar nav aktif dan badge sukses. |
| `--canvas` | `#f5f7fa` | Latar halaman. |
| `--text` | `#172b4d` | Teks utama. |
| `--muted` | `#64748b` | Teks sekunder. |
| `--border` | `#e2e8f0` | Garis kartu, input, tabel. |
| `--radius` | `12px` | Sudut kartu. |

### Breakpoint

| Lebar | Perilaku |
| --- | --- |
| `≤1180px` | Grid 4/3 kolom menjadi 2 kolom; kolom samping menumpuk. |
| `≤1024px` | Sidebar menjadi drawer; topbar menampilkan tombol menu. |
| `≤820px` | Pencarian header disembunyikan; form menjadi satu kolom; panel kiri auth disembunyikan. |
| `≤640px` | Satu kolom untuk sebagian besar grid; aksi halaman melebar; tabel tetap bisa di-scroll horizontal. |
| `≤400px` | Padding dan tipografi lebih rapat; fakta lahan menjadi satu kolom. |

## Pemetaan ke Aplikasi Nyata

Prototipe ini mencakup seluruh layar yang direncanakan. Status implementasi
aplikasi Next.js berbeda:

| Area | Prototipe | Aplikasi Next.js |
| --- | --- | --- |
| Dashboard | Visual lengkap | **Aktif** — data dari SQLite. |
| Prompt AI | Visual + hasil simulasi | **Aktif** — `POST /api/ai/analyze`, hasil disimpan. |
| Notifikasi | Visual lengkap | **Aktif** — status baca persisten. |
| Proyek, detail, wizard | Visual lengkap | Sebagian masih placeholder; API sudah siap. |
| AI Workspace, House Plan, Budget, Construction, Reports | Visual lengkap | Masih placeholder. |
| Settings, login, auth | Visual lengkap | Belum terhubung; tidak ada sesi nyata. |

Saat mengimplementasikan:

1. Pakai token dan pola komponen dari `uiux.css` / `uiux-pages.css`.
2. Ganti navigasi hash dengan routing Next.js dan komponen React.
3. Ganti data demo dengan data dari repository/API.
4. Pertahankan copy Indonesia, kepadatan informasi, dan hierarki visual.
5. Jangan membawa mekanisme radio/checkbox untuk state produksi; itu hanya
   alat prototipe agar interaksi bisa didemokan tanpa JavaScript.

## QA yang Sudah Dilakukan

- Dirender dengan Chrome headless pada **1440 px** dan **390 px**.
- Tidak ada horizontal overflow di seluruh layar dan tab detail.
- Tab detail `Denah`, `RAB`, `Timeline`, `AI Insights`, dan `Dokumen` diuji.
- Switch lantai 1/2 diuji; panel nonaktif benar-benar tersembunyi.
- Drawer mobile diuji: buka lewat hamburger, tutup lewat tombol × atau backdrop.
- Login, daftar, dan lupa kata sandi diuji pada kedua lebar.
- Kurung kurawal CSS seimbang; seluruh class HTML yang dipakai terdefinisi.

## Batasan

- Tidak ada JavaScript, sehingga tidak ada validasi form, unggah file nyata,
  pencarian, atau perubahan data.
- Semua angka, proyek, agen, dan notifikasi adalah data demo.
- Autentikasi hanya tampilan; tidak ada sesi atau otorisasi.
- Hanya mode terang; belum ada tema gelap.
- Bergantung pada browser modern yang mendukung `:has()` dan `:target`.
- Drawer mobile tidak menutup otomatis setelah memilih menu; tutup lewat tombol
  × atau backdrop (tanpa JavaScript).
- Denah adalah skema zonasi, bukan gambar kerja arsitektur/struktur/MEP.

Untuk pertanyaan handover, mulai dari `README.md` utama dan
`docs/topologi-fitur.md`. Dokumen ini menjelaskan sisi desain.

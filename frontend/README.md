# Rumah Tumbuh AI — Frontend (Tahap 1)

Implementasi Tahap 1: frontend interaktif dengan **GSAP 3 + ScrollTrigger**,
CSS modern, dan JavaScript murni (tanpa framework atau build step).

Tampilan mengikuti design token dan struktur dari `../references/uiux-prototype.html`
serta `../references/uiux.css`.

## Menjalankan

Tidak ada `npm install`. Cukup buka langsung atau pakai server statis:

```bash
cd frontend
python3 -m http.server 8080
# buka http://localhost:8080
```

GSAP dan ScrollTrigger sudah di-vendor di `vendor/` sehingga demo tetap
berjalan tanpa koneksi internet.

## File

| File | Isi |
| --- | --- |
| `index.html` | Satu halaman dashboard: hero, 4 statistik, 4 agen AI, timeline, ringkasan anggaran, aktivitas, grid proyek, dan wizard 3 langkah. |
| `styles.css` | Token desain, shell (sidebar/topbar), komponen, modal, toast, responsive, dan aturan `prefers-reduced-motion`. |
| `utils.js` | Helper query, format angka `id-ID`, toast, animasi angka, dan animation queue. |
| `animations.js` | Seluruh orkestrasi GSAP & ScrollTrigger. |
| `vendor/` | `gsap.min.js` dan `ScrollTrigger.min.js` versi 3.12.5 (lokal). |

## Animasi yang Diimplementasikan

- Preloader dengan progress bar dan transisi keluar.
- Hero entrance berurutan + parallax glow saat scroll.
- Reveal kartu dengan `ScrollTrigger.batch` (stagger).
- Angka statistik berjalan dari 0 ke nilai target (format `id-ID`).
- Progress bar agen, timeline, dan proyek terisi saat masuk viewport.
- Segmen stacked bar anggaran tumbuh berurutan.
- Node timeline aktif berdenyut; log agen berganti pesan otomatis.
- Transisi wizard 3 langkah dengan GSAP (maju/mundur).
- Modal approval Human-in-the-Loop dengan animasi buka/tutup dan toast hasil.
- Toast untuk aksi, validasi prompt, dan keputusan approval.

## Aksesibilitas & Performa

- Menghormati `prefers-reduced-motion`: animasi dilewati dan konten langsung
  tampil pada posisi akhir.
- Ada fallback bila GSAP gagal dimuat (`no-gsap`): semua konten tetap terlihat.
- Animasi memakai `transform`/`opacity` dan `will-change` seperlunya.
- Label ARIA pada navigasi, pencarian, tombol ikon, dan dialog approval.
- Diuji headless pada lebar 1440, 1024, dan 390 px tanpa horizontal overflow.

## Batasan Tahap 1

- Data masih statis (demo); belum terhubung ke API/backend.
- Approval dan pembuatan proyek masih simulasi di sisi klien.
- Wizard belum melakukan validasi/penyimpanan sungguhan.

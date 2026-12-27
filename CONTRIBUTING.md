# Contributing to GASIN-DAH

Terima kasih telah mempertimbangkan kontribusi untuk GASIN-DAH.

GASIN-DAH (Rumah Tumbuh AI) adalah sistem perencanaan bangunan yang mengintegrasikan perencanaan arsitektur, rekayasa konstruksi, estimasi biaya (RAB), optimasi anggaran, dan quality assurance. Proyek ini menggunakan perhitungan deterministik untuk hasil teknis, dengan AI sebagai pendukung interpretasi dan komunikasi.

Dokumen ini menjelaskan pedoman kontribusi agar pengembangan tetap konsisten, teruji, dan dapat dipelihara.

## 1. Ruang Lingkup Kontribusi

Kontribusi dapat mencakup:

- **Frontend:** antarmuka, pengalaman pengguna, denah 2D, dan visualisasi 3D.
- **Backend:** API, autentikasi, manajemen proyek, database, dan orkestrasi.
- **AI dan RAG:** inference, knowledge engine, retrieval, dan integrasi model.
- **Engineering Engine:** analisis struktur, desain elemen konstruksi, validasi teknis, dan koordinasi antardisiplin.
- **Drawing Engine:** pembuatan gambar kerja berdasarkan data model dan hasil perhitungan teknis.
- **Cost Engine:** perhitungan volume pekerjaan, AHSP, harga satuan, dan RAB.
- **Dokumentasi dan pengujian:** perbaikan dokumentasi, test, dan pelaporan bug.

## 2. Sebelum Berkontribusi

Sebelum memulai:

1. Baca `README.md` untuk memahami proyek dan cara menjalankannya.
2. Baca `AGENTS.md` untuk memahami arsitektur, aturan pengembangan, dan konteks teknis.
3. Periksa dokumentasi terkait di direktori `docs/`.
4. Periksa Issues dan Pull Requests agar pekerjaan tidak menduplikasi kontribusi yang sudah ada.

Untuk perubahan besar, diskusikan terlebih dahulu melalui GitHub Issues.

## 3. Menyiapkan Lingkungan Pengembangan

### Prasyarat

- Git
- Docker Engine
- Docker Compose v2
- Node.js 24 atau lebih baru
- npm

### Menjalankan proyek

```bash
git clone https://github.com/Kisaragilice/GASIN-DAH.git
cd GASIN-DAH
docker compose up -d
```

Untuk menerapkan perubahan kode setelah melakukan modifikasi:

```bash
docker compose up -d --build
```

Lihat `README.md` dan dokumentasi deployment untuk konfigurasi tambahan.

## 4. Alur Kontribusi Git

Gunakan branch terpisah untuk setiap pekerjaan. Hindari mengerjakan perubahan langsung pada `main`.

Contoh:

```bash
git checkout main
git pull origin main
git checkout -b feature/nama-fitur
```

Gunakan awalan branch yang sesuai:

- `feature/` — penambahan fitur.
- `fix/` — perbaikan bug.
- `refactor/` — perbaikan struktur kode tanpa mengubah perilaku yang diharapkan.
- `docs/` — perubahan dokumentasi.
- `test/` — penambahan atau perbaikan pengujian.
- `perf/` — optimasi performa.

Setelah perubahan selesai:

```bash
git add .
git commit -m "feat: deskripsi perubahan"
git push origin nama-branch
```

Ajukan Pull Request dari branch tersebut menuju `main`.

## 5. Standar Pengembangan

### Prinsip umum

- Utamakan kode yang jelas, modular, dan mudah dipelihara.
- Hindari duplikasi logika.
- Jangan mengubah perilaku fitur yang sudah ada tanpa alasan yang jelas.
- Gunakan validasi input pada batas API.
- Tangani error secara eksplisit.
- Jangan menyimpan kredensial, token, atau data rahasia di repository.
- Perbarui dokumentasi jika perubahan memengaruhi cara kerja sistem.

### Frontend

- Gunakan TypeScript dengan strict type checking.
- Ikuti struktur dan design system yang sudah tersedia.
- Pastikan antarmuka tetap responsif.
- Pertahankan aksesibilitas dan dukungan `prefers-reduced-motion`.
- Hindari dependensi dan proses rendering yang tidak diperlukan.

### Backend

- Pertahankan validasi input dan autentikasi.
- Gunakan pendekatan modular sesuai struktur backend.
- Perhatikan kompatibilitas database dan migrasi.
- Jangan mengubah kontrak API tanpa memperbarui dokumentasi terkait.

### AI dan perhitungan deterministik

- AI digunakan untuk interpretasi kebutuhan, orkestrasi, dan penjelasan.
- Perhitungan numerik harus dilakukan oleh fungsi atau engine deterministik.
- Jangan menjadikan output LLM sebagai sumber angka teknis yang tidak tervalidasi.
- Hasil retrieval harus mempertahankan informasi sumber dan konteks dokumen.
- Sediakan fallback yang aman ketika layanan AI tidak tersedia.

### Engineering dan Construction Drawing

Bagian ini memiliki persyaratan khusus karena berkaitan dengan aspek teknis konstruksi.

- Hasil analisis harus berasal dari data model dan metode perhitungan yang dapat ditelusuri.
- Hasil desain harus mempertimbangkan standar teknis yang relevan.
- Drawing Engine harus menggunakan data hasil desain, bukan sekadar menghasilkan gambar skematik yang tidak terhubung dengan perhitungan.
- Dimensi, material, tulangan, sambungan, dan spesifikasi tidak boleh dikarang ketika data belum tersedia.
- Konflik atau data yang belum cukup harus dilaporkan secara eksplisit.
- Jangan menyatakan desain telah memenuhi standar atau aman secara struktural tanpa proses verifikasi yang memadai.
- Perubahan pada satu sumber data harus mempertahankan konsistensi antara model bangunan, analisis, desain, gambar kerja, volume, dan RAB.

Hasil sistem merupakan alat bantu perencanaan dan tidak menggantikan pemeriksaan serta persetujuan tenaga ahli yang berwenang.

## 6. Pengujian

Jalankan pengujian yang relevan sebelum mengajukan Pull Request.

### Backend

```bash
cd backend
npm test
```

### Frontend

```bash
cd frontend
npm run check
```

### End-to-end

Pengujian browser tersedia di `frontend/e2e/`.

```bash
cd frontend/e2e
npm install
npm run install:browsers
BASE_URL=http://localhost:8235 npm test
```

Jika perubahan menyentuh beberapa bagian sistem, jalankan pengujian pada bagian yang terdampak dan pengujian regresi yang relevan.

Jangan menghapus atau melemahkan pengujian hanya untuk membuat perubahan terlihat berhasil.

## 7. Commit Message

Gunakan format Conventional Commits:

```text
feat: menambahkan fitur baru
fix: memperbaiki kesalahan perhitungan
refactor: merapikan modul engineering
docs: memperbarui dokumentasi API
test: menambahkan pengujian drawing engine
perf: mengoptimalkan proses retrieval
```

Gunakan pesan commit yang singkat dan menjelaskan tujuan perubahan.

## 8. Pull Request

Setiap Pull Request sebaiknya mencantumkan:

- Ringkasan perubahan.
- Alasan dan tujuan perubahan.
- Modul atau fitur yang terdampak.
- Hasil pengujian.
- Screenshot atau contoh output jika mengubah antarmuka atau gambar kerja.
- Keterbatasan yang masih diketahui.

Pull Request dapat ditinjau sebelum digabungkan ke `main`. Perubahan yang memengaruhi hasil perhitungan, API, database, atau format dokumen harus mendapat perhatian khusus.

## 9. Pelaporan Bug dan Usulan Fitur

Gunakan [GitHub Issues](https://github.com/Kisaragilice/GASIN-DAH/issues) untuk melaporkan masalah atau mengusulkan fitur.

Sertakan informasi yang relevan:

- Deskripsi masalah atau kebutuhan.
- Langkah untuk mereproduksi masalah.
- Hasil yang diharapkan.
- Hasil aktual.
- Log, screenshot, atau contoh data jika tersedia.
- Lingkungan pengujian dan konfigurasi yang relevan.

Jangan menyertakan password, API key, token, atau informasi pribadi dalam laporan.

## 10. Keamanan

Jika menemukan kerentanan keamanan, jangan memublikasikan detail eksploitasi melalui Issues.

Gunakan mekanisme pelaporan keamanan privat yang tersedia di repository GitHub.

Jangan mengunggah file `.env`, kredensial, database pengguna, atau data sensitif lainnya.

## 11. Lisensi

Dengan mengirimkan kontribusi, Anda menyetujui bahwa kontribusi tersebut dilisensikan di bawah lisensi proyek, yaitu [Apache License 2.0](LICENSE), sesuai ketentuan lisensi tersebut.

Pastikan kode, dataset, model, dan aset pihak ketiga yang ditambahkan memiliki lisensi yang sesuai dan kompatibel.

---

**GASIN-DAH — Rumah Tumbuh AI**

Repository: https://github.com/Kisaragilice/GASIN-DAH

Kontribusi yang baik bukan hanya menambahkan fitur, tetapi juga menjaga agar hasil sistem tetap konsisten, dapat diuji, dan dapat dipertanggungjawabkan secara teknis.

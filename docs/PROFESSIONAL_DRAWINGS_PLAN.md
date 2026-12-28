# Rencana Gambar Kerja Profesional (branch `feature/professional-drawings`)

Status: keputusan arsitektur sebelum implementasi (27 Des 2026).
Target: gambar kerja yang layak diperiksa secara teknis per 6 Jan 2027.
Batas: **bukan klaim DED tervalidasi**; data yang belum ada tetap ditandai.

## 1. Alur data aktual

```text
project + project_floors
  └─ construction/building-model.js  (sumber geometri arsitektur)
       ├─ grid skematik, dinding, pintu/jendela, tangga, atap, level
       ├─ struktur skematik K1/B1/F1/S1 (tanpa dimensi/tulangan)
       └─ validation (geometri; engineering_validated=false)
            ├─ construction/drawings.js → export/pdf.js (PDF vektor A4)
            └─ engineering/building-model.js
                 ├─ grid/level/ruang yang sama + material/section/assignment/
                 │  support/load/load_cases dari input eksplisit
                 ├─ elemen ber-ID: C-L.., B-L.., S-L.., F-..
                 ├─ engineering/analysis.js → OpenSeesPy 2D linear + SNI combo
                 ├─ engineering/design.js → 12 modul SNI deterministik
                 ├─ engineering/coordination.js (arsitektur-struktur-MEP)
                 └─ engineering/pipeline.js → hasil di respons POST saja
```

Titik penting:

- `construction/building-model.js` adalah sumber geometri untuk gambar,
  sementara `engineering/building-model.js` memakainya lalu menambah data
  teknik. Tidak perlu generator ketiga.
- Identitas elemen belum sama: gambar memakai tag skematik `K1/B1/F1/S1`,
  Engineering Engine memakai ID `C-L1-A-1`, `B-L1-X-1-A-B`, `S-L1`, `F-A-1`.
- `designFrameMembers()` sudah memetakan hasil desain ke `source_element_id`.
- Hasil pipeline/desain **tidak disimpan**; route `/drawings` hanya membaca
  `project_floors` + analisis RAB terakhir.

## 2. Kesenjangan utama menuju gambar teknis

1. **Desain tidak sampai ke gambar.** `pipeline.js` memanggil
   `buildDrawingSheets({ project, floors, analysis })`; `design` dan
   `engineeringModel` tidak diteruskan. `/drawings` dan `/drawings/export`
   tidak punya akses ke hasil desain.
2. **Tidak ada penyimpanan data teknik proyek.** Material, section, beban,
   parameter desain, dan hasil desain hanya ada di body request. Setelah
   refresh, gambar kembali skematik.
3. **Tidak ada pemetaan otomatis elemen → desain.** Pipeline hanya mendesain
   `members`/`design_elements` yang dikirim manual. Tanpa itu `design.not_run`
   dan tidak ada tulangan yang bisa digambar.
4. **Gambar struktur masih simbolis.** Kolom/balok/pondasi memakai proporsi
   tetap, tanpa tag elemen, ukuran penampang, tabel penulangan, atau detail
   pembesian. Lembar detail menyatakan tulangan belum dihitung.
5. **Belum ada lembar pendukung teknis:** jadwal kolom/balok/pelat/tangga/
   pondasi, jadwal pintu-jendela, spesifikasi material, catatan mutu beton/
   baja, dan penanda status desain per elemen.
6. **Validasi belum lintas dokumen.** Belum ada cek "desain lengkap untuk
   semua elemen", "record lebih lama dari denah", atau "detail tidak cocok
   dengan tabel".
7. **Pipeline belum sinkron ke RAB.** Volume/RAB tetap terpisah; perubahan
   desain tidak boleh mengubah angka tanpa perhitungan ulang eksplisit.
8. **Label status belum mengikuti ada/tidaknya desain.** Semua lembar tetap
   "SKEMATIK"; belum ada status jujur `BERBASIS DESAIN — PERLU TINJAUAN
   ENGINEER` untuk elemen yang benar-benar terhitung.

## 3. Keputusan arsitektur

Perluas engine yang ada; jangan membuat generator atau solver paralel.

1. **Project Engineering Record (persisted, versioned).**
   Tabel `project_engineering_records` (atau setara) menyimpan per proyek:
   input teknik, `specifications`, hasil analisis ringkas, hasil desain per
   elemen, status, `revision`, `generated_at`, dan `source_floor_signature`.
   Record baru dibuat saat pipeline/design dijalankan; record lama tetap
   sebagai riwayat. Bila denah berubah setelah record dibuat, status
   `stale` dilaporkan (tidak otomatis menghapus hasil).
2. **Bridge gambar–desain (modul murni).**
   Modul `engineering/drawing-bridge.js` mengubah record + model menjadi
   data siap gambar per elemen:

   ```js
   {
     revision, status, stale,
     elements: {
       columns: [{ element_id, grid_x, grid_y, floor_index, tag,
                   section_m, material, reinforcement, status }],
       beams:     [{ element_id, floor_index, orient, grid_a, grid_b, tag,
                     section_m, reinforcement, status }],
       slabs:     [{ element_id, floor_index, tag, thickness_m,
                     reinforcement, status }],
       foundations:[{ element_id, grid_x, grid_y, tag, type, size_m,
                      reinforcement, status }]
     },
     schedules, specifications, issues
   }
   ```

   Nilai hanya disalin dari hasil desain (`status === 'calculated'`);
   elemen tanpa data tetap ada dengan status `requires_data` /
   `not_designed` dan tanpa angka karangan.
3. **Satu Building Model untuk gambar.**
   `buildBuildingModel({ project, floors, analysis, engineeringRecord })`
   menerima bridge di `architecture.structure.engineering`. Drawings
   membaca `model.architecture.structure.engineering`; tidak memanggil
   solver atau modul desain. Tag elemen gambar diambil dari ID bridge agar
   denah, potongan, jadwal, dan detail memakai identitas yang sama.
4. **Pipeline dan route gambar memakai record yang sama.**
   `POST /api/engineering/projects/:id/pipeline` (opsional simpan) dan
   `POST .../design` menyimpan record; `GET/PUT .../engineering-record`
   untuk membaca/menghapus. `GET /api/projects/:id/drawings` dan
   `/drawings/export` memuat record terbaru, lalu meneruskannya ke
   `buildDrawingSheets`/`renderDrawingsPdf`. Respons metadata memuat
   `engineering_record` (revision, status, stale) dan
   `drawing_basis`.
5. **Desain elemen otomatis bila parameternya tersedia.**
   Pipeline boleh membentuk daftar desain dari elemen model (kolom/balok/
   pelat/pondasi) bila pengguna menyediakan parameter desain/material yang
   diperlukan. Kekurangan input → status `requires_data` per elemen,
   bukan angka default. Ini menghilangkan ketergantungan pada JSON manual.
6. **Status dokumen berbasis data.**
   - `SKEMATIK — BUKAN DED` bila belum ada record/desain.
   - `BERBASIS DESAIN — PERLU TINJAUAN ENGINEER` bila sebagian/semua
     elemen terhitung; tampilkan jumlah terhitung vs belum dan revision.
   - `PERLU PERBAIKAN` bila ada error geometri/desain.
   Tidak pernah `DED TERVALIDASI`; `safety_verified` tetap `false`.
7. **PDF writer tetap dipakai.** Tidak perlu dependensi atau penulis PDF
   baru. Tambahkan Primitive/klip teks bila perlu di `export/pdf.js`.

## 4. Prioritas implementasi (27 Des 2026 – 6 Jan 2027)

### P0 — wajib untuk gambar yang dapat diperiksa

- **27–28 Des**: tabel + API record engineering; persist di pipeline/design;
  signature denah untuk deteksi `stale`; bridge modul + gabung ke
  `buildBuildingModel`; teruskan record di route gambar; label status.
- **29–30 Des**: lembar **Denah Pondasi & Sloof** dan **Denah Rangka
  Struktur per lantai** memakai ukuran/tag dari desain (bukan simbol tetap);
  **Jadwal Kolom, Balok, Sloof, Pelat, Pondasi** berisi dimensi, material,
  tulangan dan status per elemen.
- **31 Des–1 Jan**: **Detail pembesian** (pondasi, sloof, kolom, balok,
  pelat) dari output desain sebenarnya (jumlah/diameter tulangan, sengkang,
  selimut beton, panjang penyaluran bila tersedia). Bila salah satu
  komponen tidak tersedia, tampilkan kotak "DATA BELUM TERSEDIA" — jangan
  menggambar tulangan rekaan.
- **2 Jan**: validasi konsistensi lintas lembar: kelengkapan desain semua
  elemen, record stale, jadwal vs detail, jumlah lantai/grid vs denah;
  tampilkan di halaman Validasi dan blokir klaim status lebih tinggi.

### P1 — nilai tambah teknis

- **3 Jan**: lembar **Daftar Pintu & Jendela** (tipe, dimensi dari geometri,
  jumlah per lantai; spesifikasi bila tersedia), **Catatan & Spesifikasi
  Material** dari record (mutu beton/baja, selimut, standar; kosong =
  belum tersedia).
- **3–4 Jan**: potongan/tampak memakai elevasi dan ukuran struktur dari
  record; denah atap dari data roof design/rangka atap (gording/kuda-kuda
  hanya bila hasil desain ada); detail tangga bila parameter tangga ada.
- **4 Jan**: perbaikan tata letak PDF (penomoran lembar konsisten, skala,
  kop, legenda status), tanpa mengorbankan keterbacaan.

### P2 — hanya bila P0 stabil

- Detail sambungan baja bila `steel_connection` terdesain; catatan
  koordinasi MEP dari `coordination`; denah arsitektur kaya dimensi
  bukaan. Tidak dikerjakan bila mengancam tanggal 6 Jan.

### Pengujian & pembekuan

- **4–5 Jan**: unit test bridge (pemetaan ID, data kurang, stale, tidak ada
  angka karangan), test PDF (teks jadwal/status muncul, jumlah halaman),
  test API record + route gambar; `backend npm test`, `frontend npm run
  check`; E2E tab Rekayasa + unduh PDF.
- **5 Jan**: review manual PDF nyata (proyek contoh 120 m² 2 lantai) dan
  pembekuan perubahan struktur data.
- **6 Jan**: build/verifikasi Docker Compose, laporan status dan batasan.

## 5. Kriteria selesai fase P0

- Pipeline menyimpan record desain; refresh tidak menghilangkan data.
- PDF memuat minimal satu jadwal dan satu detail pembesian yang angkanya
  dapat dilacak ke hasil desain deterministik (bukan konstanta gambar).
- Elemen belum terdesain tampil sebagai belum tersedia, bukan angka contoh.
- Status dokumen dan metadata menunjukkan revision, status, dan `stale`.
- Test backend, typecheck/build frontend, dan unduh PDF nyata lulus.

## 6. Batasan yang tetap dipegang

- Solver tetap 2D linear elastis; desain tetap deterministik SNI dan belum
  tersertifikasi. Gambar tidak boleh mengklaim DED tervalidasi.
- Tidak ada perubahan otomatis pada volume/RAB dari desain baru.
- Tidak menghapus kemampuan lama: tanpa record engineering, gambar tetap
  keluar sebagai skematik seperti sekarang.

## 7. Status implementasi (28 Des 2026)

Sudah diimplementasikan di branch `feature/professional-drawings`:

- Tabel `project_engineering_records` (revisi unik per proyek, cascade,
  riwayat tidak ditimpa) + signature geometri SHA-256 denah untuk `stale`.
- API `GET/PUT/DELETE /api/engineering/projects/:id/engineering-record`
  dan `GET .../engineering-record/:revision` (protected ownership).
- Pipeline menyimpan revision baru setiap dijalankan dan meneruskan record
  ke `buildDrawingSheets`; `/api/projects/:id/drawings` dan export PDF
  membaca record terbaru, mendeteksi `stale` terhadap denah saat ini, dan
  tidak menerapkan record stale ke gambar.
- Pemetaan otomatis elemen model (`engineering/mapping.js`) hanya dari
  material/penampang/parameter desain eksplisit; kekurangan input tetap
  `requires_data`.
- `engineering/drawing-bridge.js` murni: hanya menyalin dimensi/tulangan
  dari hasil desain `calculated`, tanpa solver/hitungan ulang dan tanpa
  angka karangan.
- Lembar baru pada PDF: **Jadwal elemen struktur** dan **Detail pembesian
  dari desain** (ringkasan per jenis; komponen tidak tersedia ditandai
  `DATA BELUM TERSEDIA`). Status dokumen mengikuti data:
  `SKEMATIK — BUKAN DED`, `BERBASIS DESAIN — PERLU TINJAUAN ENGINEER`, atau
  `PERLU PERBAIKAN — BUKAN DED`.
- UI tab Rekayasa menampilkan revision/stale record dan status basis gambar.
- Test `backend/tests/professional-drawings.test.js` (bridge murni,
  persistensi, stale, PDF, API record). Total test backend 242/242.

Belum dikerjakan (fase P0 lanjutan/P1): denah pondasi/struktur per lantai
menggambar ukuran/tag langsung dari desain, detail pembesian lengkap per
elemen, daftar pintu-jendela, serta validasi lintas lembar lanjutan.

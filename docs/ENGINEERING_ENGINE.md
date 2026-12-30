# Engineering Engine

Engineering Engine adalah modul rekayasa konstruksi internal GASIN-DAH. Semua
perhitungan bersifat **deterministik** dan berasal dari satu Building Model;
LLM/Qwen/RAG hanya boleh menjelaskan hasil, tidak pernah menghitung atau
menjadi sumber angka. Keberhasilan solver atau modul desain **bukan**
pernyataan struktur aman dan **bukan** sertifikasi SNI.

## Arsitektur

```text
Denah proyek (project_floors)
        │
        ▼
Building Model tunggal (construction/building-model.js + engineering/building-model.js)
        │
        ├──► Koordinasi arsitektur–struktur–MEP (coordination.js)
        │
        ├──► Analisis rangka 2D ──► Solver OpenSeesPy terisolasi (engineering-solver)
        │                             └─► Load case D/L/Lr/W/E + kombinasi SNI 1720 + envelope
        │
        ├──► Desain SNI deterministik (concrete-design, steel-design, truss, roof)
        │
        ├──► Validasi model/analisis/desain
        │
        ├──► Sinkronisasi gambar kerja (construction/drawings.js → PDF)
        └──► Sinkronisasi RAB/take-off (cost opsional)

Narasi Qwen (opsional): hanya menjelaskan fakta hasil; angka diverifikasi
```

- **Building Model arsitektur** (`backend/src/construction/building-model.js`):
  denah, ruang, dinding, pintu/jendela, akses, grid kolom skematik, level, atap.
  Bukaan fasad kini ditempatkan **menghindari garis kolom grid** agar tidak
  menimbulkan konflik kolom–bukaan palsu pada proyek hasil generator.
- **Building Model engineering** (`backend/src/engineering/building-model.js`):
  level, grid, ruang, material, penampang, node, kolom, balok, pelat, fondasi,
  tumpuan, beban, dan `load_cases` eksplisit (D/L/Lr/W/E). Nilai yang tidak
  diberikan dicatat di `required_data`, tidak dikarang.
- **Solver service** (`engineering/`): Python + OpenSeesPy, satu worker,
  antrean maksimal 4, CPU-only, `mem_limit: 2g`.
- **Load combinations** (`engineering/loads.js`): kombinasi SNI 1720/SNI 1727
  yang tersedia dari load case eksplisit, superposisi hasil linear, envelope
  gaya, dan daftar kombinasi yang dilewati beserta load case yang kurang.
- **Desain deterministik** (`standards.js`, `concrete-design.js`,
  `steel-design.js`, `truss.js`, `roof.js`): 12 modul terimplementasi.
- **Koordinasi** (`coordination.js`), **validasi** (`validation.js`), dan
  **pipeline** (`pipeline.js`, `narration.js`).

## Modul desain (12)

| Kode | Isi |
| --- | --- |
| `rc_beam` | Lentur, tulangan minimum/maksimum, geser & sengkang, lendutan elastis Branson, status `section_insufficient`/`design_check_failed` |
| `rc_column` | Kurva interaksi P-M (Bresler), pencarian tulangan 1–8%, kelangsingan/pembesaran momen, geser, rasio tulangan |
| `rc_slab` | Pelat satu arah/jalur: koefisien momen, susut, geser, lendutan, ketebalan minimum |
| `rc_stair` | Geometri riser/antrede, beban tangga, pelat miring + bordes |
| `rc_foundation` | `spread_footing`, `strip_footing`, `pile_cap`: daya dukung izin, momen layan, lentur, geser satu arah & pons; pile cap wajib data tiang/tebal/dimensi |
| `steel_beam` | Klasifikasi kompak/nonkompak, lentur + LTB (Lp/Lr), geser web, lendutan |
| `steel_column` | Tekan (E3) kedua sumbu, interaksi aksial-lentur H1 |
| `steel_tension_member` | Leleh tarik & putus tarik |
| `steel_compression_member` | Tekan dengan panjang efektif |
| `steel_connection` | Baut (geser, bearing, tarik, interaksi) & las sudut geser |
| `roof_purlin` | Gording: kombinasi gravitasi & uplift, kasus menentukan, lendutan |
| `roof_truss` | Kuda-kuda segitiga: analisis rangka batang 2D direct stiffness, envelope gaya, cek tarik/tekan tiap grup, lendutan, keseimbangan |

Setiap hasil membawa `standard_reference`, `formulas`/`trace`, `assumptions`,
`warnings`, `issues`, `required_data`, `safety_verified: false`,
`requires_engineer_review: true`, dan `standard_compliance: "not_certified"`
(atau `"not_evaluated"` bila data kurang). Alias lama seperti `rc.beam.flexure`
tetap diterima di `/api/engineering/design`.

## Satuan

SI eksplisit: panjang/lendutan `m`, gaya `kN`, momen `kN*m`, tegangan/modulus
`kPa` (`1 MPa = 1000 kPa`), luas `m2`, inersia `m4`, beban terbagi `kN/m`,
perbedaan suhu tidak dipakai.

## API

Base: `/api/engineering` (OpenAPI di `/api/docs`).

| Method | Path | Auth | Keterangan |
| --- | --- | --- | --- |
| GET | `/status` | – | status modul + solver |
| GET | `/capabilities` | – | modul, satuan, 12 modul desain, validasi |
| POST | `/frame/analyze` | JWT | analisis rangka dari Building Model eksplisit |
| GET | `/projects/:id/model` | JWT | Building Model proyek |
| POST | `/projects/:id/analyze` | JWT | analisis rangka proyek (+ `load_cases`, `members`) |
| POST | `/design` | JWT | desain satu elemen (`{ kind, input }`) |
| POST | `/design/batch` | JWT | desain banyak elemen; dapat memakai `analysis_result` |
| POST | `/projects/:id/coordination` | JWT | koordinasi arsitektur–struktur–MEP |
| GET | `/projects/:id/engineering-input` | JWT | draft geometri + checklist kekurangan input + input tersimpan |
| PUT | `/projects/:id/engineering-input` | JWT | simpan input eksplisit proyek (material, penampang, tumpuan, beban, parameter desain) |
| DELETE | `/projects/:id/engineering-input` | JWT | hapus input tersimpan |
| GET | `/projects/:id/engineering-record` | JWT | record terbaru + status stale (geometri/input) + `result` terpulihkan + riwayat |
| GET | `/example/drawings/export` | JWT | PDF contoh uji berlabel `CONTOH UJI` (tidak menyentuh proyek/record) |
| POST | `/projects/:id/pipeline` | JWT | pipeline lengkap |
| POST | `/projects/:id/full` | JWT | alias pipeline |
| POST | `/projects/:id/design` | JWT | pipeline mode desain saja (tanpa gambar/RAB) |

### Load case dan kombinasi

`analyze` menerima `load_cases: { D: { nodes, elements }, L: {...}, ... }`.
Solver dijalankan per load case; hasil digabung dengan kombinasi SNI yang
tersedia (mis. `1.4D`, `1.2D+1.6L`, `1.2D+1.0W+1.0L`, `0.9D-1.0W`) lalu dibuat
envelope. `analysis_input.combination_plan` mencatat load case, kombinasi yang
dipakai, dan kombinasi yang dilewati karena load case belum ada.

### Pipeline otomatis

```bash
curl -s -X POST http://localhost:8235/api/engineering/projects/1/pipeline \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"engineering":{...},"frame":{"axis":"x","line":"1"},
       "design_elements":[{"kind":"rc_beam","inputs":{...}}],
       "include_drawings":true,"include_cost":true,"narrate":false}'
```

Tahap dan status dilaporkan per tahap (`stage_status`):

1. `building_model` — geometri dari `project_floors` yang sama dengan denah.
2. `coordination` — konflik error/warning, kebutuhan MEP eksplisit, spesifikasi.
3. `analysis` — `completed`/`failed`/`not_run`; kegagalan solver tidak
   menghentikan tahap lain.
4. `design` — `calculated`/`requires_data`/`check_failed`/`not_run`.
5. `drawings` — `synchronized` (jumlah lembar dari generator yang sama) atau error.
6. `cost` — opsional `include_cost: true`, memakai take-off geometri proyek.

Input engineering eksplisit dapat disimpan per proyek lewat
`PUT /api/engineering/projects/:id/engineering-input`. Pipeline memakai input
tersimpan bila body tidak memberi override (`input_source: saved`); input
tersimpan mencakup `frame`, `engineering` (material, penampang, assignment,
tumpuan, beban/load_cases, `design_parameters`), `members`, `design_elements`,
`mep`, dan `specifications`. Perubahan input tersimpan atau perubahan denah
membuat Engineering Record lama berstatus stale (`stale_reasons:
['geometry_changed']`/`['input_changed']`) dan tidak diterapkan ke gambar
sampai pipeline dijalankan ulang. Bila belum ada elemen berstatus `calculated`,
pipeline mengembalikan `requires_data` (bukan sukses semu).

Bila `members` ber-`element_id` diberikan bersama analisis yang berhasil,
demand desain diambil dari envelope gaya hasil (`demand_source:
analysis_result.element_forces`); nilai absolut dipakai secara konservatif dan
tanda tarik/tekan tidak dibedakan otomatis.

`narrate: true` memanggil model bahasa lokal hanya untuk teks penjelasan.
Narasi membawa `source_of_truth: false`; angka yang tidak ada di fakta hasil
ditandai `unverified_numbers` dan tidak dipercaya. Kegagalan LLM tidak
menggagalkan pipeline.

Setelah pipeline selesai, backend menyimpan snapshot metadata hasil (status
tahap, Building Model, koordinasi, gambar, biaya sinkronisasi, kegagalan,
batasan, narasi) ke metadata Engineering Record. `GET
/api/engineering/projects/:id/engineering-record` (dan endpoint per revisi)
mengembalikan `result` yang direkonstruksi dari snapshot itu sehingga tab
Rekayasa dapat menampilkan kembali hasil terakhir setelah refresh tanpa
menjalankan ulang pipeline. Record lama tanpa snapshot tetap didukung dengan
rekonstruksi ringkas (`restored_from_legacy_record: true`, koordinasi/biaya
ditandai `not_run`/`not_recorded`). Snapshot tidak mengubah angka desain,
gambar, atau RAB; record tetap menjadi sumber kebenaran revisi.

Tombol **Contoh uji** di tab Rekayasa hanya aktif bila record ada, tidak stale,
dan memiliki elemen `calculated`. Unduhan memakai helper blob bersama
(`downloadBlob` di `frontend/src/utils.ts`) sehingga PDF benar-benar diunduh
dan contoh tidak disimpan ke proyek.

## Detailing beton bertulang

`detailing.js` menurunkan panjang penyaluran tarik/tekan, sambungan lewatan
tarik (kelas A/B) dan tekan, kait standar 90°/180° dan sengkang 135°, serta
panjang potong tulangan utama/sengkang dari parameter eksplisit memakai
pendekatan SNI 2847:2019. Nilai dipasang pada `outputs.detailing` hasil desain
beton bertulang dan diteruskan Drawing Bridge (`bridge.elements[].detailing`)
hanya untuk elemen `calculated`; field yang belum tersedia tetap `null` dengan
`required_data`. Lembar detail pembesian menampilkan LD, lewatan, kait, dan
panjang potong, atau `DATA BELUM TERSEDIA` bila tidak tersedia. Elemen tangga
eksplisit (`rc_stair`) diteruskan bridge ke jadwal dan lembar `detail-tangga`
(flight + landing, termasuk detailing masing-masing) hanya bila berstatus
`calculated`. Detailing tetap perlu tinjauan engineer dan bukan sertifikasi SNI.

## Koordinasi

`coordination.js` memeriksa ruang keluar tapak/tumpang tindih, bukaan keluar
batas, kolom grid vs pintu/jendela, tangga tidak teridentifikasi/sejajar,
shaft keluar tapak/overlap ruang/kolom, titik listrik di luar ruang/di atas
plafon, fixture sanitasi di ruang non-basah, dan kapasitas listrik. Data MEP
yang belum ada dicantumkan di `required_data` (tidak dikarang).

## Pengujian

```bash
cd backend && npm test        # termasuk detailing, input tersimpan, desain, koordinasi, pipeline, pemulihan hasil
cd frontend && npm run check  # typecheck + build

# E2E tab Rekayasa (server harus hidup; lihat frontend/e2e/README.md)
cd frontend/e2e && BASE_URL=http://localhost:8235 npm test

# Unit test solver Python (butuh image solver)
docker run --rm --entrypoint python \
  -v "$PWD/engineering:/app:ro" -w /app \
  rumah-tumbuh-ai/engineering-solver:latest -m unittest discover -s tests -v
```

## Batasan

1. Analisis rangka masih **2D elastis linier**; belum 3D, pelat/shell, gempa
   dinamis, torsi, atau P-delta. Kombinasi beban memakai superposisi linear.
2. Desain memakai rumus SNI deterministik yang disederhanakan (bukan program
   DED lengkap): belum mencakup gempa, detail sambungan lengkap, torsi,
   stabilitas global, atau penulangan tiang pile cap.
3. Lendutan memakai inersia efektif Branson elastis; faktor susut/jangka
   panjang dan retak belum dimodelkan penuh. Beberapa batas layan wajib
   diberikan eksplisit (`deflection_limit_mm`/`deflection_limit_ratio`).
4. Semua hasil `safety_verified: false` dan wajib ditinjau engineer; solver
   sukses bukan bukti aman/SNI.
5. Gambar kerja berbasis desain bila ada record tidak stale dengan elemen
   `calculated`, tetapi tetap bukan DED tervalidasi (status `BERBASIS DESAIN —
   PERLU TINJAUAN ENGINEER`); perubahan denah/parameter input wajib menjalankan
   ulang pipeline agar gambar/volume/RAB sinkron. Field detailing yang belum
   tersedia tidak dikarang dan ditandai `DATA BELUM TERSEDIA`.
6. Jika service solver mati, endpoint analisis mengembalikan 503
   `SOLVER_UNAVAILABLE`; endpoint desain/koordinasi/pipeline tetap berjalan
   dan melaporkan analisis `failed`/`not_run`.

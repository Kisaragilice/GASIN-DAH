# Deterministic Construction Tools (Fase 3)

Mesin perhitungan konstruksi GASIN-DAH. **LLM tidak menghitung.** Semua angka
volume, kebutuhan material/tenaga kerja, harga satuan, biaya, dan total RAB
dihasilkan fungsi deterministik di `backend/src/construction/` dan bisa
direproduksi tanpa memanggil model.

```text
User / AI
   │  instruksi terstruktur (work_code, volume, dimensi, parameter)
   ▼
POST /api/tools/calculations/:name
   │
   ├── geometry.js      luas, panjang, volume (13 rumus)
   ├── requirements.js  kebutuhan material & tenaga kerja
   ├── cost.js          harga satuan AHSP + biaya total
   └── rab.js           susun RAB + rekonsiliasi sumber
   │
   ▼
hasil terstruktur: nilai + satuan + komponen + sumber + status + peringatan
   │
   ▼
LLM hanya menjelaskan hasil (POST …/:name/summary)
```

## Aturan inti

1. **Satu fungsi = satu rumus.** Luas dinding, lantai, dan plafon tidak
   digabung walau terlihat mirip; parameternya berbeda.
2. **Tidak ada koefisien atau harga yang dikarang.** Semua dari
   `knowledge_items` (Fase 1).
3. **`null` ≠ 0.** Harga atau koefisien yang tidak tersedia dikembalikan
   `null` dengan status `partial`/`unavailable`, bukan nol.
4. **Parameter pengurang wajib eksplisit.** Bukaan, jumlah lapisan, jumlah
   sisi, faktor pemborosan/pemadatan, overhead, dan pajak tidak punya default
   tersembunyi.
5. **Satuan tidak ditebak.** Dimensi berbeda (`m2` vs `m3`) ditolak, bukan
   dikonversi diam-diam.
6. **Status jujur.** `complete` hanya bila semua komponen benar-benar punya
   koefisien dan harga.
7. **Kode AHSP numerik dikenali.** `extractAhspCodes()` membaca kode berawalan
   huruf (`A.2.2.1.9`) maupun kode numerik (`2.2.1.4.1`, `3.13.5`) dari catatan
   sumber; `listWorkCatalog()` memilih kandidat yang benar-benar ada di katalog
   AHSP dan tidak mengarang kode bila catatan tidak memuat kode.
8. **Temuan diterjemahkan.** `issue-guide.js` memetakan kode internal
   (`WORK_CODE_NOT_FOUND`, `COEFFICIENT_UNAVAILABLE`, `UNIT_MISMATCH`,
   `PRICE_UNAVAILABLE`, ...) menjadi label, penjelasan, dan solusi untuk UI
   serta export Excel. Satuan yang tidak cocok pada jalur analisis proyek
   (`tolerateUnitMismatch`) dicatat sebagai temuan baris `unavailable`, bukan
   menggagalkan seluruh RAB; API kalkulator tetap menolak dengan
   `INCOMPATIBLE_UNIT`.

## Kontrak hasil (semua calculator)

```json
{
  "kind": "rab.total",
  "inputs": { "...": "input mentah apa adanya" },
  "method": "rab",
  "formula": "line_total = volume * unit_price; total = sum(line_total)",
  "value": 10419184.83,
  "unit": "Rp",
  "components": [],
  "sources": [],
  "status": "complete",
  "warnings": [],
  "assumptions": [],
  "extra": {}
}
```

- `inputs` merekam input **apa adanya** agar hasil bisa diulang.
- `formula` adalah rumus yang benar-benar dieksekusi, bukan dokumentasi.
- `status`: `complete` | `partial` | `unavailable`.
- `extra` menampung detail per jenis kalkulasi (breakdown, rekonsiliasi,
  overhead source). Field di luar `extra` stabil.
- Nilai tidak pernah diformat di calculator. Format rupiah adalah urusan
  presentasi.

## Modul pendukung

- `issue-guide.js` — kamus kode temuan RAB **dan QA** (`label`, `description`,
  `solution`, `severity`) agar kode internal seperti `WORK_CODE_NOT_FOUND`,
  `UNIT_MISMATCH`, `PRICE_UNAVAILABLE`, `PRICE_YEAR_UNKNOWN`, atau
  `VOLUME_PRICE_SCALE_MISMATCH` tidak tampil mentah di UI/Excel;
  `formatEvidence()` untuk bukti terbaca di Excel (mis.
  `volume: 12; total: Rp1.000`), dan `summarizeIssueCodes()` untuk ringkasan
  per temuan di UI/export.
- `glossary.js` — glosarium singkatan RAB (`RAB`, `WBS`, `AHSP`, `MEP`, `KDB`,
  `KLB`, `PPN`, `QA`, `BOQ`, `DED`, `SNI`) yang ditulis di bawah sheet
  Ringkasan, sheet `Glosarium`, catatan gambar kerja, dan tab RAB website;
  singkatan bertanda `*` merujuk ke daftar ini.
- `building-model.js` — **model bangunan deterministik**: satu sumber geometri
  untuk denah, tampak, potongan, atap, rencana struktur, dan validasi. Modul
  menormalkan `project_floors` (denah tersimpan/kustomisasi pengguna tidak
  digeser), menggabungkan dinding dari sisi ruang, menurunkan pintu masuk
  (sisi depan), pintu internal, akses koridor/tangga, jendela fasad, dan
  bukaan per tampak; menghitung elevasi lantai dari tinggi plafon; menentukan
  bentuk atap mengikuti tipe bangunan (lihat `building-type.js`: rumah → pelana
  `gable`, gedung → cor datar `flat`, bangunan lain → lengkung `arch`) beserta
  ridge; menyusun grid struktur skematik dari koordinat
  dinding/tapak; menandai kolom/balok/sloof/pondasi/pelat/rangka atap sebagai
  `validated: false` dengan dimensi `null` (`belum_dihitung`) — **tidak mengarang
  ukuran penampang, tulangan, atau kapasitas**. Validasi mengeluarkan isu
  `error` (ruang keluar tapak, tumpang tindih, dimensi tapak hilang, bukaan
  bertabrakan), `warning` (luas ruang tidak cocok, tanpa sirkulasi, ruang tidak
  terjangkau/tanpa pintu, lantai/tangga tidak lengkap atau tidak sejajar,
  jumlah lantai tidak cocok, luas RAB tidak cocok dengan geometri), dan `info`
  (struktur belum dihitung, gambar skematik, lantai salinan). Status dokumen
  `SKEMATIK — BUKAN DED TERVALIDASI` (atau `PERLU PERBAIKAN GEOMETRI — BUKAN
  DED` bila ada error); tidak pernah mengklaim DED tervalidasi.
- `drawings.js` — generator gambar kerja teknis deterministik (monokrom,
  A4 landscape) dari `building-model.js` yang digambar langsung ke PDF vektor
  lewat `export/pdf.js`: cover & daftar gambar (skala per lembar, status
  validasi), denah tiap lantai dari `project_floors` (dinding terarsir, as/grid
  yang sama dengan struktur, rantai dimensi, bukaan pintu/jendela, simbol
  tangga, penanda potongan), tampak depan/belakang/samping kiri/kanan (bukaan
  fasad diambil dari model denah (posisi, jumlah, lebar, tinggi, ambang,
  mullion/panes, bentuk desain pintu) dan dipakai identik oleh 3D Pameran,
  plint, level, profil atap sesuai tipe bangunan — pelana untuk rumah, cor
  datar + parapet untuk gedung, lengkung untuk hall), potongan A-A/B-B (level, pelat, kolom/balok/pondasi skematik,
  arsiran tanah, tangga dan rangka atap skematik), rencana atap (bidang miring +
  ridge pelana, pelat datar + parapet, atau vault lengkung dari footprint yang
  sama), **rencana pondasi & sloof**, **rencana struktur tiap lantai**,
  **rencana rangka atap** (kuda-kuda untuk pelana, balok & pelat untuk datar,
  rib & purlin untuk lengkung),
  **detail konstruksi skematik**, **lembar validasi model & konsistensi**, dan
  catatan/asumsi. Semua lembar struktur hanya grid/penanda (K1/B1/S1/F1) tanpa
  dimensi/tulangan. Tabel volume, harga, dan jadwal volume tidak digambar di
  gambar kerja karena milik dokumen RAB. Diekspor lewat
  `GET /api/projects/:id/drawings/export` (`application/pdf`), terpisah dari
  workbook Excel RAB. Tidak mengubah angka RAB; bila luas RAB berbeda dari
  geometri denah, perbedaan dilaporkan sebagai `RAB_AREA_MISMATCH` dan RAB
  perlu dianalisis ulang.
- `building-type.js` — rule deterministik `building_type` bebas → gaya bangunan
  `house` (rumah/tempat tinggal/hunian/kos/villa, termasuk teks kosong/tidak
  dikenal) → atap pelana `gable`; `building` (gedung/hotel/sekolah/kampus/
  gudang/rumah sakit/klinik/ruko/kantor/mall/pabrik/dll.; dicek sebelum rumah)
  → atap cor datar `flat` (tinggi 0,62 m + parapet); `hall` (kategori lain,
  mis. masjid/kafe) → atap lengkung `arch`. Dipakai bersama oleh gambar kerja
  backend dan disamakan polanya dengan `classifyBuildingShowcase()` di 3D
  Pameran frontend. Tidak mengubah jenis bangunan menjadi enum dan tidak
  mengubah RAB.

## Rumus per modul

### Geometri (`geometry.js`)

| Jenis | Rumus | Satuan hasil |
| --- | --- | --- |
| `area.rectangle` | `length × width` | m2 |
| `area.square` | `side²` | m2 |
| `area.triangle` | `0.5 × base × height` | m2 |
| `area.wall` | `length × height − Σ openings` (× `groutFactor`) | m2 |
| `area.floor` | `length × width × floors` | m2 |
| `area.ceiling` | `length × width × rooms` | m2 |
| `length.work` | `length × sides` | m |
| `perimeter.rectangle` | `2 × (length + width)` | m |
| `volume.block` | `length × width × height` | m3 |
| `volume.concrete` | `length × width × height × wasteFactor` | m3 |
| `volume.excavation` | `length × width × depth × count × slopeFactor` | m3 |
| `volume.fill` | `length × width × height × compactionFactor` | m3 |
| `volume.backfill` | `(excavation − occupied) × reuseFactor` | m3 |

Satuan panjang masukan: `m` (default), `cm`, `mm` — dikonversi ke meter
secara eksplisit. `wallArea` menerima `openings` sebagai angka (m2) atau
`{width, height}`.

### Kebutuhan material & tenaga kerja (`requirements.js`)

```text
quantity = work_volume × coefficient
cost     = quantity × unit_price
```

Kelompok dipisah: `tenaga_kerja`, `bahan`, `peralatan`. Setiap komponen
membawa `identity` (kode → kode_harga → nama), `unit`, `price_unit`,
`koefisien`, `quantity`, `harga_satuan`, `cost`, `price_available`,
`price_status`, `price_year`, dan `source` (kode harga, sheet, baris, varian).

**Validasi satuan pekerjaan:** satuan volume yang dikirim dibandingkan dengan
satuan pada judul AHSP (`"Pemasangan 1 m3 ..."`). Tidak cocok → `422
INCOMPATIBLE_UNIT`. Judul tanpa satuan → peringatan, bukan tebakan.

### Harga satuan AHSP (`cost.js` → `calculateUnitPrice`)

```text
subtotal   = Σ (coefficient × unit_price)
overhead   = subtotal × overhead_rate      (hanya bila diminta eksplisit)
unit_price = subtotal + overhead
```

Overhead **tidak pernah** diterapkan otomatis:

- `useSourceOverhead: true` → memakai `overhead_rate` dari data sumber
  (0,11 pada proyek sekolah) dan mencatat `overhead_source.type = "source"`.
- `overheadRate: x` → parameter pemanggil, `overhead_source.type = "caller"`.
- keduanya kosong → `overhead = null`, disertai peringatan.

### Biaya total (`cost.js` → `calculateCost`)

```text
direct     = material + labor + equipment + other
overhead   = basis(overheadBase) × overheadRate
tax        = basis(taxBase) × taxRate
total      = direct + overhead + tax + Σ additionalCosts (→ rounding opsional)
```

`overheadBase`: `direct` | `material` | `labor`.
`taxBase`: `after_overhead` | `direct` | `before_overhead`.
`rounding`: `{step, mode: nearest|up|down}` atau `null`. Tidak ada default.

Metadata harga (`priceMetadata`) diteruskan apa adanya: `price_status`
`unknown` tidak pernah dinaikkan menjadi "terkini".

### RAB (`rab.js` → `calculateRab`)

```text
line_total = volume × unit_price
total      = Σ line_total
```

Status per baris:

| Kondisi | Status baris | `total` |
| --- | --- | --- |
| semua komponen punya koefisien + harga | `complete` | angka |
| sebagian komponen tanpa harga | `partial` | angka (subtotal) |
| semua komponen tanpa harga / AHSP tidak ada | `unavailable` | `null` |
| volume tidak valid | `unavailable` | `null` |

Status RAB keseluruhan = agregasi status baris (`combineStatus`): campuran
`complete` + `unavailable` → `partial`, dan `extra.counts` merinci jumlahnya.

Deteksi masalah per baris (`issues`): `VOLUME_INVALID`, `UNIT_MISMATCH`,
`WORK_CODE_NOT_FOUND`, `COEFFICIENT_UNAVAILABLE`, `PRICE_UNAVAILABLE`,
`DUPLICATE_WORK_CODE`, `INCOMPLETE_ANALYSIS`, `UNIT_PRICE_MISSING`,
`SOURCE_PRICE_INCONSISTENT`.

Sejak Tahap 2, `PRICE_UNAVAILABLE` dan `INCOMPLETE_ANALYSIS` dipisah:
`PRICE_UNAVAILABLE` berarti ada komponen AHSP yang belum punya harga,
sedangkan `INCOMPLETE_ANALYSIS` hanya untuk struktur analisis yang benar-benar
tidak lengkap (koefisien/komponen tidak tersedia). Baris `partial` membawa
`partial_reason`, `missing_price_count`, dan `missing_components[]`
(`group`, `identity`, `uraian`, `unit`, `koefisien`, `reason:
HARGA_BELUM_TERSEDIA`) agar komponen yang kurang dapat ditindaklanjuti.
Total parsial tetap hanya mencakup komponen yang berharga dan diberi
peringatan eksplisit.

Jejak audit tersedia di `line.trace`: sumber AHSP, varian, overhead asal,
ringkasan komponen per grup, dan status harga.

#### Rekonsiliasi dengan RAB sumber

Proyek memakai **dua namespace kode**: AHSP (`A.2.2.1.9`) dan WBS RAB
(`1.1.1`). Baris RAB sumber diidentifikasi kode WBS, jadi pemanggil
mengirim `wbs_code` per baris:

```json
{ "work_code": "A.2.2.1.9", "wbs_code": "1.1.1", "volume": 397.5, "unit": "m2" }
```

`reconcile: true` menambahkan `extra.reconciliation` berisi `source_total`,
`calculated_total`, `difference`, `difference_pct`, dan status per baris.
Tanpa `wbs_code`, hasilnya `NO_SOURCE_ROW` — bukan dianggap cocok.

### Take-off volume proyek (`takeoff.js` → `deriveTakeoff`)

**Masalah yang diperbaiki (15 Des 2026).** `computeCostEstimation()` tanpa
`items` memakai 72 baris RAB proyek referensi (gedung sekolah Bandar Lampung)
**beserta volumenya**. Akibatnya setiap proyek — rumah 1 lantai 80 m2 maupun
ruko 4 lantai — menghasilkan total yang sama persis **Rp1.914.768.000**.
Volume bukan data proyek; itu data gedung sekolah.

**Perbaikan.** `deriveTakeoff()` menurunkan volume per baris dari data proyek:

| Sumber volume | Contoh baris | Rumus |
| --- | --- | --- |
| geometri proyek | dinding (`1.5.1`), plesteran, acian, atap, plafon, lantai | keliling × tinggi × lantai − bukaan |
| jumlah unit | kloset, kran, pintu, kusen, titik lampu | jumlah kamar mandi / pintu / titik |
| rasio volume referensi | galian, poer, sloof, kolom, balok, ring balok | `volume_sumber × (luas_proyek / 184,5 m2)` |

Rasio referensi dipakai **hanya** untuk pekerjaan yang volumenya tidak punya
rumus geometri sederhana (kedalaman galian, dimensi poer), dan selalu
dinyatakan sebagai asumsi terbuka di `assumptions` + basis per baris.

Kontrak hasil take-off:

```json
{
  "items": [{ "wbs_code": "1.5.1", "volume": 106.4, "basis": "...", "formula": "..." }],
  "skipped": [{ "wbs_code": "1.4.13", "reason": "bangunan satu lantai tidak memerlukan tangga" }],
  "assumptions": ["..."],
  "scale": 0.49
}
```

**Jumlah lantai benar-benar mengubah biaya.** Pekerjaan struktural memakai
varian per lantai:

- `perFloor` (kolom `1.4.4`–`1.4.6`, ring balok `1.6.1`–`1.6.3`): volume
  per lantai × jumlah lantai.
- `perAboveGround` (balok `1.4.7`–`1.4.9`, plat `1.4.10`–`1.4.12`): volume
  per lantai × (lantai − 1).
- Tangga (`1.4.13`–`1.4.16`): dilewati untuk bangunan 1 lantai, dengan alasan.

Terverifikasi (test + uji API): ruko 120 m2 2 lantai **Rp1.294.365.000** vs
4 lantai **Rp1.664.976.000**; rumah 1 lantai 80 m2 **Rp758.022.000** vs 160 m2
**Rp1.485.020.000**. Total lama Rp1.914.768.000 tidak lagi muncul untuk proyek
yang punya luas bangunan.

Bila `building_area` tidak tersedia, specialist **tidak** diam-diam memakai
volume referensi: hasil diberi `volume_source: "reference_catalog"` dan
peringatan eksplisit. UI menampilkan peringatan itu di tab RAB.

**Batasan take-off.**

1. Bentuk tapak dianggap persegi bila panjang/lebar tidak diisi (asumsi
   terbuka, dipakai untuk keliling bangunan).
2. Tinggi dinding 3,2 m bila `ceiling_height_m` kosong.
3. Jenis pondasi (termasuk tiang pancang) mengikuti proyek referensi; data
   proyek tidak memuat desain pondasi.
4. Rasio skala di luar 0,3x–4x dari luas referensi memunculkan peringatan.
5. `quality_mix` (hemat/standar/premium per kelompok struktur/dinding/atap/
   mep) **diterima dan dilaporkan, tetapi belum mengubah harga satuan**.
   Sumber hanya punya satu harga dasar per AHSP (varian `base` dan `increase`
   +10%, bukan tingkat kualitas) dan tidak ada katalog harga per spesifikasi.
   Faktor pengali seperti 0,88/1,25 pada kalkulator seed lama **tidak dipakai**
   karena tidak ada sumbernya. Hasil menandai `quality_pricing: "not_applied"`
   dan menulis asumsi eksplisit. Nilai di luar tiga tingkat itu ditolak Zod.

## Aturan satuan

`backend/src/construction/units.js`:

- Alias jelas dipetakan: `m²`/`M2` → `m2`, `OH`/`o.h` → `oh`, `M'` → `m1`.
- Dimensi satuan: `length`, `area`, `volume`, `mass`, `liquid`,
  `person_day`, `day`, `hour`, `month`, `lumpsum`, `count`, `unknown`.
- `unitsCompatible()` hanya `true` bila satuan identik atau satu dimensi
  dengan faktor konversi eksplisit (panjang: mm/cm/m; massa: kg/ton).
- Satuan tak dikenal → `unknown`; tidak pernah dianggap cocok.
- `OH` dipasangkan dengan harga per `Hari` sebagai satuan upah setara
  (`SATUAN_UPAH_SETARA`), dan itu **dicatat**, bukan disembunyikan. Data
  proyek memang memakai 436 komponen OH dengan harga per Hari.

## Sumber koefisien dan harga

`ahsp-source.js` membaca dari Knowledge Engine Fase 1 — tidak ada RAG kedua,
tidak ada tabel baru:

- **Koefisien + harga proyek**: `knowledge_items` kategori `ahsp`
  (170 analisis, 85 `base` + 85 `increase`).
- **Harga dasar proyek**: `knowledge_items` kategori `price`
  (818 butir = 409 kode × 2 varian). Dibaca dengan **paging** karena
  `searchItems` membatasi 500 baris per panggilan; tanpa paging, kode di
  urutan >500 tampak "tanpa harga" secara palsu.
- **AHSP nasional** (hanya koefisien, `has_prices: false`): dokumen
  kategori `ahsp_coefficient` via `engine.lookupWorkCode()`.

Varian `base` dan `increase` (+10%) tidak pernah dicampur dalam satu analisis.

## Temuan data yang membentuk desain

Diverifikasi saat audit 15 Des 2026 terhadap 1.096 komponen AHSP proyek:

1. **8,9% (98 komponen) punya `jumlah_harga` yang tidak sama dengan
   koefisien × harga.** Contoh nyata: "Pasir urug" koefisien 432 dengan
   `jumlah_harga` 108.000 (seharusnya 108.000.000). Karena itu calculator
   **selalu menghitung ulang** dan menandai selisihnya sebagai peringatan
   per komponen; sel spreadsheet tidak pernah dipakai sebagai kebenaran.
2. **466 komponen (42%) tidak punya `kode`**, umumnya bahan. Komponen tetap
   dibawa dengan `identity` dari `kode_harga` atau nama — tidak ada yang
   dibuang.
3. **`work_unit` AHSP proyek selalu `null`.** Satuan pekerjaan tertanam di
   judul, jadi dibaca dari judul dengan pola `1 m3`/`1 m2`, bukan ditebak.
4. **Tahun harga tidak tercatat** (`price_year: null`) untuk seluruh data
   proyek. `price_status` tetap `unknown`; tidak ada harga yang disebut
   terkini.
5. **12 komponen tanpa harga** di sumber → `harga_satuan: null`, status
   `partial`, tidak dianggap nol.
6. **54 dari 170 baris AHSP (31,8%) punya harga satuan yang tidak konsisten
   dengan komponennya.** RAB sumber dihitung dari sel `jumlah_harga`, bukan
   dari `koefisien × harga`, sehingga hasil hitung ulang bisa berbeda secara
   sah. Contoh terukur: `A.3.2.1.1` (pondasi batu belah) sumber
   Rp1.282.368,57 vs hitung ulang Rp926.901,06 (selisih Rp355.467,51);
   penyebabnya sel semen berisi Rp404.000 padahal 61 kg × Rp1.200 = Rp73.200.
   Calculator **melaporkan** ini lewat peringatan, `source_variance`, dan
   issue `SOURCE_PRICE_INCONSISTENT`; tidak ada angka yang diubah agar cocok.

### Apa artinya untuk "cocok dengan sumber"

Dua baris pada tabel di atas cocok persis karena selnya konsisten. Untuk
baris yang selnya tidak konsisten, hasil hitung ulang lebih dapat
dipertanggungjawabkan daripada sel sumber, dan perbedaannya tetap terlihat
di `extra.reconciliation` dan `line.source_variance`. 116 dari 170 baris
AHSP proyek konsisten; jadi ini cacat lokal, bukan data yang rusak total.

## Tahap 2 — export, dokumen, dan validasi RAB

- `toLegacyCostEstimate` menyimpan `lines[]` lengkap (termasuk baris
  `partial`/`unavailable`, `issues`, `missing_components`, `partial_reason`)
  selain `items[]` lama, sehingga UI dan export memakai baris aktual.
- Export `GET /api/projects/:id/rab/export` dan
  `GET /api/analyses/:id/rab/export` menghasilkan `.xlsx` asli (ZIP
  SpreadsheetML tanpa dependensi besar) dari `analysis_results` aktual dengan
  sheet Ringkasan, RAB, Rekap Bagian, Rekap Harga Dasar, Temuan, Glosarium, dan Validasi &
  Riwayat. Angka tidak dihitung ulang dan tidak diubah.
- `summarizeBasicPrices(lines)` (dipanggil di `calculateRab`, hasil di
  `extra.basic_prices`) mengagregasi komponen AHSP setiap baris menjadi rekap
  harga satuan dasar: kode, uraian, jenis (`bahan`/`upah`/`alat`/`lainnya`
  ditentukan dari nama grup komponen), satuan, harga satuan, total koefisien,
  total kebutuhan, dan biaya. Aturannya: komponen dengan lebih dari satu harga
  memakai harga terbesar sebagai acuan dan sisanya masuk
  `harga_satuan_alternatif`; komponen tanpa harga tetap didaftar dengan
  `price_available: false` dan `biaya: null` (bukan 0). Rekap ini ikut ke
  `toLegacyCostEstimate` sebagai `basic_prices` sehingga muncul di tab RAB dan
  sheet export.
- Dokumen unggahan diekstrak (`backend/src/files/extract.js`) dan masuk
  konteks analisis (`backend/src/ai/documents.js`) sebagai `sources` kind
  `project_document`; teks dokumen tidak pernah menjadi sumber angka RAB.
- Temuan QA wajib membawa `risk`, `recommendation`, `user_action`, `evidence`,
  dan `category`. Klaim take-off proyek (`source: project_takeoff` atau
  berisi `total`/`unit_price`) diverifikasi aritmetikanya, bukan dibandingkan
  ke volume katalog referensi.

## API

| Endpoint | Keterangan |
| --- | --- |
| `GET /api/tools` | daftar kalkulasi + mana yang butuh knowledge.db |
| `POST /api/tools/calculations/:name` | jalankan kalkulasi (JWT) |
| `POST /api/tools/calculations/:name/summary` | hasil + ringkasan teks untuk LLM |

Nama: `geometry.*` (13), `ahsp.lookup`, `ahsp.unit_price`,
`requirements.work|material|labor`, `cost.total`, `rab.total`.

Semua body divalidasi Zod `.strict()`: field tak dikenal ditolak, jadi
parameter tidak bisa "hilang diam-diam". Error kalkulasi → `422` dengan kode
(`INVALID_NUMBER`, `NEGATIVE_INPUT`, `ZERO_INPUT`, `INCOMPATIBLE_UNIT`,
`NEGATIVE_RESULT`, `UNKNOWN_CALCULATION`, …).

Contoh:

```bash
TOKEN=$(curl -s -X POST localhost:4000/api/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"demo@rumahtumbuh.ai","password":"demo123"}' | jq -r .data.token)

curl -s -X POST localhost:4000/api/tools/calculations/rab.total \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"items":[{"work_code":"A.2.2.1.9","wbs_code":"1.1.1","volume":397.5,"unit":"m2"}],"reconcile":true}' \
  | jq '.data | {value, status, diff: .extra.reconciliation.comparisons[0].difference}'
# => { "value": 8603887.5, "status": "complete", "diff": 0 }
```

## Hasil terverifikasi

RAB dua baris nyata dibangun ulang dari `knowledge_items` dan cocok persis
dengan sel RAB sumber:

| Baris | Volume | Harga satuan | Total dihitung | Total sumber |
| --- | --- | --- | --- | --- |
| 1.1.1 Pembersihan Lahan | 397,5 m² | Rp21.645 | Rp8.603.887,50 | Rp8.603.887,50 |
| 1.1.2 Pemasangan Bowplank | 67 m | Rp27.093,99 | Rp1.815.297,33 | Rp1.815.297,33 |
| **Jumlah** | | | **Rp10.419.184,83** | **Rp10.419.184,83** |

Harga satuan berasal dari komponen AHSP (`A.2.2.1.9`: 2 komponen tenaga
kerja, subtotal Rp19.500 + overhead sumber 11% = Rp21.645), bukan dibaca
dari sel RAB.

Menambah baris yang selnya tidak konsisten membuat selisihnya langsung
terlihat, bukan tersembunyi:

```text
A.2.2.1.9  harga Rp21.645,00    sumber sama     -> issue: []                                    status complete
A.3.2.1.1  harga Rp926.901,06   sumber Rp1.282.368,57 -> issue: [SOURCE_PRICE_INCONSISTENT]     status complete
```

Baris kedua tetap `complete` karena datanya lengkap — yang tidak sepakat
adalah sel sumber, bukan hasil hitung. Kedua sinyal itu dipisah dengan
sengaja: status kelengkapan menjawab "apakah datanya ada", sedangkan
`SOURCE_PRICE_INCONSISTENT` menjawab "apakah sumbernya konsisten".

## Test

```bash
cd backend && npm test        # 126 test (72 di antaranya Fase 3)
```

- `tests/construction-geometry.test.js` — 30 test rumus murni (angka
  sintetis khusus uji), validasi input, satuan, pembulatan, kontrak hasil.
- `tests/construction-data.test.js` — 42 test terhadap data nyata
  Knowledge Engine: lookup AHSP, koefisien × volume, harga satuan vs sumber,
  RAB, rekonsiliasi, kasus tanpa harga/koefisien, satuan tidak cocok.
- `tests/construction-api.test.js` — 15 test route: auth, validasi, 404/422,
  alur RAB end-to-end, ringkasan LLM, dan kepastian tools tetap jalan saat
  inference service mati.

Angka uji sintetis dibedakan dari data sumber. Dataset sumber tidak diubah.

## Batasan

1. **AHSP nasional belum punya harga.** `ahsp_coefficient` hanya koefisien
   (`has_prices: false`), sehingga harga satuan AHSP nasional berstatus
   `unavailable` sampai ada harga input. Calculator tidak mengisinya.
2. **Satuan pekerjaan dibaca dari judul AHSP.** Judul tanpa pola `1 m3`/`1 m2`
   tidak dapat diverifikasi satuannya (hanya peringatan).
3. **Konversi satuan terbatas** pada panjang (mm/cm/m) dan massa (kg/ton).
   Satuan hitung (`buah`, `batang`, `roll`) tidak dikonversi.
4. **`OH` vs `Hari`** diterima sebagai satuan upah setara dan dicatat sebagai
   `SATUAN_UPAH_SETARA`; ini konvensi data proyek, bukan aturan universal.
5. **Rekonsiliasi butuh `wbs_code`** dari pemanggil karena namespace kode
   proyek berbeda dari kode AHSP.
6. **Belum ada katalog harga pasar.** Harga tetap harga dasar proyek
   (`unknown` tahun). Biaya total yang mencerminkan harga pasar butuh sumber
   harga kota+tahun (prioritas berikutnya).
7. **Belum terhubung ke 15 tool agen lama** (`ai/tools.js`). Modul ini adalah
   mesin angka; integrasinya ke agen adalah pekerjaan Fase 4.
8. **Take-off tetap memakai rasio referensi untuk pekerjaan tanpa rumus
   geometri.** Rasio ini asumsi, bukan desain struktur: volume galian/poer
   proyek nyata hanya akurat setelah desain pondasi tersedia.
9. **`quality_mix` belum memengaruhi harga RAB.** Lihat butir 5 di atas
   bagian take-off: nilai diterima, ditandai `not_applied`, dan dinyatakan di
   asumsi sampai ada katalog harga per spesifikasi.

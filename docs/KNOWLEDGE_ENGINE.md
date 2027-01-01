# Construction Knowledge Engine (Fase 1)

Pusat pengetahuan konstruksi GASIN-DAH: indeks dokumen PUPR/AHSP + harga
material, pencarian hybrid (embedding + BM25), metadata sumber lengkap, dan
lookup kode pekerjaan. Seluruh proses berjalan lokal di server, tanpa layanan
eksternal dan tanpa memanggil LLM.

## Status

- Dataset PUPR disalin sebagai snapshot ke `backend/knowledge/` (sumber asli di
  `~/qwen-training` tidak diubah).
- Embedding neural: `Xenova/multilingual-e5-small` (ONNX, q8, 384 dimensi) via
  Transformers.js di CPU.
- Penyimpanan: satu file SQLite (`node:sqlite`) berisi dokumen, FTS5, dan
  vektor Float32.
- API read-only + CLI build/eval + test otomatis.
- Integrasi ke agen/inference (Fase 2) belum dikerjakan; modul sudah
  menyediakan `getKnowledgeEngine()` dan `formatContext()` untuk dipakai nanti.

## Arsitektur

```text
~/qwen-training/dataset/pupr/rag_knowledge.jsonl   (sumber asli, tidak diubah)
                    │  disalin sekali
                    ▼
backend/knowledge/rag_knowledge.jsonl  + source-manifest.json
                    │
        scripts/knowledge-build.mjs
          ├─ normalisasi metadata (kategori, tahun, halaman, kode, satuan, lokasi)
          ├─ katalog harga material/supplier GASIN-DAH  -> kategori price
          ├─ embedding lokal (e5-small, prefix query/passage)
          └─ tulis SQLite: knowledge_documents + knowledge_fts + knowledge_vectors
                    ▼
backend/data/knowledge.db   (dev)  /  /app/knowledge/knowledge.db (Docker)
                    │
        src/knowledge/retrieve.js (KnowledgeEngine)
          ├─ dense cosine (vektor ternormalisasi)
          ├─ FTS5 BM25 (unicode61)
          ├─ filter metadata: category/type/doc_id/work_code/year/location
          ├─ intent-aware category prior
          └─ exact work_code boost
                    ▼
  GET /api/knowledge/{status,search,works/:code,documents/:id,items,categories}
```

Mengapa SQLite dan bukan vector DB terpisah:

1. Backend sudah memakai `node:sqlite`; tidak menambah layanan/container.
2. Dataset fase 1 berisi 5.440 dokumen (±3,9 juta karakter teks). Scan cosine
   in-memory 384 dimensi selesai dalam hitungan milidetik.
3. Satu file mudah di-backup, di-bake ke image Docker, dan dipindahkan.
4. FTS5 tersedia di SQLite bawaan Node 24, sehingga tidak perlu Elasticsearch.

Jika jumlah dokumen tumbuh puluhan ribu, langkah berikutnya adalah migrasi ke
PostgreSQL + pgvector (lihat batasan).

## Skema indeks

| Tabel | Isi |
| --- | --- |
| `knowledge_documents` | id, type, category, doc_id, judul, nomor regulasi, tahun, halaman, tabel, work_code, work_title, work_unit, location, source, source_url, text, metadata JSON, content_hash |
| `knowledge_fts` | FTS5 (BM25) atas work_code, work_title, text |
| `knowledge_vectors` | doc_id, dim, vector Float32 BLOB, norm |
| `knowledge_items` | butir terstruktur: category, sheet, sheet_row, work_code, price_code, name, unit, value, attributes JSON |
| `knowledge_meta` | schema_version, provider/model embedding, dataset SHA-256, waktu indeks, konfigurasi harga/proyek |

Kategori memisahkan jenis pengetahuan:

| Kategori | Sumber | Contoh |
| --- | --- | --- |
| `regulation` | halaman Permen PUPR 8/2023, batang tubuh & Lampiran II SE DJBK 47/2026 | ketentuan penyusunan perkiraan biaya |
| `ahsp_coefficient` | Lampiran VI (AHSP Cipta Karya) | kode `1.1.1.1`, koefisien pekerja/bahan |
| `reference_table` | tabel hasil ekstraksi PDF | faktor konversi tanah, tabel acuan |
| `ocr_reference` | halaman hasil OCR | teks halaman gambar |
| `price` | katalog material/supplier GASIN-DAH | harga semen per sak, lokasi, tahun |
| `project` | database proyek (opt-in) | ringkasan kebutuhan proyek |
| `project_volume` | sheet `volumee` RAB sekolah | volume pekerjaan + kode WBS + input rumus |
| `project_price` | sheet `Basic price` (+10%) | harga dasar proyek per kode harga |
| `project_ahsp` | sheet `AHSP` (+10%) | analisis harga satuan dengan harga proyek |
| `project_rab` | sheet `RAB` (+10%) | harga satuan & jumlah harga per baris WBS |
| `project_parameter` | sheet `Parameter`, `Durasi` | overhead, PPN, hari kerja, durasi bagian |
| `project_document` | PDF DED & OCR WBS | halaman gambar dan struktur WBS |

Metadata yang dipertahankan pada setiap hasil: `doc_id`, `doc_title`,
`regulation_number`, `year`, `page`, `table_index`, `work_code`, `work_title`,
`work_unit`, `location`, `source`, `source_url`, dan `citation` siap kutip.

### Data proyek (RAB gedung sekolah Bandar Lampung)

Data proyek referensi **tidak dicampur** ke kategori `regulation`,
`ahsp_coefficient`, atau `price`. Alasannya: harga proyek hanya berlaku untuk
satu proyek pada satu lokasi, dan tidak boleh disajikan sebagai standar umum.

Sumber asli: `~/qwen-training/dataset/raw/RAB.xlsx` (10 sheet) + teks PDF DED
dan OCR WBS dari `preprocessed_docs_v2.jsonl`. Direktori training hanya dibaca.

Alur:

```text
~/qwen-training/dataset/raw/RAB.xlsx          (read-only)
                    │
   scripts/knowledge-snapshot-project.mjs
     ├─ src/knowledge/xlsx.js     baca XLSX tanpa dependensi (ZIP + XML)
     ├─ src/knowledge/project.js  parsing per sheet -> dokumen + butir
     └─ tulis backend/knowledge/project_knowledge.jsonl  (di-commit)
                    ▼
   knowledge:build  membaca JSONL snapshot (tidak perlu Excel saat build)
```

Mengapa lewat snapshot JSONL: build indeks berjalan juga di dalam Docker,
sementara folder training tidak ikut ke image. Snapshot kecil (±2 MB), ikut
di-commit, dan memuat manifest (SHA-256, jumlah, total RAB) di baris pertama.

Varian `Basic price +10%`, `AHSP +10%`, dan `RAB +10%` disimpan sebagai
`variant: 'increase'` pada metadata, bukan digabung, agar tidak tertukar dengan
harga dasar.

**Parser angka (1 Jan 2027):** `parseNumber()` membaca nilai numerik Excel
dengan titik desimal apa adanya (`2.468` = 2,468; `13.632` = 13,632) agar
tidak menggandakan skala seribu kali. Format ribuan Indonesia dengan beberapa
kelompok titik (`1.100.000`) dan koma desimal (`1.234,56`) tetap didukung.
`toNumber()` di `project.js` memakai parser yang sama. Snapshot
`project_knowledge.jsonl` sudah diregenerasi: volume WBS `1.2.5` dan `1.3.5`
kini `2,468 m³` (sebelumnya keliru `2468`), beberapa koefisien bahan/tanah
yang bertitik desimal juga terkoreksi. Indeks lokal/Docker perlu dibangun
ulang (`knowledge:build` / rebuild image) agar `knowledge.db` memakai snapshot
baru.

Metadata harga proyek selalu jujur tentang usianya:

```json
{ "price_year": null, "price_status": "unknown", "currency": "IDR",
  "scope": "harga proyek referensi, bukan standar harga umum",
  "location": "Kota Bandar Lampung", "ahsp_revision": "SE Dirjen Bina Konstruksi No. 182/SE/Dk/2025" }
```

Tahun harga dasar **tidak tercatat** di file proyek, jadi disimpan `null`.
Katalog harga seed juga tidak menyimpan tanggal berlaku; sebelumnya tahun build
dipakai sebagai default sehingga harga lama tampak "terkini". Default itu sudah
dihapus — tahun hanya diisi bila pemanggil benar-benar punya tanggalnya.

### Butir terstruktur (`knowledge_items`)

Selain teks dokumen, snapshot memuat **butir angka** (volume, harga, koefisien,
durasi, parameter) yang disimpan ke tabel `knowledge_items`. Tool deterministik
dan agen harus membaca angka dari tabel ini, **bukan** mem-parsing teks bebas:
hanya angka di sini yang boleh masuk perhitungan RAB.

| Kolom | Isi |
| --- | --- |
| `id`, `category` | id stabil; `volume`/`price`/`ahsp`/`rab`/`rab_total`/`schedule`/`parameter` |
| `sheet`, `sheet_row` | sumber Excel asli (baris XLSX, bukan baris hasil ekstraksi teks) |
| `work_code`, `price_code` | kode WBS / kode harga (`B-130`) |
| `name`, `unit`, `value` | nama, satuan, dan **angka** butir |
| `attributes` | JSON: komponen AHSP, input rumus, total RAB, dll. |

Akses: `GET /api/knowledge/items?price_code=B-130` atau `searchItems()` di
`src/knowledge/store.js`. Minimal satu filter wajib (mencegah dump tabel).

## Embedding

- Model: `Xenova/multilingual-e5-small` (ONNX quantized q8, 384 dim).
  Multilingual, cukup baik untuk bahasa Indonesia, ±129 MB, berjalan di CPU.
- Prefix E5 dipakai: `query: ` untuk pertanyaan dan `passage: ` untuk dokumen.
- Vektor dinormalisasi L2; cosine = dot product.
- Runtime **tidak mengunduh model**: model diunduh sekali
  (`npm run knowledge:model`) ke `backend/models/` (gitignored) dan di-bake ke
  image Docker saat build.
- Fallback `EMBEDDING_PROVIDER=hash`: hashing kata + bigram + char 4-gram,
  512 dimensi, deterministik. Dipakai test dan lingkungan tanpa model; bukan
  pengganti kualitas embedding neural.
- `EMBEDDING_PROVIDER=auto` (default): model lokal bila ada, selain itu hash.

## Retrieval dan ranking

1. **Dense**: cosine query vs seluruh vektor (difilter metadata lebih dulu).
2. **Lexical**: FTS5 BM25 dengan prefix token dan OR antar-kata.
3. **Exact code**: bila query memuat kode pekerjaan, item AHSP dengan kode
   sama/berprefix selalu masuk kandidat dan mendapat bonus. Tiga bentuk kode
   dikenali: `1.1.1.1`, `A.2.2.1.9`, dan `A.5.1.1 14` (penomoran item sheet
   proyek). Lookup mencakup AHSP nasional **dan** AHSP proyek.
4. **Fusion**: skor = 0,6 × RRF dense + 0,4 × RRF lexical + 0,25 × cosine +
   0,15 × BM25 ternormalisasi + bonus kode + prior kategori berdasarkan intent.
5. **Intent**: `planning` (regulasi/proyek), `ahsp` (koefisien), `cost`
   (harga + AHSP), `technical` (regulasi/tabel), `project` (data proyek),
   `general`. Bisa dipaksa lewat parameter `intent`.
6. **Answerability**: setiap respons memuat `answerable` supaya pemanggil bisa
   menyatakan "data tidak tersedia" alih-alih mengarang.

### Sinyal answerable

```json
{
  "answerable": true,
  "confidence": "high | medium | low | none",
  "reason": "Kemiripan semantik tinggi dengan sumber.",
  "top_score": 0.78,
  "signals": { "dense": 0.82, "lexical": 0.41, "exact_work_code": false,
               "coverage": 0.86 }
}
```

Skor BM25 di `search()` dinormalisasi min-maks **di dalam kumpulan hasil**,
sehingga hasil yang sama sekali tidak relevan tetap mendapat nilai leksikal 1.
Karena itu `coverage` dihitung absolut: proporsi kata bermakna pertanyaan yang
benar-benar muncul di teks hasil. Pertanyaan seperti "resep nasi goreng" tidak
memuat istilah indeks, jadi `coverage` = 0 dan sistem menyatakan data tidak
tersedia walaupun ada hasil dengan skor tinggi.

Ambang: `coverage < 0,2` → tidak dapat dijawab apa pun skornya. `coverage ≥
0,6` bersama cosine ≥ 0,87 atau kode persis → `high`. Cosine threshold sengaja
di atas ekor distribusi e5-small (±0,75 bahkan untuk pertanyaan di luar domain).

Pertanyaan harga yang menuntut waktu ("saat ini", "terkini", "tahun ini",
`current`, `latest`) ditolak dengan `answerable: false`, `confidence: low`, dan
`signals.temporal_ok: false` bila tidak ada hasil harga dengan tahun berlaku
yang dinyatakan (`price_status: declared`). Ini bukan kegagalan retrieval:
dokumennya tetap dikembalikan sebagai **referensi**, tetapi sistem tidak
menyatakan harga itu sebagai harga terkini.

### Kesegaran data pada setiap hasil

Setiap hit menyertakan `data_currency` agar harga tidak tampil setara:

```json
{ "kind": "project_price_reference", "price_status": "unknown",
  "year": null, "location": "Kota Bandar Lampung", "currency": "IDR",
  "note": "tahun harga tidak tercatat; jangan dianggap harga terkini" }
```

`kind` bernilai `reference` (dokumen bukan harga), `catalog_price`, atau
`project_price_reference`.

`GET /api/knowledge/works/:code` mem-parse tabel markdown AHSP menjadi
komponen terstruktur. Untuk AHSP proyek, komponen diambil dari metadata hasil
parser XLSX (bukan dari teks), karena baris tanpa kolom kode (mis. "Floor
drain") tetap harus ikut:

```json
{
  "work_code": "1.1.1.1",
  "work_title": "Pembuatan 1 m’ Pagar Sementara dari Kayu ...",
  "components": {
    "tenaga_kerja": [{ "uraian": "Pekerja", "kode": "L.01", "satuan": "OH", "koefisien": 0.6 }],
    "bahan": [{ "uraian": "Kayu Kaso 5/7 kelas II", "kode": null, "satuan": "m3", "koefisien": 0.0387 }],
    "peralatan": []
  }
}
```

Kode yang sama dapat muncul di beberapa dokumen (AHSP nasional vs AHSP proyek,
serta varian dasar vs `+10%`). Respons menyertakan `matches` berisi semua
dokumen yang cocok dengan `category` dan `variant`-nya, sehingga ambiguitas
terlihat dan tidak tersembunyi di balik "dokumen pertama".
```

## Dataset

Snapshot di `backend/knowledge/`:

| File | Isi | SHA-256 |
| --- | --- | --- |
| `rag_knowledge.jsonl` | 4.151 baris (2.814 AHSP, 1.113 halaman, 205 tabel, 19 OCR) | `8081de9cafa25e644d3fbab5275622313eb6e3c69029d022b7ea956601584f86` |
| `rag_eval_qa.jsonl` | 2.814 QA angka untuk evaluasi retrieval | `b3a68c9751dcd709c151d87e06a46e19c127de3ca0e114137b70b4134c462b9e` |
| `project_knowledge.jsonl` | 1.262 dokumen + 1.231 butir dari RAB sekolah (snapshot, di-commit) | lihat baris `manifest` di file |
| `eval-report.json` | evaluasi penuh 2.814 QA PUPR (query utuh) | — |
| `eval-report-semantic.json` | evaluasi yang sama tanpa kode pekerjaan di query | — |
| `eval-report-project.json` | evaluasi 145 QA data proyek | — |
| `source-manifest.json` | metadata resmi 4 dokumen (status, halaman, URL, SHA-256 PDF) | — |
| `dataset-card.json` | ringkasan dataset dan pemisahan train/RAG | — |

Sumber resmi: SE DJBK 47/SE/Dk/2026 (batang tubuh, Lampiran II, Lampiran VI
AHSP Cipta Karya) dan Permen PUPR 8/2023. Dataset asli di `~/qwen-training`
tidak diubah; adapter LoRA dan konfigurasi training tidak disentuh.

Harga material diambil dari database aplikasi bila tersedia, atau dari katalog
seed `MATERIALS`/`SUPPLIERS` di `backend/src/db.js`. Harga tidak diambil dari
LLM.

## Perintah

```bash
cd backend
npm install
npm run knowledge:model          # sekali: unduh model ke backend/models
npm run knowledge:snapshot       # buat ulang snapshot data proyek dari XLSX
npm run knowledge:build          # indeks lengkap -> backend/data/knowledge.db
npm run knowledge:eval           # evaluasi PUPR (default 200 sampel) -> eval-report.json
npm run knowledge:eval -- --all --strip-code   # -> eval-report-semantic.json
npm run knowledge:eval:project   # evaluasi 145 QA data proyek -> eval-report-project.json
npm test                         # termasuk test knowledge engine (provider hash)
```

Opsi build: `--provider local|hash`, `--db <path>`, `--limit N`,
`--no-prices`, `--no-project-data`, `--project-dataset <path>`,
`--include-projects --app-db data/rumah-tumbuh.db`, `--model-dir`.

`knowledge:snapshot` hanya dijalankan bila file sumber di `~/qwen-training`
berubah; hasilnya di-commit. Build dan Docker tidak perlu folder training.

Rebuild setelah dataset berubah: jalankan `knowledge:build` lalu
`POST /api/knowledge/reload` (admin) atau restart backend. Docker: rebuild image
(`docker compose up -d --build`) karena indeks di-bake saat build.

## Evaluasi

`knowledge-eval.mjs` mengambil sampel merata dari `rag_eval_qa.jsonl` dan
mengukur:

- `hit_at_1`, `hit_at_k`: kode pekerjaan referensi ditemukan di peringkat 1/≤k.
- `mrr`: mean reciprocal rank kode pekerjaan.
- `source_hit_at_k`: dokumen + halaman sumber muncul di hasil.
- `number_recall_at_k`: proporsi angka koefisien pada jawaban referensi yang
  benar-benar ada di teks hasil retrieval (grounding angka).
- `--strip-code`: kode pekerjaan dihapus dari pertanyaan untuk menguji
  retrieval semantik, bukan sekadar exact-match kode.

Laporan ditulis ke `backend/knowledge/eval-report.json`. Hasil aktual pada
mesin ini (CPU 4 core) dicatat di bagian berikut.

`knowledge-eval-project.mjs` mengukur data proyek secara terpisah, karena
kriteria "kode AHSP ditemukan" tidak berlaku untuk pertanyaan volume/harga
proyek. Dataset: 145 QA proyek (`~/qwen-training/dataset/project_knowledge_validation.jsonl`).
Kriteria lulus per pertanyaan: angka jawaban referensi muncul di teks hasil,
atau kode harga/WBS/AHSP rujukannya ditemukan. Metrik dilaporkan **per jenis
pertanyaan**, karena satu angka gabungan menyembunyikan jenis yang bermasalah.

Nomor baris pada jawaban referensi berasal dari ekstraksi teks sheet
sebelumnya, bukan nomor baris XLSX. Setelah pemetaan ulang, nomor baris
`Basic price` cocok persis (mis. `B-130` → baris 155), dan hanya 1 dari 145
yang masih menyimpang; skrip mencatatnya di `row_reference_discrepancies`.

### Hasil pengukuran

Diukur pada 15 Des 2026, CPU 4 core, seluruh **2.814** pertanyaan
`rag_eval_qa.jsonl`, `k=10` (laporan lengkap:
`backend/knowledge/eval-report.json` dan `eval-report-semantic.json`):

| Skenario | hit@1 | hit@10 | MRR | source hit@10 | number recall@10 | number exact |
| --- | --- | --- | --- | --- | --- | --- |
| Query utuh (memuat kode pekerjaan) | 0,9858 | 1,0000 | 0,9915 | 1,0000 | 1,0000 | 1,0000 |
| Kode dihapus dari query (`--strip-code`) | 0,6489 | 0,9577 | 0,7563 | 0,9680 | 0,9765 | 0,9620 |

- Build indeks penuh: 5.440 dokumen (4.151 PUPR + 1.262 data proyek + 27
  harga) dalam **735–1.032 detik** (7,4–5,3 dokumen/detik, bergantung beban
  CPU); file SQLite `backend/data/knowledge.db` 31 MB, termasuk 1.231 butir
  terstruktur. Snapshot proyek menambah 1.262 dokumen sehingga build naik dari
  625 detik.
- Setelah model dimuat, query API melalui HTTP ~200 ms (termasuk embedding
  query) untuk index penuh.
- `number_recall` mengukur apakah seluruh angka koefisien pada jawaban
  referensi muncul di teks 10 hasil teratas; 100% pada query utuh.
- Skenario `--strip-code` adalah uji jujur retrieval semantik tanpa bantuan
  kode: hit@10 95,8% tetapi hit@1 64,9%, menunjukkan ranking peringkat pertama
  masih dapat ditingkatkan dengan reranker (lihat keterbatasan).
- Test otomatis backend: **26/26 lulus** (6 test lama + 20 test knowledge,
  termasuk 10 test data proyek).

### Hasil pengukuran data proyek

145 pertanyaan, `k=10`, indeks penuh 5.440 dokumen, model neural
`multilingual-e5-small`. Laporan: `backend/knowledge/eval-report-project.json`.
Kriteria lulus: angka jawaban referensi ditemukan di teks 10 hasil teratas,
**atau** kode harga/WBS/AHSP rujukannya ditemukan, **atau** teks glossary
rujukan muncul (khusus pertanyaan "penjelasan istilah").

| Jenis pertanyaan | Jumlah | Lulus | Rate |
| --- | --- | --- | --- |
| `harga` (Basic price) | 47 | 43 | 0,915 |
| `koefisien_ahsp` | 31 | 29 | 0,935 |
| `nilai_input` (input rumus volumee) | 27 | 25 | 0,926 |
| `volume` (WBS) | 13 | 12 | 0,923 |
| `rab_jumlah_harga` | 10 | 6 | 0,600 |
| `referensi_ahsp` | 7 | 5 | 0,714 |
| `parameter` | 3 | 3 | 1,000 |
| `istilah` | 4 | 3 | 0,750 |
| `rab_komponen` | 3 | 3 | 1,000 |
| **Gabungan** | **145** | **129** | **0,890** |

- `pass@10` 0,890 (angka/kode/nama rujukan ditemukan), `value_hit@10` 0,738,
  `value_hit@1` 0,517.
- `price_code_hit@10` **1,000**: setiap pertanyaan harga menemukan kode harga
  yang benar, walaupun angkanya kadang tidak ikut di peringkat teratas.
- `sheet_hit@10` 0,975 dihitung hanya atas pertanyaan yang jawabannya menyebut
  sheet; denominator ini diperbaiki (sebelumnya dibagi seluruh 145 pertanyaan
  sehingga tampak 0,538).
- `glossary_hit@10` 0,750: 3 dari 4 pertanyaan istilah menemukan teks glossary
  rujukannya. Satu yang gagal adalah "Stop Kontak", yang jawaban referensinya
  memang salah (lihat kekurangan).
- `cross_source_leak` **0** dengan filter `categories` (memang struktural),
  tetapi **0,807 tanpa filter**: bila klien lupa memfilter, 117 dari 145
  pertanyaan proyek mendapat dokumen regulasi/AHSP nasional di 10 hasil
  teratas. Karena itu pemanggil **wajib** memakai filter kategori untuk
  pertanyaan proyek.
- `row_citation@10` 1,000: setiap hasil membawa sheet + baris sumber.

Perbaikan yang dihasilkan evaluasi ini (bukan sekadar angka):

1. Awalnya hanya 102 analisis AHSP terparsing; blok tanpa kode (mis. "Pemasangan
   Kabel Listrik") dan header berlabel "Mod. (Sederhana)" dilewati seluruhnya.
   Setelah diperbaiki: 170 analisis, termasuk 46 blok tanpa kode.
2. `findExactWorkCode` membatasi ke `category = 'ahsp_coefficient'`, sehingga
   kode berawalan huruf dan berformat item proyek tidak pernah ditemukan.
   `koefisien_ahsp` naik dari 0,581 → 0,774 (provider `hash`).
3. `WORK_CODE_RE` tidak mengenali `A.4.6.1.6` maupun `A.5.1.1 14`; kode tidak
   pernah diekstrak dari pertanyaan.
4. Rujukan AHSP pada baris RAB tersimpan di metadata, bukan `work_code`;
   `referensi_ahsp` naik dari 0,286 → 0,714.
5. Komponen AHSP tidak menulis `jumlah biaya` di teks, sehingga "berapa jumlah
   biaya komponen X" mustahil ditemukan; `rab_komponen` naik dari 0 → 0,667.
6. Ambang `high` pada `answerable` diturunkan dari 0,78 ke 0,87 karena e5-small
   memberi cosine ≥ 0,75 bahkan untuk pertanyaan di luar domain.
7. (Audit 15 Des 2026) Pada blok AHSP tanpa kode, baris header bagian sekaligus
   memuat komponen pertama (mis. `B="A", C="Pekerja"`); baris itu di-`continue`
   sehingga komponen "Pekerja" hilang. Judul blok tanpa kode juga tidak punya
   `label`, sehingga teks menampilkan `Analisis harga satuan pekerjaan
   (undefined)`. Setelah diperbaiki: 0 dari 170 dokumen AHSP mengandung
   `undefined`, dan `koefisien_ahsp` naik 0,710 → 0,935.
8. (Audit 15 Des 2026) Baris bahan tanpa kolom kode (mis. "Floor drain",
   "Tee Doos") dibuang karena parser mensyaratkan `c && d`. Kini disimpan
   dengan `kode: null`. Total komponen AHSP naik 812 → 1.096 (+284).
9. (Audit 15 Des 2026) `lookupWorkCode()` mem-parsing teks markdown, padahal
   dokumen AHSP proyek memakai pemisah ` | ` tanpa pipa awal; akibatnya
   komponen kosong. Kini metadata `components` dipakai untuk AHSP proyek, dan
   respons menyertakan `matches` + `variant` sehingga 87 kode yang muncul di
   lebih dari satu kategori/varian tidak tersembunyi di balik "dokumen pertama".
10. (Audit 15 Des 2026) Harness evaluasi proyek sebelumnya mustahil meluluskan
    pertanyaan `istilah` (tidak ada angka/kode yang dicek) dan membagi
    `sheet_hit` dengan seluruh pertanyaan. Ditambahkan kriteria glossary,
    denominator sheet yang benar, serta probe `cross_source_leak_unfiltered`.

### Kekurangan yang masih tersisa pada data proyek

1. **Glossary sumber tidak menempel pada baris yang benar**: kolom "Penjelasan
   Istilah" di sheet `volumee` ada di kolom S, dan teksnya sering diulang pada
   baris berikutnya. Contoh terukur: Stop Kontak ada di baris 552 tanpa
   glossary, sedangkan baris 553 berisi glossary "Plafond gypsum board …".
   Jawaban referensi untuk pertanyaan Stop Kontak memakai teks baris 553, jadi
   1 dari 4 pertanyaan istilah tetap gagal secara jujur. Data sumber harus
   dibersihkan; retrieval tidak boleh mengarang glossary yang tidak ada.
2. **Sebagian jawaban referensi menunjuk komponen pada analisis yang salah**
   (mis. "Isolasi" pada A.5.1.1 14 padahal baris itu milik blok A.8.4.6.3).
   Setelah perbaikan parser, `rab_komponen` lulus 3/3, tetapi kualitas dataset
   validasi tetap perlu diperiksa manual sebelum dipakai sebagai patokan.
3. **`sheet_hit` 0,975** (dari pertanyaan yang menyebut sheet): hasil teratas
   kadang dari sheet lain (RAB vs volumee) yang memuat angka sama. Perlu
   reranker bila ingin peringkat 1 selalu dari sheet yang dimaksud.
4. **Tanpa filter kategori, pencarian mencampur sumber**: 80,7% pertanyaan
   proyek mendapat dokumen non-proyek di 10 hasil teratas. Filter kategori
   adalah kontrak pemakaian, bukan opsional.
5. **Tahun harga proyek tidak tercatat** di file sumber. Tidak ditebak dan tidak
   dilabeli "terkini"; konsumen harus memperlakukannya sebagai referensi.

Catatan perbandingan provider: angka provider `hash` pada laporan lama tidak
lagi sebanding. Indeks dibangun dengan 384 dimensi (model neural); provider
`hash` memakai 512 dimensi, dan sejak audit ini dense search otomatis dimatikan
bila dimensi tidak cocok (lihat `vector_index.compatible`). Untuk membandingkan
provider, indeks harus dibangun ulang dengan provider yang sama.


## Keterbatasan

1. Embedding CPU: build indeks penuh membutuhkan belasan menit pada 4 core;
   query tetap cepat karena hanya satu embedding per permintaan.
2. Model e5-small adalah trade-off ukuran/akurasi. Untuk domain teknik yang
   sangat spesifik, `multilingual-e5-base` atau model terlatih konstruksi dapat
   meningkatkan recall dengan biaya RAM/CPU lebih besar.
3. Vektor disimpan sebagai BLOB dan dipindai di memori; belum ada ANN
   (HNSW/IVF). Cukup untuk fase 1, perlu pgvector bila korpus membesar.
4. Ekstraksi tabel berasal dari pipeline PUPR; 6 item AHSP bermasalah dan
   19 halaman OCR kualitas terbatas (tercatat di `audit_report.json`).
5. Data harga bersifat katalog internal, bukan API supplier real-time. Tahun
   berlaku harga tidak tercatat, jadi `price_status` selalu `unknown` dan
   konsumen tidak boleh memperlakukannya sebagai harga terkini.
6. Indeks `project` (database pengguna) tetap opt-in dan tidak default, untuk
   menghindari pencampuran data pengguna ke knowledge base bersama. Data proyek
   RAB sekolah berbeda: itu snapshot referensi yang di-commit, bukan data
   pengguna, sehingga selalu ikut build (`--no-project-data` untuk melewati).
7. Belum ada integrasi prompt agen/inference service (Fase 2) dan belum ada
   reranker cross-encoder.
8. Satu pertanyaan `istilah` (Stop Kontak) tidak dapat dijawab karena kualitas
   data sumber (glossary tidak menempel ke baris yang benar), bukan karena
   retrieval. Perbaikan harus di pipeline data, bukan di ranking.
9. Filter kategori adalah kontrak: tanpa `categories`, hasil regulasi/AHSP
   nasional bercampur dengan data proyek (terukur 80,7%). API tidak memaksa
   filter karena pemakaian umum (regulasi) juga valid; pemanggil yang
   menanyakan data proyek wajib memfilternya.
10. Deteksi niat harga "terkini" berbasis kata kunci, bukan pemahaman semantik.
    Pertanyaan seperti "harga pasaran sekarang" tercakup, tetapi parafrase yang
    tidak memuat kata kunci tersebut tidak. Penolakan hanya berlaku bila hasil
    harga memang tidak punya `price_status: declared`.
11. Bila model embedding tidak tersedia saat runtime, provider `hash` (512 dim)
    dipakai dan dense search otomatis dimatikan karena tidak cocok dengan indeks
    384 dim. Status melaporkan `vector_index.compatible: false`; kualitas
    pencarian saat itu hanya leksikal, bukan penurunan diam-diam.

## Pekerjaan lanjutan yang disarankan

1. Fase 2: hubungkan `getKnowledgeEngine().search()` + `formatContext()` ke
   layanan inference dan prompt agen; sertakan sitasi otomatis.
2. Tambahkan reranker ringan (cross-encoder) bila metrik hit@1 masih rendah.
3. Perluas cakupan regulasi (SNI, Permen lain) dan harga per kota/tahun.
4. Migrasi ke PostgreSQL + pgvector bila korpus > 50 ribu chunk atau butuh
   multi-server.
5. Perbaiki kualitas data proyek di sumber (glossary per baris, atribusi
   komponen AHSP) agar seluruh pertanyaan `istilah` dapat dijawab dan dataset
   validasi tidak menunjuk komponen yang salah.
6. Pakai `knowledge_items` di tool deterministik Fase 3 sebagai satu-satunya
   sumber angka, bukan teks dokumen.
7. Wajibkan filter kategori di lapisan tool/agen untuk pertanyaan proyek agar
   pencampuran sumber (80,7% tanpa filter) tidak terjadi di produksi.

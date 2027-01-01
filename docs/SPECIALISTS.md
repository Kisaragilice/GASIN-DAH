# Four Specialist Agents (Fase 4)

Dokumen ini menjelaskan runtime specialist, kontrak tiap specialist, integrasi
dengan Knowledge Engine dan Deterministic Construction Tools, serta batasan yang
masih terbuka.

Kode:

```text
backend/src/ai/specialists/runtime.js            shared runtime (envelope, Zod, narasi, penjaga angka)
backend/src/ai/specialists/knowledge.js          akses knowledge_items (katalog, parameter)
backend/src/ai/specialists/house-planning.js     House Planning Agent
backend/src/ai/specialists/cost-estimation.js    Cost Estimation Agent
backend/src/ai/specialists/budget-optimization.js Budget Optimization Agent
backend/src/ai/specialists/quality-assurance.js  Quality Assurance Agent
backend/src/ai/specialists/legacy.js             adapter ke kontrak agen lama
backend/src/ai/specialists/index.js              registry empat specialist
backend/src/routes/specialists.js               POST /api/specialists/:name
backend/tests/specialists.test.js                22 test Fase 4
```

## 1. Prinsip yang ditegakkan

1. **Tools-first.** Backend menghitung lebih dulu lewat `construction/`, lalu
   LLM menerima hasil itu sebagai fakta. Di endpoint specialist, urutannya
   selalu: `compute()` → `narrate()`.
2. **LLM bukan kalkulator.** `narrate()` memanggil `client.chat()` **tanpa**
   parameter `tools`. Model tidak punya jalan memicu kalkulasi, sehingga tidak
   ada tool-calling loop untuk angka.
3. **Angka diperiksa.** Setiap angka di narasi harus ada di fakta hasil tool
   (`verifyNarrationNumbers`). Angka asing tidak dipercaya: narasi diberi
   `llm.status = "unverified_numbers"`, `llm.numbers_authoritative = false`, dan
   peringatan di `warnings`.
4. **Kegagalan LLM bukan kegagalan hasil.** Bila inference service mati,
   `narration: null`, `llm.status: "failed"`, dan seluruh `result` tetap utuh.
5. **Tidak ada orkestrasi.** Setiap specialist berdiri sendiri; tidak ada yang
   memanggil specialist lain. Koordinasi otomatis adalah Fase 5.
6. **Tidak ada RAG kedua.** Semua data dari `knowledge_items` lewat
   `knowledge/store.js`; tidak ada indeks atau tabel baru.
7. **Tidak ada kalkulator kedua.** Semua angka dari `backend/src/construction/`.

## 2. Envelope respons

Semua specialist mengembalikan bentuk yang sama (`specialistEnvelopeSchema`):

```json
{
  "agent": "cost_estimation",
  "status": "complete | partial | unavailable",
  "summary": "ringkasan satu paragraf",
  "result": { "...": "hasil terstruktur per specialist" },
  "assumptions": ["asumsi yang dipakai"],
  "missing_information": ["data yang belum ada"],
  "warnings": ["peringatan"],
  "sources": [{ "kind": "ahsp|parameter|knowledge_document|benchmark", "id": "...", "label": "...", "detail": {} }],
  "next_actions": ["langkah berikutnya"],
  "calculations": [{ "step": "...", "kind": "rab.total", "value": 0, "unit": "Rp", "status": "..." }],
  "narration": "teks dari LLM atau null",
  "llm": {
    "attempted": true,
    "status": "ok | unverified_numbers | failed | skipped",
    "numbers_authoritative": false,
    "unverified_numbers": []
  }
}
```

`calculations` adalah jejak setiap langkah deterministik; di orkestrator entri
ini dicatat ke tabel `tool_calls` sehingga panel "Jejak tool calling" di UI
tetap menampilkan langkah nyata, bukan `[]`.

Arti status:

| Status | Arti |
| --- | --- |
| `complete` | semua data yang dibutuhkan ada |
| `partial` | sebagian berhasil, sebagian tidak (tetap menyertakan yang berhasil) |
| `unavailable` | tidak ada yang bisa dihitung |

`combineSpecialistStatus()` menggabungkan status anak: `unavailable` hanya bila
semua anak `unavailable`.

## 3. Akses data (`knowledge.js`)

| Fungsi | Isi |
| --- | --- |
| `listWorkCatalog(db)` | 72 baris RAB base: WBS, nama, satuan, volume, harga satuan sumber, kode AHSP acuan, section, sheet/row |
| `resolveCostParameters(db)` | Overhead & Profit (0,11), PPN (0,11), Pembulatan RAB (1000), dari sheet `Parameter` |
| `loadParameters(db)` | semua item kategori `parameter` apa adanya |
| `findWorkByWbs` / `findWorkByKeyword` | pencarian katalog |

Katalog diambil dari sheet RAB (bukan `volumee`): hanya baris RAB yang punya
harga satuan dan kode AHSP. 46 dari 72 baris punya tautan AHSP eksplisit.

## 4. House Planning Agent

Input (`.strict()`): `occupants`, `land{length,width,area}`, `rooms[]`,
`floors`, `notes`.

Yang dilakukan:

- Menyusun program ruang. Tanpa `rooms`, program diturunkan dari jumlah
  penghuni (kamar tidur = `ceil(penghuni/2)`, kamar mandi = `ceil(penghuni/3)`).
  Aturan ini **bukan standar teknis** dan selalu muncul di `assumptions`.
- Luas tiap ruang dihitung `construction/geometry.js`; tanpa `area` eksplisit,
  dipakai titik tengah rentang perencanaan internal (`SPACE_BENCHMARKS`), dan
  hal itu dinyatakan sebagai asumsi.
- Luas bangunan = luas bersih × 1,15 (faktor sirkulasi/dinding, dinyatakan).
- Zona publik/privat/servis dan hubungan antar-ruang disusun dari program.
- Kelayakan tapak dihitung dari perbandingan luas. **Batas KDB wilayah tidak
  dinilai** (`kdb_limit: null`) karena tidak ada referensinya.

Output penting: `result.{rooms,net_area,building_area,land,zones,relationships}`.

## 5. Cost Estimation Agent

Input (`.strict()`): `items[]{wbs_code,work_code,name,volume,unit}`,
`budget_limit`, `apply_tax`, `overhead_rate`, `tax_rate`, `round_to`.

Alur:

1. Katalog WBS dimuat dari `knowledge_items`.
2. Item input dicocokkan ke katalog: `wbs_code` → `ahsp_code` → `name`.
   Bila cocok dengan lebih dari satu baris, hasilnya **ambiguous** dan
   dilaporkan — bukan dipilih diam-diam.
3. `calculateRab()` menghitung setiap baris: volume × harga satuan (koefisien
   AHSP × harga dasar).
4. PPN diterapkan dari parameter sumber (`0.11`) hanya bila `apply_tax` true.
5. Total dibulatkan memakai `Pembulatan RAB` (1000) dari sumber.

Yang **tidak** dilakukan (dan tidak boleh ditambahkan tanpa sumber):

- tidak mengarang volume, koefisien, atau harga;
- tidak mengisi nilai tidak diketahui dengan nol — baris itu `unavailable`
  dengan `total: null` dan alasannya di `issues`;
- tidak menambah overhead di level total (Overhead & Profit sudah ada di dalam
  harga satuan AHSP);
- tidak menambah kontingensi (tidak ada di sumber; `breakdown.kontingensi`
  bernilai `null`).

Peringatan yang dipertahankan: `SOURCE_PRICE_INCONSISTENT` (harga satuan hasil
hitung berbeda dari sel sumber — kondisi data, bukan kesalahan calculator).

## 6. Budget Optimization Agent

Input (`.strict()`): `baseline_items[]` (WBS), `scenarios[]{wbs_code, volume?,
unit?, alternative_work_code?, reason, risk_note?}`, `budget_limit`, `top_n`.

- Baseline dihitung ulang dari katalog, bukan dari RAB agen lain.
- Setiap skenario dihitung ulang oleh `calculateRab()`.
- `savings = baseline_line_total - scenario_total`, dari tool.
- `savings_validated` **selalu false**: tidak ada sumber kesetaraan teknis
  material di Knowledge Engine, sehingga penghematan hanya "terhitung", belum
  tervalidasi.
- `reason` wajib (≥5 karakter) agar setiap perubahan spesifikasi dapat diaudit.
- Tanpa `scenarios`, `total_savings_computed: null` — bukan nol. Ringkasan
  menyebut kontributor biaya terbesar dan langkah berikutnya berbahasa
  pengguna (tanpa instruksi skema teknis).
- Skenario yang menaikkan biaya dilaporkan apa adanya (tidak dibalik).

## 7. Quality Assurance Agent

Input (`.strict()`): `planning{building_area,land_area,rooms,floors}`,
`wbs_codes[]`, `budget_limit`, `claims[]`.

Pemeriksaan dan kode temuan:

| Kode | Severity | Isi |
| --- | --- | --- |
| `VOLUME_PRICE_SCALE_MISMATCH` | Critical | volume × harga ≠ sel jumlah dengan rasio ≥100× (salah skala) |
| `TOTAL_CELL_MISMATCH` | High | volume × harga ≠ sel jumlah (selisih kecil) |
| `AHSP_REFERENCE_MISSING` | High | baris tanpa kode AHSP, harga tidak terlacak |
| `WORK_INCOMPLETE_ANALYSIS` | High | pekerjaan belum dapat dihitung |
| `UNIT_MISMATCH` | High | satuan volume tidak sesuai analisis |
| `BUILDING_EXCEEDS_LAND` | High | luas bangunan > lahan pada 1 lantai |
| `CLAIM_VOLUME_MISMATCH` | High | klaim volume berbeda dari sumber |
| `RAB_TOTAL_DIFFERS_FROM_SOURCE` | Medium | total hitung ulang ≠ jumlah sel sumber |
| `ROW_INCOMPLETE` / `WBS_NOT_FOUND` | Medium | baris/data tidak lengkap |
| `PRICE_YEAR_UNKNOWN` | Informational | harga tanpa tahun berlaku |
| `STRUCTURAL_SAFETY_NOT_ASSESSED` | Informational | keamanan struktur tidak dinilai |
| `REGULATION_COMPLIANCE_NOT_ASSESSED` | Informational | kepatuhan regulasi tidak dinilai |

Setiap temuan punya `evidence` yang dapat ditelusuri. QA **tidak** menyatakan
bangunan aman secara struktural dan **tidak** menyatakan kepatuhan regulasi.

Temuan QA membawa `title`/`label` berbahasa manusia (dari `issue-guide.js`)
di samping `code` internal; UI dan export menampilkan label/penjelasan, bukan
kode mesin mentah. Setiap kode QA (termasuk `WBS_NOT_FOUND`, `ROW_INCOMPLETE`,
`VOLUME_PRICE_SCALE_MISMATCH`, `PRICE_YEAR_UNKNOWN`, `UNIT_MISMATCH`, dan
`CLAIM_*`) memiliki label, penjelasan, dan solusi di `issue-guide.js`.

Catatan revisi: temuan lama `VOLUME_PRICE_SCALE_MISMATCH` pada baris `1.2.5`
dan `1.3.5` (2468 vs 2,468) ternyata berasal dari parser snapshot yang membaca
nilai numerik Excel `2.468` sebagai ribuan. Parser `parseNumber()` di
`knowledge/xlsx.js` kini membaca satu titik sebagai desimal (format ribuan
Indonesia seperti `1.100.000` tetap didukung), `toNumber()` di
`knowledge/project.js` memakai parser yang sama, dan snapshot
`project_knowledge.jsonl` sudah diregenerasi. QA tidak lagi menemukan
kesalahan skala tersebut. Data/sumber Excel tidak diubah.

## 8. API

`GET /api/specialists` — daftar specialist (publik).

`POST /api/specialists/:name` — butuh JWT. Body: `{ "input": {...}, "narrate": true|false }`.
`narrate: false` melewati LLM (dipakai test dan klien yang hanya butuh angka).

Contoh:

```bash
curl -s -X POST http://localhost:8235/api/specialists/cost_estimation \
  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"input":{"apply_tax":true},"narrate":false}'
```

Error: `422 VALIDATION_ERROR` (Zod, dengan `details[]`), `404 UNKNOWN_SPECIALIST`,
`503 KNOWLEDGE_NOT_READY` (indeks belum dibangun), `401` tanpa token.

## 9. Compatibility layer (`legacy.js`)

`backend/src/ai/agents.js` kini hanya re-export. `AGENTS`, `agentTools()`,
`buildAgentUserPrompt()`, `computeCostEstimate()`, dan `computeOptimization()`
tetap ada sehingga `orchestrator.js`, `routes/misc.js`, dan `routes/projects.js`
tidak berubah pemanggilannya.

Perubahan perilaku yang disengaja:

- `AGENTS[].tools` kosong dan `agentTools()` mengembalikan `[]`: LLM tidak bisa
  memicu kalkulasi.
- `computeCostEstimate()` tidak lagi memakai kalkulator seed (`lookupMaterialPrice`,
  `estimateLaborCost`, `applyInflation`). `callTool` tetap ada di signature
  tetapi tidak dipakai.
- `computeOptimization()` tidak lagi memakai `identifyCostSavings` yang
  mengarang 6%/8%/5% dan mengklaim "setara" tanpa sumber.
- `breakdown` diisi dari bagian pekerjaan sumber. `kontingensi` bernilai `null`.
- `compliance_status` hanya berarti konsistensi data
  (`FAILED`/`NEEDS_REVIEW`/`NO_BLOCKING_FINDINGS`), bukan kepatuhan regulasi.

Orkestrator: `runLlmAgent()` dan `validateAgentOutput()` dihapus. Agen sekarang
selalu menghitung lebih dulu, lalu opsional menarasikan. `mode: "llm"` berarti
"narasi dihasilkan model", bukan "model menghitung". Circuit breaker
(`llmDisabled`) kini aktif hanya pada kegagalan LLM sungguhan, bukan pada narasi
yang ditandai memuat angka asing.

## 10. Pengujian

```bash
cd backend
npm test                      # 148 test (126 + 22 Fase 4)
node --test tests/specialists.test.js
```

Test Fase 4 memakai Knowledge Engine nyata (bukan mock) dan tidak memanggil
model. Yang dibuktikan antara lain:

- envelope valid untuk keempat specialist;
- luas ruang dari geometry calculator;
- PPN 11% dari parameter sumber, bukan angka model;
- baris `unavailable` tetap `total: null` (tidak menjadi nol);
- LLM menerima narasi tanpa `tools` dan angka tool tidak berubah;
- narasi berangka palsu ditandai `unverified_numbers`;
- inference mati tidak menghilangkan hasil deterministik;
- QA menemukan dua kesalahan skala nyata dan tidak mengklaim keamanan struktur.

## 11. Batasan yang masih terbuka

1. **Tahun harga tidak tercatat.** Semua harga adalah harga proyek referensi
   (Bandar Lampung, gedung sekolah). `price_status: "unknown"`. Jangan menyebut
   sebagai harga terkini.
2. **30 dari 72 baris belum dapat dihitung** karena koefisien/harga tidak
   tersedia atau kode AHSP tidak ditemukan. Itu kondisi data, bukan bug.
3. **Kesetaraan teknis material tidak dapat diverifikasi.** Karena itu
   penghematan tidak pernah ditandai tervalidasi.
4. **QA tidak menilai struktur dan regulasi.** Diperlukan referensi wilayah dan
   data struktur yang belum ada di indeks.
5. **Katalog proyek ≠ katalog rumah.** Volume berasal dari RAB gedung sekolah.
   Untuk rumah pengguna, volume harus dikirim lewat `items`/`scenarios`.
6. **Belum ada orkestrasi antarspecialist** (Fase 5).
7. **Satu generasi LLM serentak**, 20–40 detik per jawaban; `narrate: false`
   disarankan untuk alur yang butuh latensi rendah.

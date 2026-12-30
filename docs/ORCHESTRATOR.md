# AI Orchestrator (Fase 5)

Orchestrator mengoordinasikan empat specialist Fase 4. Lapisan ini **hanya
mengatur alur** — tidak menghitung, tidak mencari pengetahuan sendiri.

Kode:

```text
backend/src/ai/pipeline.js          deteksi tahap, chaining konteks, ringkasan
backend/src/routes/orchestrator.js  API + persistensi percakapan
backend/tests/orchestrator.test.js  16 test integrasi
```

## 1. Prinsip

1. **Tidak ada kalkulator kedua.** Angka tetap dari `construction/` lewat
   specialist. Dibuktikan test: hasil RAB orkestrasi identik dengan memanggil
   `runCostEstimation()` langsung.
2. **Tidak ada RAG kedua.** Semua pengetahuan dari Knowledge Engine.
3. **Specialist tetap mandiri.** Orkestrator tidak wajib; keempat endpoint
   `/api/specialists/:name` tetap bisa dipanggil langsung.
4. **Kegagalan terisolasi.** Satu tahap gagal tidak menghilangkan hasil tahap
   lain, dan dilaporkan di `failures` — tidak disembunyikan.
5. **Partial tidak dinaikkan.** `status` hasil gabungan memakai
   `combineSpecialistStatus()`; `partial` tetap `partial`.

## 2. Pilihan tahap

| Kondisi | Tahap |
| --- | --- |
| `run_all: true` | seluruh pipeline |
| `stages: [...]` | sesuai yang dikirim, diurutkan mengikuti pipeline |
| `message` mengandung nominal Rupiah (`100 juta`, `Rp 150.000.000`, `1,2 miliar`) | planning + cost + konsultasi anggaran |
| `message` mengandung kata biaya (`rab`, `harga`, `anggaran`, ...) | planning + cost |
| `message` mengandung kata optimasi (`hemat`, `alternatif`, ...) | planning + cost + optimization |
| `message` mengandung kata pemeriksaan (`periksa`, `konsistensi`, `qa`, ...) | planning + cost + qa |
| tanpa petunjuk | planning + cost |

Urutan selalu `house_planning → cost_estimation → budget_optimization →
quality_assurance`, karena hasil tahap sebelumnya menjadi input tahap berikutnya.

## 3. Penerusan hasil antar tahap

```text
house_planning    -> context.planning  (building_area, land_area, rooms, floors)
cost_estimation   -> context.cost      (lines, total, grand_total)
                  -> context.baseline_items (WBS + volume + kode AHSP terhitung)
                  -> context.baseline_wbs  (daftar WBS, untuk pemanggil lama)
budget_optimization -> context.optimization
quality_assurance <- context.planning + context.cost
                     claims dibuat dari cost.lines agar QA memverifikasi
                     angka yang benar-benar dipakai
```

Konteks disimpan di kolom `orchestrator_runs.context` (JSON) sehingga
percakapan lanjutan dapat memuatnya.

`baseline_items` membawa volume hasil take-off proyek (bukan hanya kode WBS).
Tanpa volume, tahap optimasi jatuh kembali ke volume katalog referensi
sehingga baseline-nya berbeda dari RAB yang baru dihitung. Bila
`baseline_details` tidak tersedia, specialist optimasi memperingatkan bahwa
baseline memakai volume referensi.

## 4. API

`GET /api/orchestrator` — info pipeline (publik).

`POST /api/orchestrator/:projectId` — butuh JWT.

```json
{
  "message": "berapa RAB dan periksa konsistensinya?",
  "conversation_id": 12,
  "narrate": false
}
```

Respons:

```json
{
  "conversation_id": 13,
  "status": "partial",
  "summary": "Luas bangunan 90.85 m2 untuk 4 penghuni. RAB terhitung Rp1914768000 ...",
  "stages_run": ["house_planning", "cost_estimation", "quality_assurance"],
  "stages_skipped": ["budget_optimization"],
  "failures": [],
  "timeline": [{ "stage": "house_planning", "status": "partial", "duration_ms": 11 }],
  "results": { "cost_estimation": { "agent": "...", "status": "partial", "result": {} } },
  "budget_consultation": null,
  "missing_information": [],
  "warnings": [],
  "sources": [],
  "next_actions": [],
  "specialists": {}
}
```

### Konsultasi anggaran dari nominal

Bila `message` menyebut nominal (parser deterministik `parseBudgetNominal` di
`backend/src/ai/budget-consult.js`), nominal menggantikan `budget_limit` proyek
untuk percakapan tersebut, tahap `house_planning` + `cost_estimation` selalu
dijalankan, lalu `budget_consultation` diisi:

- `assessment`: `status` (`sufficient`/`insufficient`/`unavailable`), estimasi
  RAB deterministik, sisa/kekurangan, persentase pemakaian, biaya per m²;
- `land`: luas lahan, perkiraan tapak (luas bangunan / lantai), rasio tapak,
  `within_land`; batas KDB/KLB wilayah tidak dikarang (`null`);
- `suggestions`: opsi rumah tumbuh (lantai 1 dulu) dan penyesuaian luas
  bangunan yang **dihitung ulang lewat calculator RAB yang sama**, plus saran
  ruang (mis. menunda kamar/carport) dan cara menutup selisih;
- `assumptions`/`warnings`/`limitations`: harga acuan proyek referensi belum
  mencantumkan tahun berlaku sehingga bukan harga pasar terkini.

Nominal tersimpan di konteks percakapan (`context.project.budget_limit`)
sehingga pertanyaan lanjutan tanpa nominal memakai anggaran yang sama. UI tab
**Asisten AI** menampilkan panel konsultasi ini dan menyediakan quick prompt
"Cek anggaran 100 juta".

`GET /api/orchestrator/:projectId/history` — riwayat run (maks. 50).

Error: `401`, `404 PROJECT_NOT_FOUND`, `404 CONVERSATION_NOT_FOUND`,
`422 VALIDATION_ERROR`, `422 NO_STAGES`, `503 KNOWLEDGE_NOT_READY`.

## 5. Batasan

1. **UI orchestrator ada di tab Asisten AI** (`components/orchestrator.ts`),
   terpisah dari alur analisis lama (`/api/projects/:id/analyze`).
2. **Deteksi intent berbasis kata kunci**, bukan pemahaman model. Deterministik
   dan dapat diuji, tetapi tidak memahami parafrase jauh.
3. **Tidak ada pemilihan ulang otomatis.** Bila hasil `partial`, orkestrator
   melaporkan `next_actions`; ia tidak mengulang dengan input berbeda.
4. **Konteks percakapan hanya menyimpan hasil terstruktur**, bukan transkrip
   penuh dan bukan memori jangka panjang.
5. **Satu permintaan = satu pipeline sinkron.** Permintaan melewati antrean AI
   in-process (lihat `docs/TAHAP3.md`); RAB 72 baris butuh ~0,5 detik per tahap.
6. **Kesetaraan teknis material, struktur, dan regulasi** tetap tidak dinilai
   (lihat `docs/SPECIALISTS.md`).
7. **Konsultasi anggaran adalah estimasi perencanaan**, bukan jaminan biaya:
   RAB memakai harga dasar proyek referensi tanpa tahun berlaku, KDB/KLB
   wilayah tidak tersedia, dan skenario luas/rumah tumbuh tidak menggantikan
   desain arsitek/engineer. Nominal yang disebut di UI tetap dapat diubah.

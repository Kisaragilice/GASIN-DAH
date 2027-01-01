# API Reference

Dokumentasi interaktif: `http://localhost:4000/api/docs` (Swagger UI).
Spesifikasi mentah: `http://localhost:4000/api/openapi.json`.

Base URL: `http://localhost:4000`. Semua endpoint kecuali auth, health, dan meta
membutuhkan header:

```http
Authorization: Bearer <JWT>
```

## Format respons

Sukses:

```json
{
  "success": true,
  "data": {},
  "message": "Operation successful",
  "timestamp": "2026-12-11T07:00:00.000Z"
}
```

Gagal:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Data input tidak valid",
    "details": [{ "field": "email", "message": "Invalid email" }]
  },
  "timestamp": "2026-12-11T07:00:00.000Z"
}
```

## Auth

| Method | Path | Body |
| --- | --- | --- |
| POST | `/api/auth/register` | `name, email, password, institution?, level?, student_id?` |
| POST | `/api/auth/login` | `email, password` |
| GET | `/api/auth/me` | - |
| PUT | `/api/auth/profile` | `name?, institution?, student_id?, level?` |
| POST | `/api/auth/verify-status` | - |
| POST | `/api/auth/avatar` | multipart `avatar` (JPG/PNG/WebP/GIF/BMP, maks 5 MB) |
| DELETE | `/api/auth/avatar` | - |
| GET | `/api/avatar/{file}` | publik; nama file acak dari backend, cache immutable |
| POST | `/api/auth/logout` | - (JWT stateless; menandai pengguna offline di presence) |
| POST | `/api/auth/heartbeat` | - (heartbeat presence; dipanggil frontend tiap 15 detik) |

Catatan foto profil: `publicUser` mengembalikan `avatar` (nama file atau `null`) dan
`avatar_url` (`/api/avatar/<file>`). Backend memvalidasi format dari magic bytes
(SVG ditolak karena risiko script), membatasi ukuran 5 MB (`AVATAR_MAX_BYTES`),
menyimpan di `UPLOAD_DIR/avatars`, dan menghapus file lama saat diganti/dihapus.
File disajikan publik dengan nama acak agar bisa dipakai di shell tanpa header.

## Proyek & wizard

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/projects?status=&q=&limit=&offset=` | Daftar proyek milik user |
| POST | `/api/projects` | Buat proyek |
| GET | `/api/projects/:id` | Detail + langkah wizard |
| PUT | `/api/projects/:id` | Update |
| DELETE | `/api/projects/:id` | Hapus proyek + turunannya (analisis, approval, langkah, berkas) |
| PATCH | `/api/projects/:id/status` | `status`, `progress?` |
| POST | `/api/projects/:id/steps/:step` | Simpan langkah 1–4 |
| POST | `/api/projects/:id/step1` … `/step4` | Alias kontrak prompt |
| GET | `/api/projects/:id/steps` | Semua langkah |

### Form dinamis dari prompt (Tahap 1)

| Method | Path | Keterangan |
| --- | --- | --- |
| POST | `/api/planning/form` | `{ prompt, building_type? }` → skema form siap render |

Deterministik, tanpa LLM, tanpa menulis database. Respons berisi `fields[]`
(`text`, `number`, `textarea`, `rooms`, `quality_mix`, `multi`, `toggle`),
`values` (prefill), `detected[]` (apa yang terbaca dari teks), dan `notes[]`.
Jenis bangunan **tidak dibatasi daftar tetap**: katalog template hanya memberi
nilai awal. Tidak ada field anggaran — RAB dihitung sistem.

`building_requirements` kini menerima `building_type`, `occupants`, `rooms[]`
(`{ key, label, count, area }`), `quality_mix` (per struktur/dinding/atap/mep),
`priorities[]`, dan `timeline_enabled`. `timeline.enabled=false` pada hasil
analisis menandai pengguna memilih tanpa jadwal konstruksi (fase tetap dihitung
untuk progres).

## Analisis & agen

| Method | Path | Keterangan |
| --- | --- | --- |
| POST | `/api/projects/:id/analyze` | `{ mode?: "auto"｜"deterministic", wait?: boolean }` |
| GET | `/api/projects/:id/analysis` | Analisis terbaru |
| POST | `/api/projects/:id/analysis/re-run` | Jalankan ulang |
| GET | `/api/projects/:id/agents` | Status 4 agen |
| GET | `/api/analyses?limit=&offset=&status=` | Daftar analisis user (berhalaman: `items,total,limit,offset`). `status` opsional, dipisah koma (`queued,running`), dipakai bilah progres global; status tak dikenal → `422 INVALID_STATUS`. |
| GET | `/api/analyses/:id` | Detail lengkap (agen, tool call, approval, cost) |
| GET | `/api/analyses/:id/tools` | Jejak tool calling |
| GET | `/api/analyses/:id/cost` | Token & biaya |
| GET | `/api/analyses/:id/rab/export` | Export RAB analisis ke `.xlsx` |
| GET | `/api/analyses/:id/audit` | Jejak audit keputusan manusia |
| POST | `/api/admin/inference/unload` | (admin) Lepas model AI dari VRAM sekarang; bergantung layanan inference (`409` beserta alasan bila tidak didukung) |
| PUT | `/api/admin/inference/idle-policy` | (admin) `{ keep_loaded: boolean }` — tahan model AI di VRAM (keep-alive ringan) atau lepas otomatis saat idle |

Analisis async mengembalikan `202` dengan `analysis_id` dan `poll_url`. Gunakan
`?wait=1` atau `body.wait=true` untuk menunggu sampai selesai.

Endpoint daftar (`/api/projects`, `/api/analyses`, `/api/notifications`)
mengembalikan objek `{ items, total, limit, offset }`; parameter `limit`/`offset`
divalidasi dan dibatasi server. Setiap respons membawa header `X-Request-Id`
yang juga dicatat di log JSON backend.

## Budget & RAB

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/projects/:id/budget` | RAB, limit, sisa, utilisasi |
| POST | `/api/projects/:id/budget/estimate` | Estimasi RAB langsung |
| POST | `/api/projects/:id/budget/optimization` | Saran penghematan + ROI |
| GET | `/api/projects/:id/rab/export?analysis_id=` | Export RAB aktual ke Excel (sheet Ringkasan, RAB, Rekap Bagian, Rekap Harga Dasar, Temuan, Validasi & Riwayat, Timeline, Denah, Glosarium; singkatan bertanda `*` dijelaskan di Ringkasan & sheet Glosarium) |
| GET | `/api/projects/:id/drawings` | Metadata gambar kerja skematik dari model bangunan (JSON `sheets[]`: cover, denah per lantai, tampak depan/belakang/samping, potongan A-A/B-B, rencana atap (atap mengikuti tipe bangunan: pelana/cor datar/lengkung), rencana pondasi & sloof, rencana struktur tiap lantai, rencana rangka atap, detail konstruksi, validasi, catatan) + `meta.validation` (isu/`counts`/`document_status`/`engineering_validated:false`) & `meta.geometry_consistency` |
| GET | `/api/projects/:id/drawings/export` | Gambar kerja terpisah sebagai **PDF vektor** A4 landscape dari model yang sama (kop gambar, daftar gambar, denah dengan as/dimensi/dinding/bukaan & tangga, tampak & potongan dengan bentuk atap sesuai tipe bangunan (pelana/cor datar/lengkung), rencana atap, lembar struktur skematik tanpa dimensi/tulangan, detail skematik, validasi & status `BUKAN DED TERVALIDASI`; tanpa tabel volume/jadwal — ada di RAB; terpisah dari export RAB) |

Sheet **Temuan** memuat label temuan yang mudah dibaca (bukan kode mesin mentah), penjelasan, risiko, rekomendasi,
tindakan pengguna, solusi, dan bukti dalam teks terbaca (bukan JSON mentah).
Sheet **Timeline** dan **Denah** memakai data timeline analisis dan
`project_floors` (atau denah hasil generate deterministik bila belum tersimpan).
Gambar kerja bersifat skematik dan tidak mengubah angka RAB. Bila `building_area` RAB berbeda dari luas geometri denah, metadata validasi melaporkan `RAB_AREA_MISMATCH` (peringatan) dan RAB perlu dianalisis ulang; RAB tidak dihitung ulang diam-diam.

## Timeline & fase

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/projects/:id/timeline` | Timeline lengkap |
| POST | `/api/projects/:id/timeline/update` | `{ progress, phase_id? }` |
| GET | `/api/projects/:id/phases` | Fase konstruksi |

## File

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/projects/:id/files` | Daftar file |
| POST | `/api/projects/:id/files` | Multipart, field `file` |
| GET | `/api/projects/:id/files/:fileId/download` | Unduh |
| DELETE | `/api/projects/:id/files/:fileId` | Hapus |
| POST | `/api/projects/:id/files/:fileId/reprocess` | Ekstrak ulang teks dokumen |

Unggahan langsung diekstrak: TXT/MD/CSV, DOCX, XLSX, dan PDF (best-effort).
Gambar/DWG/DXF ditandai `metadata_only`. Respons file memuat
`extraction_status`, `extraction_error`, `extracted_chars`, dan
`extraction_excerpt`; teks penuh tidak dikirim di daftar file. Dokumen yang
terbaca menjadi konteks di analisis (`documents_used`, `sources` kind
`project_document`) **tanpa** mengubah angka RAB.

## Approval (Human-in-the-Loop)

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/analyses/:id/approvals` | Daftar approval |
| POST | `/api/analyses/:id/approvals/:approvalId/decision` | `{ selected_option, rejection_reason? }` → `rab_status`, `project_status`, `audit_event` |
| GET | `/api/analyses/:id/audit` | Riwayat `approval_events` (created/decided) |

Setiap opsi approval memuat `impact` dan `effect`. Approval `rab_validation`
selalu dibuat; `approve` penuh → `rab_status=approved`, analysis `approved`,
proyek `in_progress`. Reject/changes_requested → `rab_status=rejected` atau
`changes_requested`, proyek tetap `waiting_approval`. Angka RAB tidak pernah
diubah oleh keputusan (hanya blok `validation` di `rab_estimate`).

Judul, deskripsi, dan opsi approval bersifat kontekstual per jenis
(`budget_approval`, `safety_approval`, `rab_validation`); temuan QA hanya
ditampilkan pada langkah kualitas, dan pengguna dapat menyertakan
`rejection_reason` sebagai catatan keputusan. Saat analisis baru dijalankan,
approval `pending` milik analisis lama proyek yang sama ditandai
`status='superseded'` sehingga tidak ada pertanyaan menumpuk.

## Form perencanaan

`POST /api/planning/form` mengembalikan `fields[]` termasuk `land_area`
(luas lahan m²) selain `length`/`width`; pola teks seperti "luas lahan 150 m2"
atau "lahan 10x12 m" mengisi nilainya secara deterministik. Nilai
`land_info.area` dipakai house planning dan take-off RAB.

## Construction Knowledge Engine (RAG)

Lihat [`KNOWLEDGE_ENGINE.md`](KNOWLEDGE_ENGINE.md) untuk arsitektur dan dataset.

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/knowledge/status` | Publik: kesiapan indeks, jumlah dokumen, provider/model embedding |
| GET | `/api/knowledge/search?q=&intent=&category=&categories=&doc_id=&work_code=&year=&location=&limit=` | Hybrid dense + BM25, metadata sumber, sinyal `answerable` dan `data_currency` |
| GET | `/api/knowledge/items?category=&sheet=&work_code=&price_code=&name=&limit=` | Butir terstruktur (volume/harga/koefisien/durasi/parameter) untuk tool deterministik |
| GET | `/api/knowledge/works/:code` | Item AHSP + komponen tenaga kerja/bahan/peralatan terstruktur |
| GET | `/api/knowledge/documents/:id` | Teks lengkap + metadata (halaman, tahun, lokasi, sumber) |
| GET | `/api/knowledge/categories` | Jumlah dokumen per kategori |
| POST | `/api/knowledge/reload` | Admin: muat ulang indeks dari disk |
| POST | `/api/knowledge/ask` | RAG Fase 2: pertanyaan → retrieval → inference service; jawaban + `sources` + `answerable` |
| GET | `/api/tools` | Publik: daftar kalkulasi deterministik Fase 3 |
| POST | `/api/tools/calculations/:name` | Jalankan kalkulasi (geometri/AHSP/kebutuhan/biaya/RAB) — tidak memanggil LLM |
| POST | `/api/tools/calculations/:name/summary` | Hasil kalkulasi + ringkasan teks untuk LLM |
| GET | `/api/specialists` | Publik: daftar empat specialist Fase 4 |
| GET | `/api/orchestrator` | Publik: info pipeline Fase 5 |
| POST | `/api/orchestrator/:projectId` | Jalankan orchestrator (pilih & koordinasikan specialist) — angka dari tools; nominal anggaran di pesan memicu `budget_consultation` deterministik |
| GET | `/api/orchestrator/:projectId/history` | Riwayat percakapan orchestrator |
| POST | `/api/specialists/:name` | Jalankan satu specialist (`house_planning`, `cost_estimation`, `budget_optimization`, `quality_assurance`) — angka dari tools, LLM hanya narasi |

`intent` menerima `general`, `planning`, `ahsp`, `cost`, `technical`, atau
`project`. `categories` menerima daftar dipisah koma, mis.
`categories=project_volume,project_rab` — wajib dipakai agar pertanyaan tentang
satu proyek tidak dijawab dari dokumen regulasi nasional.

Respons `search` memuat `answerable` per pencarian:

```json
{ "answerable": false, "confidence": "none",
  "reason": "Pertanyaan tidak memuat istilah yang ada di indeks; data kemungkinan tidak tersedia.",
  "top_score": 0.79,
  "signals": { "dense": 0.79, "lexical": 1, "exact_work_code": false, "coverage": 0 } }
```

`confidence` = `high | medium | low | none`. `coverage` adalah proporsi kata
bermakna pertanyaan yang muncul di teks hasil; `coverage < 0,2` selalu berarti
data tidak tersedia. Bila pertanyaan menuntut harga waktu nyata ("saat ini",
"terkini", `current`, `latest`) dan tidak ada hasil harga dengan tahun berlaku
yang dinyatakan, `answerable` bernilai `false` dengan `confidence: low` dan
`signals.temporal_ok: false`; hasilnya tetap dikembalikan sebagai referensi.
Setiap hasil juga membawa `data_currency` yang menyatakan
apakah harga itu katalog atau harga proyek dan apakah tahunnya diketahui:

```json
{ "kind": "project_price_reference", "price_status": "unknown", "year": null,
  "location": "Kota Bandar Lampung", "currency": "IDR",
  "note": "tahun harga tidak tercatat; jangan dianggap harga terkini" }
```

`POST /api/knowledge/ask` (butuh JWT) menjalankan alur RAG Fase 2:
retrieval dari Knowledge Engine, prompt dengan aturan anti-karang, lalu
inference service (lihat `docs/INFERENCE_SERVICE.md`). Field `answerable` dan
`confidence` ditentukan backend dari sinyal engine, bukan dari model. Saat
inference service mati, endpoint mengembalikan `503 LLM_UNAVAILABLE` dengan
`details.retrieval` tetap terisi.

Request:

```json
{ "query": "volume Pemancangan Tiang Pancang di proyek sekolah",
  "intent": "project", "limit": 8, "max_tokens": 500,
  "history": [ { "role": "user", "content": "..." } ] }
```

`intent` opsional (`general|planning|ahsp|cost|technical|project`); pertanyaan
yang menyebut proyek/RAB/WBS otomatis difilter ke kategori `project_*`.

`GET /api/knowledge/items` wajib diberi minimal satu filter. Contoh:

```bash
curl -H "Authorization: Bearer $TOKEN" \
  'http://localhost:4000/api/knowledge/items?price_code=B-130'
```

```json
{ "count": 2, "items": [
  { "category": "price", "sheet": "Basic price", "sheet_row": 155,
    "price_code": "B-130", "name": "Keramik 60/60 Warna Polished",
    "unit": "m2", "value": 222500,
    "attributes": { "variant": "base", "price_year": null, "currency": "IDR" } } ] }
```

`intent`: `general`, `planning`, `ahsp`, `cost`, `technical`, `project`. Respons
pencarian menyertakan `score_breakdown` (`dense`, `lexical`, `category_prior`,
`exact_work_code`) dan `citation` siap pakai. Indeks yang belum dibangun
mengembalikan `503 KNOWLEDGE_NOT_READY`.

## Notifikasi & meta

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/notifications?unread=1&limit=&offset=` | Notifikasi (berhalaman) |
| PATCH | `/api/notifications/:id/read` | Tandai dibaca |
| POST | `/api/notifications/read-all` | Tandai semua |
| GET | `/api/health` | Status DB + LLM |
| GET | `/api/meta/agents` | Daftar agen & tool |
| GET | `/api/meta/tools` | Daftar tool + schema |
| GET | `/api/meta/materials` | Katalog material |
| GET | `/api/meta/llm` | Konfigurasi & status model (wajib login; `base_url`/`models` hanya admin) |

## Tahap 3 — kuota AI & monitoring admin

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/ai/usage` | Kuota AI harian pengguna, status antrean agregat, riwayat permintaan sendiri |
| GET | `/api/admin/overview` | Monitoring server, DB, model/inference, **mode komputasi AI (`ai.runtime`: `gpu`/`cpu`/`unknown` + perangkat)**, metrik GPU/VRAM (`ai.gpu`), CPU/RAM/proses inference (`ai.system_memory`), **kebijakan tahan-VRAM (`ai.idle_policy`)**, **pengguna online (`presence`)**, antrean, penggunaan, log (admin) |
| GET | `/api/admin/users` | Daftar pengguna + pemakaian AI, sisa kuota, antrean aktif/menunggu, dan status `online`/`last_seen_at` per pengguna (admin) |
| DELETE | `/api/admin/users/:id` | (admin) Hapus akun + proyek/analisis/notifikasi/berkas/avatar. `422 CANNOT_DELETE_SELF`/`LAST_ADMIN`; pengguna biasa `403`; log aktivitas `admin` dicatat |
| GET | `/api/admin/logs?level=&category=&limit=&offset=` | Log sistem/aktivitas/error (admin) |

Permintaan AI (orchestrator, specialist, knowledge/ask, analyze) melewati
antrean in-process dengan konkurensi 1 dan kuota harian per peran
(`user` 30, `demo` 200, `admin` tanpa batas; dapat diubah lewat env).
Error antrean/kuota: `429 AI_QUOTA_EXCEEDED`, `503 AI_QUEUE_FULL`,
`504 AI_QUEUE_TIMEOUT`. Detail di `docs/TAHAP3.md`.

## Kode error umum

| Status | Code | Arti |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` / `INVALID_TOKEN` | Token tidak ada / tidak valid |
| 403 | `FORBIDDEN` | Bukan pemilik resource |
| 404 | `PROJECT_NOT_FOUND` / `ANALYSIS_NOT_FOUND` | Resource tidak ada |
| 409 | `APPROVAL_DECIDED` | Approval sudah diputuskan |
| 422 | `VALIDATION_ERROR` | Input tidak valid |
| 429 | `RATE_LIMITED` | Terlalu banyak permintaan |
| 429 | `AI_QUOTA_EXCEEDED` | Kuota AI harian pengguna habis |
| 503 | `AI_QUEUE_FULL` | Antrean AI penuh |
| 504 | `AI_QUEUE_TIMEOUT` | Permintaan AI melewati batas waktu antrean |
| 503 | `KNOWLEDGE_NOT_READY` | Indeks RAG belum dibangun / model tidak tersedia |

### Engineering input & record

| Method | Endpoint | Keterangan |
| --- | --- | --- |
| GET | `/api/engineering/projects/:id/engineering-input` | Draft geometri + checklist kekurangan input + input tersimpan + `input_signature` |
| PUT | `/api/engineering/projects/:id/engineering-input` | Simpan input engineering eksplisit (`frame`, `engineering`, `design_parameters`, `members`, `design_elements`, `mep`, `specifications`) |
| DELETE | `/api/engineering/projects/:id/engineering-input` | Hapus input tersimpan |
| GET | `/api/engineering/projects/:id/engineering-record` | Record terbaru + `stale`/`stale_reasons` (geometri/input) + `result` terpulihkan dari snapshot (fallback ringkas untuk record lama) + riwayat |
| POST | `/api/engineering/projects/:id/pipeline` | Jalankan pipeline deterministik (memakai input tersimpan bila ada; `requires_data` bila 0 elemen `calculated`) |

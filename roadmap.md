# GASIN-DAH — Development Roadmap

**Nama:** Rumah Tumbuh AI  
**Tujuan:** Sistem perencanaan rumah berbantuan AI, mulai dari kebutuhan pengguna, perencanaan bangunan, estimasi biaya, optimasi anggaran, hingga pemeriksaan kualitas teknis.

> Catatan penomoran: roadmap ini adalah **jalur program AI (Fase 0–7)**.
> Tahap pengerjaan produk yang lebih lama (Tahap 1–4: frontend, backend,
> orkestrasi AI, integrasi/Docker) dicatat di `AGENTS.md` dan tidak memakai
> nomor yang sama.

## STATUS PROYEK

- [x] Fase 0 — Fondasi AI Lokal
- [x] Fase 1 — Construction Knowledge Engine (RAG)
- [x] Fase 2 — Local AI Inference Service
- [x] Fase 3 — Deterministic Construction Tools
- [ ] Fase 4 — AI Agent Development
- [ ] Fase 5 — AI Orchestrator
- [ ] Fase 6 — Integrasi GASIN-DAH
- [ ] Fase 7 — Testing, Evaluation & Hardening

---

## FASE 0 — Fondasi AI Lokal

**Status: SELESAI**

- [x] Menyiapkan lingkungan training berbasis ROCm.
- [x] Menyiapkan model Qwen3.5-4B.
- [x] Menyiapkan dataset konstruksi.
- [x] Mengumpulkan referensi PUPR dan AHSP.
- [x] Menggabungkan dataset PUPR dan data proyek.
- [x] Melakukan fine-tuning LoRA selama sekitar 15 jam.
- [x] Menghasilkan adapter LoRA.

Hasil: Model AI lokal memiliki fondasi pengetahuan konstruksi dan RAB.

Lokasi training: `~/qwen-training`

## FASE 1 — Construction Knowledge Engine

**Status: SELESAI (14 Des 2026)**

- [x] Memeriksa struktur dataset RAG yang sudah tersedia.
- [x] Menentukan teknologi embedding dan vector database.
- [x] Mengimplementasikan indexing dokumen.
- [x] Mengimplementasikan semantic search.
- [x] Mengimplementasikan pencarian berdasarkan kode pekerjaan.
- [x] Menyediakan metadata sumber, halaman, satuan, tahun, dan lokasi.
- [x] Memisahkan data regulasi, koefisien AHSP, harga, dan data proyek.
- [x] Mengimplementasikan retrieval dan ranking.
- [x] Menguji relevansi serta akurasi hasil pencarian.
- [x] Mengindeks data proyek referensi (RAB sekolah) pada kategori terpisah.
- [x] Menyimpan butir terstruktur (volume, harga, koefisien, durasi) di
      `knowledge_items` agar tool deterministik tidak mem-parsing teks.
- [x] Menyatakan data tidak tersedia (sinyal `answerable`) alih-alih mengarang.
- [x] Menandai kesegaran harga (`price_status`) tanpa menebak tahun.

Hasil: Pusat pengetahuan konstruksi yang dapat digunakan seluruh AI Agent.

Implementasi: `backend/src/knowledge/`, API `/api/knowledge/*`, CLI
`knowledge:model/build/eval`, snapshot dataset di `backend/knowledge/`,
dokumentasi `docs/KNOWLEDGE_ENGINE.md`.

Verifikasi (15 Des 2026, audit ulang): indeks 5.440 dokumen (4.151 PUPR + 1.262
data proyek + 27 harga) dan 1.231 butir terstruktur, embedding lokal
`Xenova/multilingual-e5-small` (384 dim) + SQLite FTS5; evaluasi penuh 2.814 QA
PUPR: hit@1 0,9858 / hit@10 1,0000 / number recall 1,0000 (query utuh) dan
hit@1 0,6489 / hit@10 0,9577 (tanpa kode pekerjaan); evaluasi 145 QA data
proyek: pass@10 0,890, kode harga hit 1,000, glossary hit 0,750, kebocoran
lintas sumber 0 **dengan filter kategori** (0,807 tanpa filter); test backend
26/26 lulus.

Sisa pekerjaan Fase 1 yang **tidak** ditutup: kualitas data sumber membuat
pertanyaan "penjelasan istilah" Stop Kontak (1 dari 4) belum dapat dijawab
secara jujur, dan tanpa filter kategori hasil proyek tercampur sumber regulasi;
lihat `docs/KNOWLEDGE_ENGINE.md` bagian kekurangan.

## FASE 2 — Local AI Inference Service

**Status: SELESAI (15 Des 2026)**

- [x] Menjalankan Qwen3.5-4B dengan adapter LoRA.
- [x] Membuat layanan API inference.
- [x] Mengintegrasikan RAG dengan inference.
- [x] Mendukung percakapan dan konteks proyek.
- [x] Mengatur batas token dan penggunaan VRAM.
- [x] Menangani timeout, error, dan pemulihan layanan.
- [x] Menyediakan health check.

Hasil: AI lokal dapat digunakan GASIN-DAH melalui API.

Verifikasi (15 Des 2026): inference service FastAPI di atas ROCm (image
`rocm/pytorch` yang sama dengan training), model 4-bit NF4 + adapter LoRA
`qwen35-4b-qlora-pupr-school`, load 40 s, VRAM peak ~3,3 GB pada RX 6600 XT
(gfx1032); generasi ~21–40 s per jawaban. Endpoint `GET /health`,
`GET /v1/models`, `POST /v1/chat/completions` (OpenAI-compatible, port
loopback 5000). Integrasi RAG lewat `backend/src/ai/rag.js` + route
`POST /api/knowledge/ask`: pertanyaan proyek difilter `project_*`, harga
tanpa tahun tidak boleh disebut terkini, `answerable:false` memaksa model
menyatakan data tidak tersedia. Test backend 39/39 (13 test RAG baru).
Evaluasi `scripts/ai-eval.mjs` (14 QA proyek + 3 di luar domain): number
overlap RAG 0,96 vs tanpa konteks 0,30, sitasi 1,00, penolakan di luar
domain 3/3. Laporan: `backend/knowledge/ai-eval-report.json`.

## FASE 3 — Deterministic Construction Tools

**Status: SELESAI (15 Des 2026)**

- [x] Kalkulasi luas dan volume bangunan.
- [x] Kalkulasi kebutuhan material.
- [x] Kalkulasi tenaga kerja.
- [x] Kalkulasi koefisien AHSP.
- [x] Kalkulasi harga satuan pekerjaan.
- [x] Kalkulasi total RAB.
- [x] Kalkulasi pajak dan overhead.
- [x] Validasi satuan, pembulatan, dan konsistensi perhitungan.

Hasil: Mesin perhitungan konstruksi yang akurat, konsisten, dan dapat diuji.

Verifikasi (15 Des 2026): modul `backend/src/construction/` (result, units,
geometry, ahsp-source, requirements, cost, rab, index) + route
`/api/tools/calculations/:name`. 72 test baru (30 rumus murni, 42 berbasis
data nyata, 15 API) → total backend **126/126**. RAB dua baris nyata
(Pembersihan Lahan 397,5 m² dan Bowplank 67 m) direkonstruksi **persis**
dari `knowledge_items`: Rp8.603.887,5 + Rp1.815.297,33 = Rp10.419.184,83,
sama dengan sel RAB sumber, dengan rekonsiliasi otomatis per kode WBS.
Detail rumus, aturan satuan/harga, dan batasan di
`docs/DETERMINISTIC_TOOLS.md`.

## FASE 4 — AI Agent Development

**Status: SELESAI (15 Des 2026)**

Implementasi: `backend/src/ai/specialists/` (runtime + empat specialist +
`legacy.js`), route `POST /api/specialists/:name`, dan `backend/tests/specialists.test.js`.

Arsitektur: satu shared runtime, empat implementasi terpisah. Alur **tools-first**
— angka dihitung `construction/` lebih dulu, LLM hanya menarasikan. LLM tidak
menerima daftar tool, sehingga tidak ada jalur tool-calling untuk menghitung.

### 4.1 House Planning Agent
- [x] Menggali kebutuhan pengguna (input: penghuni, lahan, ruang, lantai).
- [x] Menentukan kebutuhan ruang (program ruang + benchmark perencanaan terbuka).
- [x] Menyusun konsep dan spesifikasi rumah (zona, hubungan antar-ruang).
- [x] Menyusun kebutuhan luas dan tata letak (luas via `geometry.js`).

### 4.2 Cost Estimation Agent
- [x] Mengidentifikasi pekerjaan konstruksi (katalog WBS dari `knowledge_items`).
- [x] Mengambil referensi AHSP (kode AHSP per baris, 46/72 baris tertaut).
- [x] Menghitung volume dan biaya (RAB calculator; volume sumber atau input).
- [x] Menyusun RAB (status `complete`/`partial`/`unavailable` per baris).

### 4.3 Budget Optimization Agent
- [x] Membandingkan alternatif material (skenario eksplisit, dihitung ulang).
- [x] Mengoptimalkan spesifikasi (ubah volume/kode AHSP atas permintaan).
- [x] Menyesuaikan perencanaan dengan anggaran (budget limit + utilisasi).
- [x] Menghitung dampak perubahan terhadap biaya (selisih nominal & persen).

### 4.4 Quality Assurance Agent
- [x] Memeriksa konsistensi perencanaan (bangunan vs lahan).
- [x] Memeriksa spesifikasi teknis (konsistensi volume x harga, skala).
- [x] Mengidentifikasi risiko (severity Critical..Informational + bukti).
- [x] Memeriksa kelengkapan dan kesesuaian dokumen (analisis & keterlacakan).

Hasil: Empat agen spesialis dengan tanggung jawab dan batasan yang jelas.

Batasan yang dinyatakan terbuka (bukan cacat tersembunyi):
- QA **tidak** menilai keamanan struktur dan **tidak** menyatakan kepatuhan
  regulasi (tidak ada referensi wilayah di Knowledge Engine).
- Kesetaraan teknis material tidak dapat diverifikasi; penghematan selalu
  bertanda "belum tervalidasi".
- Harga memakai harga proyek referensi; tahun berlaku tidak tercatat.

Detail kontrak, alur, dan batasan: `docs/SPECIALISTS.md`.

## FASE 5 — AI Orchestrator

**Status: SELESAI (15 Des 2026)**

Implementasi: `backend/src/ai/pipeline.js`, `backend/src/routes/orchestrator.js`,
`backend/tests/orchestrator.test.js` (16 test). Dokumentasi `docs/ORCHESTRATOR.md`.

- [x] Mengatur alur kerja antaragen (`PIPELINE` + urutan dependensi).
- [x] Mengarahkan permintaan ke agen yang tepat (`detectStages`, deterministik).
- [x] Mengelola konteks dan riwayat proyek (tabel `orchestrator_runs`).
- [x] Mengatur pemanggilan deterministic tools (via specialist, bukan di sini).
- [x] Mengelola hasil dan validasi antaragen (konteks chaining + `claims` QA).
- [x] Menangani kegagalan agen dan mekanisme fallback (isolasi per tahap).

Hasil: Satu sistem AI terpadu yang mengoordinasikan empat agen.

Batasan: deteksi intent berbasis kata kunci; belum ada UI orchestrator; satu
permintaan = satu pipeline sinkron; tidak mengulang otomatis saat `partial`.

## FASE 6 — Integrasi GASIN-DAH

**Status: SELESAI (15 Des 2026)**

Frontend memakai AI Orchestrator Fase 5. Dokumentasi `docs/FRONTEND_INTEGRATION.md`.

- [x] Mengintegrasikan layanan AI dengan backend (`/api/orchestrator`).
- [x] Mengintegrasikan AI Orchestrator (tab "Orkestrasi" di detail proyek).
- [x] Menghubungkan frontend dengan alur konsultasi AI (permintaan + saran cepat).
- [x] Menampilkan hasil perencanaan rumah (metrik luas bangunan).
- [x] Menampilkan hasil estimasi dan RAB (total + jumlah baris lengkap/belum).
- [x] Menampilkan alternatif optimasi anggaran (selisih skenario).
- [x] Menampilkan hasil pemeriksaan QA (Critical/High dari data sumber).
- [x] Progres tiap specialist, sumber, asumsi, peringatan, informasi kurang.
- [x] Riwayat dan kelanjutan percakapan (`conversation_id`).
- [x] Penanganan loading, error, partial, unavailable, narasi AI gagal.
- [x] Uji frontend-backend: 165 test backend + 3 E2E browser (desktop & mobile).

Hasil: Alur pengguna utuh dari proyek baru sampai laporan QA.

Batasan: input per tahap belum bisa diedit dari UI; belum ada streaming; jalur
"Jalankan analisis" lama dan tab Orkestrasi menyimpan riwayat terpisah.

## FASE 7 — Testing, Evaluation & Hardening

**Status: BELUM SELESAI**

- [ ] Pengujian skenario perencanaan rumah.
- [ ] Pengujian akurasi perhitungan RAB.
- [ ] Pengujian ketepatan retrieval.
- [ ] Pengujian konsistensi antaragen.
- [ ] Pengujian keamanan API dan data.
- [ ] Pengujian performa server dan GPU.
- [ ] Pengujian error handling.
- [ ] Perbaikan berdasarkan hasil evaluasi.

Hasil: GASIN-DAH siap digunakan dengan kemampuan dan batasan yang terukur.

---

## PRINSIP PENGEMBANGAN

1. GASIN-DAH tetap menjadi aplikasi utama.
2. Qwen dan RAG merupakan infrastruktur AI pendukung.
3. LLM tidak boleh menjadi kalkulator utama.
4. Semua perhitungan penting harus melalui deterministic tools.
5. Data harus memiliki sumber dan metadata yang jelas.
6. Sistem harus mendukung pergantian model AI.
7. Agen AI wajib memeriksa implementasi yang sudah ada sebelum mengubahnya.
8. Jangan menghapus atau mengganti fitur yang sudah berjalan tanpa alasan dan persetujuan.
9. Setiap fase harus diuji dan didokumentasikan sebelum dinyatakan selesai.

**Aturan status:** Fase hanya boleh dicentang selesai setelah implementasi dan pengujiannya benar-benar berhasil.

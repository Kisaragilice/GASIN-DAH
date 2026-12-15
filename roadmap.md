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
- [ ] Fase 2 — Local AI Inference Service
- [ ] Fase 3 — Deterministic Construction Tools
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

**Status: BELUM SELESAI**

- [ ] Menjalankan Qwen3.5-4B dengan adapter LoRA.
- [ ] Membuat layanan API inference.
- [ ] Mengintegrasikan RAG dengan inference.
- [ ] Mendukung percakapan dan konteks proyek.
- [ ] Mengatur batas token dan penggunaan VRAM.
- [ ] Menangani timeout, error, dan pemulihan layanan.
- [ ] Menyediakan health check.

Hasil: AI lokal dapat digunakan GASIN-DAH melalui API.

## FASE 3 — Deterministic Construction Tools

**Status: BELUM SELESAI**

- [ ] Kalkulasi luas dan volume bangunan.
- [ ] Kalkulasi kebutuhan material.
- [ ] Kalkulasi tenaga kerja.
- [ ] Kalkulasi koefisien AHSP.
- [ ] Kalkulasi harga satuan pekerjaan.
- [ ] Kalkulasi total RAB.
- [ ] Kalkulasi pajak dan overhead.
- [ ] Validasi satuan, pembulatan, dan konsistensi perhitungan.

Hasil: Mesin perhitungan konstruksi yang akurat, konsisten, dan dapat diuji.

## FASE 4 — AI Agent Development

**Status: BELUM SELESAI**

### 4.1 House Planning Agent
- [ ] Menggali kebutuhan pengguna.
- [ ] Menentukan kebutuhan ruang.
- [ ] Menyusun konsep dan spesifikasi rumah.
- [ ] Menyusun kebutuhan luas dan tata letak.

### 4.2 Cost Estimation Agent
- [ ] Mengidentifikasi pekerjaan konstruksi.
- [ ] Mengambil referensi AHSP.
- [ ] Menghitung volume dan biaya.
- [ ] Menyusun RAB.

### 4.3 Budget Optimization Agent
- [ ] Membandingkan alternatif material.
- [ ] Mengoptimalkan spesifikasi.
- [ ] Menyesuaikan perencanaan dengan anggaran.
- [ ] Menghitung dampak perubahan terhadap biaya.

### 4.4 Quality Assurance Agent
- [ ] Memeriksa konsistensi perencanaan.
- [ ] Memeriksa spesifikasi teknis.
- [ ] Mengidentifikasi risiko.
- [ ] Memeriksa kelengkapan dan kesesuaian dokumen.

Hasil: Empat agen spesialis dengan tanggung jawab dan batasan yang jelas.

## FASE 5 — AI Orchestrator

**Status: BELUM SELESAI**

- [ ] Mengatur alur kerja antaragen.
- [ ] Mengarahkan permintaan ke agen yang tepat.
- [ ] Mengelola konteks dan riwayat proyek.
- [ ] Mengatur pemanggilan deterministic tools.
- [ ] Mengelola hasil dan validasi antaragen.
- [ ] Menangani kegagalan agen dan mekanisme fallback.

Hasil: Satu sistem AI terpadu yang mengoordinasikan empat agen.

## FASE 6 — Integrasi GASIN-DAH

**Status: BELUM SELESAI**

- [ ] Mengintegrasikan layanan AI dengan backend.
- [ ] Mengintegrasikan AI Orchestrator.
- [ ] Menghubungkan frontend dengan alur konsultasi AI.
- [ ] Menampilkan hasil perencanaan rumah.
- [ ] Menampilkan hasil estimasi dan RAB.
- [ ] Menampilkan alternatif optimasi anggaran.
- [ ] Menampilkan hasil pemeriksaan QA.
- [ ] Menyimpan dan mengelola proyek pengguna.

Hasil: Seluruh kemampuan AI dapat digunakan melalui aplikasi GASIN-DAH.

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

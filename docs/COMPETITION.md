# Artefak Kompetisi — Rumah Tumbuh AI

Checklist Tahap 4 dan skrip demo. Sesuaikan nama tim, judul, dan tautan sebelum
mengumpulkan.

## 1. Checklist Deliverable

| Deliverable | Status | Lokasi / Catatan |
| --- | --- | --- |
| Repository kode | Siap | Repo ini; branch `main` |
| README teknis | Siap | [`../README.md`](../README.md) |
| Proposal teknis | Perlu finalisasi | Gunakan kerangka di bawah |
| Demo langsung | Siap | Jalankan lokal atau Docker Compose |
| Video demonstrasi | Perlu rekaman | Ikuti skrip demo di bawah |
| Poster | Perlu desain | Gunakan tangkapan layar dashboard + approval |
| Dokumentasi API | Siap | `/api/docs` (Swagger UI) |
| Akun demo | Siap | `demo@rumahtumbuh.ai` / `demo123` |

## 2. Skrip Demo (3–5 menit)

1. **Masalah (20 dtk)** — calon pemilik rumah kesulitan menyeimbangkan lahan,
   kebutuhan ruang, dan anggaran; kesalahan perencanaan mahal.
2. **Login demo (15 dtk)** — tunjukkan dashboard berisi statistik dan proyek.
3. **Prompt ke wizard (30 dtk)** — ketik *“Lahan 120 m² di Bogor, budget 450
   juta, 3 kamar tidur”*; tunjukkan data terisi otomatis.
4. **Jalankan agen (60–90 dtk)** — buat proyek; sorot status 4 agen, tool call
   yang tercatat, dan indikator LLM/deterministik.
5. **Hasil (30 dtk)** — tunjukkan RAB, komposisi anggaran, timeline, dan
   aktivitas.
6. **Human-in-the-loop (45 dtk)** — buat analisis dengan budget ketat agar
   muncul approval; jelaskan opsi setujui/sesuaikan/tolak dan dampaknya.
7. **Arsitektur (30 dtk)** — jelaskan singkat 4 agen + 15 tool + fallback LLM.
8. **Penutup (20 dtk)** — dampak: perencanaan lebih cepat, transparan, dan
   terjangkau.

Tips rekaman: gunakan mode `deterministic` bila jaringan/model lambat, resolusi
1280×720, dan zoom browser 100–110% agar teks terbaca.

## 3. Kerangka Proposal Teknis

1. **Sampul** — judul, nama tim, ketua, institusi.
2. **Latar belakang** — kebutuhan rumah layak, biaya konstruksi, kesenjangan
   perencanaan; target pengguna: keluarga muda, mahasiswa arsitektur/sipil,
   perencana komunitas.
3. **Solusi** — asisten perencanaan multi-agen; 4 fitur utama: zonasi, RAB,
   optimasi anggaran, QA; pembagian agen vs manusia (HITL).
4. **Rancangan teknis** — diagram arsitektur (lihat README), alur pengguna,
   spesifikasi integrasi AI (OpenAI-compatible tool calling), tech stack.
5. **Rencana pengerjaan** — pembagian peran, timeline, milestone.
6. **Dampak & keberlanjutan** — metrik: waktu analisis, akurasi RAB vs harga
   pasar, tingkat approval; roadmap integrasi supplier dan ekspor PDF.
7. **Kesimpulan & batasan** — katalog harga contoh, model lokal 4B, SQLite.
8. **Daftar pustaka** — maksimal 1 halaman, format IEEE.

## 4. Metrik yang Bisa Diklaim

Angka berikut berasal dari pengujian lokal dan dapat diperbarui saat demo:

- 4 agen, 15 tool deterministik, 46 tool call pada satu analisis contoh.
- Analisis deterministik selesai dalam hitungan detik; mode LLM lokal sekitar
  40–90 detik tergantung perangkat.
- RAB contoh Rp334 juta untuk lahan 120 m², 2 lantai (katalog seed).
- Fallback otomatis menjaga analisis tetap selesai saat LLM timeout/gagal.

Selalu sebutkan konteks pengujian (model, perangkat, ukuran proyek) agar klaim
tidak berlebihan.

## 5. Checklist Sebelum Submit

- [ ] `npm test` lulus.
- [ ] `docker compose up -d --build` berhasil dan `/api/health` OK.
- [ ] Tidak ada `.env`, API key, atau data pengguna yang ter-commit.
- [ ] README menyebut akun demo dan langkah menjalankan.
- [ ] Video/poster memakai data dan tampilan terbaru.
- [ ] Proposal sesuai format panitia (font, margin, jumlah halaman, PDF).

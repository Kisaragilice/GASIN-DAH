# Integrasi Frontend (Fase 6)

Alur pengguna dari pembuatan proyek sampai pemeriksaan QA sekarang memakai
AI Orchestrator Fase 5. Dokumen ini menjelaskan di mana integrasinya berada,
kontrak datanya, dan cara mengujinya.

## 1. Alur pengguna

```text
/projects/new  (wizard 3 langkah)
   langkah 1  lokasi + dimensi lahan
   langkah 2  kebutuhan ruang: penghuni, kamar, gaya, ruang tambahan
   langkah 3  anggaran + prioritas
        |
        v
/projects/:id?tab=orkestrasi
   kotak permintaan (teks bebas / saran cepat)
        |
        v
POST /api/orchestrator/:id  ->  pipeline specialist
        |
        v
kartu per tahap: status, durasi, ringkasan
  + rincian asumsi / sumber / informasi kurang
  + metrik ringkas (luas, RAB, baris lengkap, temuan QA)
        |
        v
riwayat percakapan -> "Lanjutkan percakapan" (conversation_id)
```

Tab **Orkestrasi** ditambahkan ke halaman detail proyek. Tab lama
(`Ringkasan`, `Perencanaan`, `RAB`, `Timeline`, `AI Insights`, `Dokumen`) tidak
berubah, dan tombol "Jalankan analisis" tetap memakai alur lama
(`/api/projects/:id/analyze`) yang sudah memakai specialist lewat compatibility
layer. Tidak ada redesign.

## 2. File yang terlibat

```text
frontend/src/components/orchestrator.ts   panel orchestrator (mount + render)
frontend/src/pages/project-detail.ts      tab "orkestrasi" + pemasangan panel
frontend/src/pages/project-new.ts         field "Jumlah penghuni" -> building_requirements.occupants
frontend/src/api.ts                       runOrchestrator(), orchestratorHistory()
frontend/src/types.ts                     tipe Fase 6
frontend/src/styles/pages.css             gaya panel (blok "Fase 6")
frontend/index.html                       3 ikon sprite (i-share, i-trending, i-shield)
frontend/e2e/                             uji browser (paket terpisah)
```

## 3. Kontrak data

`POST /api/orchestrator/:projectId` mengembalikan `OrchestratorResult`
(lihat `frontend/src/types.ts`):

| Field | Dipakai untuk |
| --- | --- |
| `conversation_id` | chip "Percakapan #N" dan `conversation_id` pada permintaan berikutnya |
| `status` | pil status: Lengkap / Sebagian / Tidak tersedia |
| `summary` | satu paragraf ringkasan sistem |
| `timeline[]` | kartu per tahap: stage, status, duration_ms, summary |
| `results[stage]` | rincian: assumptions, missing_information, warnings, sources, llm |
| `failures[]` | peringatan merah bila ada tahap gagal |
| `stages_skipped[]` | catatan tahap yang tidak dijalankan |
| `next_actions[]` | daftar langkah berikutnya |

`GET /api/orchestrator/:projectId/history` mengisi daftar riwayat.

## 4. Penanganan keadaan

| Keadaan | Perilaku UI |
| --- | --- |
| memuat | `skeleton(3)` + tombol dinonaktifkan dengan spinner |
| `status: partial` | pil "Sebagian"; metrik "N baris belum"; rincian `missing_information` |
| `status: unavailable` | pil "Tidak tersedia" + toast peringatan agar info rumah dilengkapi |
| tahap gagal | `failures[]` ditampilkan sebagai peringatan; tahap lain tetap tampil |
| narasi LLM gagal | `llm.status === 'failed'` → "hasil perhitungan tetap lengkap" |
| narasi berangka asing | `llm.status === 'unverified_numbers'` → peringatan, angka tidak dipakai |
| pesan kosong | toast, textarea difokuskan, hasil lama tidak dihapus |
| error jaringan/HTTP | `errorState` + petunjuk bila `KNOWLEDGE_NOT_READY`/`NO_STAGES` |

Angka di UI **hanya** dibaca dari `results[].result`; tidak ada perhitungan di
frontend dan tidak ada pembacaan angka dari teks narasi.

## 5. Pengujian

Backend (mencakup kontrak respons yang dipakai frontend):

```bash
cd backend && npm test        # 165 test, termasuk "kontrak respons cocok dengan tipe frontend"
```

Frontend:

```bash
cd frontend && npm run check  # tsc --noEmit + esbuild
```

Browser end-to-end (paket terpisah, lihat `frontend/e2e/README.md`):

```bash
cd frontend/e2e && npm install && npx playwright install chromium
BASE_URL=http://localhost:8235 npm test
```

E2E mencakup: alur penuh desktop & mobile, progres per specialist, angka Rupiah
dari tool, rincian asumsi/sumber, riwayat, kelanjutan percakapan, pesan kosong,
rute privat tanpa sesi, serta pemeriksaan overflow horizontal dan error console.

Hasil terakhir: **3/3 lulus** (desktop 1440, mobile 390, redirect login).

## 6. Catatan perbaikan

- **Overflow 1px di layar ≤520 px.** Penyebabnya `topbar-actions` yang tidak
  menyusut ketika ada tombol tambahan. Diperbaiki dengan `min-width: 0;
  flex-shrink: 1;` di `responsive.css`. Bukan redesign.
- **Hasil hilang setelah selesai.** Versi pertama memanggil render ulang halaman
  lewat callback `onFinished`, yang menghapus hasil yang baru ditampilkan.
  Callback itu dihapus.
- **Panel orchestrator tidak boleh menambah tab baru tanpa ikon.** Tiga simbol
  sprite ditambahkan; ikon lama tidak diubah.

## 7. Batasan

1. Tab Orkestrasi menampilkan hasil, belum mengedit input per tahap (mis.
   memilih skenario optimasi spesifik). Skema backend sudah mendukung
   (`planning`/`cost`/`optimization`/`qa` di body); UI belum memakainya.
2. Belum ada streaming; satu permintaan menunggu seluruh pipeline selesai
   (RAB 72 baris ≈ 1,5 detik di CPU, lebih lama bila narasi AI aktif).
3. Tombol "Jalankan analisis" dan tab Orkestrasi adalah dua jalur berbeda.
   Keduanya memakai specialist yang sama, tetapi riwayatnya terpisah.
4. E2E membuat proyek baru setiap dijalankan dan tidak membersihkannya.
5. Angka QA `Critical` yang tampil berasal dari data sumber, bukan kesalahan UI.

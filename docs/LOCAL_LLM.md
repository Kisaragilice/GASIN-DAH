# Analisis & Setup LLM Lokal

> **Status 15 Des 2026:** analisis LM Studio di bawah ini sudah menggantung —
> server itu tidak ada di mesin ini dan `AI_BASE_URL` lama tidak terjangkau.
> Implementasi nyata Fase 2 adalah **inference service ROCm sendiri** di
> `inference/` (docker compose, port loopback 5000). Detail arsitektur,
> kontrak API, dan hasil evaluasi ada di [`docs/INFERENCE_SERVICE.md`](INFERENCE_SERVICE.md).
> Bagian LM Studio di file ini disimpan sebagai catatan historis alternatif.

## Verdict

**Bisa dipakai.** Qwen 3.5 4B dengan context 64k di LM Studio
(`http://192.168.100.67:1234/v1`) cukup untuk proyek ini, **dengan catatan**:
model 4B tidak boleh dijadikan sumber perhitungan. Arsitektur di repo ini sudah
memindahkan semua aritmetika, aturan zonasi, harga, dan RAB ke tool
deterministik. LLM hanya menjadi planner/pemilih tool dan penyusun narasi.

Yang sudah disiapkan untuk mengakomodasi model kecil:

- Tool schema sempit (3–4 tool per agen) dan output JSON eksplisit.
- `temperature=0.2`, `max_steps=3`, `max_tokens=1200`.
- Parser JSON toleran (markdown fence, teks pembungkus, trailing comma).
- Circuit breaker: satu kegagalan LLM → sisa agen memakai fallback deterministik.
- Fallback deterministik tetap memanggil tool yang sama dan mencatatnya ke
  database, jadi demo tool calling tidak bergantung pada kestabilan model.
- Timeout per panggilan dan batas total waktu analisis (`ANALYSIS_BUDGET_MS`).

## Rekomendasi setting LM Studio

| Setting | Rekomendasi | Alasan |
| --- | --- | --- |
| Model | Qwen 3.5 4B **Instruct**, kuantisasi `Q4_K_M` | Kualitas/VRAM seimbang |
| Context length | **16.384–32.768** | 64k tidak diperlukan; KV cache 64k memakan VRAM dan memperlambat prefill |
| GPU offload | Semua layer (`max`) | 4B Q4 ±2,5–3 GB, muat di RX 6600 XT 8 GB |
| Flash attention | Aktif bila tersedia | Hemat VRAM |
| Temperature | `0.2` | Tool calling & JSON lebih stabil |
| Top-p | `0.9` | Cukup variatif, tidak liar |
| Max tokens | `1200` | Output agen berupa JSON ringkas |
| API key | Isi di `.env` | Server lokalmu menolak permintaan tanpa key (401) |

Di LM Studio: aktifkan **Local Server**, pilih model, set context, lalu salin
API key ke `backend/.env`:

```env
AI_BASE_URL=http://192.168.100.67:1234/v1
AI_API_KEY=key-dari-lm-studio
AI_MODEL=id-model-dari-/v1/models
```

Pastikan `AI_MODEL` sama persis dengan `id` di `GET /v1/models`. Bila server
berjalan di mesin lain, buka firewall port `1234` dan pastikan backend bisa
mengakses `192.168.100.67`.

## Uji cepat

```bash
curl -H "Authorization: Bearer $AI_API_KEY" \
  http://192.168.100.67:1234/v1/models
```

Lalu dari backend:

```bash
curl http://localhost:4000/api/meta/llm
```

`/api/meta/llm` menampilkan `reachable`, daftar model, dan apakah `AI_MODEL`
tersedia. Jika `reachable=false`, analisis otomatis memakai fallback
deterministik.

## Rekomendasi hardware (24 GB RAM + RX 6600 XT 8 GB)

| Model | Ukuran Q4 | VRAM + KV 16k | Catatan |
| --- | --- | --- | --- |
| Qwen 3.5 4B | ±2,5–3 GB | ±4 GB | Paling cepat, cocok untuk loop tool |
| Qwen 3 / Qwen 2.5 **7–8B Instruct** | ±4,5–5 GB | ±6,5–7 GB | **Rekomendasi upgrade**; tool calling lebih andal |
| Llama 3.1 8B Instruct | ±4,7 GB | ±7 GB | Alternatif stabil |
| 12–14B Q4 | ±7,5–8,5 GB | tidak muat penuh | Akan offload ke CPU, jauh lebih lambat |

Saran praktis:

1. **Pertahankan arsitektur sekarang**: 4B sebagai planner, tool deterministik
   sebagai eksekutor. Ini kombinasi paling aman di 8 GB VRAM.
2. Jika ingin kualitas tool calling lebih baik, coba **Qwen3-8B Instruct Q4_K_M**
   dengan context 16k. Seluruh model kemungkinan besar masih muat di RX 6600 XT.
3. Di Linux, ROCm untuk RX 6600 XT (gfx1032) tidak resmi. Paling mudah pakai
   runtime **Vulkan** di LM Studio. Jika memakai Ollama/ROCm, kadang perlu
   `HSA_OVERRIDE_GFX_VERSION=10.3.0`; stabilitas bisa berbeda-beda.
4. Jangan memaksa context 64k kecuali benar-benar perlu. Untuk proyek ini,
   konteks per agen hanya beberapa KB.
5. Sisakan RAM untuk OS dan aplikasi; 24 GB cukup untuk model 8B full GPU
   ditambah browser dan backend.

## Batasan model 4B yang perlu diantisipasi

- Kadang memanggil tool dengan argumen kosong atau salah nama.
- Kadang membalas teks, bukan JSON.
- Bisa “lupa” hasil tool pada langkah berikutnya.
- Penalaran multi-langkah panjang kurang konsisten.

Mitigasi di kode: validasi argumen di handler, default nilai aman, `max_steps`
rendah, fallback deterministik, serta pencatatan setiap tool call untuk audit.

## Kesimpulan

Untuk kompetisi, Qwen 3.5 4B lokal **layak** dan cukup cepat. Nilai jual utama
proyek tetap terlihat: tool calling nyata, aksi database, human-in-the-loop, dan
cost tracking. Jika ingin demo lebih meyakinkan, naikkan ke model 8B Q4; jika
tidak, mode `auto` + fallback sudah membuat demo tahan gagal.

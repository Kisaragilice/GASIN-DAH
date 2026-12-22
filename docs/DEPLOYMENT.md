# Deployment — Rumah Tumbuh AI

Dokumen ini membedakan **mode development di laptop** dan **mode deployment
dengan Docker Compose di server**.

## 1. Development di laptop

Anggap server LLM lokal berjalan di `192.168.100.67:1234` (llama.cpp / LM Studio
/ Ollama). Backend di laptop mengambil API dari sana.

```bash
cd backend
cp .env.example .env        # sekali saja
# isi AI_API_KEY, AI_BASE_URL, AI_MODEL sesuai server LLM
npm install
npm start                   # http://localhost:4000
```

Di terminal lain:

```bash
cd frontend
npm install
npm run build               # hasil ke dist/
python3 -m http.server 5500 --bind 0.0.0.0
# buka http://localhost:5500 (atau http://<IP-laptop>:5500)
```

`frontend/src/config.ts` otomatis memakai `http://<host>:4000/api` saat halaman
disajikan dari port dev (`5500`, `3000`, `5173`, `5174`, `4173`). Jadi frontend
dan backend tetap terpisah saat development. Server statis harus memakai
fallback SPA ke `index.html`; nginx produksi sudah dikonfigurasi demikian.

Akun demo:

```text
demo@rumahtumbuh.ai / demo123
```

Cek koneksi model:

```bash
curl http://localhost:4000/api/meta/llm
curl http://localhost:4000/api/health
```

## 2. Deployment dengan Docker Compose

Arsitektur:

```text
Browser ──► web (nginx :80) ──► /api/* ──► backend (Express :4000)
                │                              │
                └── file statis frontend       └── volume SQLite + uploads
```

### 2.1 Siapkan environment

```bash
cp backend/.env.example backend/.env
cp .env.docker.example .env
```

> Docker Compose otomatis membaca `.env` di root untuk interpolasi. File itu
> **harus** berformat `KEY=VALUE`; catatan bebas seperti
> `api llm server: ...` akan memicu error `key cannot contain a space`.
> Jika root `.env` sudah dipakai untuk catatan, jangan menimpanya — jalankan
> Compose dengan env file terpisah:
>
> ```bash
> docker compose --env-file .env.docker.example up -d --build
> ```
>
> Interpolasi hanya memakai `WEB_PORT` (default `8080`), jadi file tersebut
> opsional.

Edit `backend/.env`:

```env
NODE_ENV=production
JWT_SECRET=<string-acak-panjang>
APP_ORIGIN=*

# LLM lokal (contoh: server llama.cpp di LAN)
AI_BASE_URL=http://192.168.100.67:1234/v1
AI_API_KEY=<LLAMA_API_KEY>
AI_MODEL=qwen3.5-4b
AI_TIMEOUT_MS=60000
ANALYSIS_BUDGET_MS=90000
AGENT_MODE=auto
```

Edit `.env` (root) untuk port web:

```env
WEB_PORT=8080
```

Ubah nilai itu lalu jalankan `docker compose up -d` untuk mengganti port publik.
Panduan lengkap (termasuk firewall, port dev, dan port backend internal) ada di
[`../README.md`](../README.md#5-cara-mengganti-port).

> Jika backend container berjalan di **mesin yang sama** dengan llama.cpp,
> `AI_BASE_URL` tetap bisa memakai IP LAN server. Bila IP tidak dapat diakses
> dari container, tambahkan ke service `backend`:
>
> ```yaml
> extra_hosts:
>   - "host.docker.internal:host-gateway"
> ```
>
> lalu set `AI_BASE_URL=http://host.docker.internal:1234/v1`.

### 2.2 Build & jalankan

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f backend
```

Build backend kini juga mengunduh model embedding (±129 MB) dan membangun
indeks pengetahuan (5.440 dokumen) di dalam image. Tahap ini butuh internet
sekali dan waktu belasan menit di CPU; runtime tetap offline. Jika tidak ingin
membangun ulang indeks saat kode runtime berubah, manfaatkan cache tahap
`knowledge` di `backend/Dockerfile` (jangan ubah `backend/knowledge/`).

Jika memakai env file terpisah:

```bash
docker compose --env-file .env.docker.example up -d --build
```

Buka:

- Web: `http://<IP-server>:8080`
- Swagger UI: `http://<IP-server>:8080/api/docs`
- Health: `http://<IP-server>:8080/api/health`

Data persisten di named volume:

| Volume | Isi |
| --- | --- |
| `rumah-tumbuh-data` | `rumah-tumbuh.db` (SQLite) |
| `rumah-tumbuh-uploads` | file unggahan proyek |

### 2.3 Update aplikasi

```bash
git pull
docker compose up -d --build
```

Database tidak hilang karena tersimpan di volume.

### 2.4 Backup & restore

```bash
# backup
docker run --rm -v rumah-tumbuh-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/rumah-tumbuh-data-$(date +%F).tar.gz -C /data .

# restore
docker run --rm -v rumah-tumbuh-data:/data -v "$PWD":/backup alpine \
  sh -c "tar xzf /backup/rumah-tumbuh-data-YYYY-MM-DD.tar.gz -C /data"
```

### 2.5 HTTPS (opsional)

Letakkan reverse proxy (Caddy/Traefik/Nginx Proxy Manager) di depan port web
dan arahkan domain ke `http://127.0.0.1:${WEB_PORT}`. Aplikasi memakai path
relatif `/api`, jadi tidak perlu mengubah konfigurasi frontend.

Contoh Caddy:

```caddyfile
rumah-tumbuh.example.com {
  reverse_proxy 127.0.0.1:8080
}
```

## 3. Konfigurasi LLM: development vs deployment

| Variabel | Development laptop | Deployment server |
| --- | --- | --- |
| `AI_BASE_URL` | `http://127.0.0.1:5000/v1` | `http://inference:5000/v1` (network compose internal) |
| `AI_API_KEY` | kosong (atau token bila `INFERENCE_API_TOKEN` diisi) | sama |
| `AI_MODEL` | `qwen3.5-4b-pupr-lora` | sama (harus cocok `/v1/models`) |
| `AGENT_MODE` | `auto` | `auto` (fallback aman) |
| `AI_TIMEOUT_MS` | `180000` | `180000`; jangan di bawah ±120000 saat narasi aktif |
| `AI_NARRATION_MAX_TOKENS` | `220` | `220`; naikkan hanya bila prompt narasi memanjang |
| `AI_NARRATION_TIMEOUT_MS` | `180000` | `180000` |
| `ANALYSIS_BUDGET_MS` | `300000` | `300000` (4 narasi berurutan), `30000` untuk demo tanpa narasi |

Mode `deterministic` melewati LLM dan menyelesaikan analisis dalam hitungan
detik; berguna saat inference service sedang mati.

Root `docker-compose.yml` menjalankan **web + backend + AI** dengan satu
perintah `docker compose up -d`. Service `inference` memakai llama.cpp
(`ghcr.io/ggml-org/llama.cpp:server-vulkan`, juga menyertakan backend CPU) dan
`inference/start-inference.sh` memilih mode otomatis: GPU Vulkan bila node
`/dev/dri/renderD*` bisa diakses, CPU-only (`--n-gpu-layers 0`) bila tidak.
Service `model-init` mengunduh model GGUF dari
[Hugging Face](https://huggingface.co/kisaragilice/qwen35-4b-pupr) (~3,2 GB)
ke volume `rumah-tumbuh-models` saat pertama kali. Backend memanggil AI lewat
network internal `rumah-tumbuh-ai` dengan alias `inference`
(`http://inference:5000/v1`) sehingga tidak dipublikasikan ke host.
Bila `backend/.env` belum ada, `JWT_SECRET` dibuat otomatis dan disimpan di
volume data. Tanpa layanan AI, backend tetap berjalan dengan
`AGENT_MODE=deterministic`.

Jalur manual di `inference/` (`docker-compose.cpu.yml`,
`docker-compose.vulkan.yml`, `docker-compose.yml` ROCm) tetap tersedia untuk
pengembangan model; jangan menjalankannya bersamaan dengan compose root di
GPU yang sama. Detail historis: `docs/INFERENCE_SERVICE.md`.

### 2.6 Tahap 3 — antrean, kuota AI, dan admin

Variabel opsional (default di `backend/src/config.js`):

| Variabel | Default | Fungsi |
| --- | --- | --- |
| `AI_QUEUE_CONCURRENCY` | `1` | Permintaan AI serentak (GPU 8 GB hanya satu generasi) |
| `AI_QUEUE_MAX_PENDING` | `20` | Batas antrean menunggu |
| `AI_QUEUE_TIMEOUT_MS` | `420000` | Batas total tunggu+turunkan; nginx `proxy_read_timeout` 480 s |
| `AI_DAILY_LIMIT_USER` | `30` | Kuota AI harian per pengguna (`0` = tanpa batas) |
| `AI_DAILY_LIMIT_DEMO` | `0` | Akun demo selalu tanpa batas (nilai env diabaikan) |
| `AI_DAILY_LIMIT_ADMIN` | `0` | Kuota admin (tanpa batas; admin langsung berjalan tanpa menunggu antrean) |
| `ADMIN_EMAILS` | kosong | Email admin bootstrap (dipisah koma); akun dipromosikan saat login |

Buat admin:

```bash
cd backend
npm run admin:create -- admin@domain-anda "kata-sandi-panjang"
```

Dashboard monitoring admin ada di `/admin` (hanya peran admin) dan membaca
metrik GPU/VRAM/RAM dari `/health` inference service; bila inference tidak
melaporkan metrik, UI menampilkan "tidak tersedia" alih-alih mengarang angka.

## 4. Catatan keamanan produksi

- Ganti `JWT_SECRET` dengan nilai acak, mis. `openssl rand -hex 32`.
- Jangan commit `backend/.env` maupun `.env` root.
- Untuk publik, pertimbangkan menonaktifkan akun demo atau mengganti kata
  sandinya setelah seeding.
- Inference service hanya listen loopback (`127.0.0.1:5000`); jangan
  diekspos publik. Bila diakses LAN, isi `INFERENCE_API_TOKEN`.
- Backup volume SQLite secara berkala.
- Gunakan HTTPS di depan nginx.

## 5. Troubleshooting

| Gejala | Cek |
| --- | --- |
| Web terbuka tapi data kosong | `docker compose logs backend`; pastikan `/api/live` 200 |
| `401 Invalid API Key` | `AI_API_KEY` di `backend/.env` harus sama dengan `LLAMA_API_KEY` |
| `model_available=false` | `AI_MODEL` harus sama dengan `id` di `GET /v1/models` |
| Analisis lambat | Model 4B + tool loop; pakai `AGENT_MODE=deterministic` untuk demo cepat |
| Container backend restart | cek `docker compose logs backend`; pastikan volume dapat ditulis |
| Port 8080 dipakai | ubah `WEB_PORT` di `.env` root |
| `key cannot contain a space` | root `.env` bukan format `KEY=VALUE`; pakai `--env-file .env.docker.example` |
| `nginx.conf not found` saat build | pastikan `nginx.conf` tidak masuk `.dockerignore` |

# Uji E2E (Fase 6)

Uji browser end-to-end untuk alur AI Orchestrator: login → proyek → orkestrasi →
hasil tiap specialist → riwayat/kelanjutan percakapan, di desktop (1440) dan
mobile (390), tanpa error console dan tanpa overflow horizontal.

Paket ini sengaja dipisah dari `frontend/package.json` agar `npm ci` di Docker
build frontend tidak mengunduh browser.

## Menjalankan

```bash
# 1. Server harus hidup (Docker atau dev)
docker compose --env-file .env.docker.example up -d

# 2. Pasang dependensi + browser (sekali)
cd frontend/e2e
npm install
npx playwright install chromium      # butuh ~130 MB

# 3. Jalankan
BASE_URL=http://localhost:8235 npm test
```

Bila host tanpa `libasound2`, arahkan linker ke salinan library:

```bash
LD_LIBRARY_PATH=/path/ke/lib npm test
```

Variabel lingkungan: `BASE_URL`, `E2E_EMAIL`, `E2E_PASSWORD`.
Default memakai akun demo. Tes membuat proyek baru sendiri dan tidak menghapus
data lama.

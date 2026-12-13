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
| POST | `/api/auth/logout` | - |

## Proyek & wizard

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/projects?status=&q=&limit=&offset=` | Daftar proyek milik user |
| POST | `/api/projects` | Buat proyek |
| GET | `/api/projects/:id` | Detail + langkah wizard |
| PUT | `/api/projects/:id` | Update |
| DELETE | `/api/projects/:id` | Hapus |
| PATCH | `/api/projects/:id/status` | `status`, `progress?` |
| POST | `/api/projects/:id/steps/:step` | Simpan langkah 1–4 |
| POST | `/api/projects/:id/step1` … `/step4` | Alias kontrak prompt |
| GET | `/api/projects/:id/steps` | Semua langkah |

## Analisis & agen

| Method | Path | Keterangan |
| --- | --- | --- |
| POST | `/api/projects/:id/analyze` | `{ mode?: "auto"｜"deterministic", wait?: boolean }` |
| GET | `/api/projects/:id/analysis` | Analisis terbaru |
| POST | `/api/projects/:id/analysis/re-run` | Jalankan ulang |
| GET | `/api/projects/:id/agents` | Status 4 agen |
| GET | `/api/analyses?limit=&offset=` | Daftar analisis user (berhalaman: `items,total,limit,offset`) |
| GET | `/api/analyses/:id` | Detail lengkap (agen, tool call, approval, cost) |
| GET | `/api/analyses/:id/tools` | Jejak tool calling |
| GET | `/api/analyses/:id/cost` | Token & biaya |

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

## Approval (Human-in-the-Loop)

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/analyses/:id/approvals` | Daftar approval |
| POST | `/api/analyses/:id/approvals/:approvalId/decision` | `{ selected_option, rejection_reason? }` |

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
| GET | `/api/meta/llm` | Konfigurasi & status model |

## Kode error umum

| Status | Code | Arti |
| --- | --- | --- |
| 401 | `UNAUTHORIZED` / `INVALID_TOKEN` | Token tidak ada / tidak valid |
| 403 | `FORBIDDEN` | Bukan pemilik resource |
| 404 | `PROJECT_NOT_FOUND` / `ANALYSIS_NOT_FOUND` | Resource tidak ada |
| 409 | `APPROVAL_DECIDED` | Approval sudah diputuskan |
| 422 | `VALIDATION_ERROR` | Input tidak valid |
| 429 | `RATE_LIMITED` | Terlalu banyak permintaan |

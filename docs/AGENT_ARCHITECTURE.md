# Arsitektur Agen AI

## Ringkasan

Rumah Tumbuh AI memakai pola **orchestrator + specialist agents**. Orkestrator
menerima permintaan analisis, memecahnya menjadi empat tugas berurutan, lalu
menggabungkan hasilnya menjadi satu laporan proyek.

```text
Client
  │ POST /api/projects/:id/analyze
  ▼
Orchestrator (src/ai/orchestrator.js)
  │
  ├─ 1. House Planning Agent
  │     calculateArea → checkZoningRules → generateLayout → optimizeSpace
  │
  ├─ 2. Cost Estimation Agent
  │     calculateMaterialQuantity → lookupMaterialPrice (x material)
  │     → estimateLaborCost → applyInflation
  │
  ├─ 3. Budget Optimization Agent
  │     compareSupplierPrices → identifyCostSavings → calculateROI
  │
  ├─ 4. Quality Assurance Agent
  │     validateSpecifications → checkCompliance
  │     → generateInspectionReport → riskAssessment
  │
  ├─ Timeline builder
  ├─ Approval builder (Human-in-the-Loop)
  └─ Cost tracker
  ▼
analysis_results + agent_executions + tool_calls + approvals
```

## Dua mode eksekusi

| Mode | Perilaku |
| --- | --- |
| `auto` | Agen mencoba memakai LLM untuk memilih dan memanggil tool, lalu menyusun output JSON. Jika gagal (timeout, 401, JSON tidak valid, tool tidak didukung), agen memakai fallback deterministik. |
| `deterministic` | LLM dilewati. Tool tetap dipanggil langsung oleh kode, sehingga demo tetap menunjukkan tool calling dan aksi nyata tanpa ketergantungan model. |

Circuit breaker: bila satu agen gagal memakai LLM, agen berikutnya langsung
memakai fallback deterministik agar total waktu analisis tetap terkendali.

## Loop tool calling LLM

```text
messages = [system prompt agen, konteks proyek]
repeat sampai AI_MAX_STEPS:
  response = LLM.chat(messages, tools)
  jika response.tool_calls:
     untuk setiap call:
        hasil = executeTool(name, args)   # dicatat ke tabel tool_calls
        messages += tool result
     lanjut
  jika response.content berisi JSON:
     selesai → output agen
```

Skema JSON tiap agen didefinisikan di system prompt (lihat
`backend/src/ai/agents.js`). Parser `extractJSON` menerima JSON yang dibungkus
markdown atau teks tambahan, lalu memperbaiki trailing comma.

## Sumber kebenaran perhitungan

Angka tidak pernah diserahkan ke LLM. Semua perhitungan luas, KDB/KLB, RAB,
upah, penghematan, ROI, dan skor QA dijalankan oleh fungsi deterministik di
`backend/src/ai/tools.js`. LLM berperan sebagai planner dan penjelas; ini membuat
model 4B tetap aman dipakai.

## Data yang disimpan

| Tabel | Isi |
| --- | --- |
| `analysis_results` | Status, progres, ringkasan, zonasi, RAB, timeline, optimasi, QA, cost tracking |
| `agent_executions` | Status tiap agen, mode (`llm`/`deterministic`), reasoning, output, token, biaya |
| `tool_calls` | Nama tool, argumen, hasil, status, durasi |
| `approvals` | Keputusan kritis dan status persetujuan |
| `notifications` | Notifikasi hasil analisis dan approval |

## Status analisis

```text
queued → running → waiting_approval → approved
                 ↘ completed
                 ↘ changes_requested
                 ↘ failed
```

## API terkait

- `POST /api/projects/:id/analyze` — mulai analisis (`body.wait=true` untuk sinkron)
- `GET /api/projects/:id/analysis` — hasil terbaru (lengkap dengan agen, tool call, approval)
- `GET /api/projects/:id/agents` — status ringkas tiap agen
- `GET /api/analyses/:id/tools` — jejak tool calling
- `GET /api/analyses/:id/cost` — token dan biaya

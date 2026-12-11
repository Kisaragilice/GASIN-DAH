# Human-in-the-Loop

Approval gate memastikan keputusan berisiko tidak dieksekusi otomatis oleh
agen. Analisis berhenti di `waiting_approval` sampai manusia memilih tindakan.

## Kapan approval dibuat

| Tipe | Pemicu | Opsi |
| --- | --- | --- |
| `budget_approval` | `total_estimate > budget_limit` | `approve` (setujui anggaran lebih tinggi), `adjust` (sesuaikan kebutuhan), `reject` (tolak estimasi) |
| `safety_approval` | Ada temuan `critical` atau `compliance_status != PASSED` | `approve` (setujui dengan modifikasi), `engineer` (review engineer), `reject` (tolak) |

## Alur

```text
Agen QA / Cost selesai
        │
        ▼
buildApprovals() ── tidak ada isu ──► analysis.status = completed
        │
        ada isu
        ▼
analysis.status = waiting_approval
project.status = waiting_approval
        │
        ▼
Manusia memilih opsi
        │
        ├─ approve   → approvals.status = approved
        ├─ engineer  → changes_requested (alur ditahan)
        └─ reject    → rejected
        │
        semua approval selesai?
        ├─ ya, tanpa reject → analysis.status = approved, project in_progress
        └─ ya, ada reject   → analysis.status = changes_requested
```

## API

```http
GET  /api/analyses/:id/approvals
POST /api/analyses/:id/approvals/:approvalId/decision
```

Body keputusan:

```json
{
  "selected_option": "approve",
  "rejection_reason": "opsional"
}
```

Respons berisi approval terbaru, `pending_approvals`, dan `analysis_status`.

## Audit

Setiap keputusan menyimpan:

- `selected_option`
- `approved_by` (user id)
- `approved_at`
- `rejection_reason`
- status akhir approval

Perubahan status juga memicu notifikasi ke pemilik proyek.

## Di demo

- Buka dashboard → tombol **Approval** atau **Tinjau** pada kartu Quality Assurance.
- Pilih tindakan lalu kirim; UI menampilkan toast dan status.
- Tool `GET /api/analyses/:id/tools` memperlihatkan eksekusi yang mendahului gate.

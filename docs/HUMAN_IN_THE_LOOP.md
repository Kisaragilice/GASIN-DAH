# Human-in-the-Loop

Approval gate memastikan keputusan berisiko tidak dieksekusi otomatis oleh
agen. Analisis berhenti di `waiting_approval` sampai manusia memilih tindakan.

## Kapan approval dibuat

| Tipe | Pemicu | Opsi |
| --- | --- | --- |
| `budget_approval` | `total_estimate > budget_limit` | `approve` (naikkan anggaran ke total RAB), `adjust` (kurangi lingkup), `reject` (tolak RAB ini) |
| `safety_approval` | Ada temuan `critical` atau `compliance_status != PASSED` | `approve` (terima dengan catatan perbaikan), `engineer` (tahan untuk review engineer), `reject` (tolak dan perbaiki dulu) |
| `rab_validation` | Selalu dibuat sebagai validasi akhir | `approve` (validasi dan pakai), `adjust` (minta revisi data/lingkup), `reject` (tolak RAB) |

Agar dialog tidak terasa seperti pertanyaan template berulang:

- Judul & deskripsi menyebut kondisi aktual: selisih anggaran (nominal dan
  persentase), jumlah temuan kritis, jumlah baris lengkap/parsial/belum dapat
  dihitung, dan total RAB.
- Temuan QA hanya ditampilkan pada langkah `safety_approval`, tidak diulang di
  langkah anggaran/validasi.
- Pengguna bisa menambahkan catatan keputusan (`rejection_reason`) untuk
  setiap langkah.
- Saat analisis baru dibuat, approval `pending` dari analisis lama proyek yang
  sama ditandai `superseded` (riwayat audit tetap ada) sehingga pengguna tidak
  menjawab pertanyaan usang.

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

## Dampak nyata pada RAB (Tahap 2)

- Approval `rab_validation` selalu dibuat agar RAB tidak dianggap tervalidasi
  tanpa keputusan manusia. Setiap opsi memiliki `impact` dan `effect`.
- `approve` penuh → `analysis_results.rab_status = 'approved'`,
  `rab_validated_at/by` terisi, `analysis.status = 'approved'`,
  `project.status = 'in_progress'`.
- `reject` → `rab_status = 'rejected'`, analysis `changes_requested`, proyek
  tetap `waiting_approval`.
- `adjust`/`engineer` → `rab_status = 'changes_requested'`, proyek tetap
  `waiting_approval`.
- Angka RAB **tidak diubah**: hanya blok `validation` pada JSON `rab_estimate`
  yang diperbarui (`status`, `accepted`, `decided_by`, `decided_at`, `note`,
  `decisions`).

## API

```http
GET  /api/analyses/:id/approvals
POST /api/analyses/:id/approvals/:approvalId/decision
GET  /api/analyses/:id/audit
```

Body keputusan:

```json
{
  "selected_option": "approve",
  "rejection_reason": "opsional"
}
```

Respons berisi approval terbaru, `pending_approvals`, `analysis_status`,
`rab_status`, `rab_validation`, `project_status`, dan `audit_event`.

## Audit

Setiap keputusan menyimpan:

- `selected_option`
- `approved_by` (user id)
- `approved_at`
- `rejection_reason`
- status akhir approval

Selain itu tabel `approval_events` mencatat jejak yang tidak pernah ditimpa:
pembuatan approval (`created`, actor `system`) dan setiap keputusan (`decided`,
actor `human`, `from_status`/`to_status`, `selected_option`, `reason`, serta
`payload` berisi `option_impact`, `option_effect`, status analisis/proyek/RAB).
Jejak tersedia di `GET /api/analyses/:id/audit`, `audit_trail` pada detail
analisis, UI tab AI, dan sheet **Validasi & Riwayat** pada export RAB.

Perubahan status juga memicu notifikasi ke pemilik proyek.

## Di demo

- Buka dashboard → tombol **Approval** atau **Tinjau** pada kartu Quality Assurance.
- Pilih tindakan lalu kirim; UI menampilkan toast dan status.
- Tool `GET /api/analyses/:id/tools` memperlihatkan eksekusi yang mendahului gate.

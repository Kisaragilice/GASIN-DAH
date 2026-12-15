# Snapshot Dataset Pengetahuan PUPR

Folder ini berisi salinan **read-only** dataset hasil pipeline PUPR dari
`~/qwen-training` agar Knowledge Engine dapat dibangun ulang dan di-bake ke
Docker tanpa bergantung pada folder training di host.

| File | Asal | Keterangan |
| --- | --- | --- |
| `rag_knowledge.jsonl` | `~/qwen-training/dataset/pupr/rag_knowledge.jsonl` | 4.151 baris: 2.814 item AHSP, 1.113 halaman, 205 tabel, 19 OCR |
| `rag_eval_qa.jsonl` | `~/qwen-training/dataset/pupr/rag_eval_qa.jsonl` | 2.814 QA angka untuk evaluasi retrieval |
| `source-manifest.json` | `~/qwen-training/dataset/pupr/metadata/manifest.json` | 4 dokumen resmi, status, halaman, URL, SHA-256 PDF |
| `dataset-card.json` | `~/qwen-training/dataset/pupr/metadata/dataset_card.json` | ringkasan dataset |
| `eval-report.json` | dihasilkan `npm run knowledge:eval -- --all` | evaluasi penuh query utuh (2.814 QA) |
| `eval-report-semantic.json` | `npm run knowledge:eval -- --all --strip-code` | evaluasi tanpa kode pekerjaan di query |
| `project_knowledge.jsonl` | `npm run knowledge:snapshot` (dari `~/qwen-training/dataset/raw/RAB.xlsx`) | 1.262 dokumen + 1.231 butir data proyek RAB sekolah Bandar Lampung |
| `eval-report-project.json` | `npm run knowledge:eval:project` | evaluasi 145 QA data proyek |

Dataset asli, adapter LoRA, dan konfigurasi training di `~/qwen-training`
**tidak diubah**. Jangan edit file JSONL di folder ini secara manual; jika
sumber di `~/qwen-training` diperbarui, salin ulang lalu jalankan
`npm run knowledge:build` dan `npm run knowledge:eval`.

Sha-256 snapshot saat diambil (14 Des 2026):

- `rag_knowledge.jsonl`: `8081de9cafa25e644d3fbab5275622313eb6e3c69029d022b7ea956601584f86`
- `rag_eval_qa.jsonl`: `b3a68c9751dcd709c151d87e06a46e19c127de3ca0e114137b70b4134c462b9e`

/**
 * Fase 4 — `agents.js` kini hanya pintu masuk kompatibilitas.
 *
 * Definisi agen dan seluruh logika pindah ke `specialists/`:
 * - `specialists/house-planning.js` ... `quality-assurance.js` — implementasi
 *   Fase 4 (tools-first, angka dari `construction/`).
 * - `specialists/legacy.js` — adapter envelope Fase 4 -> kontrak agen lama.
 *
 * File ini mempertahankan semua export yang dipakai pemanggil lama
 * (`orchestrator.js`, `routes/misc.js`, `routes/projects.js`), sehingga tidak
 * ada dua implementasi perhitungan yang berjalan paralel.
 *
 * Jalur lama yang memungkinkan LLM mengarang total RAB, kebutuhan material,
 * penghematan, atau angka lain sudah dihapus: `agentTools()` mengembalikan
 * daftar kosong sehingga model tidak memicu kalkulasi apa pun.
 */
export {
  AGENTS,
  getAgent,
  agentTools,
  buildAgentUserPrompt,
  projectInputs,
  computeCostEstimate,
  computeOptimization,
  toLegacyHousePlan,
  toLegacyCostEstimate,
  toLegacyOptimization,
  toLegacyQa,
} from './specialists/legacy.js';

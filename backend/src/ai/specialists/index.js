/**
 * Fase 4 — Facade empat specialist.
 *
 * Setiap specialist berdiri sendiri: tidak ada yang memanggil specialist lain.
 * Koordinasi otomatis antarspecialist adalah pekerjaan Fase 5.
 */
export { runHousePlanning, computeHousePlanning, housePlanningInputSchema, SPACE_BENCHMARKS } from './house-planning.js';
export { runCostEstimation, computeCostEstimation, costEstimationInputSchema } from './cost-estimation.js';
export { runBudgetOptimization, computeBudgetOptimization, budgetOptimizationInputSchema } from './budget-optimization.js';
export { runQualityAssurance, computeQualityAssurance, qualityAssuranceInputSchema } from './quality-assurance.js';
export {
  SPECIALIST_STATUS,
  SEVERITY,
  specialistEnvelopeSchema,
  createEnvelope,
  finalizeEnvelope,
  combineSpecialistStatus,
  runSpecialist,
  narrate,
  verifyNarrationNumbers,
  NARRATION_SYSTEM_PROMPT,
  buildNarrationFacts,
  compactResult,
  NARRATION_LIMITS,
} from './runtime.js';

import { runHousePlanning, housePlanningInputSchema } from './house-planning.js';
import { runCostEstimation, costEstimationInputSchema } from './cost-estimation.js';
import { runBudgetOptimization, budgetOptimizationInputSchema } from './budget-optimization.js';
import { runQualityAssurance, qualityAssuranceInputSchema } from './quality-assurance.js';

/**
 * Registry specialist. Urutan dan nama mengikuti Fase 4; `legacy` adalah nama
 * agen di `ai/agents.js` supaya compatibility layer bisa memetakan keduanya.
 */
export const SPECIALISTS = Object.freeze({
  house_planning: {
    name: 'house_planning',
    label: 'House Planning Agent',
    legacy: 'house_planning',
    description: 'Menyusun program ruang, kebutuhan luas, zona, dan ringkasan kebutuhan desain.',
    run: runHousePlanning,
    schema: housePlanningInputSchema,
  },
  cost_estimation: {
    name: 'cost_estimation',
    label: 'Cost Estimation Agent',
    legacy: 'cost_estimation',
    description: 'Menyusun RAB dari katalog pekerjaan dengan koefisien AHSP dan harga dasar.',
    run: runCostEstimation,
    schema: costEstimationInputSchema,
  },
  budget_optimization: {
    name: 'budget_optimization',
    label: 'Budget Optimization Agent',
    legacy: 'budget_optimization',
    description: 'Menghitung dampak skenario alternatif terhadap biaya.',
    run: runBudgetOptimization,
    schema: budgetOptimizationInputSchema,
  },
  quality_assurance: {
    name: 'quality_assurance',
    label: 'Quality Assurance Agent',
    legacy: 'quality_assurance',
    description: 'Memeriksa konsistensi data, keterlacakan sumber, dan kelengkapan perhitungan.',
    run: runQualityAssurance,
    schema: qualityAssuranceInputSchema,
  },
});

export function getSpecialist(name) {
  return SPECIALISTS[name] || null;
}

export function listSpecialists() {
  return Object.values(SPECIALISTS).map((item) => ({
    name: item.name,
    label: item.label,
    description: item.description,
    legacy: item.legacy,
  }));
}

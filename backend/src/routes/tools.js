import { Router } from 'express';
import { z } from 'zod';
import { ApiError, ok, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getKnowledgeEngine } from '../knowledge/retrieve.js';
import {
  CALCULATIONS, CalculationError, listCalculations, runCalculation, summarizeForPrompt,
} from '../construction/index.js';

const router = Router();

/** Ambil engine (berisi knowledge.db) atau 503 bila indeks belum dibangun. */
async function engineOrThrow() {
  try {
    return await getKnowledgeEngine();
  } catch (error) {
    throw new ApiError(503, 'KNOWLEDGE_NOT_READY', 'Indeks pengetahuan belum dibangun', {
      hint: 'jalankan: npm run knowledge:build',
      cause: error.message,
    });
  }
}

/** Ubah CalculationError menjadi 422 dengan kode yang bisa dibaca UI. */
function toApiError(error) {
  if (error instanceof CalculationError) {
    return new ApiError(error.status || 422, error.code, error.message, error.details);
  }
  if (error?.code === 'INCOMPATIBLE_UNIT') {
    return new ApiError(422, 'INCOMPATIBLE_UNIT', error.message, {});
  }
  return error;
}

const geometrySchema = z.object({
  // Dimensi: angka eksplisit, bukan string. Satuan panjang eksplisit.
  length: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  depth: z.number().optional(),
  side: z.number().optional(),
  base: z.number().optional(),
  unit: z.enum(['m', 'cm', 'mm']).optional(),
  widthUnit: z.enum(['m', 'cm', 'mm']).optional(),
  heightUnit: z.enum(['m', 'cm', 'mm']).optional(),
  openings: z.array(z.union([
    z.number(),
    z.object({ width: z.number(), height: z.number() }),
  ])).max(100).optional(),
  floors: z.number().int().min(1).max(100).optional(),
  rooms: z.number().int().min(1).max(1000).optional(),
  sides: z.number().int().min(1).max(1000).optional(),
  count: z.number().int().min(1).max(10000).optional(),
  groutFactor: z.number().min(0).max(10).optional(),
  wasteFactor: z.number().min(1).max(5).optional(),
  compactionFactor: z.number().min(0).max(10).optional(),
  slopeFactor: z.number().min(1).max(10).optional(),
  excavation: z.number().optional(),
  occupied: z.number().optional(),
  reuseFactor: z.number().min(0).max(5).optional(),
}).strict();

const workSchema = z.object({
  work_code: z.string().trim().min(1).max(64),
  variant: z.enum(['base', 'increase']).optional(),
  volume: z.number().optional(),
  unit: z.string().trim().max(16).optional(),
  overhead_rate: z.number().min(0).max(5).optional(),
  use_source_overhead: z.boolean().optional(),
}).strict();

const rabSchema = z.object({
  items: z.array(z.object({
    work_code: z.string().trim().min(1).max(64).optional(),
    code: z.string().trim().min(1).max(64).optional(),
    // Kode WBS proyek untuk rekonsiliasi dengan RAB sumber (namespace berbeda
    // dari kode AHSP). Opsional; tanpa ini rekonsiliasi melaporkan NO_SOURCE_ROW.
    wbs_code: z.string().trim().min(1).max(64).optional(),
    name: z.string().max(300).optional(),
    volume: z.number(),
    unit: z.string().trim().max(16).optional(),
    note: z.string().max(500).optional(),
  }).strict()).min(1).max(500),
  variant: z.enum(['base', 'increase']).optional(),
  useSourceOverhead: z.boolean().optional(),
  overheadRate: z.number().min(0).max(5).nullable().optional(),
  pricing: z.object({
    mode: z.enum(['ahsp', 'explicit']),
    unitPrices: z.record(z.string(), z.number()).optional(),
  }).strict().optional(),
  rounding: z.object({
    step: z.number().positive(),
    mode: z.enum(['nearest', 'up', 'down']).optional(),
  }).strict().nullable().optional(),
  reconcile: z.boolean().optional(),
}).strict();

const SCHEMAS = {
  geometry: geometrySchema,
  lookup: z.object({
    work_code: z.string().trim().min(1).max(64),
    variant: z.enum(['base', 'increase']).optional(),
  }).strict(),
  work: workSchema,
  rab: rabSchema,
  cost: z.object({
    materialCost: z.number().nullable().optional(),
    laborCost: z.number().nullable().optional(),
    equipmentCost: z.number().nullable().optional(),
    otherCost: z.number().nullable().optional(),
    overheadRate: z.number().min(0).max(5).nullable().optional(),
    overheadBase: z.enum(['direct', 'material', 'labor']).optional(),
    taxRate: z.number().min(0).max(5).nullable().optional(),
    taxBase: z.enum(['direct', 'after_overhead', 'before_overhead']).optional(),
    additionalCosts: z.array(z.object({
      label: z.string().max(120).optional(),
      amount: z.number(),
    }).strict()).max(50).optional(),
    rounding: z.object({
      step: z.number().positive(),
      mode: z.enum(['nearest', 'up', 'down']).optional(),
    }).strict().nullable().optional(),
    priceMetadata: z.object({
      price_status: z.enum(['unknown', 'declared', 'project_price_reference']).optional(),
      price_year: z.number().int().nullable().optional(),
      location: z.string().max(120).nullable().optional(),
      supplier: z.string().max(120).nullable().optional(),
    }).strict().nullable().optional(),
  }).strict(),
};

/**
 * Keluarga schema per nama kalkulasi. Dipakai bersama oleh endpoint hitung
 * dan endpoint ringkasan agar validasi tidak pernah menyimpang.
 */
function familyOf(name) {
  if (name.startsWith('geometry.')) return 'geometry';
  if (name === 'ahsp.lookup') return 'lookup';
  if (name.startsWith('ahsp.') || name.startsWith('requirements.')) return 'work';
  if (name === 'cost.total') return 'cost';
  return 'rab';
}

/** Daftar kalkulasi yang tersedia (untuk UI/agent tool discovery). */
router.get('/', wrap(async (req, res) => ok(res, {
  calculations: listCalculations(),
  // Geometri tidak butuh knowledge.db; sisanya butuh.
  requires_knowledge: Object.keys(CALCULATIONS).filter((name) => !name.startsWith('geometry.') && name !== 'cost.total'),
}, 'Deterministic construction tools')));

/** Endpoint generik: /api/tools/calculations/:name */
router.post('/calculations/:name', authRequired, wrap(async (req, res) => {
  const name = req.params.name;
  if (!CALCULATIONS[name]) {
    throw new ApiError(404, 'UNKNOWN_CALCULATION', `Kalkulasi tidak dikenal: ${name}`, {
      available: listCalculations(),
    });
  }

  // Validasi per keluarga kalkulasi; schema ketat (.strict()) menolak field
  // tak dikenal supaya parameter tidak "hilang diam-diam".
  req.body = validate(SCHEMAS[familyOf(name)], req.body);

  const ctx = {};
  if (!name.startsWith('geometry.') && name !== 'cost.total') {
    const engine = await engineOrThrow();
    ctx.db = engine.db;
  }

  try {
    const result = runCalculation(name, req.body, ctx);
    return ok(res, result, `Hasil ${name}`);
  } catch (error) {
    throw toApiError(error);
  }
}));

/**
 * Rangkuman teks hasil kalkulasi untuk dikirim ke LLM. LLM hanya menjelaskan;
 * angka tetap dari calculator dan tidak boleh diubah.
 */
router.post('/calculations/:name/summary', authRequired, wrap(async (req, res) => {
  const name = req.params.name;
  if (!CALCULATIONS[name]) {
    throw new ApiError(404, 'UNKNOWN_CALCULATION', `Kalkulasi tidak dikenal: ${name}`, {});
  }
  req.body = validate(SCHEMAS[familyOf(name)], req.body);

  const ctx = {};
  if (!name.startsWith('geometry.') && name !== 'cost.total') {
    const engine = await engineOrThrow();
    ctx.db = engine.db;
  }
  const result = runCalculation(name, req.body, ctx);
  return ok(res, { result, summary: summarizeForPrompt(result) }, `Ringkasan ${name}`);
}));

export default router;

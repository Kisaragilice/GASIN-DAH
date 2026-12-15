/**
 * Facade Deterministic Construction Tools (Fase 3).
 *
 * Satu pintu masuk untuk backend dan (nanti) specialist agents. Semua angka
 * yang dipakai UI/AI berasal dari sini; LLM hanya menjelaskan hasilnya.
 *
 * Tidak ada fungsi yang memanggil LLM. Tidak ada angka yang dikarang.
 */
import { CalculationError } from './result.js';
import { calculateGeometry, GEOMETRY_FUNCTIONS } from './geometry.js';
import { calculateRequirements, calculateMaterials, calculateLabor } from './requirements.js';
import { loadAhsp } from './ahsp-source.js';
import { calculateUnitPrice, calculateCost, directCostFromUnitPrice } from './cost.js';
import { calculateRab, reconcileWithSource, RAB_ISSUES } from './rab.js';

/**
 * Daftar kalkulasi yang bisa dipanggil via API. `input` menjelaskan field
 * wajib agar dokumentasi dan validasi tidak menyimpang dari implementasi.
 */
export const CALCULATIONS = {
  'geometry.area.rectangle': { fn: (ctx, args) => calculateGeometry('area.rectangle', args) },
  'geometry.area.square': { fn: (ctx, args) => calculateGeometry('area.square', args) },
  'geometry.area.triangle': { fn: (ctx, args) => calculateGeometry('area.triangle', args) },
  'geometry.area.wall': { fn: (ctx, args) => calculateGeometry('area.wall', args) },
  'geometry.area.floor': { fn: (ctx, args) => calculateGeometry('area.floor', args) },
  'geometry.area.ceiling': { fn: (ctx, args) => calculateGeometry('area.ceiling', args) },
  'geometry.length.work': { fn: (ctx, args) => calculateGeometry('length.work', args) },
  'geometry.perimeter.rectangle': { fn: (ctx, args) => calculateGeometry('perimeter.rectangle', args) },
  'geometry.volume.block': { fn: (ctx, args) => calculateGeometry('volume.block', args) },
  'geometry.volume.concrete': { fn: (ctx, args) => calculateGeometry('volume.concrete', args) },
  'geometry.volume.excavation': { fn: (ctx, args) => calculateGeometry('volume.excavation', args) },
  'geometry.volume.fill': { fn: (ctx, args) => calculateGeometry('volume.fill', args) },
  'geometry.volume.backfill': { fn: (ctx, args) => calculateGeometry('volume.backfill', args) },

  'ahsp.lookup': { fn: (ctx, args) => lookupAhsp(ctx, args) },
  'ahsp.unit_price': { fn: (ctx, args) => unitPrice(ctx, args) },
  'requirements.work': { fn: (ctx, args) => requirements(ctx, args, 'work') },
  'requirements.material': { fn: (ctx, args) => requirements(ctx, args, 'material') },
  'requirements.labor': { fn: (ctx, args) => requirements(ctx, args, 'labor') },
  'cost.total': { fn: (ctx, args) => calculateCost(args) },
  'rab.total': { fn: (ctx, args) => rabTotal(ctx, args) },
};

function dbOf(ctx) {
  if (!ctx?.db) {
    throw new CalculationError('KNOWLEDGE_NOT_READY', 'Knowledge engine belum siap; calculator butuh akses knowledge.db', {});
  }
  return ctx.db;
}

function lookupAhsp(ctx, { work_code: workCode, variant = 'base' } = {}) {
  const ahsp = loadAhsp(dbOf(ctx), workCode, { variant });
  return {
    kind: 'ahsp.lookup',
    inputs: { work_code: workCode, variant },
    method: 'ahsp_source',
    formula: null,
    value: ahsp.source_unit_price,
    unit: 'Rp',
    components: ahsp.groups,
    sources: ahsp.sources,
    status: ahsp.found ? (ahsp.source_unit_price === null ? 'partial' : 'complete') : 'unavailable',
    warnings: ahsp.warnings,
    assumptions: [],
    extra: {
      work_title: ahsp.work_title,
      variant: ahsp.variant,
      section: ahsp.section,
      overhead_rate: ahsp.overhead_rate,
      price_status: ahsp.price_status,
      price_year: ahsp.price_year,
      duplicates: ahsp.duplicates,
      alternatives: ahsp.alternatives,
    },
  };
}

function unitPrice(ctx, { work_code: workCode, variant = 'base', overhead_rate: overheadRate = null, use_source_overhead: useSourceOverhead = false } = {}) {
  const ahsp = loadAhsp(dbOf(ctx), workCode, { variant });
  return calculateUnitPrice(ahsp, { overheadRate, useSourceOverhead });
}

function requirements(ctx, args, mode) {
  const { work_code: workCode, volume, unit = null, variant = 'base' } = args;
  const ahsp = loadAhsp(dbOf(ctx), workCode, { variant });
  const opts = { workVolume: volume, volumeUnit: unit };
  if (mode === 'material') return calculateMaterials(ahsp, opts);
  if (mode === 'labor') return calculateLabor(ahsp, opts);
  return calculateRequirements(ahsp, opts);
}

function rabTotal(ctx, args) {
  // calculateRab sudah menangani `reconcile` sendiri (opsional).
  return calculateRab(dbOf(ctx), args);
}

/** Jalankan satu kalkulasi berdasarkan nama kanonis. */
export function runCalculation(name, args = {}, ctx = {}) {
  const entry = CALCULATIONS[name];
  if (!entry) {
    throw new CalculationError('UNKNOWN_CALCULATION', `Kalkulasi tidak dikenal: ${name}`, {
      available: Object.keys(CALCULATIONS),
    });
  }
  return entry.fn(ctx, args || {});
}

export function listCalculations() {
  return Object.keys(CALCULATIONS);
}

/**
 * Ringkas hasil kalkulasi untuk dikirim ke LLM sebagai konteks.
 * Angka dibawa apa adanya (tanpa format) supaya model tidak menafsirkan ulang
 * dan backend tetap pemegang nilai asli.
 */
export function summarizeForPrompt(result) {
  const lines = [
    `Kalkulasi: ${result.kind}`,
    `Metode: ${result.method}${result.formula ? ` (${result.formula})` : ''}`,
    `Nilai: ${result.value === null ? 'tidak tersedia' : result.value} ${result.unit || ''}`.trim(),
    `Status: ${result.status}`,
  ];
  if (result.extra?.work_title) lines.push(`Pekerjaan: ${result.extra.work_title}`);
  if (result.extra?.breakdown) {
    const b = result.extra.breakdown;
    for (const [key, value] of Object.entries(b)) {
      if (value === null || typeof value !== 'number') continue;
      lines.push(`- ${key}: ${value}`);
    }
  }
  if (result.sources?.length) {
    lines.push('Sumber:');
    for (const source of result.sources.slice(0, 5)) {
      lines.push(`- ${source.item_id || source.price_code || source.doc_id || JSON.stringify(source)}`);
    }
  }
  if (result.warnings?.length) {
    lines.push('Peringatan:');
    for (const warning of result.warnings.slice(0, 8)) lines.push(`- ${warning}`);
  }
  return lines.join('\n');
}

export {
  calculateGeometry, GEOMETRY_FUNCTIONS, calculateRequirements, calculateMaterials,
  calculateLabor, loadAhsp, calculateUnitPrice, calculateCost, directCostFromUnitPrice,
  calculateRab, reconcileWithSource, RAB_ISSUES, CalculationError,
};

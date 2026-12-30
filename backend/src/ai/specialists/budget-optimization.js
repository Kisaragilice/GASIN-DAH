/**
 * Budget Optimization Agent (Fase 4).
 *
 * Membandingkan RAB terhadap skenario alternatif. Setiap skenario dihitung
 * oleh `construction/rab.js` — penghematan tidak pernah diperkirakan LLM.
 *
 * Prinsip yang ditegakkan:
 * - Spesifikasi/volume hanya berubah bila diminta eksplisit oleh pemanggil.
 * - Alternatif material tidak dianggap setara secara teknis tanpa sumber.
 * - Penghematan yang terhitung dipisah dari potensi yang masih perlu validasi.
 * - Harga tetap harga proyek referensi (tahun tidak tercatat), bukan harga
 *   pasar terkini.
 */
import { z } from 'zod';
import { calculateRab } from '../../construction/rab.js';
import { combineSpecialistStatus, createEnvelope, runSpecialist, SPECIALIST_STATUS } from './runtime.js';
import { listWorkCatalog, resolveCostParameters, findWorkByWbs } from './knowledge.js';

const scenarioSchema = z.object({
  /** Wajib: hanya baris yang diminta yang diskenariokan. */
  wbs_code: z.string().trim().min(1).max(32),
  /** Perubahan volume. Bila kosong, volume sumber dipertahankan. */
  volume: z.number().positive().max(1e6).optional(),
  unit: z.string().trim().min(1).max(16).optional(),
  /** Kode AHSP alternatif. Mengganti analisis, bukan mengarang koefisien. */
  alternative_work_code: z.string().trim().min(1).max(64).optional(),
  /** Alasan perubahan; wajib ada agar keputusan bisa diaudit. */
  reason: z.string().trim().min(5).max(300),
  /** Catatan risiko/teknis yang diketahui pemanggil. */
  risk_note: z.string().max(500).optional(),
}).strict();

const baselineDetailSchema = z.object({
  wbs_code: z.string().trim().min(1).max(32),
  work_code: z.string().trim().min(1).max(64).optional().nullable(),
  name: z.string().max(160).optional().nullable(),
  volume: z.number().positive().max(1e6),
  unit: z.string().trim().min(1).max(16).optional().nullable(),
}).strict();

export const budgetOptimizationInputSchema = z.object({
  /** Jika kosong: seluruh katalog jadi baseline. */
  baseline_items: z.array(z.string().trim().min(1).max(32)).optional(),
  /**
   * Baseline lengkap dengan volume hasil take-off proyek. Dipakai lebih dulu
   * daripada `baseline_items` agar optimasi memakai RAB yang sama dengan
   * tahap biaya, bukan volume katalog referensi.
   */
  baseline_details: z.array(baselineDetailSchema).max(200).optional(),
  scenarios: z.array(scenarioSchema).max(20).optional(),
  budget_limit: z.number().positive().max(1e15).optional(),
  /** Jumlah baris biaya terbesar yang dilaporkan. */
  top_n: z.number().int().min(1).max(50).optional(),
}).strict();

/** Susun item RAB dari daftar WBS di katalog. */
function buildItems(catalog, wbsCodes) {
  const codes = wbsCodes && wbsCodes.length > 0
    ? wbsCodes
    : catalog.map((row) => row.wbs_code).filter(Boolean);
  const items = [];
  const missingCodes = [];
  for (const code of codes) {
    const row = findWorkByWbs(catalog, code);
    if (!row) { missingCodes.push(code); continue; }
    items.push({
      work_code: row.ahsp_code,
      wbs_code: row.wbs_code,
      name: row.name,
      volume: row.volume,
      unit: row.unit,
    });
  }
  return { items, missingCodes };
}

const formatIDR = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

function summarizeTopContributors(contributors, limit = 3) {
  return contributors
    .slice(0, limit)
    .filter((item) => item.name)
    .map((item) => (
      typeof item.share_pct === 'number'
        ? `${item.name} (${String(item.share_pct).replace('.', ',')}%)`
        : item.name
    ))
    .join(', ');
}

function topContributors(lines, topN) {
  return lines
    .filter((line) => line.total !== null)
    .sort((a, b) => b.total - a.total)
    .slice(0, topN)
    .map((line) => ({
      wbs_code: line.wbs_code || null,
      name: line.name || null,
      total: line.total,
      share_pct: null,
    }));
}

export async function computeBudgetOptimization(input = {}, { db } = {}) {
  const assumptions = [];
  const missing = [];
  const warnings = [];
  const nextActions = [];
  const sources = [];
  const calculations = [];

  if (!db) {
    return createEnvelope({
      agent: 'budget_optimization',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Knowledge Engine belum tersedia sehingga skenario anggaran tidak dapat dihitung.',
      missingInformation: ['Indeks pengetahuan belum dibangun.'],
      nextActions: ['Bangun indeks: `npm run knowledge:build`.'],
    });
  }

  const catalog = listWorkCatalog(db);
  const params = resolveCostParameters(db);
  const topN = input.top_n ?? 10;

  if (catalog.length === 0) {
    return createEnvelope({
      agent: 'budget_optimization',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Katalog pekerjaan kosong; tidak ada baseline untuk dibandingkan.',
      missingInformation: ['Belum ada baris RAB pada `knowledge_items`.'],
    });
  }

  /* ----------------------------- baseline ---------------------------- */
  // Baseline: volume hasil take-off proyek bila tersedia; jika tidak, volume
  // katalog referensi (dan itu dilaporkan agar tidak disalahartikan).
  const baseline = Array.isArray(input.baseline_details) && input.baseline_details.length > 0
    ? {
      items: input.baseline_details.map((item) => ({
        work_code: item.work_code ?? null,
        wbs_code: item.wbs_code,
        name: item.name ?? null,
        volume: item.volume,
        unit: item.unit ?? null,
      })),
      missingCodes: [],
      source: 'project_takeoff',
    }
    : { ...buildItems(catalog, input.baseline_items), source: 'reference_catalog' };
  if (baseline.source === 'reference_catalog') {
    warnings.push(
      'Baseline optimasi memakai volume RAB referensi karena volume proyek belum tersedia; '
      + 'jalankan tahap biaya lebih dulu agar skenario memakai RAB proyek.',
    );
  }
  if (baseline.missingCodes.length > 0) {
    missing.push(`Baseline tidak memuat WBS: ${baseline.missingCodes.join(', ')}.`);
  }

  const baselineRab = calculateRab(db, {
    items: baseline.items,
    rounding: params.rounding_step ? { step: params.rounding_step, mode: 'nearest' } : null,
    tolerateUnitMismatch: true,
  });

  calculations.push({
    step: 'baseline.rab',
    kind: baselineRab.kind,
    inputs: { items: baseline.items.length },
    value: baselineRab.value,
    unit: 'Rp',
    status: baselineRab.status,
  });

  const baselineLines = (baselineRab.components || []).map((line) => ({
    wbs_code: line.wbs_code || null,
    name: line.name || null,
    volume: line.volume,
    unit: line.unit,
    unit_price: line.unit_price,
    total: line.total,
    status: line.status,
    issues: line.issues || [],
  }));

  const contributors = topContributors(baselineLines, topN);
  const baselineTotal = baselineRab.value;
  for (const item of contributors) {
    item.share_pct = baselineTotal && baselineTotal > 0
      ? Number(((item.total / baselineTotal) * 100).toFixed(2))
      : null;
  }

  /* ---------------------------- skenario ----------------------------- */
  const scenarioResults = [];
  for (const scenario of input.scenarios || []) {
    const row = findWorkByWbs(catalog, scenario.wbs_code);
    if (!row) {
      scenarioResults.push({
        wbs_code: scenario.wbs_code,
        status: SPECIALIST_STATUS.UNAVAILABLE,
        reason: 'WBS tidak ada di katalog',
        savings: null,
        validated: false,
      });
      missing.push(`Skenario ${scenario.wbs_code}: WBS tidak ditemukan di katalog.`);
      continue;
    }

    // Bangun item tunggal untuk baris terskenariokan.
    const volume = scenario.volume ?? row.volume;
    const unit = scenario.unit ?? row.unit;
    const workCode = scenario.alternative_work_code ?? row.ahsp_code;

    const scenarioRab = calculateRab(db, {
      items: [{
        work_code: workCode,
        wbs_code: row.wbs_code,
        name: row.name,
        volume,
        unit,
      }],
      rounding: params.rounding_step ? { step: params.rounding_step, mode: 'nearest' } : null,
      tolerateUnitMismatch: true,
    });

    const baselineLine = baselineLines.find((line) => line.wbs_code === row.wbs_code);
    const baselineLineTotal = baselineLine?.total ?? null;
    const scenarioLine = scenarioRab.components?.[0] || null;
    const scenarioTotal = scenarioLine?.total ?? null;

    const savings = baselineLineTotal !== null && scenarioTotal !== null
      ? Number((baselineLineTotal - scenarioTotal).toFixed(2))
      : null;

    calculations.push({
      step: `scenario:${row.wbs_code}`,
      kind: scenarioRab.kind,
      inputs: { volume, unit, work_code: workCode },
      value: scenarioTotal,
      unit: 'Rp',
      status: scenarioRab.status,
    });

    const technicalEquivalence = scenario.alternative_work_code
      ? false
      : null;

    scenarioResults.push({
      wbs_code: row.wbs_code,
      name: row.name,
      status: scenarioRab.status,
      changes: {
        volume: scenario.volume !== undefined ? { from: row.volume, to: volume } : null,
        unit: scenario.unit !== undefined ? { from: row.unit, to: unit } : null,
        work_code: scenario.alternative_work_code
          ? { from: row.ahsp_code, to: workCode }
          : null,
      },
      reason: scenario.reason,
      risk_note: scenario.risk_note ?? null,
      baseline_total: baselineLineTotal,
      scenario_total: scenarioTotal,
      savings,
      savings_pct: baselineLineTotal && savings !== null && baselineLineTotal !== 0
        ? Number(((savings / baselineLineTotal) * 100).toFixed(2))
        : null,
      // Terhitung = angkanya nyata dari tool. Tervalidasi = asumsi teknisnya
      // sudah didukung sumber. Kami tidak punya sumber kesetaraan material.
      validated: false,
      validated_note: 'Kesetaraan teknis material tidak dapat diverifikasi dari Knowledge Engine; '
        + 'penghematan ini masih perlu validasi teknis.',
      technical_equivalence: technicalEquivalence,
      issues: scenarioLine?.issues || [],
    });
  }

  /* -------------------------- agregasi ------------------------------ */
  const computedSavings = scenarioResults
    .map((item) => item.savings)
    .filter((value) => typeof value === 'number');
  const totalSavings = computedSavings.length > 0
    ? Number(computedSavings.reduce((sum, value) => sum + value, 0).toFixed(2))
    : null;

  // Skenario yang menghemat = positif; yang membengkak dilaporkan terpisah.
  const savingScenarios = scenarioResults.filter((item) => typeof item.savings === 'number' && item.savings > 0);
  const costIncreaseScenarios = scenarioResults.filter((item) => typeof item.savings === 'number' && item.savings < 0);

  if (totalSavings !== null && totalSavings > 0) {
    assumptions.push(
      'Penghematan dihitung dari selisih harga satuan AHSP x volume antar skenario, '
      + 'bukan dari asumsi atau perkiraan model.',
    );
  }
  if (savingScenarios.length > 0) {
    warnings.push(
      `${savingScenarios.length} skenario menunjukkan penghematan terhitung, tetapi BELUM tervalidasi `
      + 'secara teknis (tidak ada sumber kesetaraan material di Knowledge Engine).',
    );
  }
  if (costIncreaseScenarios.length > 0) {
    warnings.push(
      `${costIncreaseScenarios.length} skenario justru menaikkan biaya; dilaporkan apa adanya tanpa dibalik.`,
    );
  }

  /* ------------------- grid alternatif tanpa hitung ----------------- */
  // Alternatif lintas material tidak dihitung otomatis: mengarang koefisien
  // pengganti dilarang. Yang disajikan hanya kandidat yang perlu dipilih.
  const alternativeCandidates = contributors.slice(0, 5).map((item) => ({
    wbs_code: item.wbs_code,
    name: item.name,
    current_total: item.total,
    share_pct: item.share_pct,
    note: 'Kandidat prioritas berdasarkan kontribusi biaya; belum ada alternatif terhitung.',
  }));

  let budget = null;
  if (input.budget_limit && baselineTotal !== null) {
    budget = {
      limit: input.budget_limit,
      baseline: baselineTotal,
      remaining: Number((input.budget_limit - baselineTotal).toFixed(2)),
      over_budget: baselineTotal > input.budget_limit,
      utilization_pct: Number(((baselineTotal / input.budget_limit) * 100).toFixed(2)),
    };
    if (budget.over_budget) {
      nextActions.push(
        `RAB saat ini melebihi anggaran sebesar ${formatIDR(Math.abs(budget.remaining))}; `
        + 'pertimbangkan pengurangan lingkup atau tambahan anggaran.',
      );
    }
  }

  const topSummary = summarizeTopContributors(contributors);
  if ((input.scenarios || []).length === 0) {
    nextActions.push(
      topSummary
        ? `Biaya terbesar saat ini ada pada ${topSummary}. Sebutkan pekerjaan atau ruang yang ingin dihemat agar penghematan dihitung ulang dengan kalkulator RAB yang sama.`
        : 'Sebutkan pekerjaan atau ruang yang ingin dihemat agar penghematan dihitung ulang dengan kalkulator RAB yang sama.',
    );
  }

  assumptions.push('Harga memakai harga dasar proyek referensi; tahun berlaku tidak tercatat.');
  sources.push({
    kind: 'knowledge_document',
    id: 'proyek_sekolah_bandar_lampung',
    label: 'RAB Gedung Sekolah — Kota Bandar Lampung',
    detail: { price_status: 'unknown', price_year: null, scope: 'harga proyek referensi' },
  });
  sources.push({
    kind: 'parameter',
    id: 'Overhead & Profit',
    label: 'Overhead & Profit',
    detail: { value: params.overhead_rate },
  });

  const status = combineSpecialistStatus([
    baselineRab.status,
    ...scenarioResults.map((item) => item.status),
  ]);

  const summaryParts = baselineTotal !== null
    ? [
      `RAB proyek saat ini ${formatIDR(baselineTotal)} dari ${baselineLines.length} baris pekerjaan.`,
      scenarioResults.length > 0 && totalSavings !== null
        ? `Selisih terhitung dari ${scenarioResults.length} skenario: ${formatIDR(totalSavings)}.`
        : `Belum ada penghematan terukur karena belum ada perubahan pekerjaan yang dipilih${topSummary ? `; biaya terbesar ada di ${topSummary}` : ''}.`,
      savingScenarios.length > 0 ? 'Penghematan masih perlu validasi teknis.' : null,
    ]
    : ['RAB proyek belum dapat dihitung, sehingga peluang penghematan belum bisa dinilai.'];

  return createEnvelope({
    agent: 'budget_optimization',
    status,
    summary: summaryParts.filter(Boolean).join(' '),
    result: {
      baseline: {
        item_count: baselineLines.length,
        total: baselineTotal,
        status: baselineRab.status,
        counts: baselineRab.extra?.counts ?? null,
        lines: baselineLines,
      },
      top_contributors: contributors,
      alternative_candidates: alternativeCandidates,
      scenarios: scenarioResults,
      total_savings_computed: totalSavings,
      savings_validated: false,
      savings_validation_note: scenarioResults.length > 0
        ? 'Angka penghematan terhitung, tetapi kesetaraan teknis belum tervalidasi.'
        : 'Belum ada angka penghematan yang dihitung; tidak ada penghematan yang dikarang.',
      budget,
    },
    assumptions,
    missingInformation: missing,
    warnings: [...warnings, ...(baselineRab.warnings || [])],
    sources,
    nextActions,
    calculations,
  });
}

export async function runBudgetOptimization({ input = {}, llm, narrate, db } = {}) {
  const parsed = budgetOptimizationInputSchema.parse(input);
  return runSpecialist({
    agent: 'budget_optimization',
    compute: (valid) => computeBudgetOptimization(valid, { db }),
    inputs: parsed,
    llm,
    narrate,
  });
}

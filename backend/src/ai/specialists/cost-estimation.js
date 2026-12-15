/**
 * Cost Estimation Agent (Fase 4).
 *
 * Alur tools-first: katalog pekerjaan dari `knowledge_items` → RAB dihitung
 * `construction/rab.js` (koefisien AHSP + harga dasar) → PPN/overhead dari
 * parameter sumber → LLM hanya menjelaskan.
 *
 * Tidak ada volume, koefisien, harga, atau persentase yang dikarang. Volume
 * yang tidak diberikan tetap dilaporkan sebagai pekerjaan yang belum dapat
 * dihitung, dengan status `unavailable`.
 */
import { z } from 'zod';
import { calculateRab, RAB_ISSUES } from '../../construction/rab.js';
import { calculateCost } from '../../construction/cost.js';
import {
  combineSpecialistStatus, createEnvelope, runSpecialist, SPECIALIST_STATUS,
} from './runtime.js';
import {
  listWorkCatalog, resolveCostParameters, describeWork,
} from './knowledge.js';

export const costEstimationInputSchema = z.object({
  /** Pekerjaan yang ingin dihitung. Tanpa ini, seluruh katalog dihitung. */
  items: z.array(z.object({
    wbs_code: z.string().trim().min(1).max(32).optional(),
    work_code: z.string().trim().min(1).max(64).optional(),
    name: z.string().min(1).max(160).optional(),
    volume: z.number().positive().max(1e6).optional(),
    unit: z.string().trim().min(1).max(16).optional(),
  }).strict()).optional(),
  /** Batas anggaran untuk menandai kelebihan; tidak memengaruhi perhitungan. */
  budget_limit: z.number().positive().max(1e15).optional(),
  /** Terapkan PPN dari parameter sumber (bukan dikarang). */
  apply_tax: z.boolean().optional(),
  /** Override parameter; wajib eksplisit dan tetap dicatat. */
  overhead_rate: z.number().min(0).max(1).optional(),
  tax_rate: z.number().min(0).max(1).optional(),
  /** Pembulatan RAB dari parameter sumber atau eksplisit. */
  round_to: z.number().int().min(1).max(1e9).optional(),
}).strict();

/** Cocokkan item input ke baris katalog: WBS dulu, lalu kode AHSP, lalu nama. */
function matchCatalogItem(item, catalog) {
  if (item.wbs_code) {
    const exact = catalog.find((row) => row.wbs_code === item.wbs_code);
    if (exact) return { match: exact, how: 'wbs_code' };
  }
  if (item.work_code) {
    const byAhsp = catalog.filter((row) => row.ahsp_code === item.work_code);
    if (byAhsp.length === 1) return { match: byAhsp[0], how: 'ahsp_code' };
    if (byAhsp.length > 1) return { match: null, how: 'ahsp_code_ambiguous', candidates: byAhsp };
  }
  if (item.name) {
    const needle = item.name.toLowerCase();
    const byName = catalog.filter((row) => String(row.name || '').toLowerCase().includes(needle));
    if (byName.length === 1) return { match: byName[0], how: 'name' };
    if (byName.length > 1) return { match: null, how: 'name_ambiguous', candidates: byName };
  }
  return { match: null, how: 'not_found' };
}

export async function computeCostEstimation(input = {}, { db } = {}) {
  const assumptions = [];
  const missing = [];
  const warnings = [];
  const nextActions = [];
  const sources = [];
  const calculations = [];

  if (!db) {
    return createEnvelope({
      agent: 'cost_estimation',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Knowledge Engine belum tersedia sehingga RAB tidak dapat dihitung.',
      missingInformation: ['Indeks pengetahuan (`knowledge.db`) belum dibangun.'],
      nextActions: ['Bangun indeks: `npm run knowledge:build`.'],
    });
  }

  const catalog = listWorkCatalog(db);
  const params = resolveCostParameters(db);

  if (catalog.length === 0) {
    return createEnvelope({
      agent: 'cost_estimation',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Katalog pekerjaan kosong; tidak ada RAB yang bisa disusun.',
      missingInformation: ['Belum ada baris RAB pada `knowledge_items`.'],
      nextActions: ['Muat snapshot data proyek: `npm run knowledge:snapshot`.'],
    });
  }

  /* ------------------------- pilih pekerjaan ------------------------- */
  const unresolved = [];
  let planned;
  if (!input.items || input.items.length === 0) {
    planned = catalog.map((row) => ({ catalogRow: row, volume: row.volume, unit: row.unit, matched: 'catalog' }));
    assumptions.push(
      `Seluruh ${catalog.length} baris RAB proyek referensi dipakai dengan volume dari sumber. `
      + 'Ini RAB proyek referensi (gedung sekolah Bandar Lampung), bukan rumah pengguna.',
    );
  } else {
    planned = [];
    for (const item of input.items) {
      const matched = matchCatalogItem(item, catalog);
      if (!matched.match) {
        unresolved.push({
          input: item,
          reason: matched.how,
          candidates: (matched.candidates || []).map((row) => describeWork(row)),
        });
        continue;
      }
      planned.push({
        catalogRow: matched.match,
        volume: item.volume ?? matched.match.volume,
        unit: item.unit ?? matched.match.unit,
        matched: matched.how,
        volume_from_input: item.volume !== undefined,
      });
    }
  }

  /* --------------------------- jalankan RAB --------------------------- */
  const rabItems = planned.map((entry) => ({
    work_code: entry.catalogRow.ahsp_code,
    wbs_code: entry.catalogRow.wbs_code,
    name: entry.catalogRow.name,
    volume: entry.volume,
    unit: entry.unit,
  }));

  const roundTo = input.round_to ?? (params.rounding_step || null);
  const rab = calculateRab(db, {
    items: rabItems,
    rounding: roundTo ? { step: roundTo, mode: 'nearest' } : null,
  });

  // Sumber dari calculator berbentuk referensi AHSP mentah; bungkus ke
  // bentuk envelope (`kind`) supaya keterlacakan tetap seragam.
  for (const ref of rab.sources || []) {
    sources.push({
      kind: 'ahsp',
      id: ref.item_id || ref.work_code || null,
      label: ref.work_code ? `AHSP ${ref.work_code}` : (ref.section || 'AHSP'),
      detail: {
        work_code: ref.work_code ?? null,
        section: ref.section ?? null,
        sheet: ref.sheet ?? null,
        row: ref.row ?? null,
        variant: ref.variant ?? null,
      },
    });
  }

  calculations.push({
    step: 'rab.total',
    kind: rab.kind,
    inputs: { items: rabItems.length, rounding: roundTo },
    value: rab.value,
    unit: 'Rp',
    status: rab.status,
    formula: rab.formula,
  });
  /* ------------------------ parameter pajak -------------------------- */
  const overheadRate = input.overhead_rate ?? params.overhead_rate;
  const taxRate = input.tax_rate ?? (input.apply_tax ? params.tax_rate : null);

  if (overheadRate === null) {
    warnings.push('Overhead & Profit tidak tersedia di parameter sumber; tidak diterapkan.');
  }
  if (taxRate === null && input.apply_tax) {
    warnings.push('PPN tidak tersedia di parameter sumber; pajak tidak diterapkan.');
  }

  let grandTotal = null;
  let costResult = null;
  if (rab.status !== SPECIALIST_STATUS.UNAVAILABLE && rab.value !== null) {
    // PPN dihitung dari total RAB, mengikuti struktur sumber
    // (Jumlah → Jumlah Total → PPN 11% → Jumlah Total + PPN).
    //
    // RAB diteruskan sebagai `otherCost` berlabel: `rab.js` tidak memecah
    // total per grup biaya di level agregat, dan memecahnya di sini berarti
    // membuat perhitungan kedua. Overhead tidak ditambahkan lagi karena
    // Overhead & Profit sudah ada di dalam harga satuan AHSP.
    costResult = calculateCost({
      otherCost: rab.value,
      additionalCosts: [],
      overheadRate: null,
      taxRate,
      taxBase: 'after_overhead',
      priceMetadata: { price_status: 'unknown', price_year: null, location: 'Kota Bandar Lampung' },
    });
    grandTotal = costResult.value;
    calculations.push({
      step: 'cost.total',
      kind: costResult.kind,
      inputs: { rab_total: rab.value, tax_rate: taxRate },
      value: grandTotal,
      unit: 'Rp',
      status: costResult.status,
    });
    sources.push({ kind: 'parameter', id: 'Overhead & Profit', label: 'Overhead & Profit', detail: { value: params.overhead_rate } });
    if (taxRate !== null) {
      sources.push({ kind: 'parameter', id: 'PPN', label: 'PPN', detail: { value: taxRate } });
    }
    if (roundTo) {
      sources.push({ kind: 'parameter', id: 'Pembulatan RAB', label: 'Pembulatan RAB', detail: { value: roundTo } });
    }
  }

  /* ------------------------ ringkasan pekerjaan ---------------------- */
  const lines = (rab.components || []).map((line) => ({
    wbs_code: line.wbs_code || null,
    name: line.name || null,
    volume: line.volume,
    unit: line.unit,
    unit_price: line.unit_price,
    total: line.total,
    status: line.status,
    issues: line.issues || [],
    price_status: line.trace?.price_status ?? 'unknown',
    price_year: line.trace?.price_year ?? null,
    source_variance: line.source_variance || null,
    trace: line.trace || null,
  }));

  // Kelompokkan per bagian pekerjaan memakai katalog (sumber punya
  // `section`), bukan `counts.by_section` milik calculator yang bergantung pada
  // atribut trace AHSP — dataset proyek ini tidak mengisinya.
  const sectionMap = new Map();
  for (const line of lines) {
    const catalogRow = catalog.find((row) => row.wbs_code === line.wbs_code);
    const section = catalogRow?.section;
    const label = section?.name || section?.code || 'Tanpa bagian';
    const entry = sectionMap.get(label) || { section: label, count: 0, subtotal: 0, unavailable: 0 };
    entry.count += 1;
    if (typeof line.total === 'number') entry.subtotal += line.total;
    else entry.unavailable += 1;
    sectionMap.set(label, entry);
  }
  const sections = [...sectionMap.values()]
    .map((entry) => ({ ...entry, subtotal: Number(entry.subtotal.toFixed(2)) }))
    .sort((a, b) => b.subtotal - a.subtotal);

  const unavailableLines = lines.filter((line) => line.status === SPECIALIST_STATUS.UNAVAILABLE);
  const partialLines = lines.filter((line) => line.status === SPECIALIST_STATUS.PARTIAL);

  for (const line of unavailableLines) {
    missing.push(
      `${line.wbs_code || line.name || 'pekerjaan'}: belum dapat dihitung `
      + `(${line.issues.join(', ') || 'data tidak lengkap'}).`,
    );
  }
  for (const line of partialLines) {
    warnings.push(
      `${line.wbs_code || line.name || 'pekerjaan'}: hasil parsial karena ${line.issues.join(', ')}.`,
    );
  }
  const inconsistent = lines.filter((line) => line.issues.includes(RAB_ISSUES.SOURCE_PRICE_INCONSISTENT));
  if (inconsistent.length > 0) {
    warnings.push(
      `${inconsistent.length} baris memakai harga satuan hasil hitung ulang yang berbeda dari sel RAB sumber `
      + '(sel sumber tidak konsisten dengan koefisien x harga). Selisih per baris ada di `result.lines`.',
    );
  }

  if (unresolved.length > 0) {
    for (const item of unresolved) {
      const label = item.input.wbs_code || item.input.work_code || item.input.name || 'tanpa identitas';
      const reasonText = {
        not_found: 'tidak ada di katalog pekerjaan',
        ahsp_code_ambiguous: 'kode AHSP cocok dengan lebih dari satu baris',
        name_ambiguous: 'nama cocok dengan lebih dari satu baris',
      }[item.reason] || item.reason;
      missing.push(`${label}: ${reasonText}.`);
    }
    nextActions.push('Gunakan `wbs_code` dari katalog agar pekerjaan dapat dipetakan tanpa ambiguitas.');
  }

  /* ----------------------- anggaran & harga -------------------------- */
  let budget = null;
  if (input.budget_limit && grandTotal !== null) {
    budget = {
      limit: input.budget_limit,
      estimate: grandTotal,
      remaining: Number((input.budget_limit - grandTotal).toFixed(2)),
      utilization_pct: Number(((grandTotal / input.budget_limit) * 100).toFixed(2)),
      over_budget: grandTotal > input.budget_limit,
    };
    if (budget.over_budget) {
      warnings.push(
        `Estimasi ${grandTotal} melebihi batas anggaran ${input.budget_limit} `
        + `(${budget.utilization_pct}%).`,
      );
      nextActions.push('Pertimbangkan skenario alternatif lewat Budget Optimization Agent.');
    }
  }

  assumptions.push(
    'Harga memakai harga dasar proyek referensi; tahun berlaku TIDAK tercatat sehingga bukan harga pasar terkini.',
  );
  sources.push({
    kind: 'knowledge_document',
    id: 'proyek_sekolah_bandar_lampung',
    label: 'RAB Gedung Sekolah — Kota Bandar Lampung',
    detail: { price_status: 'unknown', price_year: null, scope: 'harga proyek referensi' },
  });

  const status = combineSpecialistStatus([rab.status]);
  const summaryParts = [
    `RAB disusun dari ${lines.length} baris pekerjaan dengan harga satuan AHSP.`,
    grandTotal !== null
      ? `Total ${taxRate !== null && taxRate !== undefined ? 'termasuk PPN ' + (taxRate * 100).toFixed(0) + '%' : 'tanpa PPN'} Rp${grandTotal}.`
      : 'Total belum dapat dihitung karena data belum lengkap.',
  ];
  if (unavailableLines.length > 0) summaryParts.push(`${unavailableLines.length} baris belum dapat dihitung.`);
  if (budget) summaryParts.push(`Setara ${budget.utilization_pct}% dari batas anggaran.`);

  const result = {
    lines,
    total: rab.value,
    subtotal_calculated: rab.extra?.subtotal_calculated ?? null,
    rounding: rab.extra?.rounding ?? null,
    counts: rab.extra?.counts ?? null,
    by_section: sections,
    source_inconsistent: rab.extra?.source_inconsistent ?? 0,
    grand_total: grandTotal,
    tax_rate: taxRate ?? null,
    // Status harga di level hasil: tahun berlaku tidak tercatat, jadi harga
    // proyek referensi ini bukan harga pasar terkini.
    price_status: 'unknown',
    price_year: null,
    overhead_rate_in_unit_price: params.overhead_rate,
    budget,
    unresolved,
    catalog_size: catalog.length,
  };

  return createEnvelope({
    agent: 'cost_estimation',
    status,
    summary: summaryParts.join(' '),
    result,
    assumptions,
    missingInformation: missing,
    warnings: [...warnings, ...(rab.warnings || [])],
    sources,
    nextActions,
    calculations,
  });
}

export async function runCostEstimation({ input = {}, llm, narrate, db } = {}) {
  const parsed = costEstimationInputSchema.parse(input);
  return runSpecialist({
    agent: 'cost_estimation',
    compute: (valid) => computeCostEstimation(valid, { db }),
    inputs: parsed,
    llm,
    narrate,
  });
}

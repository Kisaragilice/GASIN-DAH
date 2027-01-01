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
import { describeIssue } from '../../construction/issue-guide.js';
import { calculateCost } from '../../construction/cost.js';
import { deriveTakeoff } from '../../construction/takeoff.js';
import {
  combineSpecialistStatus, createEnvelope, runSpecialist, SPECIALIST_STATUS,
} from './runtime.js';
import {
  listWorkCatalog, resolveCostParameters, describeWork,
} from './knowledge.js';
import { documentSources, documentContextStats } from '../documents.js';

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
  /**
   * Data proyek pengguna untuk menurunkan volume pekerjaan. Tanpa ini RAB
   * HANYA bisa disusun dari proyek referensi, dan itu dinyatakan terbuka.
   */
  project: z.object({
    building_area: z.number().positive().max(100000).optional(),
    floors: z.number().int().min(1).max(8).optional(),
    land_area: z.number().positive().max(100000).optional(),
    length: z.number().positive().max(500).optional(),
    width: z.number().positive().max(500).optional(),
    bathrooms: z.number().int().min(0).max(50).optional(),
    rooms: z.array(z.object({
      type: z.string().max(40).optional(),
      count: z.number().int().min(1).max(50).optional(),
      area: z.number().positive().max(500).optional(),
    }).passthrough()).max(30).optional(),
    ceiling_height: z.number().positive().max(10).optional(),
    doors: z.number().int().min(0).max(100).optional(),
    windows: z.number().int().min(0).max(200).optional(),
    /**
     * Kualitas material per kelompok pekerjaan (hemat/standar/premium).
     *
     * Diterima dan dilaporkan, tetapi BELUM mengubah harga: sumber hanya
     * punya satu harga dasar per AHSP, tanpa katalog harga per spesifikasi.
     * Faktor pengali (mis. 0,88/1,25) tidak dipakai karena tidak ada sumbernya.
     */
    quality_mix: z.record(
      z.string().max(40),
      z.enum(['hemat', 'standar', 'premium']),
    ).optional(),
  }).strict().optional(),
  /**
   * Ringkasan dokumen unggahan proyek (Tahap 2). Dipakai sebagai konteks dan
   * sumber, BUKAN sumber angka: isi dokumen tidak mengubah perhitungan RAB.
   */
  documents: z.array(z.object({
    file_id: z.number().int().positive().optional(),
    file_name: z.string().min(1).max(255),
    file_type: z.string().max(120).nullable().optional(),
    extraction_status: z.string().max(32).optional(),
    extracted_chars: z.number().int().min(0).optional(),
    excerpt: z.string().max(4000).nullable().optional(),
  }).passthrough()).max(20).optional(),
}).strict();

/** Kolom katalog yang dipakai take-off: kode WBS -> volume & satuan sumber. */
function catalogVolumeMap(catalog) {
  const map = new Map();
  for (const row of catalog) {
    if (!row.wbs_code) continue;
    map.set(row.wbs_code, { volume: row.volume, unit: row.unit, name: row.name });
  }
  return map;
}

/**
 * Susun item RAB dari data proyek pengguna.
 *
 * Volume berasal dari `deriveTakeoff()`; harga tetap dari AHSP lewat
 * `calculateRab()`. Baris yang volumenya tidak dapat diturunkan dilewati dan
 * dilaporkan, bukan diberi angka.
 */
function buildProjectItems(project, catalog) {
  const takeoff = deriveTakeoff({
    catalog: catalogVolumeMap(catalog),
    building_area: project.building_area,
    floors: project.floors ?? 1,
    land_area: project.land_area ?? null,
    length: project.length ?? null,
    width: project.width ?? null,
    bathrooms: project.bathrooms ?? null,
    rooms: project.rooms ?? null,
    ceiling_height: project.ceiling_height ?? null,
    doors: project.doors ?? null,
    windows: project.windows ?? null,
    quality_mix: project.quality_mix ?? null,
  });

  const byWbs = new Map(catalog.map((row) => [row.wbs_code, row]));
  const items = [];
  const unmatched = [];
  for (const entry of takeoff.items) {
    const row = byWbs.get(entry.wbs_code);
    if (!row) {
      unmatched.push({ wbs_code: entry.wbs_code, reason: 'tidak ada di katalog RAB referensi' });
      continue;
    }
    items.push({
      work_code: row.ahsp_code,
      wbs_code: row.wbs_code,
      name: row.name,
      volume: entry.volume,
      unit: row.unit,
      note: `${entry.basis}${entry.formula ? ` (${entry.formula})` : ''}`,
      basis: entry.basis,
      formula: entry.formula,
    });
  }
  return { takeoff, items, unmatched };
}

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
  const documents = Array.isArray(input.documents) ? input.documents : [];
  const docStats = documentContextStats(documents);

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
  let projectTakeoff = null;

  if (!input.items || input.items.length === 0) {
    if (!input.project?.building_area) {
      // Tanpa luas bangunan tidak ada cara menurunkan volume apartemen
      // dari data proyek. Perilaku lama (memakai volume RAB referensi)
      // dipertahankan agar kompatibel, tetapi dinyatakan TERBUKA bahwa
      // angka itu bukan milik proyek pengguna — ini penyebab total yang
      // selalu sama untuk proyek berbeda.
      planned = catalog.map((row) => ({ catalogRow: row, volume: row.volume, unit: row.unit, matched: 'catalog' }));
      assumptions.push(
        `Seluruh ${catalog.length} baris RAB proyek referensi dipakai dengan volume dari sumber. `
        + 'Ini RAB proyek referensi (gedung sekolah Bandar Lampung), bukan rumah pengguna.',
      );
      warnings.push(
        'Luas bangunan proyek belum tersedia, sehingga volume pekerjaan TIDAK dapat '
        + 'disesuaikan dengan proyek ini; RAB yang tampil adalah RAB proyek referensi. '
        + 'Isi luas bangunan (atau jalankan House Planning lebih dulu) untuk RAB proyek.',
      );
    } else {
      const built = buildProjectItems(input.project, catalog);
      projectTakeoff = built.takeoff;
      planned = built.items.map((item) => ({
        catalogRow: catalog.find((row) => row.wbs_code === item.wbs_code),
        volume: item.volume,
        unit: item.unit,
        basis: item.basis,
        formula: item.formula,
        matched: 'project_takeoff',
      }));
      assumptions.push(...built.takeoff.assumptions);
      for (const entry of built.takeoff.skipped) {
        missing.push(
          `${entry.wbs_code}: baris tidak dihitung karena ${entry.reason}.`,
        );
      }
      if (built.unmatched.length > 0) {
        warnings.push(
          `${built.unmatched.length} baris hasil perhitungan volume tidak ada di katalog referensi: `
          + `${built.unmatched.slice(0, 5).map((entry) => entry.wbs_code).join(', ')}.`,
        );
      }
    }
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
    // Basis volume take-off ikut dibawa agar hasil RAB menyebut asal angka.
    ...(entry.basis ? { basis: entry.basis, formula: entry.formula ?? null } : {}),
  }));

  const roundTo = input.round_to ?? (params.rounding_step || null);
  const rab = calculateRab(db, {
    items: rabItems,
    rounding: roundTo ? { step: roundTo, mode: 'nearest' } : null,
    tolerateUnitMismatch: true,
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
  // Basis volume per baris: diambil dari input RAB bila take-off proyek
  // dipakai, sehingga pengguna bisa memeriksa asal setiap volume.
  const basisByWbs = new Map(
    (rabItems || []).filter((item) => item.wbs_code && item.basis)
      .map((item) => [item.wbs_code, { basis: item.basis, formula: item.formula ?? null }]),
  );

  const lines = (rab.components || []).map((line) => ({
    wbs_code: line.wbs_code || null,
    // Kode AHSP ikut dibawa: dipakai tahap optimasi & QA untuk menghitung
    // ulang baris yang sama, bukan mencari ulang di katalog.
    work_code: line.work_code || null,
    name: line.name || null,
    volume: line.volume,
    unit: line.unit,
    volume_basis: basisByWbs.get(line.wbs_code)?.basis ?? null,
    volume_formula: basisByWbs.get(line.wbs_code)?.formula ?? null,
    unit_price: line.unit_price,
    total: line.total,
    status: line.status,
    issues: line.issues || [],
    partial_reason: line.partial_reason || null,
    missing_price_count: line.missing_price_count || 0,
    missing_components: line.missing_components || [],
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
      + `(${line.issues.map((code) => describeIssue(code).label).join('; ') || 'data tidak lengkap'}).`,
    );
  }
  for (const line of partialLines) {
    const missingNames = (line.missing_components || []).map((c) => c.uraian).filter(Boolean);
    warnings.push(
      `${line.wbs_code || line.name || 'pekerjaan'}: dihitung sebagian `
      + `(${line.issues.map((code) => describeIssue(code).label).join('; ')}).`
      + `${missingNames.length ? ` ${missingNames.length} komponen belum berharga: ${missingNames.slice(0, 5).join(', ')}.` : ''}`,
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
  if (documents.length > 0) {
    assumptions.push(
      `${docStats.extracted} dari ${docStats.total} dokumen proyek memiliki teks yang dapat dibaca; `
      + 'dokumen dipakai sebagai konteks/sumber pendukung, bukan dasar angka RAB.',
    );
    for (const source of documentSources(documents)) sources.push(source);
  }
  assumptions.push(
    'AHSP menentukan koefisien dan harga satuan, bukan volume. Volume pekerjaan berasal dari data proyek '
    + '(luas bangunan, lantai, lahan) sehingga proyek dengan luas/lantai berbeda menghasilkan RAB berbeda.',
  );
  sources.push({
    kind: 'knowledge_document',
    id: 'proyek_sekolah_bandar_lampung',
    label: projectTakeoff
      ? 'AHSP & harga satuan proyek Bandar Lampung (acuan harga, bukan acuan volume)'
      : 'RAB Gedung Sekolah — Kota Bandar Lampung',
    detail: {
      price_status: 'unknown',
      price_year: null,
      scope: projectTakeoff ? 'harga satuan AHSP' : 'harga proyek referensi',
    },
  });

  const status = combineSpecialistStatus([rab.status]);
  const summaryParts = [
    projectTakeoff
      ? `RAB disusun dari ${lines.length} baris pekerjaan dengan harga satuan AHSP dan volume dari data `
        + `proyek (${input.project.building_area} m2, ${input.project.floors ?? 1} lantai).`
      : `RAB disusun dari ${lines.length} baris pekerjaan dengan harga satuan AHSP.`,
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
    // Rekap harga dasar (bahan/upah/alat) dari komponen AHSP baris RAB.
    basic_prices: rab.extra?.basic_prices ?? null,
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
    // Cara volume ditentukan. `project_takeoff` berarti RAB milik proyek ini;
    // `reference_catalog` berarti RAB proyek referensi (jangan disamakan
    // dengan proyek pengguna).
    volume_source: projectTakeoff ? 'project_takeoff' : 'reference_catalog',
    // Dokumen unggahan yang menjadi konteks analisis (Tahap 2).
    documents: documents.map((doc) => ({
      file_id: doc.file_id ?? null,
      file_name: doc.file_name,
      file_type: doc.file_type ?? null,
      extraction_status: doc.extraction_status || 'pending',
      extracted_chars: doc.extracted_chars ?? 0,
      excerpt: doc.excerpt ? String(doc.excerpt).slice(0, 300) : null,
    })),
    documents_summary: docStats,
    // Kualitas diminta tetapi belum mengubah harga (lihat asumsi).
    quality_mix: projectTakeoff?.quality_mix ?? null,
    quality_pricing: projectTakeoff?.quality_mix ? 'not_applied' : null,
    takeoff: projectTakeoff
      ? {
        building_area: input.project.building_area,
        floors: input.project.floors ?? 1,
        scale_vs_reference: projectTakeoff.scale,
        lines_derived: projectTakeoff.items.length,
        lines_skipped: projectTakeoff.skipped.length,
        skipped: projectTakeoff.skipped,
      }
      : null,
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

/**
 * Tahap F — RAB Calculator.
 *
 * total_pekerjaan = volume × harga_satuan; total_rab = Σ total_pekerjaan.
 *
 * Setiap baris RAB bisa ditelusuri: RAB → pekerjaan → AHSP → komponen →
 * koefisien → harga → sumber. Baris yang datanya kurang TIDAK dibuang dan
 * TIDAK diberi angka palsu: statusnya `partial` atau `unavailable` dengan
 * total `null`.
 */
import {
  STATUS, combineStatus, makeResult, round, requireNumber,
} from './result.js';
import { normalizeUnit, unitsCompatible } from './units.js';
import { loadAhsp } from './ahsp-source.js';
import { searchItems } from '../knowledge/store.js';
import { calculateRequirements } from './requirements.js';
import { calculateUnitPrice, compareWithSource } from './cost.js';

/** Kode masalah yang dilaporkan per baris RAB. */
export const RAB_ISSUES = {
  VOLUME_INVALID: 'VOLUME_INVALID',
  UNIT_MISMATCH: 'UNIT_MISMATCH',
  WORK_CODE_NOT_FOUND: 'WORK_CODE_NOT_FOUND',
  COEFFICIENT_UNAVAILABLE: 'COEFFICIENT_UNAVAILABLE',
  PRICE_UNAVAILABLE: 'PRICE_UNAVAILABLE',
  DUPLICATE_WORK_CODE: 'DUPLICATE_WORK_CODE',
  INCOMPLETE_ANALYSIS: 'INCOMPLETE_ANALYSIS',
  UNIT_PRICE_MISSING: 'UNIT_PRICE_MISSING',
  // Harga satuan hasil hitung berbeda dari harga satuan tertulis di sumber
  // karena sel sumber tidak konsisten (31,8% baris AHSP proyek).
  SOURCE_PRICE_INCONSISTENT: 'SOURCE_PRICE_INCONSISTENT',
};

/**
 * Susun RAB dari daftar pekerjaan.
 *
 * @param {object} db database Knowledge Engine (knowledge_items)
 * @param {object} options
 *   - items: [{ work_code, name?, volume, unit, note? }]
 *   - variant: 'base' | 'increase'
 *   - useSourceOverhead: boolean (default true — overhead proyek adalah data
 *     sumber, bukan asumsi sistem; tetap eksplisit lewat parameter)
 *   - pricing: { mode: 'ahsp' | 'explicit', unitPrices?: {code: number} }
 *   - rounding: {step, mode} | null — hanya diterapkan pada total akhir
 */
export function calculateRab(db, {
  items = [],
  variant = 'base',
  useSourceOverhead = true,
  pricing = { mode: 'ahsp' },
  rounding = null,
  overheadRate = null,
  reconcile = false,
  // Jalur analisis proyek: satuan baris yang tidak cocok dengan AHSP dicatat
  // sebagai temuan baris (UNIT_MISMATCH, unavailable) agar satu baris tidak
  // menggagalkan seluruh RAB. API kalkulator tetap melempar error.
  tolerateUnitMismatch = false,
} = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return makeResult({
      kind: 'rab.total',
      inputs: { items: [], variant, pricing, rounding },
      method: 'rab',
      formula: 'total = sum(volume * unit_price)',
      value: null,
      unit: 'Rp',
      components: [],
      sources: [],
      status: STATUS.UNAVAILABLE,
      warnings: ['Daftar pekerjaan kosong; tidak ada RAB yang bisa disusun'],
    });
  }

  const warnings = [];
  const assumptions = [];
  if (pricing.mode !== 'ahsp' && pricing.mode !== 'explicit') {
    throw new Error(`pricing.mode tidak dikenal: ${pricing.mode}`);
  }
  if (pricing.mode === 'explicit') {
    assumptions.push('Harga satuan diberikan pemanggil (pricing.mode=explicit); koefisien AHSP tidak dipakai untuk harga');
  }
  if (!useSourceOverhead && pricing.mode === 'ahsp') {
    assumptions.push('Overhead sumber tidak diterapkan (useSourceOverhead=false)');
  }

  // Identitas baris = kode WBS bila ada, selain itu kode AHSP. Dua baris RAB
  // proyek yang berbeda sah memakai satu AHSP acuan yang sama (mis. pondasi
  // batu gunung dan sloof), jadi kode AHSP saja bukan penanda duplikat.
  const lineIdentity = (line) => line.wbs_code || line.work_code || null;

  const seenCodes = new Map();
  const lines = items.map((item, index) => {
    const line = buildLine(db, item, index, {
      variant, useSourceOverhead, pricing, overheadRate, tolerateUnitMismatch,
    });
    const identity = lineIdentity(line);
    if (identity) seenCodes.set(identity, (seenCodes.get(identity) || 0) + 1);
    return line;
  });

  // Duplikat identitas pekerjaan: dilaporkan, tidak digabung diam-diam.
  for (const [identity, count] of seenCodes) {
    if (count > 1) {
      warnings.push(`Pekerjaan ${identity} muncul ${count} kali; setiap baris tetap dihitung terpisah`);
      for (const line of lines) {
        if (lineIdentity(line) === identity) line.issues.push(RAB_ISSUES.DUPLICATE_WORK_CODE);
      }
    }
  }

  const complete = lines.filter((l) => l.status === STATUS.COMPLETE);
  const partial = lines.filter((l) => l.status === STATUS.PARTIAL);
  const unavailable = lines.filter((l) => l.status === STATUS.UNAVAILABLE);

  const summable = lines.filter((l) => l.total !== null);
  const rawTotal = summable.reduce((a, l) => a + l.total, 0);
  // Total hanya lengkap bila SEMUA baris punya total. Bila ada yang partial,
  // total yang dilaporkan adalah subtotal baris-lengkap dan diberi status partial.
  const status = combineStatus(lines.map((l) => ({ status: l.status })));

  let total = summable.length ? round(rawTotal, 2) : null;
  let roundingApplied = null;
  if (rounding && total !== null) {
    total = applyRounding(rawTotal, rounding);
    roundingApplied = { step: Number(rounding.step), mode: rounding.mode || 'nearest' };
  }

  if (unavailable.length) warnings.push(`${unavailable.length} pekerjaan tidak dapat dihitung dan tidak masuk total`);
  if (partial.length) warnings.push(`${partial.length} pekerjaan berstatus partial; total RAB belum lengkap`);

  const breakdown = {
    by_status: {
      complete: complete.length,
      partial: partial.length,
      unavailable: unavailable.length,
    },
    by_section: groupBySection(lines),
  };

  // Rekonsiliasi opsional terhadap RAB sumber (kategori `rab`). Perbedaan
  // dilaporkan; RAB hasil hitung tidak diubah agar cocok dengan sumber.
  const reconciliation = reconcile
    ? reconcileWithSource(db, { components: lines }, { variant })
    : null;

  return makeResult({
    kind: 'rab.total',
    inputs: { items, variant, useSourceOverhead, pricing, rounding, reconcile },
    method: 'rab',
    formula: 'line_total = volume * unit_price; total = sum(line_total)',
    value: total,
    unit: 'Rp',
    components: lines,
    sources: collectSources(lines),
    status,
    warnings,
    assumptions,
    extra: {
      reconciliation,
      // Subtotal baris yang benar-benar terhitung — dipisah agar pembaca tahu
      // total yang ada bukan total sempurna.
      subtotal_calculated: total === null ? null : round(rawTotal, 2),
      rounding: roundingApplied,
      counts: breakdown.by_status,
      // Jumlah baris yang harganya tidak bisa dipadankan dengan sumber karena
      // data sumber tidak konsisten. Bukan kesalahan calculator.
      source_inconsistent: lines.filter((l) => l.source_variance && !l.source_variance.consistent).length,
      by_section: breakdown.by_section,
      // Rekap harga satuan dasar (bahan/upah/alat) untuk sheet export dan UI.
      basic_prices: summarizeBasicPrices(lines),
      item_count: lines.length,
    },
  });
}

function applyRounding(value, rounding) {
  if (!rounding.step) throw new Error('rounding.step wajib diisi');
  const mode = rounding.mode || 'nearest';
  const q = value / rounding.step;
  const n = mode === 'up' ? Math.ceil(q) : mode === 'down' ? Math.floor(q) : Math.round(q);
  return round(n * rounding.step, 6);
}

/** Satu baris RAB dengan seluruh jejak sumber. */
function buildLine(db, item, index, {
  variant, useSourceOverhead, pricing, overheadRate, tolerateUnitMismatch = false,
}) {
  const issues = [];
  const warnings = [];
  const workCode = item.work_code || item.code || null;
  const unit = normalizeUnit(item.unit) || null;

  const line = {
    index,
    work_code: workCode,
    // Kode WBS proyek (mis. "1.1.1") berbeda namespace dari kode AHSP
    // (mis. "A.2.2.1.9"). Disimpan eksplisit agar rekonsiliasi dengan RAB
    // sumber tidak menebak pasangan kode.
    wbs_code: item.wbs_code || item.wbs || null,
    name: item.name || null,
    volume: null,
    unit,
    unit_price: null,
    unit_price_source: null,
    total: null,
    status: STATUS.UNAVAILABLE,
    issues,
    warnings,
    note: item.note || null,
    // Daftar komponen AHSP yang belum punya harga (bukan dikarang). Kosong
    // bila semua komponen yang dibutuhkan sudah berharga.
    missing_components: [],
    missing_price_count: 0,
    partial_reason: null,
    trace: null,
  };

  // --- volume ---
  try {
    line.volume = requireNumber(item.volume, `items[${index}].volume`, { allowZero: false });
  } catch (error) {
    issues.push(RAB_ISSUES.VOLUME_INVALID);
    warnings.push(error.message);
    return line;
  }

  // --- harga satuan eksplisit ---
  if (pricing.mode === 'explicit') {
    const explicit = pricing.unitPrices?.[workCode];
    if (!Number.isFinite(Number(explicit))) {
      issues.push(RAB_ISSUES.UNIT_PRICE_MISSING);
      warnings.push(`Harga satuan eksplisit untuk ${workCode || `baris ${index + 1}`} tidak diberikan`);
      return line;
    }
    line.unit_price = round(Number(explicit), 2);
    line.unit_price_source = 'caller';
    line.total = round(line.unit_price * line.volume, 2);
    line.status = line.unit_price > 0 ? STATUS.COMPLETE : STATUS.PARTIAL;
    if (line.unit_price <= 0) warnings.push('Harga satuan eksplisit nol; baris dianggap partial');
    return line;
  }

  // --- harga satuan dari AHSP ---
  if (!workCode) {
    issues.push(RAB_ISSUES.WORK_CODE_NOT_FOUND);
    warnings.push('work_code tidak diberikan');
    return line;
  }

  const ahsp = loadAhsp(db, workCode, { variant });
  if (!ahsp.found) {
    issues.push(RAB_ISSUES.WORK_CODE_NOT_FOUND);
    warnings.push(...ahsp.warnings);
    // AHSP tidak ditemukan tapi harga eksplisit tidak diminta → tetap unavailable.
    return line;
  }
  line.name = line.name || ahsp.work_title;

  let requirements;
  try {
    requirements = calculateRequirements(ahsp, { workVolume: line.volume, volumeUnit: unit });
  } catch (error) {
    // Satuan volume baris (mis. "buah") bisa tidak cocok dengan satuan AHSP
    // ("unit"). Laporkan sebagai temuan baris, jangan gagalkan seluruh RAB.
    if (error?.code === 'INCOMPATIBLE_UNIT') {
      if (!tolerateUnitMismatch) throw error;
      issues.push(RAB_ISSUES.UNIT_MISMATCH);
      warnings.push(error.message);
      line.status = 'unavailable';
      line.total = null;
      line.unit_price = line.unit_price ?? null;
      line.partial_reason = 'unit_mismatch';
      line.issues = issues;
      return line;
    }
    throw error;
  }
  const totalComponents = countComponents(requirements.components);
  const missingComponents = listMissingComponents(requirements.components);
  const missingPrices = missingComponents.length;
  // INCOMPLETE_ANALYSIS hanya untuk analisis yang strukturnya memang tidak
  // lengkap (koefisien/komponen tidak tersedia). Harga komponen yang belum
  // tersedia dilaporkan terpisah sebagai PRICE_UNAVAILABLE agar tidak terjadi
  // pelabelan ganda pada baris parsial yang masih bisa dihitung sebagian.
  const incompleteAnalysis = requirements.status === STATUS.UNAVAILABLE || totalComponents === 0;
  if (requirements.status === STATUS.UNAVAILABLE) issues.push(RAB_ISSUES.COEFFICIENT_UNAVAILABLE);
  if (incompleteAnalysis) issues.push(RAB_ISSUES.INCOMPLETE_ANALYSIS);
  if (missingPrices > 0) issues.push(RAB_ISSUES.PRICE_UNAVAILABLE);

  line.missing_price_count = missingPrices;
  line.missing_components = missingComponents;
  if (missingComponents.length > 0) {
    warnings.push(
      `${missingComponents.length} dari ${totalComponents} komponen belum memiliki harga: `
      + `${missingComponents.slice(0, 6).map((c) => c.uraian).join(', ')}`
      + `${missingComponents.length > 6 ? ', ...' : ''}`,
    );
  }

  const unitPrice = calculateUnitPrice(ahsp, {
    useSourceOverhead,
    overheadRate: overheadRate ?? null,
  });
  if (unitPrice.value === null) {
    issues.push(RAB_ISSUES.UNIT_PRICE_MISSING);
    warnings.push(...unitPrice.warnings);
    line.partial_reason = missingPrices > 0
      ? 'component_prices_unavailable'
      : (incompleteAnalysis ? 'analysis_incomplete' : 'unit_price_unavailable');
    return line;
  }

  line.unit_price = unitPrice.value;
  line.unit_price_source = useSourceOverhead ? 'ahsp+source_overhead' : 'ahsp';
  line.total = round(line.unit_price * line.volume, 2);

  // Status baris ditentukan kelengkapan harga komponen, bukan keberhasilan aritmetika.
  if (unitPrice.status === STATUS.COMPLETE && requirements.status === STATUS.COMPLETE) {
    line.status = STATUS.COMPLETE;
  } else if (missingPrices > 0 && missingPrices === totalComponents) {
    // Tidak ada satu pun harga → tidak layak diberi total.
    line.status = STATUS.UNAVAILABLE;
    line.total = null;
    line.unit_price = null;
    line.partial_reason = 'component_prices_unavailable';
  } else {
    // Sebagian komponen berharga: harga satuan yang dihitung hanyalah
    // subtotal komponen yang tersedia. Statusnya partial, bukan complete,
    // dan totalnya tetap dilaporkan dengan peringatan yang jelas.
    line.status = STATUS.PARTIAL;
    line.partial_reason = missingPrices > 0
      ? 'missing_component_prices'
      : (incompleteAnalysis ? 'analysis_incomplete' : 'partial_requirements');
    if (missingPrices > 0) {
      warnings.push(
        `Harga satuan parsial dihitung dari komponen yang berharga saja; `
        + `total belum mencakup ${missingPrices} komponen tanpa harga`,
      );
    }
  }

  warnings.push(...unitPrice.warnings.filter((w) => !warnings.includes(w)));
  const sourceVariance = compareWithSource(line.unit_price, ahsp.source_unit_price);
  if (sourceVariance && !sourceVariance.consistent) {
    issues.push(RAB_ISSUES.SOURCE_PRICE_INCONSISTENT);
    warnings.push(
      `Harga satuan ${ahsp.work_code} hasil hitung ${sourceVariance.computed_value} `
      + `berbeda dari sumber ${sourceVariance.source_value} (selisih ${sourceVariance.difference})`,
    );
  }
  line.source_variance = sourceVariance;
  line.trace = {
    ahsp: {
      source: ahsp.sources?.[0] || null,
      variant: ahsp.variant,
      source_unit_price: ahsp.source_unit_price,
      overhead_rate: ahsp.overhead_rate,
      overhead_source: unitPrice.extra?.overhead_source || null,
      source_unit_price: ahsp.source_unit_price,
    },
    components: compactTrace(requirements.components),
    unit_price: {
      subtotal: unitPrice.extra?.subtotal ?? null,
      overhead: unitPrice.extra?.overhead ?? null,
      value: unitPrice.value,
      missing_price_components: unitPrice.extra?.missing_price_components ?? 0,
    },
    price_status: ahsp.price_status,
    price_year: ahsp.price_year,
  };
  return line;
}

function countComponents(groups) {
  return Object.values(groups || {}).reduce((a, list) => a + (list?.length || 0), 0);
}

function countMissingPrices(groups) {
  return listMissingComponents(groups).length;
}

function listMissingComponents(groups) {
  const out = [];
  for (const [group, list] of Object.entries(groups || {})) {
    for (const component of list || []) {
      if (component.harga_satuan === null) {
        out.push({
          group,
          identity: component.identity ?? null,
          uraian: component.uraian || component.identity || 'komponen tanpa nama',
          unit: component.unit || null,
          koefisien: component.koefisien ?? null,
          reason: 'HARGA_BELUM_TERSEDIA',
        });
      }
    }
  }
  return out;
}

/** Jejak ringkas komponen: cukup untuk audit, tidak membengkakkan respons. */
function compactTrace(groups) {
  const out = {};
  for (const [group, list] of Object.entries(groups || {})) {
    out[group] = (list || []).map((c) => ({
      identity: c.identity,
      uraian: c.uraian,
      unit: c.unit,
      koefisien: c.koefisien,
      quantity: c.quantity,
      harga_satuan: c.harga_satuan,
      cost: c.cost,
      price_code: c.kode_harga,
      price_status: c.price_status,
    }));
  }
  return out;
}

const MATERIAL_GROUPS = ['bahan', 'material'];
const LABOR_GROUPS = ['upah', 'pekerja', 'tenaga'];
const EQUIPMENT_GROUPS = ['alat', 'peralatan'];

/** Kelompokkan grup komponen AHSP ke jenis harga dasar (bahan/upah/alat). */
function priceKind(group) {
  const name = String(group || '').toLowerCase();
  if (MATERIAL_GROUPS.some((word) => name.includes(word))) return 'bahan';
  if (LABOR_GROUPS.some((word) => name.includes(word))) return 'upah';
  if (EQUIPMENT_GROUPS.some((word) => name.includes(word))) return 'alat';
  return 'lainnya';
}

/**
 * Rekap harga satuan dasar (basic price).
 *
 * Setiap komponen AHSP dari seluruh baris RAB diagregasi menjadi satu daftar
 * harga dasar: kode, uraian, satuan, harga satuan, total koefisien, total
 * kebutuhan, dan biaya. Ini sumber angka untuk sheet "Rekap Harga Dasar".
 *
 * Aturan yang disengaja:
 * - Harga satuan yang sama dipakai apa adanya; bila satu komponen muncul
 *   dengan lebih dari satu harga (mis. satuan/varian berbeda), harga terbesar
 *   dipakai sebagai acuan dan perbedaannya dilaporkan lewat `alternatives`.
 * - Komponen tanpa harga tetap didaftar dengan `harga_satuan: null` dan
 *   `biaya: null` — bukan 0 — agar lubang data terlihat.
 * - Semua angka dijumlah dari `trace.components`, bukan dari estimasi.
 */
export function summarizeBasicPrices(lines) {
  const byIdentity = new Map();
  let componentCount = 0;
  let missingPriceCount = 0;

  for (const line of lines || []) {
    const groups = line.trace?.components || {};
    for (const [group, list] of Object.entries(groups)) {
      for (const component of list || []) {
        componentCount += 1;
        const identity = component.identity || component.uraian || '(tanpa identitas)';
        const key = `${identity}|${component.unit || ''}|${component.price_code || ''}`;
        const entry = byIdentity.get(key) || {
          identity,
          uraian: component.uraian || identity,
          unit: component.unit || null,
          price_code: component.price_code || null,
          kind: priceKind(group),
          groups: new Set(),
          harga_satuan: component.harga_satuan ?? null,
          harga_satuan_alternatives: new Set(),
          total_koefisien: 0,
          total_quantity: 0,
          biaya: 0,
          missing_price: false,
          lines: 0,
        };
        entry.groups.add(group || 'lainnya');
        entry.lines += 1;
        if (component.harga_satuan === null || component.harga_satuan === undefined) {
          entry.missing_price = true;
          missingPriceCount += 1;
        } else {
          const price = Number(component.harga_satuan);
          if (entry.harga_satuan === null) entry.harga_satuan = price;
          else if (entry.harga_satuan !== price) entry.harga_satuan_alternatives.add(price);
        }
        entry.total_koefisien += Number(component.koefisien) || 0;
        entry.total_quantity += Number(component.quantity) || 0;
        entry.biaya += Number(component.cost) || 0;
        byIdentity.set(key, entry);
      }
    }
  }

  const items = [...byIdentity.values()].map((entry) => ({
    identity: entry.identity,
    uraian: entry.uraian,
    kind: entry.kind,
    kelompok_sumber: [...entry.groups].join(', '),
    unit: entry.unit,
    price_code: entry.price_code,
    harga_satuan: entry.harga_satuan,
    harga_satuan_alternatif: [...entry.harga_satuan_alternatives],
    total_koefisien: round(entry.total_koefisien, 4),
    total_quantity: round(entry.total_quantity, 4),
    biaya: entry.missing_price ? (entry.biaya > 0 ? round(entry.biaya, 2) : null) : round(entry.biaya, 2),
    price_available: !entry.missing_price,
    used_in_lines: entry.lines,
  })).sort((a, b) => {
    const costA = a.biaya ?? -1;
    const costB = b.biaya ?? -1;
    if (costB !== costA) return costB - costA;
    return String(a.uraian).localeCompare(String(b.uraian), 'id');
  });

  const byKind = {};
  for (const item of items) {
    const bucket = byKind[item.kind] || { count: 0, biaya: 0, tanpa_harga: 0 };
    bucket.count += 1;
    if (item.price_available) bucket.biaya = round(bucket.biaya + (item.biaya || 0), 2);
    else bucket.tanpa_harga += 1;
    byKind[item.kind] = bucket;
  }

  const totalBiaya = round(items.reduce((sum, item) => sum + (item.price_available ? (item.biaya || 0) : 0), 0), 2);
  const withAlternatives = items.filter((item) => item.harga_satuan_alternatif.length > 0);

  return {
    items,
    by_kind: byKind,
    total_biaya_komponen: totalBiaya,
    component_count: componentCount,
    unique_components: items.length,
    missing_price_count: missingPriceCount,
    components_with_multiple_prices: withAlternatives.length,
    price_status: 'unknown',
    price_year: null,
    note: 'Harga satuan dasar dibaca dari komponen AHSP data proyek. Tahun berlaku harga tidak tercatat, jadi ini bukan harga pasar terkini.',
  };
}

function collectSources(lines) {
  const sources = [];
  const seen = new Set();
  for (const line of lines) {
    const source = line.trace?.ahsp?.source;
    if (!source) continue;
    const key = source.item_id || JSON.stringify(source);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({ ...source, work_code: line.work_code });
  }
  return sources;
}

function groupBySection(lines) {
  const sections = new Map();
  for (const line of lines) {
    const section = line.trace?.ahsp?.source?.section || 'Tanpa bagian';
    const entry = sections.get(section) || { count: 0, subtotal: 0, unavailable: 0 };
    entry.count += 1;
    if (line.total !== null) entry.subtotal += line.total;
    else entry.unavailable += 1;
    sections.set(section, entry);
  }
  return [...sections.entries()].map(([section, data]) => ({
    section,
    count: data.count,
    subtotal: round(data.subtotal, 2),
    unavailable: data.unavailable,
  }));
}

/**
 * Rekonsiliasi RAB hasil hitung dengan RAB sumber (kategori `rab` di
 * knowledge_items). Perbedaan dilaporkan, tidak "diperbaiki" diam-diam.
 */
export function reconcileWithSource(db, calculated, { variant = 'base' } = {}) {
  const rows = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const page = searchItems(db, { category: 'rab', limit: pageSize, offset });
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  const sourceByCode = new Map();
  for (const row of rows) {
    if ((row.attributes?.variant || 'base') !== variant) continue;
    sourceByCode.set(row.work_code, row);
  }

  const comparisons = [];
  for (const line of calculated.components || []) {
    // Baris RAB sumber diidentifikasi kode WBS. `work_code` pada baris RAB
    // adalah kode AHSP acuan, jadi hanya dipakai sebagai fallback bila
    // pemanggil memang memakai kode WBS sebagai work_code.
    const source = (line.wbs_code && sourceByCode.get(line.wbs_code))
      || sourceByCode.get(line.work_code);
    if (!source) {
      comparisons.push({
        work_code: line.work_code,
        wbs_code: line.wbs_code || null,
        status: 'NO_SOURCE_ROW',
        calculated_total: line.total,
      });
      continue;
    }
    const diff = line.total === null ? null : line.total - source.value;
    comparisons.push({
      work_code: line.work_code,
      wbs_code: line.wbs_code || source.work_code,
      source_total: source.value,
      calculated_total: line.total,
      difference: diff === null ? null : round(diff, 2),
      difference_pct: diff === null || !source.value ? null : round((diff / source.value) * 100, 3),
      source: { sheet: source.sheet, sheet_row: source.sheet_row, item_id: source.id },
      status: line.status,
    });
  }
  return {
    variant,
    source_rows: sourceByCode.size,
    comparisons,
    matched: comparisons.filter((c) => c.difference !== null && Math.abs(c.difference) < 1).length,
    total_compared: comparisons.filter((c) => c.difference !== null).length,
  };
}

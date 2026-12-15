/**
 * Tahap D + E — AHSP Calculator dan Cost Calculator.
 *
 * AHSP: harga satuan pekerjaan = jumlah harga komponen (+ overhead hanya
 * bila parameternya diberikan EKSPLISIT oleh pemanggil).
 *
 * Cost: memisahkan harga dasar, material, upah, peralatan, biaya langsung,
 * overhead, pajak, biaya tambahan, dan total. Tidak ada persentase hardcoded.
 */
import {
  CalculationError, STATUS, combineStatus, makeResult, round, roundToStep,
  requireNumber, optionalNumber,
} from './result.js';
import { checkUnitCompatibility, resolveComponentPrice } from './ahsp-source.js';

/**
 * Hitung harga satuan pekerjaan dari komponen AHSP.
 *
 * @param {object} ahsp hasil loadAhsp()
 * @param {object} options
 *   - overheadRate: number | null. Bila null/undefined, TIDAK diterapkan
 *     (bukan default 0 yang berpura-pura dihitung). Bila `useSourceOverhead`
 *     true, dipakai `ahsp.overhead_rate` dari sumber dan dicatat sebagai
 *     sumber, bukan asumsi.
 *   - useSourceOverhead: boolean
 */
export function calculateUnitPrice(ahsp, {
  overheadRate = null, useSourceOverhead = false,
} = {}) {
  if (!ahsp?.found) {
    return makeResult({
      kind: 'ahsp.unit_price',
      inputs: { work_code: ahsp?.work_code ?? null },
      method: 'ahsp',
      formula: 'unit_price = sum(coefficient * unit_price) * (1 + overhead_rate)',
      value: null,
      unit: 'Rp',
      components: [],
      sources: ahsp?.sources || [],
      status: STATUS.UNAVAILABLE,
      warnings: ahsp?.warnings || ['AHSP tidak ditemukan'],
    });
  }

  const groups = { tenaga_kerja: [], bahan: [], peralatan: [] };
  const warnings = [...(ahsp.warnings || [])];
  let missingPrice = 0;

  for (const group of Object.keys(groups)) {
    for (const component of ahsp.groups[group] || []) {
      const price = resolveComponentPrice(component, ahsp.price_index);
      const unitCompat = checkUnitCompatibility(component, price.price);
      const amount = component.koefisien !== null && component.harga_satuan !== null
        ? component.koefisien * component.harga_satuan
        : null;
      if (amount === null) missingPrice += 1;

      const componentWarnings = [...component.warnings];
      if (!unitCompat.compatible) {
        componentWarnings.push(`Satuan tidak kompatibel: ${unitCompat.reason}`
          + (unitCompat.detail ? ` (${unitCompat.detail})` : ''));
      }
      if (!price.found) componentWarnings.push(`Harga tidak ditemukan: ${price.reason}`);

      groups[group].push({
        group,
        group_label: component.group_label,
        uraian: component.uraian,
        identity: component.identity,
        kode: component.kode,
        kode_harga: component.kode_harga,
        unit: component.unit_koefisien,
        price_unit: price.price?.unit || null,
        koefisien: component.koefisien,
        harga_satuan: component.harga_satuan,
        // null = belum tersedia (TIDAK dianggap nol).
        jumlah_harga: amount === null ? null : round(amount, 2),
        jumlah_harga_sumber: component.jumlah_harga_sumber,
        price_available: component.harga_satuan !== null,
        price_status: component.harga_satuan === null ? 'unavailable' : (price.price?.price_status || 'unknown'),
        price_year: price.price?.price_year ?? null,
        unit_compatible: unitCompat.compatible,
        source: {
          price_code: component.kode_harga,
          price_sheet: price.price?.sheet || null,
          price_row: price.price?.sheet_row || null,
          price_variant: price.price?.variant || null,
        },
        warnings: componentWarnings,
      });
    }
  }

  const subtotal = sumAvailable(groups);
  let overhead = null;
  let overheadSource = null;
  const assumptions = [];
  if (useSourceOverhead) {
    if (ahsp.overhead_rate === null) {
      warnings.push('Overhead dari sumber tidak tersedia; overhead tidak dihitung');
    } else {
      overhead = subtotal === null ? null : subtotal * ahsp.overhead_rate;
      overheadSource = { type: 'source', sheet: ahsp.sources?.[0]?.sheet || null, row: ahsp.sources?.[0]?.sheet_row || null, rate: ahsp.overhead_rate };
      assumptions.push(`Overhead ${ahsp.overhead_rate} dipakai dari parameter sumber (bukan asumsi sistem)`);
    }
  } else if (overheadRate !== null && overheadRate !== undefined) {
    const rate = requireNumber(overheadRate, 'overheadRate', { allowZero: true });
    overhead = subtotal === null ? null : subtotal * rate;
    overheadSource = { type: 'caller', rate };
    assumptions.push(`Overhead ${rate} diberikan pemanggil sebagai parameter eksplisit`);
  } else {
    warnings.push('Overhead tidak diterapkan: tidak ada parameter eksplisit dan useSourceOverhead=false');
  }

  if (missingPrice > 0) {
    warnings.push(`${missingPrice} komponen belum memiliki harga; harga satuan pekerjaan tidak lengkap`);
  }

  const total = subtotal === null ? null : subtotal + (overhead || 0);
  const status = missingPrice === 0 ? STATUS.COMPLETE : (subtotal === null ? STATUS.UNAVAILABLE : STATUS.PARTIAL);
  const breakdown = groupBreakdown(groups);

  // Konsistensi terhadap harga satuan yang tertulis di sumber. Audit menemukan
  // 54 dari 170 baris AHSP proyek (31,8%) tidak konsisten: sel `jumlah_harga`
  // atau harga satuannya tidak sama dengan koefisien x harga. RAB sumber
  // dibangun dari sel-sel itu, sehingga hasil hitung ulang BISA berbeda dari
  // RAB sumber secara sah. Perbedaan dilaporkan, tidak "diperbaiki".
  const sourceVariance = compareWithSource(total, ahsp.source_unit_price);
  if (sourceVariance && !sourceVariance.consistent) {
    warnings.push(
      `Harga satuan hasil hitung (${round(total, 2)}) berbeda dari sumber `
      + `(${ahsp.source_unit_price}); sel sumber tidak konsisten dengan koefisien x harga`,
    );
  }

  return makeResult({
    kind: 'ahsp.unit_price',
    inputs: { work_code: ahsp.work_code, work_title: ahsp.work_title, variant: ahsp.variant, overheadRate: overheadRate ?? null, useSourceOverhead },
    method: 'ahsp',
    formula: 'unit_price = sum(coefficient * unit_price) * (1 + overhead_rate)',
    value: total === null ? null : round(total, 2),
    unit: 'Rp',
    components: groups,
    sources: ahsp.sources || [],
    status,
    warnings,
    assumptions,
    extra: {
      subtotal: subtotal === null ? null : round(subtotal, 2),
      overhead: overhead === null ? null : round(overhead, 2),
      overhead_source: overheadSource,
      missing_price_components: missingPrice,
      breakdown,
      source_unit_price: ahsp.source_unit_price ?? null,
      source_variance: sourceVariance,
      price_status: ahsp.price_status || 'unknown',
      price_year: ahsp.price_year ?? null,
    },
  });
}

/**
 * Bandingkan nilai hitung dengan nilai sumber. Toleransi 1 rupiah (pembulatan
 * sel). Mengembalikan null bila sumber tidak punya nilai pembanding.
 */
export function compareWithSource(computed, sourceValue) {
  if (computed === null || sourceValue === null || sourceValue === undefined) return null;
  const difference = round(computed - sourceValue, 2);
  return {
    source_value: sourceValue,
    computed_value: round(computed, 2),
    difference,
    difference_pct: sourceValue === 0 ? null : round((difference / sourceValue) * 100, 3),
    consistent: Math.abs(difference) <= 1,
  };
}

function sumAvailable(groups) {
  let sum = 0;
  let found = false;
  for (const list of Object.values(groups)) {
    for (const component of list) {
      if (component.jumlah_harga === null) continue;
      sum += component.jumlah_harga;
      found = true;
    }
  }
  return found ? sum : null;
}

function groupBreakdown(groups) {
  const out = {};
  for (const [group, list] of Object.entries(groups)) {
    const available = list.filter((c) => c.jumlah_harga !== null);
    out[group] = {
      count: list.length,
      with_price: available.length,
      subtotal: available.length ? round(available.reduce((a, c) => a + c.jumlah_harga, 0), 2) : null,
    };
  }
  return out;
}

/**
 * Tahap E — Cost Calculator.
 *
 * Semua persentase/faktor wajib parameter eksplisit. Tidak ada default
 * overhead/pajak. `rounding` juga eksplisit: {step, mode} atau null.
 *
 * Input:
 *   materialCost, laborCost, equipmentCost, otherCost (biaya langsung lain)
 *   overheadRate, taxRate, additionalCosts: [{label, amount}]
 *   rounding: {step, mode}
 */
export function calculateCost({
  materialCost = null,
  laborCost = null,
  equipmentCost = null,
  otherCost = null,
  overheadRate = null,
  overheadBase = 'direct',
  taxRate = null,
  taxBase = 'after_overhead',
  additionalCosts = [],
  rounding = null,
  priceMetadata = null,
  sources = [],
} = {}) {
  const num = (value, field) => (value === null || value === undefined
    ? 0
    : requireNumber(value, field, { allowZero: true }));
  const material = num(materialCost, 'materialCost');
  const labor = num(laborCost, 'laborCost');
  const equipment = num(equipmentCost, 'equipmentCost');
  const other = num(otherCost, 'otherCost');
  const direct = material + labor + equipment + other;

  const warnings = [];
  const assumptions = [];

  if (materialCost === null && laborCost === null && equipmentCost === null) {
    warnings.push('Tidak ada komponen biaya yang diberikan; biaya langsung 0 bukan berarti gratis');
  }

  // Overhead
  let overhead = 0;
  if (overheadRate !== null && overheadRate !== undefined) {
    const rate = requireNumber(overheadRate, 'overheadRate', { allowZero: true });
    if (!['direct', 'material', 'labor'].includes(overheadBase)) {
      throw new CalculationError('INVALID_INPUT', `overheadBase tidak dikenal: ${overheadBase}`, {
        overheadBase, allowed: ['direct', 'material', 'labor'],
      });
    }
    const base = overheadBase === 'material' ? material : overheadBase === 'labor' ? labor : direct;
    overhead = base * rate;
    assumptions.push(`Overhead ${rate} dihitung dari basis ${overheadBase}`);
  }

  const beforeTax = direct + overhead;

  // Pajak
  let tax = 0;
  if (taxRate !== null && taxRate !== undefined) {
    const rate = requireNumber(taxRate, 'taxRate', { allowZero: true });
    if (!['direct', 'after_overhead', 'before_overhead'].includes(taxBase)) {
      throw new CalculationError('INVALID_INPUT', `taxBase tidak dikenal: ${taxBase}`, {
        taxBase, allowed: ['direct', 'after_overhead', 'before_overhead'],
      });
    }
    const base = taxBase === 'direct' ? direct : afterTaxBase(taxBase, direct, beforeTax);
    tax = base * rate;
    assumptions.push(`Pajak ${rate} dihitung dari basis ${taxBase}`);
  }

  if (!Array.isArray(additionalCosts)) {
    throw new CalculationError('INVALID_INPUT', 'additionalCosts harus berupa array', {
      received_type: typeof additionalCosts,
    });
  }
  const extras = additionalCosts.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new CalculationError('INVALID_INPUT', `additionalCosts[${index}] harus objek {label, amount}`, {});
    }
    const amount = requireNumber(item.amount, `additionalCosts[${index}].amount`, { allowZero: true });
    return { label: String(item.label || `Tambahan ${index + 1}`), amount: round(amount, 2) };
  });
  const extrasTotal = extras.reduce((a, b) => a + b.amount, 0);

  const subtotal = beforeTax + tax + extrasTotal;
  let total = subtotal;
  let roundingApplied = null;
  if (rounding) {
    if (!rounding.step) {
      throw new CalculationError('INVALID_INPUT', 'rounding.step wajib diisi bila rounding diminta', {});
    }
    const mode = rounding.mode || 'nearest';
    if (!['nearest', 'up', 'down'].includes(mode)) {
      throw new CalculationError('INVALID_INPUT', `rounding.mode tidak dikenal: ${mode}`, {
        allowed: ['nearest', 'up', 'down'],
      });
    }
    total = roundToStep(subtotal, Number(rounding.step), mode);
    roundingApplied = { step: Number(rounding.step), mode };
    assumptions.push(`Pembulatan ${mode} ke kelipatan ${rounding.step}`);
  }

  const status = (materialCost === null && laborCost === null && equipmentCost === null)
    ? STATUS.PARTIAL
    : STATUS.COMPLETE;

  return makeResult({
    kind: 'cost.total',
    inputs: {
      materialCost, laborCost, equipmentCost, otherCost,
      overheadRate: overheadRate ?? null, overheadBase,
      taxRate: taxRate ?? null, taxBase,
      additionalCosts: extras, rounding: roundingApplied,
    },
    method: 'cost',
    formula: 'total = (material + labor + equipment + other) + overhead + tax + additional',
    value: round(total, 2),
    unit: 'Rp',
    components: [
      { label: 'material', value: round(material, 2), unit: 'Rp' },
      { label: 'labor', value: round(labor, 2), unit: 'Rp' },
      { label: 'equipment', value: round(equipment, 2), unit: 'Rp' },
      { label: 'other_direct', value: round(other, 2), unit: 'Rp' },
      { label: 'direct_cost', value: round(direct, 2), unit: 'Rp' },
      { label: 'overhead', value: round(overhead, 2), unit: 'Rp' },
      { label: 'tax', value: round(tax, 2), unit: 'Rp' },
      { label: 'additional', value: round(extrasTotal, 2), unit: 'Rp' },
    ],
    sources: sources || [],
    status,
    warnings,
    assumptions,
    extra: {
      comma_separated: false,
      breakdown: {
        material: round(material, 2),
        labor: round(labor, 2),
        equipment: round(equipment, 2),
        other_direct: round(other, 2),
        direct_cost: round(direct, 2),
        overhead: round(overhead, 2),
        before_tax: round(beforeTax, 2),
        tax: round(tax, 2),
        additional: extras,
        additional_total: round(extrasTotal, 2),
        subtotal_before_rounding: round(subtotal, 2),
        total: round(total, 2),
      },
      rounding: roundingApplied,
      // Metadata harga dibawa apa adanya: calculator tidak menaikkan status
      // harga historis/unknown menjadi "terkini".
      price_metadata: priceMetadata,
      price_status: priceMetadata?.price_status || 'unknown',
      price_year: priceMetadata?.price_year ?? null,
      location: priceMetadata?.location ?? null,
      supplier: priceMetadata?.supplier ?? null,
    },
  });
}

function afterTaxBase(taxBase, direct, beforeTax) {
  if (taxBase === 'after_overhead') return beforeTax;
  return direct;
}

/** Biaya langsung dari hasil kalkulasi AHSP (subtotal komponen). */
export function directCostFromUnitPrice(unitPrice, workVolume) {
  if (!unitPrice || unitPrice.value === null) {
    return { material: null, labor: null, equipment: null, available: false };
  }
  const volume = requireNumber(workVolume, 'workVolume', { allowZero: false });
  const breakdown = unitPrice.extra?.breakdown || {};
  const pick = (key) => (breakdown[key]?.subtotal === null || breakdown[key]?.subtotal === undefined
    ? null
    : breakdown[key].subtotal * volume);
  return {
    material: pick('bahan'),
    labor: pick('tenaga_kerja'),
    equipment: pick('peralatan'),
    available: true,
    volume,
  };
}

export { combineStatus };

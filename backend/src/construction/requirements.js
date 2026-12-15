/**
 * Tahap C — Material & Labor Calculator.
 *
 * Kebutuhan komponen = volume pekerjaan × koefisien komponen.
 *
 * Koefisien TIDAK pernah dikarang: sumbernya `ahsp-source.js` (knowledge_items
 * kategori `ahsp` / dokumen `ahsp_coefficient`). Modul ini hanya mengalikan.
 */
import {
  CalculationError, STATUS, combineStatus, makeResult, round, requireNumber,
} from './result.js';
import { normalizeUnit, unitDimension, unitsCompatible } from './units.js';
import {
  checkUnitCompatibility, resolveComponentPrice, COMPONENT_GROUPS,
} from './ahsp-source.js';

/**
 * Kelengkapan kebutuhan = apakah setiap komponen punya koefisien dan harga.
 * Dipisah dari `ahspCompleteness` (yang membaca harga sumber mentah) agar
 * komponen dengan harga tersedia tetapi tahun harga tidak dicatat tetap
 * dianggap lengkap untuk perhitungan — statusnya `partial`, bukan hilang.
 */
export function requirementsCompleteness(groups) {
  const all = COMPONENT_GROUPS.flatMap((group) => groups[group] || []);
  if (all.length === 0) return STATUS.UNAVAILABLE;
  const ready = all.filter((c) => c.quantity !== null && c.cost !== null).length;
  if (ready === all.length) return STATUS.COMPLETE;
  if (ready === 0) return STATUS.UNAVAILABLE;
  return STATUS.PARTIAL;
}

/**
 * Validasi bahwa satuan volume pekerjaan sesuai satuan yang dinyatakan judul
 * pekerjaan AHSP ("... 1 m3 ..."). Bila tidak bisa dipastikan, hasilnya
 * peringatan — bukan penolakan, karena judul kadang tidak memuat satuan.
 */
export function checkWorkUnit(workTitle, workVolumeUnit) {
  const text = String(workTitle || '').toLowerCase();
  const match = text.match(/\b1\s*(m3|m³|m2|m²|m'|m1|m|kg|unit|buah|titik|ls)\b/);
  if (!match) return { checked: false, expected: null, compatible: null };
  const expected = normalizeUnit(match[1]);
  const provided = normalizeUnit(workVolumeUnit);
  if (!provided) return { checked: true, expected, compatible: false, detail: 'Satuan volume pekerjaan tidak diberikan' };
  const compatible = expected === provided
    || (unitsCompatible(expected, provided) && unitDimension(expected) === unitDimension(provided));
  return { checked: true, expected, provided, compatible };
}

/**
 * Hitung kebutuhan material/tenaga kerja/peralatan untuk satu pekerjaan.
 *
 * @param {object} ahsp hasil loadAhsp()
 * @param {object} opts { workVolume, volumeUnit, variant }
 */
export function calculateRequirements(ahsp, { workVolume, volumeUnit } = {}) {
  const volume = requireNumber(workVolume, 'workVolume', { allowZero: false });
  if (!ahsp?.found) {
    return makeResult({
      kind: 'requirements.work',
      inputs: { work_code: ahsp?.work_code ?? null, workVolume, volumeUnit },
      method: 'material_labor',
      formula: 'quantity = work_volume * coefficient',
      value: null,
      unit: volumeUnit || null,
      components: [],
      sources: ahsp?.sources || [],
      status: STATUS.UNAVAILABLE,
      warnings: ahsp?.warnings || ['AHSP tidak ditemukan'],
    });
  }

  const unitCheck = checkWorkUnit(ahsp.work_title, volumeUnit);
  const warnings = [...(ahsp.warnings || [])];
  if (unitCheck.checked && unitCheck.compatible === false) {
    throw new CalculationError('INCOMPATIBLE_UNIT',
      `Satuan volume pekerjaan (${volumeUnit || 'kosong'}) tidak sesuai satuan pekerjaan (${unitCheck.expected})`, {
        work_code: ahsp.work_code, expected: unitCheck.expected, provided: volumeUnit || null,
      });
  }
  if (!unitCheck.checked) {
    warnings.push('Satuan pekerjaan tidak tercantum pada judul AHSP; kecocokan satuan tidak dapat diverifikasi');
  }

  const groups = { tenaga_kerja: [], bahan: [], peralatan: [] };
  let anyMissingPrice = false;

  for (const group of Object.keys(groups)) {
    for (const component of ahsp.groups[group] || []) {
      const price = resolveComponentPrice(component, ahsp.price_index);
      const unitCompat = checkUnitCompatibility(component, price.price);
      const quantity = component.koefisien === null ? null : volume * component.koefisien;
      const cost = quantity !== null && component.harga_satuan !== null
        ? quantity * component.harga_satuan
        : null;
      if (component.harga_satuan === null) anyMissingPrice = true;

      const componentWarnings = [...component.warnings];
      // Koefisien null bukan berarti 1: dinyatakan eksplisit di peringatan.
      if (component.koefisien === null) {
        componentWarnings.push('Koefisien tidak tersedia pada sumber; kebutuhan tidak dapat dihitung');
      }
      if (!unitCompat.compatible) {
        componentWarnings.push(`Satuan koefisien/harga tidak kompatibel: ${unitCompat.reason}`
          + (unitCompat.detail ? ` (${unitCompat.detail})` : ''));
      }
      if (!price.found) componentWarnings.push(`Harga tidak ditemukan: ${price.reason}`);

      groups[group].push({
        group,
        group_label: component.group_label,
        uraian: component.uraian,
        // Komponen tanpa kode tetap dibawa dengan identity dari kode_harga/nama.
        identity: component.identity,
        kode: component.kode,
        kode_harga: component.kode_harga,
        unit: component.unit_koefisien,
        price_unit: price.price?.unit || null,
        price_unit_raw: price.price?.unit_raw || null,
        koefisien: component.koefisien,
        quantity: quantity === null ? null : round(quantity, 4),
        harga_satuan: component.harga_satuan,
        cost: cost === null ? null : round(cost, 2),
        // Dua sinyal terpisah: ketersediaan harga vs kesegaran harga.
        // `null` = harga belum tersedia, BUKAN nol.
        price_available: component.harga_satuan !== null,
        price_status: component.harga_satuan === null ? 'unavailable' : (price.price?.price_status || 'unknown'),
        price_year: price.price?.price_year ?? null,
        unit_compatible: unitCompat.compatible,
        source: {
          ahsp_item: ahsp.sources?.[0]?.item_id || null,
          price_code: component.kode_harga,
          price_sheet: price.price?.sheet || null,
          price_row: price.price?.sheet_row || null,
          price_variant: price.price?.variant || null,
        },
        warnings: componentWarnings,
      });
    }
  }

  const status = requirementsCompleteness(groups);
  if (anyMissingPrice) warnings.push('Sebagian komponen belum memiliki harga; biaya total tidak lengkap');
  if (ahsp.duplicates?.length) warnings.push(`${ahsp.duplicates.length} komponen ganda terdeteksi`);

  const totals = sumGroups(groups);
  return makeResult({
    kind: 'requirements.work',
    inputs: {
      work_code: ahsp.work_code, work_title: ahsp.work_title, variant: ahsp.variant, workVolume, volumeUnit,
    },
    method: 'material_labor',
    formula: 'quantity = work_volume * coefficient; cost = quantity * unit_price',
    value: volume,
    unit: volumeUnit || null,
    components: groups,
    sources: ahsp.sources || [],
    status,
    warnings,
    assumptions: ['Koefisien berasal dari AHSP sumber, tidak diubah atau disesuaikan'],
    extra: {
      summary: totals,
      unit_check: unitCheck,
      duplicates: ahsp.duplicates || [],
      unit_price_source: ahsp.source_unit_price ?? null,
    },
  });
}

/** Jumlahkan biaya per grup; null bila tidak ada satu pun biaya tersedia. */
function sumGroups(groups) {
  const summary = {};
  for (const [group, list] of Object.entries(groups)) {
    const costs = list.map((c) => c.cost).filter((c) => c !== null);
    summary[group] = {
      count: list.length,
      with_price: list.filter((c) => c.cost !== null).length,
      // null (bukan 0) bila belum ada biaya yang bisa dihitung.
      cost: costs.length ? round(costs.reduce((a, b) => a + b, 0), 2) : null,
    };
  }
  return summary;
}

/** Hanya material — subset dari calculateRequirements, memakai hasil yang sama. */
export function calculateMaterials(ahsp, opts) {
  const result = calculateRequirements(ahsp, opts);
  const materials = result.components.bahan || [];
  return {
    ...result,
    kind: 'requirements.material',
    components: materials,
    status: materials.length === 0
      ? STATUS.UNAVAILABLE
      : combineStatus(materials.map((c) => ({ status: c.cost === null ? STATUS.PARTIAL : STATUS.COMPLETE }))),
    extra: { ...result.extra, only_material: true },
  };
}

/** Hanya tenaga kerja. */
export function calculateLabor(ahsp, opts) {
  const result = calculateRequirements(ahsp, opts);
  const labor = result.components.tenaga_kerja || [];
  return {
    ...result,
    kind: 'requirements.labor',
    components: labor,
    status: labor.length === 0
      ? STATUS.UNAVAILABLE
      : combineStatus(labor.map((c) => ({ status: c.cost === null ? STATUS.PARTIAL : STATUS.COMPLETE }))),
    extra: { ...result.extra, only_labor: true },
  };
}

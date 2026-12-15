/**
 * Sumber koefisien AHSP untuk calculator Fase 3.
 *
 * Tidak ada koefisien yang dikarang di sini: semua dibaca dari Knowledge
 * Engine Fase 1 (`knowledge_items` kategori `ahsp` = AHSP proyek, dan
 * `knowledge_documents` kategori `ahsp_coefficient` = AHSP nasional SE DJBK).
 *
 * Tiga fakta data yang diverifikasi saat audit 15 Des 2026 dan membentuk
 * desain modul ini:
 *
 * 1. `jumlah_harga` pada komponen proyek TIDAK konsisten: 98 dari 1.096
 *    komponen (8,9%) tidak sama dengan koefisien × harga_satuan (mis. pasir
 *    urug koefisien 432 dengan jumlah_harga 108.000). Karena itu calculator
 *    SELALU menghitung ulang koefisien × harga dan menandai selisihnya
 *    sebagai peringatan; nilai file tidak dipakai sebagai kebenaran.
 * 2. 466 dari 1.096 komponen tidak punya `kode` (bahan umumnya). Komponen
 *    tanpa kode tetap dibawa; identitasnya memakai `kode_harga` atau nama.
 * 3. AHSP nasional tidak punya harga (metadata `has_prices: false`), hanya
 *    koefisien. Komponen tanpa harga berstatus `null`, bukan 0.
 */
import { CalculationError, STATUS, makeResult, round } from './result.js';
import { normalizeUnit, unitDimension, unitsCompatible } from './units.js';
import { searchItems } from '../knowledge/store.js';

const COMPONENT_GROUPS = ['tenaga_kerja', 'bahan', 'peralatan'];

/** Petakan grup komponen ke label bahasa Indonesia yang dipakai UI. */
const GROUP_LABEL = {
  tenaga_kerja: 'Tenaga Kerja',
  bahan: 'Bahan',
  peralatan: 'Peralatan',
};

/**
 * Normalisasi satu komponen dari sumber menjadi bentuk kanonis.
 * `unit_harga` = satuan pada harga dasar; `unit_koefisien` = satuan koefisien.
 * Keduanya dibawa terpisah karena sumber memakai OH untuk upah dengan harga
 * per Hari (436 komponen) dan itu bukan kesalahan yang boleh dibetulkan diam-diam.
 */
function normalizeComponent(group, raw, index) {
  const koefisien = Number(raw.koefisien);
  const hargaSatuan = raw.harga_satuan === null || raw.harga_satuan === undefined
    ? null
    : Number(raw.harga_satuan);
  const jumlahSumber = raw.jumlah_harga === null || raw.jumlah_harga === undefined
    ? null
    : Number(raw.jumlah_harga);

  // Hitung ulang: angka yang dipakai untuk perhitungan tidak boleh berasal
  // dari sel spreadsheet yang tidak konsisten.
  const computed = Number.isFinite(koefisien) && Number.isFinite(hargaSatuan)
    ? koefisien * hargaSatuan
    : null;

  const warnings = [];
  if (!Number.isFinite(koefisien)) {
    warnings.push('Koefisien tidak tersedia/tidak valid pada sumber');
  }
  if (hargaSatuan === null) {
    warnings.push('Harga satuan komponen belum tersedia pada sumber');
  }
  if (computed !== null && jumlahSumber !== null && Math.abs(computed - jumlahSumber) > 1) {
    warnings.push(
      `jumlah_harga sumber (${round(jumlahSumber, 2)}) tidak sama dengan koefisien x harga `
      + `(${round(computed, 2)}); dipakai nilai hasil hitung ulang`,
    );
  }

  return {
    group,
    group_label: GROUP_LABEL[group],
    index,
    uraian: raw.uraian || '(tanpa uraian)',
    kode: raw.kode || null,
    kode_harga: raw.kode_harga || null,
    // Komponen tanpa kode tetap sah; identitasnya disebut eksplisit.
    identity: raw.kode || raw.kode_harga || `${group}:${raw.uraian || index}`,
    unit_koefisien: normalizeUnit(raw.satuan) || null,
    unit_harga: null,
    koefisien: Number.isFinite(koefisien) ? koefisien : null,
    harga_satuan: hargaSatuan,
    jumlah_harga_sumber: jumlahSumber,
    jumlah_harga: computed === null ? null : round(computed, 2),
    price_status: hargaSatuan === null ? 'unavailable' : 'available',
    warnings,
  };
}

/** Kelompokkan komponen mentah ke tiga grup, jaga urutan dan deteksi duplikat. */
function collectComponents(rawComponents) {
  const groups = { tenaga_kerja: [], bahan: [], peralatan: [] };
  for (const group of COMPONENT_GROUPS) {
    const list = rawComponents?.[group];
    if (!Array.isArray(list)) continue;
    list.forEach((raw, index) => {
      groups[group].push(normalizeComponent(group, raw, index));
    });
  }
  // Deteksi komponen ganda: identitas sama muncul >1 kali dalam satu grup.
  const duplicates = [];
  for (const group of COMPONENT_GROUPS) {
    const seen = new Map();
    for (const component of groups[group]) {
      const key = component.identity;
      seen.set(key, (seen.get(key) || 0) + 1);
    }
    for (const [key, count] of seen) {
      if (count > 1) duplicates.push({ group, identity: key, count });
    }
  }
  return { groups, duplicates };
}

/**
 * Muat analisis AHSP dari Knowledge Engine.
 *
 * `variant` memilih harga dasar (`base`) atau +10% (`increase`) pada data
 * proyek. Varian tidak pernah dicampur: satu analisis memakai satu varian.
 *
 * Sumber yang dipakai:
 * - `knowledge_items` kategori `ahsp` (AHSP proyek, lengkap dengan harga).
 * - `knowledge_documents` kategori `ahsp_coefficient` (AHSP nasional, hanya
 *   koefisien) — dibaca lewat engine.lookupWorkCode().
 */
export function loadAhsp(db, workCode, { variant = 'base' } = {}) {
  const code = String(workCode || '').trim();
  if (!code) {
    throw new CalculationError('MISSING_WORK_CODE', 'work_code wajib diisi', {});
  }

  const registry = workCodeRegistry(db, code, variant);
  const priceIndex = buildPriceIndex(db, variant);

  if (!registry.length) {
    return {
      found: false,
      work_code: code,
      variant,
      work_title: null,
      unit: null,
      overhead_rate: null,
      groups: { tenaga_kerja: [], bahan: [], peralatan: [] },
      duplicates: [],
      sources: [],
      warnings: [`Kode pekerjaan ${code} tidak ditemukan pada AHSP proyek (varian ${variant})`],
      price_index: priceIndex,
    };
  }

  // Ambil item dengan kode persis; bila ada beberapa, pilih varian yang diminta
  // dan laporkan sisanya sebagai `alternatives` (tidak disembunyikan).
  const matching = registry.filter((row) => row.work_code === code);
  const chosen = matching.find((row) => (row.attributes?.variant || 'base') === variant) || matching[0];
  const alternatives = matching
    .filter((row) => row.rowId !== chosen.rowId)
    .map((row) => ({ work_code: row.work_code, variant: row.attributes?.variant || null, source: row.source_doc_id }));

  const { groups, duplicates } = collectComponents(chosen.attributes?.components);
  const warnings = [];
  if (chosen.attributes?.variant && chosen.attributes.variant !== variant) {
    warnings.push(
      `Varian ${variant} tidak tersedia untuk ${code}; dipakai varian ${chosen.attributes.variant}`,
    );
  }
  if (alternatives.length) {
    warnings.push(`Kode ${code} memiliki ${alternatives.length} analisis lain (varian/sumber berbeda)`);
  }

  return {
    found: true,
    work_code: code,
    variant: chosen.attributes?.variant || variant,
    work_title: chosen.name,
    // `work_unit` pada data proyek selalu null; satuan pekerjaan terkandung
    // dalam judul ("... 1 m2 ..."), jadi tidak ditebak dari judul.
    unit: normalizeUnit(chosen.unit) || null,
    section: chosen.attributes?.section || null,
    overhead_rate: numberOrNull(chosen.attributes?.overhead_rate),
    source_unit_price: numberOrNull(chosen.value),
    price_status: chosen.attributes?.price_status || (chosen.attributes?.price_year ? 'declared' : 'unknown'),
    price_year: chosen.attributes?.price_year ?? null,
    groups,
    duplicates,
    sources: [{
      doc_id: chosen.source_doc_id,
      item_id: chosen.rowId,
      category: chosen.category,
      sheet: chosen.sheet,
      sheet_row: chosen.sheet_row,
    }],
    alternatives,
    warnings,
    price_index: priceIndex,
  };
}

function numberOrNull(value) {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * Baca semua item AHSP (kategori `ahsp`) untuk satu kode. Memakai
 * `searchItems` agar tidak ada SQL baru di luar store Fase 1.
 */
function workCodeRegistry(db, workCode, variant) {
  const byCode = searchItems(db, { category: 'ahsp', workCode, limit: 100 });
  if (byCode.length) {
    return byCode.map((item) => ({ ...item, rowId: item.id }));
  }
  // Fallback: kode bisa tersimpan tanpa atribut work_code lengkap (data lama).
  const all = searchItems(db, { category: 'ahsp', limit: 500 });
  return all
    .filter((item) => item.work_code === workCode || item.attributes?.ahsp_code === workCode)
    .map((item) => ({ ...item, rowId: item.id }));
}

/**
 * Indeks harga dasar: price_code -> {base, increase}.
 * Harga proyek TIDAK punya tahun berlaku (`price_year: null`), jadi
 * `price_status` selalu 'unknown' dan tidak boleh disebut harga terkini.
 */
export function buildPriceIndex(db, variant = 'base') {
  // knowledge_items berisi 818 harga proyek; searchItems membatasi 500 per
  // panggilan, jadi paging wajib — tanpa ini sebagian harga hilang diam-diam.
  const rows = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const page = searchItems(db, { category: 'price', limit: pageSize, offset });
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  const index = new Map();
  for (const row of rows) {
    if (!row.price_code) continue;
    const key = row.price_code;
    const entry = index.get(key) || {};
    const rowVariant = row.attributes?.variant || 'base';
    entry[rowVariant] = {
      price_code: key,
      name: row.name,
      unit: normalizeUnit(row.unit),
      unit_raw: row.unit,
      value: numberOrNull(row.value),
      variant: rowVariant,
      sheet: row.sheet,
      sheet_row: row.sheet_row,
      source_doc_id: row.source_doc_id,
      currency: row.attributes?.currency || 'IDR',
      price_year: row.attributes?.price_year ?? null,
      // Tahun tidak tercatat = unknown. Tidak ada tebakan tahun dari build date.
      price_status: row.attributes?.price_year ? 'declared' : 'unknown',
      base_unit_price: numberOrNull(row.attributes?.base_unit_price),
    };
    index.set(key, entry);
  }
  return { index, variant, count: index.size };
}

/**
 * Harga terbaik untuk sebuah komponen: kode_harga pada varian yang sama.
 * Tidak ada substitusi diam-diam dari varian lain.
 */
export function resolveComponentPrice(component, priceIndex) {
  if (!component.kode_harga) {
    return { found: false, reason: 'KOMPONEN_TANPA_KODE_HARGA', price: null };
  }
  const entry = priceIndex.index.get(component.kode_harga);
  if (!entry) {
    return { found: false, reason: 'KODE_HARGA_TIDAK_DITEMUKAN', price: null };
  }
  const price = entry[priceIndex.variant] || null;
  if (!price) {
    return {
      found: false,
      reason: 'VARIAN_HARGA_TIDAK_TERSEDIA',
      price: null,
      available_variants: Object.keys(entry),
    };
  }
  return { found: true, reason: null, price };
}

/**
 * Validasi satuan koefisien terhadap satuan harga.
 * Mengembalikan {compatible, mismatch_reason}. Tidak mengonversi apa pun:
 * hanya memberi tahu agar pemanggil bisa menandai status partial.
 */
export function checkUnitCompatibility(component, price) {
  if (!price) return { compatible: false, reason: 'HARGA_TIDAK_TERSEDIA' };
  if (!component.unit_koefisien) return { compatible: false, reason: 'SATUAN_KOEFISIEN_TIDAK_DIKENAL' };
  if (!price.unit) return { compatible: false, reason: 'SATUAN_HARGA_TIDAK_DIKENAL' };
  const dimensionKoef = unitDimension(component.unit_koefisien);
  const dimensionHarga = unitDimension(price.unit);
  if (dimensionKoef !== dimensionHarga) {
    // "OH" (orang-hari) vs "Hari": dimensi person_day vs day. Diterima sebagai
    // satuan upah yang setara secara praktik, tetapi dicatat.
    if (dimensionKoef === 'person_day' && dimensionHarga === 'day') {
      return { compatible: true, reason: 'SATUAN_UPAH_SETARA', note: 'OH dipasangkan dengan harga per Hari' };
    }
    return {
      compatible: false,
      reason: 'SATUAN_TIDAK_KOMPATIBEL',
      detail: `${component.unit_koefisien} (${dimensionKoef}) vs ${price.unit} (${dimensionHarga})`,
    };
  }
  if (component.unit_koefisien === price.unit) return { compatible: true, reason: null };
  return {
    compatible: unitsCompatible(component.unit_koefisien, price.unit),
    reason: unitsCompatible(component.unit_koefisien, price.unit) ? 'SATUAN_ALIAS' : 'SATUAN_TIDAK_KOMPATIBEL',
  };
}

/**
 * Status kelengkapan analisis AHSP dari komponennya.
 * Yang menentukan adalah KETERSEDIAAN harga (`price_available`), bukan
 * kesegaran harga (`price_status` = unknown/declared). Tahun harga yang tidak
 * tercatat tidak membuat analisis dianggap tidak lengkap — hanya ditandai.
 */
export function ahspCompleteness(groups) {
  const all = COMPONENT_GROUPS.flatMap((group) => groups[group] || []);
  if (all.length === 0) return STATUS.UNAVAILABLE;
  const withPrice = all.filter((c) => c.harga_satuan !== null).length;
  if (withPrice === all.length) return STATUS.COMPLETE;
  if (withPrice === 0) return STATUS.UNAVAILABLE;
  return STATUS.PARTIAL;
}

export { COMPONENT_GROUPS, GROUP_LABEL };

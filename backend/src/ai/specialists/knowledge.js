/**
 * Akses data terstruktur untuk specialist, di atas Knowledge Engine Fase 1.
 *
 * Tidak ada tabel baru dan tidak ada RAG kedua: semua dari `knowledge_items`.
 * Specialist tidak boleh mengarang baris pekerjaan; katalognya diambil dari
 * sini dan bisa diperiksa pengguna.
 */
import { searchItems } from '../../knowledge/store.js';

export const PAGE_SIZE = 500;

/** Semua item satu kategori (paging; searchItems dibatasi 500 per panggilan). */
export function listCategory(db, category) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = searchItems(db, { category, limit: PAGE_SIZE, offset });
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/**
 * Parameter proyek (Overhead & Profit, PPN, pembulatan, jam kerja, dsb.).
 * Nilai diambil apa adanya dari sumber; tidak ada persentase yang dikarang.
 */
export function loadParameters(db) {
  const map = {};
  for (const row of listCategory(db, 'parameter')) {
    map[row.name] = {
      name: row.name,
      value: Number(row.value),
      unit: row.unit,
      note: row.attributes?.note || null,
      raw_value: row.attributes?.raw_value ?? null,
      source: { kind: 'knowledge_item', id: row.id, sheet: row.sheet, sheet_row: row.sheet_row },
    };
  }
  return map;
}

/**
 * Parameter yang dipakai perhitungan, dengan penanda bila tidak tersedia.
 * `null` berarti "tidak tercatat", bukan nol.
 */
export function resolveCostParameters(db) {
  const params = loadParameters(db);
  const pick = (name) => (params[name] ? params[name].value : null);
  const fraction = (value) => {
    if (value === null) return null;
    // Sumber menyimpan 0,11 untuk 11%. Bila tersimpan 11, ubah ke 0,11.
    return value > 1 ? value / 100 : value;
  };

  return {
    overhead_rate: fraction(pick('Overhead & Profit')),
    tax_rate: fraction(pick('PPN')),
    rounding_step: pick('Pembulatan RAB'),
    working_hours_per_day: pick('Jam kerja per hari'),
    work_days_per_month: pick('Hari kerja per bulan'),
    project_duration: pick('Waktu pelaksanaan proyek'),
    raw: params,
    // Asal-usul supaya bisa ditelusuri di UI dan di laporan QA.
    sources: Object.fromEntries(
      ['Overhead & Profit', 'PPN', 'Pembulatan RAB']
        .filter((name) => params[name])
        .map((name) => [name, params[name].source]),
    ),
  };
}

/**
 * Katalog pekerjaan dari RAB proyek: kode WBS, nama, satuan, volume, harga
 * satuan sumber, dan kode AHSP acuan (dari `ahsp_note`).
 *
 * Urutan baris mengikuti sheet RAB supaya sama dengan dokumen sumber.
 */
/** Normalisasi kode AHSP agar "A.5.1.1 5" dan "A.5.1.1.5" dianggap sama. */
export function normalizeAhspCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9.]+/g, '.')
    .replace(/\.+/g, '.')
    .replace(/^\.|\.$/g, '');
}

export function listWorkCatalog(db) {
  const rabRows = listCategory(db, 'rab')
    .filter((row) => (row.attributes?.variant || 'base') === 'base')
    .sort((a, b) => (a.sheet_row || 0) - (b.sheet_row || 0));

  // Kode AHSP yang benar-benar ada di katalog, untuk memilih kandidat yang
  // cocok ketika catatan sumber menyebut lebih dari satu kode (mis.
  // "3.9.8.6 / 3.9.8.14") atau kode berformat campuran.
  const ahspCodeByNormalized = new Map();
  for (const row of listCategory(db, 'ahsp')) {
    if (row.work_code) ahspCodeByNormalized.set(normalizeAhspCode(row.work_code), row.work_code);
  }

  return rabRows.map((row) => {
    const attributes = row.attributes || {};
    const candidates = extractAhspCodes(attributes.ahsp_note);
    const known = candidates
      .map((code) => ahspCodeByNormalized.get(normalizeAhspCode(code)))
      .find(Boolean);
    return {
      wbs_code: row.work_code,
      name: row.name,
      unit: row.unit,
      volume: attributes.volume ?? null,
      unit_price_source: attributes.unit_price ?? null,
      total_price_source: attributes.total_price ?? row.value ?? null,
      section: attributes.section || null,
      // AHSP acuan: "AHSP: A.2.2.1.9 Pembersihan 1 m2 lapangan dan perataan"
      // atau kode numerik "AHSP: 2.2.1.4.1 Beton Mutu Rendah ...".
      ahsp_code: known || candidates[0] || null,
      ahsp_note: attributes.ahsp_note || null,
      price_year: attributes.price_year ?? null,
      source: {
        kind: 'knowledge_item',
        id: row.id,
        sheet: row.sheet,
        sheet_row: row.sheet_row,
      },
    };
  });
}

/**
 * Ambil semua kandidat kode AHSP dari teks catatan, termasuk kode numerik
 * (mis. "2.2.1.4.1" atau "3.13.5") yang sebelumnya terlewat oleh pola
 * berawalan huruf saja. Kode yang dikutip dari catatan sumber tetap harus
 * diverifikasi ke katalog oleh pemanggil; fungsi ini tidak mengarang kode.
 */
export function extractAhspCodes(note) {
  const text = String(note || '').replace(/^AHSP:\s*/i, '');
  const matches = [...text.matchAll(/\b([A-Z]?\.?\d[\d]*(?:[.\s]\d+){1,6})\b/g)]
    .map((match) => match[1].trim().replace(/\s+/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, ''))
    // Kode AHSP numerik punya minimal tiga segmen (mis. 3.13.5 / 2.2.1.4.1),
    // sedangkan angka desimal seperti "1.5" bukan kode.
    .filter((code) => code.startsWith('A.') || code.split('.').length >= 3);
  const out = [];
  for (const code of matches) {
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

/** Ambil kode AHSP pertama dari teks catatan (kompatibilitas). */
export function extractAhspCode(note) {
  return extractAhspCodes(note)[0] || null;
}

/**
 * Ambil nickname pekerjaan untuk pesan yang bisa dibaca pengguna. Tidak
 * menebak apa pun: hanya memformat ulang data sumber.
 */
export function describeWork(item) {
  return `${item.wbs_code || '?'} ${item.name || 'tanpa nama'}`
    + (item.volume !== null && item.unit ? ` (${item.volume} ${item.unit})` : '');
}

/**
 * Cari pekerjaan katalog yang cocok dengan kata kunci. Dipakai Budget
 * Optimization untuk memilih baris yang akan diskenariokan, dan QA untuk
 * memeriksa kelengkapan.
 */
export function findWorkByKeyword(catalog, keyword) {
  const needle = String(keyword || '').toLowerCase().trim();
  if (!needle) return [];
  return catalog.filter((item) => String(item.name || '').toLowerCase().includes(needle));
}

export function findWorkByWbs(catalog, wbsCode) {
  const needle = String(wbsCode || '').trim();
  return catalog.find((item) => String(item.wbs_code || '') === needle) || null;
}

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
export function listWorkCatalog(db) {
  const rabRows = listCategory(db, 'rab')
    .filter((row) => (row.attributes?.variant || 'base') === 'base')
    .sort((a, b) => (a.sheet_row || 0) - (b.sheet_row || 0));

  return rabRows.map((row) => {
    const attributes = row.attributes || {};
    return {
      wbs_code: row.work_code,
      name: row.name,
      unit: row.unit,
      volume: attributes.volume ?? null,
      unit_price_source: attributes.unit_price ?? null,
      total_price_source: attributes.total_price ?? row.value ?? null,
      section: attributes.section || null,
      // AHSP acuan: "AHSP: A.2.2.1.9 Pembersihan 1 m2 lapangan dan perataan"
      ahsp_code: extractAhspCode(attributes.ahsp_note),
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

/** Ambil kode AHSP (mis. A.2.2.1.9) dari teks catatan. */
export function extractAhspCode(note) {
  const match = String(note || '').match(/\b([A-Z]\.\d+(?:\.\d+)+)/);
  return match ? match[1] : null;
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

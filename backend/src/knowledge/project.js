/**
 * Sumber pengetahuan "data proyek": RAB gedung sekolah (Bandar Lampung).
 *
 * Data proyek sengaja TIDAK dicampur ke kategori regulasi/AHSP nasional.
 * Setiap butir membawa metadata sumber lengkap (sheet, baris, tahun, lokasi)
 * supaya retrieval tidak pernah menyajikan harga proyek sebagai harga umum.
 *
 * Modul ini murni: menerima hasil baca workbook (peta nama sheet -> baris sel)
 * dan mengembalikan record siap-JSONL. Pembacaan XLSX ada di `xlsx.js` dan
 * dijalankan sekali oleh `scripts/knowledge-snapshot-project.mjs`; build indeks
 * hanya membaca JSONL snapshot seperti dataset PUPR, sehingga runtime/Docker
 * tidak perlu mem-parsing Excel.
 */

export const PROJECT_DOC_ID = 'proyek_sekolah_bandar_lampung';

export const PROJECT_CATEGORIES = [
  'project_volume',
  'project_price',
  'project_ahsp',
  'project_rab',
  'project_parameter',
  'project_document',
];

// Tahun harga dasar tidak pernah ditulis di file proyek. Jangan menebak:
// simpan null dan biarkan konsumen menyatakan "tahun tidak tercatat".
export const PROJECT_SOURCE = {
  doc_id: PROJECT_DOC_ID,
  doc_title: 'RAB Gedung Sekolah — Kota Bandar Lampung',
  location: 'Kota Bandar Lampung',
  // Acuan revisi AHSP yang dipakai seluruh sheet AHSP/RAB proyek.
  ahsp_revision: 'SE Dirjen Bina Konstruksi No. 182/SE/Dk/2025',
  ahsp_revision_year: 2025,
  price_year: null,
  price_year_note: 'tahun harga dasar tidak tercatat di file proyek',
  currency: 'IDR',
  scope: 'harga proyek referensi, bukan standar harga umum',
};

const WBS_CODE_RE = /^\d+(?:\.\d+)+$/;
const PRICE_CODE_RE = /^[A-Z]-\d{3}$/;

function cell(row, column) {
  return row.cells[column] ?? null;
}

/**
 * Baca angka dari sel. Excel menyimpan banyak nilai sebagai hasil operan float
 * (mis. 244750.00000000003), jadi nilai dibulatkan ke 6 desimal agar butir
 * terstruktur dan API tidak meneruskan derau floating point.
 */
function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const normalized = String(value).trim().replace(/\s/g, '');
  let parsed;
  if (/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(normalized)) {
    parsed = Number(normalized.replace(/\./g, '').replace(',', '.'));
  } else {
    parsed = Number(normalized.replace(',', '.'));
  }
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 1e6) / 1e6;
}

/** Format ribuan Indonesia tanpa Intl agar output stabil di semua Node. */
export function formatId(value) {
  if (value === null || value === undefined) return '-';
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number.isInteger(value) ? value : Math.round(value * 100) / 100;
  const [whole, fraction] = String(rounded).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return fraction ? `${grouped},${fraction}` : grouped;
}

export function formatNumberId(value) {
  if (value === null || value === undefined) return '-';
  if (!Number.isFinite(value)) return String(value);
  const rounded = Math.round(value * 10000) / 10000;
  return String(rounded).replace('.', ',');
}

function baseMetadata(extra) {
  return {
    doc_kind: 'project',
    source_document: PROJECT_SOURCE.doc_title,
    location: PROJECT_SOURCE.location,
    ahsp_revision: PROJECT_SOURCE.ahsp_revision,
    ahsp_revision_year: PROJECT_SOURCE.ahsp_revision_year,
    price_year: PROJECT_SOURCE.price_year,
    price_year_note: PROJECT_SOURCE.price_year_note,
    scope: PROJECT_SOURCE.scope,
    ...extra,
  };
}

/* ------------------------------------------------------------------ */
/* volumee — volume & perhitungan pekerjaan                            */
/* ------------------------------------------------------------------ */

export function parseVolumeSheet(rows) {
  const records = [];
  let section = null;
  let current = null;
  for (const row of rows) {
    const code = cell(row, 'A');
    const name = cell(row, 'K');
    const sectionName = cell(row, 'C');
    if (code && WBS_CODE_RE.test(code) && sectionName && !name) {
      // Baris kelompok pekerjaan: kode ringkas + huruf + nama kelompok.
      section = { code, name: sectionName };
      current = null;
      continue;
    }
    if (code && WBS_CODE_RE.test(code) && name) {
      current = {
        work_code: code,
        name,
        section: section?.name || null,
        section_code: section?.code || null,
        volume: toNumber(cell(row, 'P')),
        unit: cell(row, 'Q'),
        drawing_ref: cell(row, 'R'),
        glossary: cell(row, 'S'),
        row: row.row,
        kind: 'item',
        inputs: [],
      };
      records.push(current);
      continue;
    }
    // Baris volume tanpa kode WBS adalah subtotal bagian (mis. "Panjang Total
    // Galian Pondasi Menerus" pada awal kelompok galian). Angka ini dipakai
    // sebagai masukan item berikutnya, jadi harus ikut terindeks.
    if (!code && name && cell(row, 'P') !== null && cell(row, 'Q')) {
      records.push({
        work_code: null,
        name,
        section: section?.name || null,
        section_code: section?.code || null,
        volume: toNumber(cell(row, 'P')),
        unit: cell(row, 'Q'),
        drawing_ref: cell(row, 'R'),
        glossary: cell(row, 'S'),
        row: row.row,
        kind: 'subtotal',
        inputs: [],
      });
      current = records[records.length - 1];
      continue;
    }
    // Baris input perhitungan (P = ..., L = ...) menempel pada item di atasnya.
    if (current && name && cell(row, 'M') !== null) {
      current.inputs.push({
        label: name,
        note: cell(row, 'L'),
        value: toNumber(cell(row, 'M')),
        unit: cell(row, 'N'),
      });
    }
  }
  return records;
}

export function volumeToDocuments(items) {
  return items.map((item) => {
    const isSubtotal = item.kind === 'subtotal';
    const lines = [
      `${isSubtotal ? 'Volume bagian' : 'Volume pekerjaan'} ${item.name}`,
      item.work_code ? `Kode WBS: ${item.work_code}` : 'Kode WBS: tanpa kode (baris volume bagian)',
      `Kelompok: ${item.section || '-'}`,
      `Volume: ${formatNumberId(item.volume)} ${item.unit || ''}`.trim(),
      `Proyek: ${PROJECT_SOURCE.doc_title}`,
      `Lokasi: ${PROJECT_SOURCE.location}`,
      `Sumber: sheet volumee, baris ${item.row}`,
    ];
    if (item.drawing_ref) lines.push(`Referensi gambar: ${item.drawing_ref}`);
    if (item.glossary) lines.push(`Istilah: ${item.glossary}`);
    for (const input of item.inputs) {
      lines.push(`Input: ${input.label} = ${formatNumberId(input.value)} ${input.unit || ''}`.trim());
    }
    return {
      id: item.work_code
        ? `${PROJECT_DOC_ID}:volume:${item.work_code}`
        : `${PROJECT_DOC_ID}:volume:row:${item.row}`,
      type: 'project_volume',
      category: 'project_volume',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: PROJECT_SOURCE.ahsp_revision,
      year: null,
      page: null,
      // Baris sheet disimpan di table_index agar sitasi "tabel/baris" konsisten
      // dengan sumber Excel, tanpa mengarang nomor halaman PDF.
      table_index: item.row - 1,
      work_code: item.work_code,
      work_title: item.name,
      work_unit: item.unit,
      location: PROJECT_SOURCE.location,
      source: `sheet volumee baris ${item.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({
        kind: isSubtotal ? 'volume_subtotal' : 'volume',
        sheet: 'volumee',
        row: item.row,
        section: item.section,
        section_code: item.section_code,
        volume: item.volume,
        unit: item.unit,
        drawing_ref: item.drawing_ref,
        inputs: item.inputs,
      }),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Basic price — harga dasar proyek                                    */
/* ------------------------------------------------------------------ */

/**
 * Sheet Basic price dibagi bagian berhuruf A..Y (UPAH, BATU/PASIR/TANAH,
 * PEMBESIAN, ... , SEWA ALAT). Huruf tidak punya arti tetap di luar file ini,
 * jadi bagian disimpan apa adanya (kode + judul), bukan dipetakan ke kategori
 * gubahan yang bisa salah.
 */
export function parseBasicPriceSheet(rows, { variant }) {
  const records = [];
  let section = null;
  for (const row of rows) {
    const code = cell(row, 'A');
    const groupLetter = cell(row, 'B');
    const name = cell(row, 'C');
    if (!code && groupLetter && /^[A-Z]\.?$/.test(groupLetter.trim())) {
      section = name
        ? { code: groupLetter.trim().replace('.', ''), title: name.trim() }
        : null;
      continue;
    }
    if (!code || !PRICE_CODE_RE.test(code) || !name) continue;
    const unitPrice = toNumber(cell(row, 'E'));
    records.push({
      code,
      name,
      unit: cell(row, 'D'),
      unit_price: unitPrice,
      base_unit_price: variant === 'increase' ? toNumber(cell(row, 'F')) : null,
      group: section?.title || null,
      group_code: section?.code || null,
      row: row.row,
    });
  }
  return records;
}

export function pricesToDocuments(records, { variant }) {
  const sheetName = variant === 'increase' ? 'Basic price +10%' : 'Basic price';
  const variantLabel = variant === 'increase' ? ' (+10%)' : '';
  return records.map((record) => {
    const lines = [
      `Harga dasar proyek ${record.name}${variantLabel}`,
      `Kode harga: ${record.code}`,
      `Satuan: ${record.unit || '-'}`,
      `Harga satuan: Rp${formatId(record.unit_price)}`,
      `Bagian harga: ${record.group_code ? `${record.group_code}. ` : ''}${record.group || '-'}`,
      `Lokasi: ${PROJECT_SOURCE.location}`,
      `Tahun harga: tidak tercatat (${PROJECT_SOURCE.price_year_note})`,
      `Acuan AHSP: ${PROJECT_SOURCE.ahsp_revision}`,
      `Sumber: sheet ${sheetName}, baris ${record.row}`,
    ];
    if (record.base_unit_price !== null) {
      lines.push(`Harga awal (sebelum kenaikan): Rp${formatId(record.base_unit_price)}`);
    }
    return {
      id: `${PROJECT_DOC_ID}:price:${variant}:${record.code}`,
      type: 'project_price',
      category: 'project_price',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: PROJECT_SOURCE.ahsp_revision,
      year: null,
      page: null,
      table_index: record.row - 1,
      work_code: null,
      work_title: record.name,
      work_unit: record.unit,
      location: PROJECT_SOURCE.location,
      source: `sheet ${sheetName} baris ${record.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({
        kind: 'price',
        sheet: sheetName,
        row: record.row,
        variant,
        price_code: record.code,
        group: record.group,
        group_code: record.group_code,
        unit_price: record.unit_price,
        base_unit_price: record.base_unit_price,
        currency: PROJECT_SOURCE.currency,
        // Harga proyek tidak pernah dilabeli "terkini": tidak ada tanggal
        // berlaku di sumber, jadi statusnya eksplisit `unknown`.
        price_status: 'unknown',
      }),
    };
  });
}

/* ------------------------------------------------------------------ */
/* AHSP proyek — analisis harga satuan dengan harga dasar proyek       */
/* ------------------------------------------------------------------ */

const AHSP_SECTION_MARKERS = { A: 'tenaga_kerja', B: 'bahan', C: 'peralatan' };
/** Kode AHSP berbentuk "A.2.2.1.9", "1.1.4.1", atau "A.5.1.1 14" (dengan spasi). */
const AHSP_CODE_RE = /^[A-Z]?\.?\d[\d.]*(?:\s+\d+)?$/;
/** Nilai kolom A pada baris header tabel, bukan pembuka analisis. */
const HEADER_COLUMNS = new Set(['No', 'No.', 'Kode']);
const AHSP_TOTAL_RE = /^(JUMLAH|Jumlah)\b/;

export function parseAhspSheet(rows) {
  const analyses = [];
  let sectionTitle = null;
  let current = null;
  let bucket = null;
  // Judul analisis tanpa kode duduk di baris sendiri, persis sebelum header
  // "No | Uraian". Bentuk ini muncul di blok instalasi (mis. Pemasangan Kabel
  // Listrik) sehingga tidak boleh dilewati.
  let pendingTitle = null;
  let pendingRow = null;
  for (const row of rows) {
    const a = cell(row, 'A');
    const b = cell(row, 'B');
    const c = cell(row, 'C');
    const d = cell(row, 'D');
    if (a && !b && !c && !d) { sectionTitle = a; current = null; pendingTitle = null; continue; }
    if (!a && b && !c && !d && !/^No$/i.test(b)) { pendingTitle = b.trim(); pendingRow = row.row; continue; }
    // Header kolom "No | Uraian" mengubah judul menggantung menjadi analisis.
    if (!a && /^No$/i.test(String(b || '').trim()) && /uraian/i.test(String(c || '')) && pendingTitle) {
      current = {
        ahsp_code: pendingTitle,
        label: pendingTitle,
        name: pendingTitle,
        coded: false,
        section: sectionTitle,
        row: pendingRow,
        components: { tenaga_kerja: [], bahan: [], peralatan: [] },
        unit_price: null,
        overhead_rate: null,
        note: null,
      };
      analyses.push(current);
      bucket = null;
      pendingTitle = null;
      continue;
    }
    // Header analisis: A = kode AHSP ("A.2.2.1.9", "1.1.4.1") atau label
    // penanda seperti "Mod. (Sederhana)" yang tetap membuka blok analisis.
    if (a && b && !AHSP_SECTION_MARKERS[b.trim()] && !/^No$/i.test(b.trim()) && !HEADER_COLUMNS.has(a.trim())) {
      const label = a.replace(/\s+/g, ' ').trim();
      const code = label.replace(/\.$/, '');
      current = {
        ahsp_code: AHSP_CODE_RE.test(code) ? code : null,
        label,
        name: b,
        coded: AHSP_CODE_RE.test(code),
        section: sectionTitle,
        row: row.row,
        components: { tenaga_kerja: [], bahan: [], peralatan: [] },
        unit_price: null,
        overhead_rate: null,
        note: null,
      };
      analyses.push(current);
      bucket = null;
      continue;
    }
    if (!current) continue;
    if (b && AHSP_SECTION_MARKERS[b.trim()]) {
      bucket = AHSP_SECTION_MARKERS[b.trim()];
      // Pada blok tanpa kode, header bagian sekaligus memuat komponen pertama
      // (B="A", C="Pekerja", D=kode). Jangan `continue` bila baris ini memang
      // berisi komponen; kalau tidak, baris Pekerja pertama hilang dari analisis.
      if (!(c && d)) continue;
    }
    if (b && /^F$/.test(b.trim())) {
      current.unit_price = toNumber(cell(row, 'H'));
      continue;
    }
    if (b && /^E$/.test(b.trim())) {
      current.overhead_rate = toNumber(cell(row, 'F'));
      continue;
    }
    if (b && AHSP_TOTAL_RE.test(b)) continue;
    if (a && /^Catatan/i.test(a)) { current.note = a; continue; }
    if (bucket && c) {
      const coefficient = toNumber(cell(row, 'F'));
      if (coefficient === null) continue;
      current.components[bucket].push({
        uraian: c,
        // Kolom kode boleh kosong (mis. "Floor drain" hanya punya kode harga).
        kode: d && d !== '-' ? d : null,
        satuan: cell(row, 'E'),
        koefisien: coefficient,
        harga_satuan: toNumber(cell(row, 'G')),
        jumlah_harga: toNumber(cell(row, 'H')),
        kode_harga: cell(row, 'I'),
      });
    }
  }
  return analyses;
}

export function ahspToDocuments(analyses, { sheetName = 'AHSP' } = {}) {
  return analyses.map((analysis) => {
    const lines = [
      analysis.coded
        ? `Analisis harga satuan pekerjaan ${analysis.ahsp_code} — ${analysis.name}`
        : `Analisis harga satuan pekerjaan (${analysis.label}) — ${analysis.name}`,
      `Kelompok: ${analysis.section || '-'}`,
      `Acuan: ${PROJECT_SOURCE.ahsp_revision}`,
      `Lokasi harga: ${PROJECT_SOURCE.location}`,
      `Tahun harga: tidak tercatat (${PROJECT_SOURCE.price_year_note})`,
      `Sumber: sheet ${sheetName}, baris ${analysis.row}`,
    ];
    if (analysis.unit_price !== null) {
      lines.push(`Harga satuan pekerjaan (D+E): Rp${formatId(analysis.unit_price)}`);
    }
    for (const [key, label] of [['tenaga_kerja', 'Tenaga kerja'], ['bahan', 'Bahan'], ['peralatan', 'Peralatan']]) {
      const components = analysis.components[key];
      if (!components.length) continue;
      lines.push(`\n## ${label}`);
      for (const component of components) {
        // Jumlah harga ikut ditulis: pertanyaan "jumlah biaya komponen X"
        // tidak bisa dijawab dari koefisien dan harga satuan saja.
        lines.push([
          component.uraian,
          component.kode ? `kode ${component.kode}` : null,
          component.satuan,
          `koefisien ${formatNumberId(component.koefisien)}`,
          component.harga_satuan !== null ? `harga satuan Rp${formatId(component.harga_satuan)}` : null,
          component.jumlah_harga !== null ? `jumlah biaya Rp${formatId(component.jumlah_harga)}` : null,
        ].filter(Boolean).join(' | '));
      }
    }
    if (analysis.note) lines.push(`\n${analysis.note}`);
    return {
      // Satu kode AHSP bisa muncul lebih dari sekali di sheet (bagian berbeda),
      // jadi baris ikut masuk id agar tidak saling menimpa.
      id: `${PROJECT_DOC_ID}:ahsp:${sheetName.replace(/\s+/g, '')}:${(analysis.coded ? analysis.ahsp_code : 'label').replace(/\s+/g, '_')}:r${analysis.row}`,
      type: 'project_ahsp_item',
      category: 'project_ahsp',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: PROJECT_SOURCE.ahsp_revision,
      year: PROJECT_SOURCE.ahsp_revision_year,
      page: null,
      table_index: analysis.row - 1,
      // Kode pekerjaan proyek; tidak boleh tertukar dengan kode AHSP nasional.
      // Analisis tanpa kode tidak dipaksakan punya kode.
      work_code: analysis.coded ? analysis.ahsp_code : null,
      work_title: analysis.name,
      work_unit: null,
      location: PROJECT_SOURCE.location,
      source: `sheet ${sheetName} baris ${analysis.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({
        kind: 'ahsp',
        sheet: sheetName,
        row: analysis.row,
        variant: sheetName.includes('+10%') ? 'increase' : 'base',
        section: analysis.section,
        ahsp_code: analysis.ahsp_code,
        label: analysis.label,
        coded: analysis.coded,
        unit_price: analysis.unit_price,
        overhead_rate: analysis.overhead_rate,
        components: analysis.components,
        currency: PROJECT_SOURCE.currency,
        price_status: 'unknown',
      }),
    };
  });
}

/* ------------------------------------------------------------------ */
/* RAB — harga satuan & jumlah per baris pekerjaan                     */
/* ------------------------------------------------------------------ */

export function parseRabSheet(rows) {
  const items = [];
  const totals = {};
  let section = null;
  for (const row of rows) {
    const a = cell(row, 'A');
    const b = cell(row, 'B');
    const h = cell(row, 'H');
    if (a && b && h && WBS_CODE_RE.test(h) && /^[A-Z]$/.test(a.trim())) {
      // Kelompok pekerjaan: A = huruf bagian, B = nama, H = kode WBS kelompok.
      section = { code: h, name: b };
      continue;
    }
    if (b && h && WBS_CODE_RE.test(h)) {
      items.push({
        work_code: h,
        name: b,
        section,
        volume: toNumber(cell(row, 'C')),
        unit: cell(row, 'D'),
        unit_price: toNumber(cell(row, 'E')),
        total_price: toNumber(cell(row, 'F')),
        ahsp_note: cell(row, 'G'),
        row: row.row,
      });
      continue;
    }
    if (a && !b) totals[a.trim()] = toNumber(cell(row, 'F'));
  }
  return { items, totals };
}

export function rabToDocuments({ items, totals }, { variant }) {
  const sheetName = variant === 'increase' ? 'RAB +10%' : 'RAB';
  const variantLabel = variant === 'increase' ? ' (+10%)' : '';
  return items.map((item) => {
    const lines = [
      `RAB proyek ${item.name}${variantLabel}`,
      `Kode WBS: ${item.work_code}`,
      `Kelompok: ${item.section?.name || '-'}`,
      `Volume: ${formatNumberId(item.volume)} ${item.unit || ''}`.trim(),
      `Harga satuan: Rp${formatId(item.unit_price)}`,
      `Jumlah harga: Rp${formatId(item.total_price)}`,
      `Lokasi harga: ${PROJECT_SOURCE.location}`,
      `Tahun harga: tidak tercatat (${PROJECT_SOURCE.price_year_note})`,
      `Sumber: sheet ${sheetName}, baris ${item.row}`,
    ];
    if (item.ahsp_note) lines.push(`Acuan AHSP: ${item.ahsp_note}`);
    return {
      id: `${PROJECT_DOC_ID}:rab:${variant}:${item.work_code}`,
      type: 'project_rab_item',
      category: 'project_rab',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: PROJECT_SOURCE.ahsp_revision,
      year: null,
      page: null,
      table_index: item.row - 1,
      work_code: item.work_code,
      work_title: item.name,
      work_unit: item.unit,
      location: PROJECT_SOURCE.location,
      source: `sheet ${sheetName} baris ${item.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({
        kind: 'rab',
        sheet: sheetName,
        row: item.row,
        variant,
        section_code: item.section?.code || null,
        section_name: item.section?.name || null,
        volume: item.volume,
        unit: item.unit,
        unit_price: item.unit_price,
        total_price: item.total_price,
        ahsp_note: item.ahsp_note,
        currency: PROJECT_SOURCE.currency,
        price_status: 'unknown',
      }),
    };
  });
}

/** Satu dokumen ringkasan untuk total RAB + PPN, agar pertanyaan total terjawab. */
export function rabTotalsToDocument({ totals }, { variant, itemCount }) {
  const sheetName = variant === 'increase' ? 'RAB +10%' : 'RAB';
  const variantLabel = variant === 'increase' ? ' (+10%)' : '';
  const lines = [
    `Total RAB proyek${variantLabel} — ${PROJECT_SOURCE.doc_title}`,
    `Pekerjaan: ${itemCount} baris`,
  ];
  for (const [label, value] of Object.entries(totals)) {
    lines.push(`${label}: Rp${formatId(value)}`);
  }
  lines.push(`Lokasi harga: ${PROJECT_SOURCE.location}`);
  lines.push(`Tahun harga: tidak tercatat (${PROJECT_SOURCE.price_year_note})`);
  lines.push(`Sumber: sheet ${sheetName}, baris ringkasan`);
  return {
    id: `${PROJECT_DOC_ID}:rab:${variant}:total`,
    type: 'project_rab_total',
    category: 'project_rab',
    doc_id: PROJECT_SOURCE.doc_id,
    doc_title: PROJECT_SOURCE.doc_title,
    regulation_number: PROJECT_SOURCE.ahsp_revision,
    year: null,
    page: null,
    table_index: null,
    work_code: null,
    work_title: `Total RAB${variantLabel}`,
    work_unit: null,
    location: PROJECT_SOURCE.location,
    source: `sheet ${sheetName} baris ringkasan`,
    source_url: null,
    text: lines.join('\n'),
    metadata: baseMetadata({
      kind: 'rab_total',
      sheet: sheetName,
      variant,
      totals,
      currency: PROJECT_SOURCE.currency,
      price_status: 'unknown',
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Durasi & Parameter                                                  */
/* ------------------------------------------------------------------ */

export function parseScheduleSheet(rows) {
  const parts = [];
  for (const row of rows) {
    const a = cell(row, 'A');
    const b = cell(row, 'B');
    if (!/^[A-Z]$/.test(String(a || '')) || !b) continue;
    parts.push({
      part: a,
      name: b,
      total_price: toNumber(cell(row, 'C')),
      duration_days: toNumber(cell(row, 'D')),
      workers: {
        pekerja: toNumber(cell(row, 'J')),
        tukang: toNumber(cell(row, 'K')),
        kepala_tukang: toNumber(cell(row, 'L')),
        mandor: toNumber(cell(row, 'M')),
        total: toNumber(cell(row, 'N')),
      },
      row: row.row,
    });
  }
  return parts;
}

export function parseParameterSheet(rows) {
  const parameters = [];
  for (const row of rows) {
    const name = cell(row, 'B');
    const value = cell(row, 'C');
    if (!name || value === null) continue;
    if (/^Parameter$|^Sel kuning/i.test(name)) continue;
    parameters.push({
      name,
      value,
      numeric_value: toNumber(value),
      unit: cell(row, 'D'),
      note: cell(row, 'E'),
      row: row.row,
    });
  }
  return parameters;
}

export function scheduleToDocuments(parts) {
  return parts.map((part) => {
    const lines = [
      `Durasi pekerjaan bagian ${part.part} — ${part.name}`,
      `Durasi target: ${formatNumberId(part.duration_days)} hari kerja`,
      `Jumlah harga bagian: Rp${formatId(part.total_price)}`,
      `Kebutuhan pekerja: total ${formatNumberId(part.workers.total)} orang`,
      `Rincian orang — pekerja ${formatNumberId(part.workers.pekerja)}, tukang ${formatNumberId(part.workers.tukang)}, kepala tukang ${formatNumberId(part.workers.kepala_tukang)}, mandor ${formatNumberId(part.workers.mandor)}`,
      `Proyek: ${PROJECT_SOURCE.doc_title}`,
      `Sumber: sheet Durasi, baris ${part.row}`,
    ];
    return {
      id: `${PROJECT_DOC_ID}:schedule:${part.part}`,
      type: 'project_schedule',
      category: 'project_parameter',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: null,
      year: null,
      page: null,
      table_index: part.row - 1,
      work_code: null,
      work_title: part.name,
      work_unit: null,
      location: PROJECT_SOURCE.location,
      source: `sheet Durasi baris ${part.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({ kind: 'schedule', tool: 'project_schedule', ...part, sheet: 'Durasi' }),
    };
  });
}

export function parametersToDocuments(parameters) {
  return parameters.map((parameter) => {
    const lines = [
      `Parameter perhitungan ${parameter.name}`,
      `Nilai: ${formatNumberId(parameter.numeric_value ?? parameter.value)} ${parameter.unit || ''}`.trim(),
      `Keterangan: ${parameter.note || '-'}`,
      `Proyek: ${PROJECT_SOURCE.doc_title}`,
      `Acuan AHSP: ${PROJECT_SOURCE.ahsp_revision}`,
      `Sumber: sheet Parameter, baris ${parameter.row}`,
    ];
    return {
      id: `${PROJECT_DOC_ID}:parameter:${parameter.name.replace(/\s+/g, '_')}`,
      type: 'project_parameter',
      category: 'project_parameter',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: PROJECT_SOURCE.doc_title,
      regulation_number: PROJECT_SOURCE.ahsp_revision,
      year: PROJECT_SOURCE.ahsp_revision_year,
      page: null,
      table_index: parameter.row - 1,
      work_code: null,
      work_title: parameter.name,
      work_unit: parameter.unit,
      location: PROJECT_SOURCE.location,
      source: `sheet Parameter baris ${parameter.row}`,
      source_url: null,
      text: lines.join('\n'),
      metadata: baseMetadata({
        kind: 'parameter',
        sheet: 'Parameter',
        row: parameter.row,
        parameter: parameter.name,
        value: parameter.numeric_value ?? parameter.value,
        unit: parameter.unit,
        note: parameter.note,
      }),
    };
  });
}

/* ------------------------------------------------------------------ */
/* Dokumen proyek: halaman PDF DED & hasil OCR WBS                     */
/* ------------------------------------------------------------------ */

const PAGE_RE = /^## Page (\d+)$/;

/** Pecah teks hasil ekstraksi PDF menjadi satu dokumen per halaman. */
export function splitPdfPages(text, { sourceFile }) {
  const lines = String(text || '').split('\n');
  const pages = [];
  let current = null;
  for (const line of lines) {
    const match = PAGE_RE.exec(line.trim());
    if (match) {
      if (current) pages.push(current);
      current = { page: Number(match[1]), lines: [] };
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) pages.push(current);

  return pages.map((page) => {
    const body = page.lines.join('\n').trim();
    const text = [
      `Gambar/denah proyek — halaman ${page.page}`,
      `Proyek: ${PROJECT_SOURCE.doc_title}`,
      `Berkas: ${sourceFile}`,
      '',
      body,
    ].join('\n');
    return {
      id: `${PROJECT_DOC_ID}:page:${page.page}`,
      type: 'project_drawing_page',
      category: 'project_document',
      doc_id: PROJECT_SOURCE.doc_id,
      doc_title: `Detail Engineering Design — ${PROJECT_SOURCE.doc_title}`,
      regulation_number: null,
      year: null,
      page: page.page,
      table_index: null,
      work_code: null,
      work_title: `Halaman gambar ${page.page}`,
      work_unit: null,
      location: PROJECT_SOURCE.location,
      source: `PDF halaman ${page.page}`,
      source_url: null,
      text,
      metadata: baseMetadata({ kind: 'drawing_page', page: page.page, source_file: sourceFile }),
    };
  }).filter((doc) => doc.text.length > 80);
}

export function ocrToDocument(text, { sourceFile }) {
  const body = String(text || '').trim();
  if (!body) return null;
  return {
    id: `${PROJECT_DOC_ID}:wbs_ocr`,
    type: 'project_wbs_ocr',
    category: 'project_document',
    doc_id: PROJECT_SOURCE.doc_id,
    doc_title: `Work Breakdown Structure — ${PROJECT_SOURCE.doc_title}`,
    regulation_number: null,
    year: null,
    page: null,
    table_index: null,
    work_code: null,
    work_title: 'Work Breakdown Structure (OCR)',
    work_unit: null,
    location: PROJECT_SOURCE.location,
    source: `OCR gambar ${sourceFile}`,
    source_url: null,
    text: [
      `Work Breakdown Structure proyek — ${PROJECT_SOURCE.doc_title}`,
      `Berkas: ${sourceFile}`,
      'Catatan: teks berasal dari OCR gambar; ejaan dapat rusak. Jangan dipakai untuk angka.',
      '',
      body,
    ].join('\n'),
    metadata: baseMetadata({ kind: 'wbs_ocr', source_file: sourceFile, ocr: true }),
  };
}

/* ------------------------------------------------------------------ */
/* Orkestrasi                                                          */
/* ------------------------------------------------------------------ */

/**
 * Ubah seluruh sheet workbook proyek menjadi record dokumen + butir
 * terstruktur. `sheets` adalah Map nama sheet -> baris (lihat `readWorkbook`).
 */
export function parseProjectWorkbook(sheets, { pdfText = null, ocrText = null, sourceFiles = {} } = {}) {
  const get = (name) => sheets.get(name) || [];
  const volumeItems = parseVolumeSheet(get('volumee'));
  const basicPrices = parseBasicPriceSheet(get('Basic price'), { variant: 'base' });
  const basicPricesIncrease = parseBasicPriceSheet(get('Basic price +10%'), { variant: 'increase' });
  const analyses = parseAhspSheet(get('AHSP'));
  const analysesIncrease = parseAhspSheet(get('AHSP +10%'));
  const rabBase = parseRabSheet(get('RAB'));
  const rabIncrease = parseRabSheet(get('RAB +10%'));
  const schedule = parseScheduleSheet(get('Durasi'));
  const parameters = parseParameterSheet(get('Parameter'));

  const documents = [
    ...volumeToDocuments(volumeItems),
    ...pricesToDocuments(basicPrices, { variant: 'base' }),
    ...pricesToDocuments(basicPricesIncrease, { variant: 'increase' }),
    ...ahspToDocuments(analyses, { sheetName: 'AHSP' }),
    ...ahspToDocuments(analysesIncrease, { sheetName: 'AHSP +10%' }),
    ...rabToDocuments(rabBase, { variant: 'base' }),
    ...rabToDocuments(rabIncrease, { variant: 'increase' }),
    rabTotalsToDocument(rabBase, { variant: 'base', itemCount: rabBase.items.length }),
    rabTotalsToDocument(rabIncrease, { variant: 'increase', itemCount: rabIncrease.items.length }),
    ...scheduleToDocuments(schedule),
    ...parametersToDocuments(parameters),
  ];
  if (pdfText) {
    documents.push(...splitPdfPages(pdfText, { sourceFile: sourceFiles.pdf || 'Detail-Engeering-Desain.pdf' }));
  }
  if (ocrText) {
    const ocr = ocrToDocument(ocrText, { sourceFile: sourceFiles.ocr || 'Work-Breakdown-Structure.jpeg' });
    if (ocr) documents.push(ocr);
  }

  return {
    documents,
    items: parseProjectItems(sheets),
    counts: {
      volume: volumeItems.length,
      price: basicPrices.length + basicPricesIncrease.length,
      ahsp: analyses.length + analysesIncrease.length,
      rab: rabBase.items.length + rabIncrease.items.length,
      schedule: schedule.length,
      parameter: parameters.length,
    },
    totals: { base: rabBase.totals, increase: rabIncrease.totals },
  };
}

/**
 * Butir terstruktur untuk tabel `knowledge_items`: satu baris = satu angka.
 * Dipakai tool deterministik (RAB, volume, harga) tanpa parsing teks.
 */
export function parseProjectItems(sheets) {
  const get = (name) => sheets.get(name) || [];
  const items = [];

  for (const item of parseVolumeSheet(get('volumee'))) {
    items.push({
      id: `${PROJECT_DOC_ID}:item:volume:${item.row}`,
      category: 'volume',
      source_doc_id: PROJECT_DOC_ID,
      sheet: 'volumee',
      sheet_row: item.row,
      work_code: item.work_code,
      price_code: null,
      name: item.name,
      unit: item.unit,
      value: item.volume,
      attributes: { section: item.section, kind: item.kind, inputs: item.inputs },
    });
  }

  for (const [sheetName, variant] of [['Basic price', 'base'], ['Basic price +10%', 'increase']]) {
    for (const record of parseBasicPriceSheet(get(sheetName), { variant })) {
      items.push({
        id: `${PROJECT_DOC_ID}:item:price:${variant}:${record.code}`,
        category: 'price',
        source_doc_id: PROJECT_DOC_ID,
        sheet: sheetName,
        sheet_row: record.row,
        work_code: null,
        price_code: record.code,
        name: record.name,
        unit: record.unit,
        value: record.unit_price,
        attributes: {
          group: record.group,
          group_code: record.group_code,
          variant,
          base_unit_price: record.base_unit_price,
          currency: PROJECT_SOURCE.currency,
          price_year: PROJECT_SOURCE.price_year,
        },
      });
    }
  }

  for (const [sheetName, variant] of [['AHSP', 'base'], ['AHSP +10%', 'increase']]) {
    for (const analysis of parseAhspSheet(get(sheetName))) {
      items.push({
        id: `${PROJECT_DOC_ID}:item:ahsp:${sheetName}:${(analysis.coded ? analysis.ahsp_code : 'label').replace(/\s+/g, '_')}:r${analysis.row}`,
        category: 'ahsp',
        source_doc_id: PROJECT_DOC_ID,
        sheet: sheetName,
        sheet_row: analysis.row,
        work_code: analysis.coded ? analysis.ahsp_code : null,
        price_code: null,
        name: analysis.name,
        unit: null,
        value: analysis.unit_price,
        attributes: {
          variant,
          section: analysis.section,
          overhead_rate: analysis.overhead_rate,
          components: analysis.components,
          currency: PROJECT_SOURCE.currency,
          price_year: PROJECT_SOURCE.price_year,
        },
      });
    }
  }

  for (const [sheetName, variant] of [['RAB', 'base'], ['RAB +10%', 'increase']]) {
    const { items: rabItems, totals } = parseRabSheet(get(sheetName));
    for (const item of rabItems) {
      items.push({
        id: `${PROJECT_DOC_ID}:item:rab:${variant}:${item.work_code}`,
        category: 'rab',
        source_doc_id: PROJECT_DOC_ID,
        sheet: sheetName,
        sheet_row: item.row,
        work_code: item.work_code,
        price_code: null,
        name: item.name,
        unit: item.unit,
        value: item.total_price,
        attributes: {
          variant,
          section: item.section,
          volume: item.volume,
          unit_price: item.unit_price,
          ahsp_note: item.ahsp_note,
          currency: PROJECT_SOURCE.currency,
          price_year: PROJECT_SOURCE.price_year,
        },
      });
    }
    items.push({
      id: `${PROJECT_DOC_ID}:item:rab:${variant}:total`,
      category: 'rab_total',
      source_doc_id: PROJECT_DOC_ID,
      sheet: sheetName,
      sheet_row: null,
      work_code: null,
      price_code: null,
      name: `Total RAB${variant === 'increase' ? ' +10%' : ''}`,
      unit: 'Rp',
      value: totals['RAB dibulatkan ke ribuan terdekat'] ?? totals['Jumlah Total + PPN 11%'] ?? null,
      attributes: { totals, currency: PROJECT_SOURCE.currency, price_year: PROJECT_SOURCE.price_year },
    });
  }

  for (const part of parseScheduleSheet(get('Durasi'))) {
    items.push({
      id: `${PROJECT_DOC_ID}:item:schedule:${part.part}`,
      category: 'schedule',
      source_doc_id: PROJECT_DOC_ID,
      sheet: 'Durasi',
      sheet_row: part.row,
      work_code: null,
      price_code: null,
      name: part.name,
      unit: 'hari kerja',
      value: part.duration_days,
      attributes: { part: part.part, total_price: part.total_price, workers: part.workers },
    });
  }

  for (const parameter of parseParameterSheet(get('Parameter'))) {
    items.push({
      id: `${PROJECT_DOC_ID}:item:parameter:${parameter.name.replace(/\s+/g, '_')}`,
      category: 'parameter',
      source_doc_id: PROJECT_DOC_ID,
      sheet: 'Parameter',
      sheet_row: parameter.row,
      work_code: null,
      price_code: null,
      name: parameter.name,
      unit: parameter.unit,
      value: parameter.numeric_value ?? null,
      attributes: { raw_value: parameter.value, note: parameter.note },
    });
  }

  return items;
}

/**
 * Normalisasi snapshot JSONL menjadi dokumen + butir terstruktur siap indeks.
 * Snapshot memuat dua jenis baris: `kind: 'document'` dan `kind: 'item'`.
 */
export function loadProjectDataset(datasetPath, { readJsonl }) {
  const rows = readJsonl(datasetPath);
  const docRows = rows.filter((row) => row.kind !== 'item' && row.kind !== 'manifest');
  const itemRows = rows.filter((row) => row.kind === 'item');
  return {
    documents: docRows.map(toDocument),
    items: itemRows.map(({ kind, ...item }) => item),
  };
}

/** @deprecated gunakan loadProjectDataset agar butir terstruktur ikut terbaca. */
export function loadProjectDocuments(datasetPath, { readJsonl }) {
  return loadProjectDataset(datasetPath, { readJsonl }).documents;
}

function toDocument(row) {
  return {
    id: String(row.id),
    type: row.type,
    category: row.category,
    doc_id: row.doc_id || PROJECT_SOURCE.doc_id,
    doc_title: row.doc_title || null,
    regulation_number: row.regulation_number || null,
    year: row.year ?? null,
    page: Number.isInteger(row.page) ? row.page : null,
    table_index: Number.isInteger(row.table_index) ? row.table_index : null,
    work_code: row.work_code || null,
    work_title: row.work_title || null,
    work_unit: row.work_unit || null,
    location: row.location || PROJECT_SOURCE.location,
    source: row.source || null,
    source_url: null,
    text: String(row.text || ''),
    metadata: row.metadata || {},
  };
}

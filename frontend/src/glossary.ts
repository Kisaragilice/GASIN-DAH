/**
 * Glosarium singkatan & label ramah untuk kode temuan.
 * Disalin dari backend (`construction/glossary.js` & `issue-guide.js`) agar
 * tampilan RAB tetap mudah dibaca tanpa menampilkan kode mesin mentah.
 */
export const GLOSSARY: Array<{ term: string; meaning: string }> = [
  { term: 'RAB', meaning: 'Rencana Anggaran Biaya — perkiraan biaya seluruh pekerjaan proyek.' },
  { term: 'WBS', meaning: 'Work Breakdown Structure — kode/struktur rincian pekerjaan per bagian.' },
  { term: 'AHSP', meaning: 'Analisis Harga Satuan Pekerjaan — acuan koefisien bahan, tenaga kerja, dan alat untuk satu satuan pekerjaan.' },
  { term: 'MEP', meaning: 'Mekanikal, Elektrikal, dan Plumbing — pekerjaan instalasi listrik, air, dan sanitasi.' },
  { term: 'KDB', meaning: 'Koefisien Dasar Bangunan — batas maksimal luas lantai dasar terhadap luas lahan.' },
  { term: 'KLB', meaning: 'Koefisien Lantai Bangunan — batas maksimal total luas lantai bangunan terhadap luas lahan.' },
  { term: 'PPN', meaning: 'Pajak Pertambahan Nilai — pajak yang dikenakan pada nilai transaksi barang/jasa.' },
  { term: 'QA', meaning: 'Quality Assurance — pemeriksaan mutu dan konsistensi hasil perhitungan.' },
  { term: 'BOQ', meaning: 'Bill of Quantities — daftar rincian volume dan harga pekerjaan.' },
  { term: 'DED', meaning: 'Detail Engineering Design — gambar dan rancangan teknis terperinci.' },
  { term: 'SNI', meaning: 'Standar Nasional Indonesia — standar teknis yang berlaku di Indonesia.' },
];

/** Label ramah untuk kode temuan RAB/QA (untuk data lama yang belum membawa title). */
export const ISSUE_LABEL: Record<string, string> = {
  WORK_CODE_NOT_FOUND: 'Acuan AHSP belum ditemukan',
  COEFFICIENT_UNAVAILABLE: 'Koefisien pekerjaan kosong',
  INCOMPLETE_ANALYSIS: 'Analisis harga belum lengkap',
  UNIT_PRICE_MISSING: 'Harga satuan belum bisa dihitung',
  PRICE_UNAVAILABLE: 'Sebagian harga komponen belum ada',
  SOURCE_PRICE_INCONSISTENT: 'Harga sumber tidak konsisten',
  UNIT_MISMATCH: 'Satuan tidak sesuai',
  VOLUME_INVALID: 'Volume tidak valid',
  DUPLICATE_WORK_CODE: 'Pekerjaan ganda',
  RAB_WARNING: 'Catatan peringatan RAB',
  WBS_NOT_FOUND: 'Kode pekerjaan tidak ada di katalog',
  ROW_INCOMPLETE: 'Data baris belum lengkap',
  VOLUME_PRICE_SCALE_MISMATCH: 'Skala volume atau harga tidak wajar',
  TOTAL_CELL_MISMATCH: 'Jumlah tidak sama dengan volume × harga',
  AHSP_REFERENCE_MISSING: 'Acuan AHSP belum dicantumkan',
  PRICE_YEAR_UNKNOWN: 'Tahun harga belum dicantumkan',
  OVERHEAD_PARAMETER_MISSING: 'Persentase overhead & profit belum ada',
  TAX_PARAMETER_MISSING: 'Tarif pajak (PPN) belum ada',
  RAB_TOTAL_DIFFERS_FROM_SOURCE: 'Total RAB berbeda dari jumlah sumber',
  WORK_INCOMPLETE_ANALYSIS: 'Ada pekerjaan yang belum dapat dihitung',
  PARTIAL_COST_ESTIMATE: 'Total masih sebagian',
  BUILDING_EXCEEDS_LAND: 'Luas bangunan melebihi lahan',
  STRUCTURAL_SAFETY_NOT_ASSESSED: 'Keamanan struktur belum diperiksa',
  REGULATION_COMPLIANCE_NOT_ASSESSED: 'Kepatuhan regulasi belum diperiksa',
  CLAIM_VOLUME_INVALID: 'Volume klaim tidak valid',
  CLAIM_VOLUME_MISMATCH: 'Volume klaim berbeda dari data sumber',
  CLAIM_TOTAL_MISMATCH: 'Total klaim tidak sesuai hitungan',
  PROJECT_DOCUMENTS_CONTEXT: 'Dokumen proyek menjadi konteks',
};

export function friendlyIssueLabel(item: { code?: string | null; title?: string | null; label?: string | null }): string {
  return item.title || item.label || (item.code ? ISSUE_LABEL[item.code] : '') || 'Temuan';
}

/** Blok glosarium untuk bagian bawah tab RAB. */
export function glossaryBlock(): string {
  return `<section class="card panel span-2 glossary-card" data-anim id="glosarium-rab">
    <div class="panel-head"><div><h2>Istilah &amp; singkatan</h2><p>Penjelasan singkatan bertanda * yang dipakai pada RAB ini.</p></div></div>
    <dl class="glossary-list">
      ${GLOSSARY.map((item) => `<div><dt>${item.term}*</dt><dd>${item.meaning}</dd></div>`).join('')}
    </dl>
  </section>`;
}

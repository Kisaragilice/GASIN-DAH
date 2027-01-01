/**
 * Glosarium singkatan yang dipakai pada dokumen & tampilan RAB.
 *
 * Singkatan yang tidak umum diberi tanda `*` di dokumen dan dijelaskan di
 * bawah dokumen/ekspor. Definisi sengaja singkat dan tidak mengubah angka.
 */
export const GLOSSARY = Object.freeze([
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
]);

/** Baris glosarium siap tulis ke workbook. */
export function glossaryRows() {
  return GLOSSARY.map((item) => [item.term, item.meaning]);
}

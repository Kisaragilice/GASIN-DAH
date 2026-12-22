/**
 * Panduan kode temuan RAB & QA untuk manusia.
 *
 * Kode seperti `WORK_CODE_NOT_FOUND` atau `PRICE_UNAVAILABLE` adalah kode
 * internal calculator. Modul ini menerjemahkannya menjadi bahasa awam:
 * apa artinya, mengapa terjadi, dan apa yang bisa dilakukan — tanpa mengubah
 * hasil hitung atau mengarang angka.
 */

export const ISSUE_GUIDE = Object.freeze({
  WORK_CODE_NOT_FOUND: {
    label: 'Acuan AHSP belum ditemukan',
    description: 'Baris pekerjaan ini belum punya kode AHSP yang cocok dengan katalog harga, atau kode di catatan sumber tidak ada di katalog.',
    solution: 'Lengkapi kode AHSP pada data sumber, atau isi harga satuan secara manual. Baris ini tidak masuk total agar total tidak mengarang.',
    severity: 'warning',
  },
  COEFFICIENT_UNAVAILABLE: {
    label: 'Koefisien pekerjaan kosong',
    description: 'Acuan AHSP ditemukan, tetapi data koefisien bahan/tenaga/alat untuk pekerjaan ini kosong di sumber.',
    solution: 'Lengkapi koefisien AHSP pada data sumber (sheet AHSP). Sementara itu baris tidak dapat dihitung.',
    severity: 'warning',
  },
  INCOMPLETE_ANALYSIS: {
    label: 'Analisis harga belum lengkap',
    description: 'Struktur analisis harga pekerjaan (komponen/koefisien) belum lengkap di data sumber.',
    solution: 'Lengkapi analisis harga pekerjaan pada data sumber atau gunakan harga satuan eksplisit.',
    severity: 'warning',
  },
  UNIT_PRICE_MISSING: {
    label: 'Harga satuan belum bisa dihitung',
    description: 'Harga satuan pekerjaan belum tersedia karena komponen belum berharga atau analisis belum lengkap.',
    solution: 'Lengkapi harga komponen yang belum berharga, lalu jalankan analisis ulang.',
    severity: 'warning',
  },
  PRICE_UNAVAILABLE: {
    label: 'Sebagian harga komponen belum ada',
    description: 'Sebagian komponen bahan/tenaga/alat belum memiliki harga di data sumber. Subtotal hanya menghitung komponen yang sudah berharga.',
    solution: 'Lengkapi harga komponen pada daftar komponen yang belum berharga, lalu jalankan analisis ulang.',
    severity: 'warning',
  },
  SOURCE_PRICE_INCONSISTENT: {
    label: 'Harga sumber tidak konsisten',
    description: 'Harga satuan hasil hitung ulang (koefisien × harga) berbeda dari sel harga satuan di file sumber. Calculator memakai hasil hitung ulang.',
    solution: 'Periksa sel harga satuan pada file sumber; selisih dilaporkan apa adanya dan tidak ditutupi.',
    severity: 'info',
  },
  UNIT_MISMATCH: {
    label: 'Satuan tidak sesuai',
    description: 'Satuan volume pekerjaan tidak cocok dengan satuan pada acuan AHSP.',
    solution: 'Perbaiki satuan volume pada data pekerjaan agar sesuai satuan AHSP.',
    severity: 'warning',
  },
  VOLUME_INVALID: {
    label: 'Volume tidak valid',
    description: 'Volume pekerjaan kosong atau bukan angka positif, sehingga baris tidak dapat dihitung.',
    solution: 'Isi volume dengan angka positif sesuai satuan pekerjaan.',
    severity: 'warning',
  },
  DUPLICATE_WORK_CODE: {
    label: 'Pekerjaan ganda',
    description: 'Identitas pekerjaan yang sama muncul lebih dari sekali. Setiap baris tetap dihitung terpisah dan perlu diperiksa.',
    solution: 'Gabungkan atau hapus baris ganda bila memang tidak disengaja.',
    severity: 'info',
  },
  RAB_WARNING: {
    label: 'Catatan peringatan RAB',
    description: 'Peringatan umum dari proses penyusunan RAB.',
    solution: 'Tinjau ringkasan RAB dan detail baris terkait.',
    severity: 'info',
  },
});

export function describeIssue(code) {
  const guide = ISSUE_GUIDE[code];
  if (guide) return { code, ...guide };
  return {
    code,
    label: 'Temuan data',
    description: 'Kode temuan belum memiliki penjelasan khusus.',
    solution: 'Tinjau detail baris dan data sumber.',
    severity: 'info',
  };
}

/** Daftar temuan lengkap dengan arti & solusi untuk baris RAB. */
export function describeIssues(issues) {
  return (Array.isArray(issues) ? issues : []).map(describeIssue);
}

/** Ringkas kode menjadi kalimat yang bisa dibaca, mis. "PRICE_UNAVAILABLE → Sebagian ...". */
export function explainIssues(issues) {
  const list = Array.isArray(issues) ? issues : [];
  if (!list.length) return '';
  return list.map((code) => `${code} — ${describeIssue(code).label}`).join('; ');
}

/**
 * Ubah `evidence` temuan QA (objek/array/string) menjadi teks yang mudah
 * dibaca di sel Excel, mis. "volume: 12; total: Rp1.000".
 */
export function formatEvidence(evidence) {
  if (evidence === null || evidence === undefined) return '—';
  if (typeof evidence === 'string') return evidence;
  if (typeof evidence === 'number' || typeof evidence === 'boolean') return String(evidence);
  if (Array.isArray(evidence)) {
    return evidence.map((item, index) => {
      const text = formatEvidence(item);
      return evidence.length > 1 ? `${index + 1}) ${text}` : text;
    }).join(' | ');
  }
  if (typeof evidence === 'object') {
    const entries = Object.entries(evidence).filter(([, value]) => value !== null && value !== undefined && value !== '');
    if (!entries.length) return '—';
    return entries.map(([key, value]) => {
      const label = key.replace(/_/g, ' ');
      if (typeof value === 'object') return `${label}: ${formatEvidence(value)}`;
      return `${label}: ${String(value)}`;
    }).join('; ');
  }
  return String(evidence);
}

/** Hitung kemunculan kode temuan dari daftar baris RAB dan urutkan terbanyak. */
export function summarizeIssueCodes(lines) {
  const counts = new Map();
  for (const line of Array.isArray(lines) ? lines : []) {
    for (const code of Array.isArray(line?.issues) ? line.issues : []) {
      counts.set(code, (counts.get(code) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ ...describeIssue(code), count }))
    .sort((a, b) => b.count - a.count);
}

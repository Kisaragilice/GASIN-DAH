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
  /* ------------------------- Temuan Quality Assurance ------------------------ */
  WBS_NOT_FOUND: {
    label: 'Kode pekerjaan tidak ada di katalog',
    description: 'Kode WBS yang diperiksa tidak ditemukan pada katalog pekerjaan proyek, sehingga volumenya tidak dapat dicocokkan.',
    solution: 'Periksa kembali kode WBS atau pilih pekerjaan yang tercantum di katalog.',
    severity: 'warning',
  },
  ROW_INCOMPLETE: {
    label: 'Data baris belum lengkap',
    description: 'Volume, harga satuan, atau jumlah pada baris sumber belum lengkap sehingga total baris tidak dapat direkonsiliasi.',
    solution: 'Lengkapi kolom yang kosong pada data sumber sebelum angka dipakai.',
    severity: 'warning',
  },
  VOLUME_PRICE_SCALE_MISMATCH: {
    label: 'Skala volume atau harga tidak wajar',
    description: 'Perkalian volume × harga satuan sangat berbeda dari jumlah di sumber (faktor ratusan kali), biasanya karena salah skala/desimal.',
    solution: 'Periksa satuan dan besaran volume/harga baris ini terhadap gambar atau daftar kuantitas sebelum dipakai.',
    severity: 'critical',
  },
  TOTAL_CELL_MISMATCH: {
    label: 'Jumlah tidak sama dengan volume × harga',
    description: 'Sel jumlah pada sumber tidak sama dengan hasil kali volume dan harga satuan baris tersebut.',
    solution: 'Hitung ulang jumlah dari volume × harga satuan lalu perbarui sel sumber.',
    severity: 'warning',
  },
  AHSP_REFERENCE_MISSING: {
    label: 'Acuan AHSP belum dicantumkan',
    description: 'Harga satuan baris ini belum memiliki referensi analisis harga satuan pekerjaan (AHSP), sehingga asal angkanya belum jelas.',
    solution: 'Lengkapi kode AHSP acuan pada data sumber atau minta penyusun RAB melengkapinya.',
    severity: 'warning',
  },
  PRICE_YEAR_UNKNOWN: {
    label: 'Tahun harga belum dicantumkan',
    description: 'Data harga tidak mencantumkan tahun berlaku, sehingga belum dapat dipastikan apakah harga masih terkini.',
    solution: 'Cantumkan tahun harga dan sumbernya; sementara itu pakai sebagai estimasi historis dan validasi ke harga pasar terbaru.',
    severity: 'information',
  },
  OVERHEAD_PARAMETER_MISSING: {
    label: 'Persentase overhead & profit belum ada',
    description: 'Harga satuan belum memuat komponen biaya tak langsung (overhead) dan profit, sehingga total berisiko di bawah biaya sebenarnya.',
    solution: 'Lengkapi parameter persentase overhead & profit dari acuan resmi.',
    severity: 'warning',
  },
  TAX_PARAMETER_MISSING: {
    label: 'Tarif pajak (PPN) belum ada',
    description: 'Total belum memasukkan pajak pertambahan nilai (PPN), sehingga kewajiban biaya belum tercermin.',
    solution: 'Masukkan tarif PPN sesuai ketentuan yang berlaku setelah tarif resminya tersedia.',
    severity: 'warning',
  },
  RAB_TOTAL_DIFFERS_FROM_SOURCE: {
    label: 'Total RAB berbeda dari jumlah sumber',
    description: 'Total hasil hitung ulang berbeda dari jumlah sel pada file sumber, biasanya karena baris yang tidak konsisten atau belum lengkap.',
    solution: 'Bandingkan rincian per baris dan sepakati angka final sebelum RAB disetujui.',
    severity: 'warning',
  },
  WORK_INCOMPLETE_ANALYSIS: {
    label: 'Ada pekerjaan yang belum dapat dihitung',
    description: 'Pekerjaan yang koefisien atau harganya belum lengkap tidak masuk total sehingga RAB berpotensi kurang lengkap.',
    solution: 'Lengkapi koefisien AHSP dan harga komponen untuk pekerjaan tersebut, lalu jalankan analisis ulang.',
    severity: 'warning',
  },
  PARTIAL_COST_ESTIMATE: {
    label: 'Total masih sebagian',
    description: 'Total hanya mencakup komponen yang sudah berharga; komponen tanpa harga belum masuk perhitungan.',
    solution: 'Lengkapi harga komponen yang belum tersedia sebelum RAB dipakai sebagai angka final.',
    severity: 'warning',
  },
  BUILDING_EXCEEDS_LAND: {
    label: 'Luas bangunan melebihi lahan',
    description: 'Luas bangunan pada satu lantai melebihi luas lahan sehingga rencana tidak layak secara tapak.',
    solution: 'Kurangi luas lantai dasar atau tambah lantai sesuai ketentuan tapak.',
    severity: 'critical',
  },
  STRUCTURAL_SAFETY_NOT_ASSESSED: {
    label: 'Keamanan struktur belum diperiksa',
    description: 'Hasil perhitungan ini belum memverifikasi keamanan struktur, jadi jangan dianggap aman secara struktural.',
    solution: 'Lakukan analisis struktur oleh tenaga ahli sebelum pelaksanaan konstruksi.',
    severity: 'information',
  },
  REGULATION_COMPLIANCE_NOT_ASSESSED: {
    label: 'Kepatuhan regulasi belum diperiksa',
    description: 'Kepatuhan terhadap ketentuan tata ruang (KDB/KLB) dan perizinan belum diverifikasi.',
    solution: 'Konsultasikan dengan dinas terkait sebelum mengajukan izin.',
    severity: 'information',
  },
  CLAIM_VOLUME_INVALID: {
    label: 'Volume klaim tidak valid',
    description: 'Volume yang diklaim kosong atau bukan angka positif sehingga tidak dapat diverifikasi.',
    solution: 'Sertakan volume positif pada klaim.',
    severity: 'warning',
  },
  CLAIM_VOLUME_MISMATCH: {
    label: 'Volume klaim berbeda dari data sumber',
    description: 'Volume yang diklaim berbeda dari volume pada data sumber sehingga total dapat salah.',
    solution: 'Gunakan volume yang sesuai data sumber atau jelaskan dasar perubahannya.',
    severity: 'warning',
  },
  CLAIM_TOTAL_MISMATCH: {
    label: 'Total klaim tidak sesuai hitungan',
    description: 'Total baris yang diklaim tidak sama dengan volume × harga satuan.',
    solution: 'Hitung ulang total baris dari volume × harga satuan.',
    severity: 'warning',
  },
  PROJECT_DOCUMENTS_CONTEXT: {
    label: 'Dokumen proyek menjadi konteks',
    description: 'Dokumen yang diunggah dipakai sebagai konteks pemeriksaan, bukan pembanding angka RAB.',
    solution: 'Tidak perlu tindakan; dokumen tidak mengubah angka RAB secara otomatis.',
    severity: 'information',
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

/** Ringkas temuan menjadi kalimat yang bisa dibaca (tanpa kode mesin mentah). */
export function explainIssues(issues) {
  const list = Array.isArray(issues) ? issues : [];
  if (!list.length) return '';
  return list.map((code) => describeIssue(code).label).join('; ');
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

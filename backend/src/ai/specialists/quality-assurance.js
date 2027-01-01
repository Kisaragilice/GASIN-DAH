/**
 * Quality Assurance Agent (Fase 4).
 *
 * Memeriksa hasil perencanaan, estimasi, dan skenario anggaran. Pemeriksaan
 * angka memakai hasil deterministic tools; LLM hanya menjelaskan temuan.
 *
 * Batas yang dijaga: QA TIDAK menyatakan bangunan aman secara struktural dan
 * TIDAK menyatakan kepatuhan regulasi tanpa referensi. Bila referensi tidak
 * ada, itu dilaporkan sebagai `Informational`, bukan `PASSED`.
 */
import { z } from 'zod';
import { calculateRab } from '../../construction/rab.js';
import { combineSpecialistStatus, createEnvelope, runSpecialist, SEVERITY, SPECIALIST_STATUS } from './runtime.js';
import { listWorkCatalog, resolveCostParameters, findWorkByWbs } from './knowledge.js';
import { documentSources, documentContextStats } from '../documents.js';
import { describeIssue } from '../../construction/issue-guide.js';

export const qualityAssuranceInputSchema = z.object({
  /** Program ruang dari House Planning (opsional). */
  planning: z.object({
    building_area: z.number().positive().max(100000).optional(),
    land_area: z.number().positive().max(500000).optional(),
    rooms: z.array(z.record(z.string(), z.any())).optional(),
    floors: z.number().int().min(1).max(10).optional(),
  }).strict().optional(),
  /** WBS yang diperiksa. Kosong = seluruh katalog. */
  wbs_codes: z.array(z.string().trim().min(1).max(32)).max(300).optional(),
  /** Batas anggaran untuk memeriksa kelebihan. */
  budget_limit: z.number().positive().max(1e15).optional(),
  /** Temuan dari specialist lain yang ingin diverifikasi ulang. */
  claims: z.array(z.record(z.string(), z.any())).max(50).optional(),
  /** Ringkasan dokumen unggahan proyek (Tahap 2) — konteks, bukan sumber angka. */
  documents: z.array(z.object({
    file_id: z.number().int().positive().optional(),
    file_name: z.string().min(1).max(255),
    file_type: z.string().max(120).nullable().optional(),
    extraction_status: z.string().max(32).optional(),
    extracted_chars: z.number().int().min(0).optional(),
    excerpt: z.string().max(4000).nullable().optional(),
  }).passthrough()).max(20).optional(),
}).strict();

/** Toleransi selisih pembulatan sel (Rupiah). */
const CELL_TOLERANCE = 1;
/** Rasio yang menandakan skala seribu kali salah. */
const SCALE_ERROR_FACTOR = 100;

/**
 * Panduan tindak lanjut per kode temuan. Setiap temuan wajib punya penjelasan
 * risiko, rekomendasi perbaikan, dan tindakan yang bisa dilakukan pengguna —
 * bukan hanya pesan error mentah.
 */
const FINDING_GUIDANCE = {
  WBS_NOT_FOUND: {
    risk: 'Baris pekerjaan tidak dapat ditelusuri ke katalog sehingga volumenya tidak terverifikasi.',
    recommendation: 'Gunakan kode WBS yang terdaftar di katalog RAB proyek.',
    user_action: 'Periksa kembali kode WBS pada input atau pilih pekerjaan dari katalog.',
  },
  ROW_INCOMPLETE: {
    risk: 'Volume, harga satuan, atau jumlah baris sumber tidak lengkap sehingga total tidak dapat direkonsiliasi.',
    recommendation: 'Lengkapi data sumber baris tersebut atau tandai sebagai belum dihitung.',
    user_action: 'Cek baris RAB di sumber dan isi kolom yang kosong sebelum dipakai untuk keputusan biaya.',
  },
  VOLUME_PRICE_SCALE_MISMATCH: {
    risk: 'Kesalahan skala volume/harga dapat membuat total RAB meleset hingga ratusan kali.',
    recommendation: 'Perbaiki skala volume atau harga pada sel sumber; jangan dipakai sebagai dasar keputusan biaya sebelum diperbaiki.',
    user_action: 'Verifikasi ulang satuan dan besaran volume/harga baris ini terhadap gambar/BOQ.',
  },
  TOTAL_CELL_MISMATCH: {
    risk: 'Jumlah pada sel sumber tidak sama dengan volume x harga satuan; total RAB sumber tidak konsisten.',
    recommendation: 'Hitung ulang jumlah dari volume x harga satuan dan perbarui sel sumber.',
    user_action: 'Tinjau baris yang ditandai dan konfirmasi angka mana yang benar.',
  },
  AHSP_REFERENCE_MISSING: {
    risk: 'Harga satuan tidak dapat ditelusuri ke analisis AHSP sehingga asal angka tidak jelas.',
    recommendation: 'Lengkapi kode AHSP acuan untuk baris pekerjaan tersebut.',
    user_action: 'Tambahkan referensi AHSP atau minta penyusun RAB melengkapinya.',
  },
  PRICE_YEAR_UNKNOWN: {
    risk: 'Harga tanpa tahun berlaku dapat dianggap harga pasar terkini padahal mungkin sudah usang.',
    recommendation: 'Cantumkan tahun harga dan sumber pembaruan harga bila tersedia.',
    user_action: 'Gunakan hasil sebagai estimasi historis dan validasi harga dengan survey pasar terbaru.',
  },
  OVERHEAD_PARAMETER_MISSING: {
    risk: 'Harga satuan tidak memuat Overhead & Profit sehingga total berpotensi di bawah biaya sebenarnya.',
    recommendation: 'Lengkapi parameter Overhead & Profit dari sumber resmi.',
    user_action: 'Konfirmasi persentase overhead yang berlaku sebelum menyetujui RAB.',
  },
  TAX_PARAMETER_MISSING: {
    risk: 'Total belum memasukkan pajak sehingga kewajiban biaya tidak tercermin.',
    recommendation: 'Lengkapi parameter PPN sesuai ketentuan yang berlaku.',
    user_action: 'Aktifkan perhitungan pajak setelah tarif resmi tersedia.',
  },
  RAB_TOTAL_DIFFERS_FROM_SOURCE: {
    risk: 'Total hitung ulang berbeda dari jumlah sel sumber; selisih harus dijelaskan sebelum RAB dipakai.',
    recommendation: 'Tinjau baris dengan sel sumber tidak konsisten dan sepakati angka final.',
    user_action: 'Bandingkan rincian per baris di tab RAB sebelum menyetujui.',
  },
  WORK_INCOMPLETE_ANALYSIS: {
    risk: 'Pekerjaan yang belum dapat dihitung tidak masuk total sehingga RAB berpotensi kurang lengkap.',
    recommendation: 'Lengkapi koefisien AHSP dan harga komponen untuk pekerjaan yang belum dapat dihitung.',
    user_action: 'Lihat daftar baris unavailable pada tab RAB dan lengkapi datanya.',
  },
  PARTIAL_COST_ESTIMATE: {
    risk: 'Total parsial hanya mencakup komponen berharga; komponen tanpa harga belum masuk perhitungan.',
    recommendation: 'Lengkapi harga komponen yang belum tersedia sebelum RAB dipakai sebagai angka final.',
    user_action: 'Tinjau komponen yang tercantum pada bukti temuan dan tambahkan harganya di sumber.',
  },
  PRICE_UNAVAILABLE: {
    risk: 'Sebagian komponen AHSP belum memiliki harga sehingga harga satuan tidak lengkap.',
    recommendation: 'Isi harga komponen yang belum tersedia dari sumber resmi.',
    user_action: 'Periksa daftar komponen tanpa harga dan lengkapi sebelum menyetujui RAB.',
  },
  VOLUME_INVALID: {
    risk: 'Volume tidak valid (kosong/nol/negatif) membuat pekerjaan tidak dapat dihitung.',
    recommendation: 'Isi volume pekerjaan dengan angka positif dari hasil perhitungan volume.',
    user_action: 'Perbaiki data volume pada baris terkait.',
  },
  UNIT_MISMATCH: {
    risk: 'Satuan volume tidak sesuai satuan analisis sehingga hasil kali koefisien x volume salah.',
    recommendation: 'Samakan satuan volume dengan satuan pada judul AHSP.',
    user_action: 'Ganti satuan volume sesuai satuan pekerjaan AHSP.',
  },
  CLAIM_VOLUME_MISMATCH: {
    risk: 'Volume yang diklaim berbeda dari volume sumber sehingga total dapat salah.',
    recommendation: 'Gunakan volume yang sesuai data sumber atau jelaskan dasar perubahan volume.',
    user_action: 'Konfirmasi volume yang benar terhadap gambar/BOQ.',
  },
  CLAIM_VOLUME_INVALID: {
    risk: 'Klaim volume tidak valid sehingga tidak dapat diverifikasi.',
    recommendation: 'Sertakan volume positif pada klaim.',
    user_action: 'Perbaiki input volume yang diklaim.',
  },
  CLAIM_TOTAL_MISMATCH: {
    risk: 'Total baris tidak sama dengan volume x harga satuan yang diklaim.',
    recommendation: 'Hitung ulang total baris dari volume x harga satuan.',
    user_action: 'Periksa kembali perhitungan baris tersebut.',
  },
  BUILDING_EXCEEDS_LAND: {
    risk: 'Luas bangunan melebihi luas lahan pada satu lantai; rencana tidak layak secara tapak.',
    recommendation: 'Kurangi luas lantai dasar atau tambah lantai sesuai ketentuan tapak.',
    user_action: 'Tinjau kembali program ruang dan jumlah lantai.',
  },
  STRUCTURAL_SAFETY_NOT_ASSESSED: {
    risk: 'Keamanan struktur belum diverifikasi; jangan menganggap RAB/desain aman secara struktural.',
    recommendation: 'Lakukan analisis struktur oleh tenaga ahli.',
    user_action: 'Minta review engineer sebelum pelaksanaan konstruksi.',
  },
  REGULATION_COMPLIANCE_NOT_ASSESSED: {
    risk: 'Kepatuhan regulasi (KDB/KLB/izin) belum diverifikasi.',
    recommendation: 'Periksa ketentuan tata ruang dan perizinan setempat.',
    user_action: 'Konsultasikan dengan dinas terkait sebelum mengajukan izin.',
  },
  DEFAULT: {
    risk: 'Temuan perlu ditinjau sebelum hasil dipakai untuk keputusan biaya.',
    recommendation: 'Tinjau bukti temuan dan perbaiki data terkait.',
    user_action: 'Buka detail temuan dan lakukan verifikasi manual.',
  },
};

function makeFinding({
  code, severity, message, evidence, recommendation, user_action, risk, traceable = true, category = 'proven',
}) {
  const guide = FINDING_GUIDANCE[code] || FINDING_GUIDANCE.DEFAULT;
  const friendly = describeIssue(code);
  return {
    code,
    title: friendly.label,
    label: friendly.label,
    severity,
    risk: risk || guide.risk,
    message,
    recommendation: recommendation || guide.recommendation,
    user_action: user_action || guide.user_action,
    // Setiap temuan wajib punya bukti yang bisa ditelusuri.
    evidence: evidence || null,
    traceable,
    // Pembedaan wajib: terbukti / potensi / belum terverifikasi.
    category,
  };
}

export async function computeQualityAssurance(input = {}, { db } = {}) {
  const assumptions = [];
  const missing = [];
  const warnings = [];
  const nextActions = [];
  const sources = [];
  const calculations = [];
  const findings = [];

  if (!db) {
    return createEnvelope({
      agent: 'quality_assurance',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Knowledge Engine belum tersedia sehingga pemeriksaan tidak dapat dilakukan.',
      missingInformation: ['Indeks pengetahuan belum dibangun.'],
      nextActions: ['Bangun indeks: `npm run knowledge:build`.'],
    });
  }

  const catalog = listWorkCatalog(db);
  const params = resolveCostParameters(db);

  if (catalog.length === 0) {
    return createEnvelope({
      agent: 'quality_assurance',
      status: SPECIALIST_STATUS.UNAVAILABLE,
      summary: 'Katalog pekerjaan kosong; tidak ada data untuk diperiksa.',
      missingInformation: ['Belum ada baris RAB pada `knowledge_items`.'],
    });
  }

  const scope = input.wbs_codes && input.wbs_codes.length > 0
    ? input.wbs_codes
    : catalog.map((row) => row.wbs_code).filter(Boolean);

  /* --------- 1. Konsistensi volume x harga satuan vs sel sumber -------- */
  let checkedRows = 0;
  const scaleErrors = [];
  const cellMismatches = [];
  for (const code of scope) {
    const row = findWorkByWbs(catalog, code);
    if (!row) {
      findings.push(makeFinding({
        code: 'WBS_NOT_FOUND',
        severity: SEVERITY.MEDIUM,
        message: `WBS ${code} tidak ada di katalog pekerjaan.`,
        evidence: { wbs_code: code },
      }));
      continue;
    }
    if (row.volume === null || row.unit_price_source === null || row.total_price_source === null) {
      findings.push(makeFinding({
        code: 'ROW_INCOMPLETE',
        severity: SEVERITY.MEDIUM,
        message: `${row.wbs_code} ${row.name}: volume/harga/jumlah tidak lengkap di sumber.`,
        evidence: {
          wbs_code: row.wbs_code,
          volume: row.volume,
          unit_price: row.unit_price_source,
          total: row.total_price_source,
          source: row.source,
        },
      }));
      continue;
    }

    checkedRows += 1;
    const expected = row.volume * row.unit_price_source;
    const diff = expected - row.total_price_source;
    if (Math.abs(diff) <= CELL_TOLERANCE) continue;

    const factor = row.total_price_source === 0 ? null : expected / row.total_price_source;
    const record = {
      wbs_code: row.wbs_code,
      name: row.name,
      volume: row.volume,
      unit: row.unit,
      unit_price: row.unit_price_source,
      total_source: row.total_price_source,
      total_expected: Number(expected.toFixed(2)),
      difference: Number(diff.toFixed(2)),
      factor: factor === null ? null : Number(factor.toFixed(2)),
      source: row.source,
    };

    if (factor !== null && factor >= SCALE_ERROR_FACTOR) {
      scaleErrors.push(record);
      findings.push(makeFinding({
        code: 'VOLUME_PRICE_SCALE_MISMATCH',
        severity: SEVERITY.CRITICAL,
        message: `${row.wbs_code} ${row.name}: volume x harga satuan = ${record.total_expected}, `
          + `tetapi sel sumber ${record.total_source} (rasio ~${record.factor}x). `
          + 'Kemungkinan sel volume/harga salah skala.',
        evidence: record,
      }));
    } else {
      cellMismatches.push(record);
      findings.push(makeFinding({
        code: 'TOTAL_CELL_MISMATCH',
        severity: SEVERITY.HIGH,
        message: `${row.wbs_code} ${row.name}: volume x harga satuan tidak sama dengan sel jumlah `
          + `(selisih ${record.difference}).`,
        evidence: record,
      }));
    }
  }

  calculations.push({
    step: 'qa.consistency',
    kind: 'qa.row_consistency',
    inputs: { rows: checkedRows },
    value: checkedRows,
    unit: 'baris',
    status: SPECIALIST_STATUS.COMPLETE,
  });

  /* ------- 2. Baris tanpa padanan AHSP (tidak bisa ditelusuri) -------- */
  const withoutAhsp = [];
  for (const code of scope) {
    const row = findWorkByWbs(catalog, code);
    if (row && !row.ahsp_code) {
      withoutAhsp.push({ wbs_code: row.wbs_code, name: row.name, source: row.source });
    }
  }
  if (withoutAhsp.length > 0) {
    findings.push(makeFinding({
      code: 'AHSP_REFERENCE_MISSING',
      severity: SEVERITY.HIGH,
      message: `${withoutAhsp.length} baris tidak punya kode AHSP acuan, sehingga harga satuannya `
        + 'tidak dapat ditelusuri ke analisis.',
      evidence: { rows: withoutAhsp },
    }));
  }

  /* -------- 3. Harga historis berpotensi disalahartikan --------------- */
  const hasPriceYear = catalog.some((row) => row.price_year !== null);
  if (!hasPriceYear) {
    findings.push(makeFinding({
      code: 'PRICE_YEAR_UNKNOWN',
      severity: SEVERITY.INFORMATIONAL,
      message: 'Seluruh baris memakai harga tanpa tahun berlaku tercatat. Harga ini bukan harga '
        + 'pasar terkini dan tidak boleh disajikan sebagai harga saat ini.',
      evidence: {
        rows: catalog.length,
        price_status: 'unknown',
        location: 'Kota Bandar Lampung (sumber proyek)',
      },
    }));
  }

  /* --------------- 4. Parameter biaya & kelengkapannya --------------- */
  if (params.overhead_rate === null) {
    findings.push(makeFinding({
      code: 'OVERHEAD_PARAMETER_MISSING',
      severity: SEVERITY.HIGH,
      message: 'Parameter Overhead & Profit tidak tersedia; harga satuan tidak memuat overhead.',
      evidence: { expected_parameter: 'Overhead & Profit' },
    }));
  }
  if (params.tax_rate === null) {
    findings.push(makeFinding({
      code: 'TAX_PARAMETER_MISSING',
      severity: SEVERITY.MEDIUM,
      message: 'Parameter PPN tidak tersedia; total tidak dapat memasukkan pajak.',
      evidence: { expected_parameter: 'PPN' },
    }));
  }

  /* ----------- 5. Rekonsiliasi total RAB terhadap sumber ------------ */
  const items = scope
    .map((code) => findWorkByWbs(catalog, code))
    .filter(Boolean)
    .map((row) => ({
      work_code: row.ahsp_code,
      wbs_code: row.wbs_code,
      name: row.name,
      volume: row.volume,
      unit: row.unit,
    }));

  const rab = calculateRab(db, {
    items,
    rounding: params.rounding_step ? { step: params.rounding_step, mode: 'nearest' } : null,
    reconcile: true,
    tolerateUnitMismatch: true,
  });
  calculations.push({
    step: 'qa.rab',
    kind: rab.kind,
    inputs: { items: items.length },
    value: rab.value,
    unit: 'Rp',
    status: rab.status,
  });

  const sourceTotal = items.reduce((sum, item) => {
    const row = findWorkByWbs(catalog, item.wbs_code);
    return sum + (row?.total_price_source || 0);
  }, 0);
  const totalDiff = rab.value !== null ? Number((rab.value - sourceTotal).toFixed(2)) : null;
  if (totalDiff !== null && Math.abs(totalDiff) > CELL_TOLERANCE) {
    findings.push(makeFinding({
      code: 'RAB_TOTAL_DIFFERS_FROM_SOURCE',
      severity: SEVERITY.MEDIUM,
      message: `Total hitung ulang ${rab.value} berbeda dari jumlah sel sumber ${Number(sourceTotal.toFixed(2))} `
        + `(selisih ${totalDiff}). Perbedaan berasal dari sel sumber yang tidak konsisten dengan `
        + 'koefisien x harga, dan dari baris yang tidak dapat dihitung.',
      evidence: {
        computed_total: rab.value,
        source_total: Number(sourceTotal.toFixed(2)),
        difference: totalDiff,
        computed_status: rab.status,
        counts: rab.extra?.counts ?? null,
      },
    }));
  }

  /* ------------------ 6. Pekerjaan yang belum lengkap ---------------- */
  const unavailable = (rab.components || []).filter((line) => line.status === SPECIALIST_STATUS.UNAVAILABLE);
  if (unavailable.length > 0) {
    findings.push(makeFinding({
      code: 'WORK_INCOMPLETE_ANALYSIS',
      severity: SEVERITY.HIGH,
      message: `${unavailable.length} pekerjaan belum dapat dihitung (analisis AHSP atau harga tidak lengkap).`,
      evidence: {
        rows: unavailable.slice(0, 30).map((line) => ({
          wbs_code: line.wbs_code || null,
          name: line.name || null,
          issues: line.issues || [],
          missing_components: (line.missing_components || []).slice(0, 10),
        })),
        truncated: unavailable.length > 30,
      },
    }));
  }

  // Baris parsial: sebagian komponen berharga, sebagian belum. Jangan
  // disamakan dengan baris unavailable, dan sebutkan komponen yang kurang.
  const partialRows = (rab.components || []).filter((line) => line.status === SPECIALIST_STATUS.PARTIAL);
  if (partialRows.length > 0) {
    findings.push(makeFinding({
      code: 'PARTIAL_COST_ESTIMATE',
      severity: SEVERITY.MEDIUM,
      message: `${partialRows.length} pekerjaan dihitung parsial karena sebagian komponen AHSP belum memiliki harga; `
        + 'total baris hanya mencakup komponen yang berharga.',
      evidence: {
        rows: partialRows.slice(0, 30).map((line) => ({
          wbs_code: line.wbs_code || null,
          name: line.name || null,
          unit_price: line.unit_price,
          total: line.total,
          partial_reason: line.partial_reason || null,
          missing_price_count: line.missing_price_count || 0,
          missing_components: (line.missing_components || []).slice(0, 10),
          issues: line.issues || [],
        })),
        truncated: partialRows.length > 30,
      },
      user_action: 'Lengkapi harga komponen yang tercantum pada bukti temuan sebelum menyetujui RAB.',
    }));
  }

  const invalidVolume = (rab.components || []).filter((line) => (line.issues || []).includes('VOLUME_INVALID'));
  if (invalidVolume.length > 0) {
    findings.push(makeFinding({
      code: 'VOLUME_INVALID',
      severity: SEVERITY.HIGH,
      message: `${invalidVolume.length} baris memiliki volume tidak valid sehingga tidak dapat dihitung.`,
      evidence: {
        rows: invalidVolume.slice(0, 20).map((line) => ({
          wbs_code: line.wbs_code || null,
          name: line.name || null,
          volume: line.volume,
        })),
      },
    }));
  }

  /* ---------- 7. Satuan & konsistensi baris yang dihitung ----------- */
  const unitIssues = (rab.components || []).filter((line) => (line.issues || []).includes('UNIT_MISMATCH'));
  if (unitIssues.length > 0) {
    findings.push(makeFinding({
      code: 'UNIT_MISMATCH',
      severity: SEVERITY.HIGH,
      message: `${unitIssues.length} baris memakai satuan volume yang tidak sesuai satuan analisisnya.`,
      evidence: { rows: unitIssues.map((line) => ({ wbs_code: line.wbs_code, unit: line.unit })) },
    }));
  }

  /* -------------------- 8. Perencanaan: kelengkapan ----------------- */
  if (input.planning) {
    const planning = input.planning;
    if (planning.building_area && planning.land_area) {
      const ratio = planning.building_area / planning.land_area;
      if (ratio > 1 && (planning.floors ?? 1) <= 1) {
        findings.push(makeFinding({
          code: 'BUILDING_EXCEEDS_LAND',
          severity: SEVERITY.HIGH,
          message: `Luas bangunan ${planning.building_area} m2 melebihi luas lahan ${planning.land_area} m2 `
            + 'pada satu lantai.',
          evidence: { building_area: planning.building_area, land_area: planning.land_area, floors: planning.floors ?? 1 },
        }));
      }
    } else if (!planning.building_area) {
      missing.push('Luas bangunan belum diberikan; pemeriksaan tapak tidak dapat dilakukan.');
    }
    if (!planning.rooms || planning.rooms.length === 0) {
      missing.push('Program ruang belum diberikan; kelengkapan kebutuhan ruang tidak diperiksa.');
    }
  } else {
    missing.push('Tidak ada data perencanaan yang dikirim; pemeriksaan terbatas pada data RAB.');
  }

  /* -------------------- 9. Batas yang tidak dinilai ----------------- */
  findings.push(makeFinding({
    code: 'STRUCTURAL_SAFETY_NOT_ASSESSED',
    severity: SEVERITY.INFORMATIONAL,
    message: 'Stabilitas dan keamanan struktur TIDAK dinilai. Diperlukan analisis struktur oleh tenaga ahli.',
    evidence: { reason: 'Tidak ada data struktur (dimensi tulangan, mutu beton, pembebanan) di Knowledge Engine.' },
  }));
  findings.push(makeFinding({
    code: 'REGULATION_COMPLIANCE_NOT_ASSESSED',
    severity: SEVERITY.INFORMATIONAL,
    message: 'Kepatuhan regulasi (KDB/KLB/izin) TIDAK dinyatakan. Tidak ada referensi wilayah di Knowledge Engine.',
    evidence: { reason: 'Tidak ada dokumen regulasi wilayah pada indeks.' },
  }));

  /* --------------------- 10. Klaim pihak lain ---------------------- */
  // Klaim diperiksa terhadap angka tool:
  // - Klaim berisi `total`/`unit_price` (mis. hasil RAB take-off proyek)
  //   diverifikasi aritmetikanya (volume x harga satuan = total) dan status
  //   kelengkapannya, BUKAN dibandingkan ke volume katalog referensi karena
  //   volume proyek memang diturunkan dari data proyek, bukan dari katalog.
  // - Klaim lama yang hanya berisi `wbs_code` + `volume` tetap dibandingkan
  //   ke volume sumber katalog seperti perilaku sebelumnya.
  const verifiedClaims = [];
  for (const claim of input.claims || []) {
    const wbs = claim.wbs_code ? String(claim.wbs_code) : null;
    const row = wbs ? findWorkByWbs(catalog, wbs) : null;
    const claimedVolume = Number(claim.volume);
    const isProjectClaim = claim.source === 'project_takeoff'
      || claim.unit_price !== undefined || claim.total !== undefined || claim.status !== undefined;

    if (!Number.isFinite(claimedVolume) || claimedVolume <= 0) {
      verifiedClaims.push({
        claim,
        verdict: 'mismatch',
        note: 'Volume klaim tidak valid (harus angka positif).',
      });
      findings.push(makeFinding({
        code: 'CLAIM_VOLUME_INVALID',
        severity: SEVERITY.HIGH,
        message: `Klaim ${wbs || 'tanpa WBS'}: volume ${claim.volume ?? 'kosong'} tidak valid.`,
        evidence: { wbs_code: wbs, claimed: claim.volume ?? null },
      }));
      continue;
    }

    if (isProjectClaim) {
      const notes = [];
      let verdict = 'match';
      if (claim.status === 'unavailable') {
        verdict = 'unavailable';
        notes.push('Baris berstatus unavailable sehingga tidak masuk total.');
      } else if (claim.status === 'partial') {
        verdict = 'partial';
        notes.push(
          `Baris dihitung parsial${claim.missing_price_count ? ` (${claim.missing_price_count} komponen belum berharga)` : ''}; `
          + 'harga satuan hanya mencakup komponen yang tersedia.',
        );
      }
      const unitPrice = Number(claim.unit_price);
      const total = Number(claim.total);
      if (claim.unit_price !== null && claim.unit_price !== undefined
        && claim.total !== null && claim.total !== undefined
        && Number.isFinite(unitPrice) && Number.isFinite(total)) {
        const expected = claimedVolume * unitPrice;
        if (Math.abs(expected - total) > CELL_TOLERANCE) {
          verdict = 'mismatch';
          notes.push(`Total ${total} tidak sama dengan volume x harga satuan (${Number(expected.toFixed(2))}).`);
          findings.push(makeFinding({
            code: 'CLAIM_TOTAL_MISMATCH',
            severity: SEVERITY.HIGH,
            message: `Klaim ${wbs || claim.name || 'pekerjaan'}: total ${total} berbeda dari volume x harga satuan ${Number(expected.toFixed(2))}.`,
            evidence: {
              wbs_code: wbs,
              volume: claimedVolume,
              unit_price: unitPrice,
              claimed_total: total,
              expected_total: Number(expected.toFixed(2)),
            },
          }));
        } else {
          notes.push('Aritmetika volume x harga satuan = total konsisten.');
        }
      }
      if (wbs && !row) {
        notes.push('WBS tidak ada di katalog referensi; verifikasi hanya aritmetika baris klaim.');
      }
      verifiedClaims.push({ claim, verdict, note: notes.join(' ') || 'Klaim konsisten.' });
      continue;
    }

    if (!row) {
      verifiedClaims.push({
        claim,
        verdict: 'unverifiable',
        note: 'Tidak ada baris katalog yang bisa dipakai sebagai pembanding.',
      });
      continue;
    }
    const verdict = row.volume !== null
      ? (Math.abs(claimedVolume - row.volume) <= 0.001 ? 'match' : 'mismatch')
      : 'unverifiable';
    verifiedClaims.push({
      claim,
      verdict,
      note: verdict === 'match'
        ? 'Volume klaim sama dengan volume sumber.'
        : verdict === 'mismatch'
          ? `Volume klaim ${claimedVolume} berbeda dari sumber ${row.volume}.`
          : 'Volume klaim tidak dapat dibandingkan.',
    });
    if (verdict === 'mismatch') {
      findings.push(makeFinding({
        code: 'CLAIM_VOLUME_MISMATCH',
        severity: SEVERITY.HIGH,
        message: `Klaim volume ${wbs} (${claimedVolume}) tidak sama dengan sumber (${row.volume}).`,
        evidence: { wbs_code: wbs, claimed: claimedVolume, source: row.volume },
      }));
    }
  }

  /* --------------------------- ringkasan --------------------------- */
  const bySeverity = Object.fromEntries(Object.values(SEVERITY).map((sev) => [sev, 0]));
  for (const finding of findings) bySeverity[finding.severity] = (bySeverity[finding.severity] || 0) + 1;

  const criticalOrHigh = bySeverity[SEVERITY.CRITICAL] + bySeverity[SEVERITY.HIGH];
  const status = findings.length === 0
    ? SPECIALIST_STATUS.COMPLETE
    : (bySeverity[SEVERITY.CRITICAL] > 0
      ? SPECIALIST_STATUS.PARTIAL
      : SPECIALIST_STATUS.COMPLETE);

  if (bySeverity[SEVERITY.CRITICAL] > 0) {
    nextActions.push(
      `${bySeverity[SEVERITY.CRITICAL]} temuan Critical harus diselesaikan sebelum hasil dipakai untuk keputusan biaya.`,
    );
  }
  if (withoutAhsp.length > 0) {
    nextActions.push('Lengkapi kode AHSP acuan agar harga satuan baris tersebut dapat ditelusuri.');
  }
  if (unavailable.length > 0) {
    nextActions.push('Lengkapi koefisien/harga untuk pekerjaan yang belum dapat dihitung.');
  }

  const documents = Array.isArray(input.documents) ? input.documents : [];
  const docStats = documentContextStats(documents);
  if (documents.length > 0) {
    assumptions.push(
      `${docStats.extracted} dari ${docStats.total} dokumen proyek memiliki teks terbaca; `
      + 'dokumen menjadi konteks pemeriksaan, bukan pembanding angka.',
    );
    for (const source of documentSources(documents)) sources.push(source);
    findings.push(makeFinding({
      code: 'PROJECT_DOCUMENTS_CONTEXT',
      severity: SEVERITY.INFORMATIONAL,
      message: documents.length > 0
        ? `${documents.length} dokumen proyek tersedia sebagai konteks (${docStats.extracted} terbaca teksnya). `
          + 'Isi dokumen tidak dipakai otomatis untuk mengubah angka RAB.'
        : 'Tidak ada dokumen proyek.',
      evidence: {
        files: documents.map((doc) => ({
          file_id: doc.file_id ?? null,
          file_name: doc.file_name,
          extraction_status: doc.extraction_status || 'pending',
          extracted_chars: doc.extracted_chars ?? 0,
        })),
      },
      category: 'informational',
    }));
  }

  assumptions.push('Pemeriksaan memakai data RAB proyek referensi sebagai dasar pembanding.');
  assumptions.push('Toleransi selisih sel 1 Rupiah untuk pembulatan; rasio >100x ditandai Critical.');
  sources.push({
    kind: 'knowledge_document',
    id: 'proyek_sekolah_bandar_lampung',
    label: 'RAB Gedung Sekolah — Kota Bandar Lampung',
    detail: { sheets: ['RAB', 'AHSP', 'volumee', 'Parameter'], price_status: 'unknown' },
  });

  const summary = [
    `Diperiksa ${checkedRows} baris.`,
    `${findings.length} temuan: ${bySeverity[SEVERITY.CRITICAL]} Critical, ${bySeverity[SEVERITY.HIGH]} High, `
      + `${bySeverity[SEVERITY.MEDIUM]} Medium, ${bySeverity[SEVERITY.LOW]} Low, `
      + `${bySeverity[SEVERITY.INFORMATIONAL]} Informational.`,
    'Keamanan struktur dan kepatuhan regulasi tidak dinilai.',
  ].join(' ');

  return createEnvelope({
    agent: 'quality_assurance',
    status: criticalOrHigh > 0 ? SPECIALIST_STATUS.PARTIAL : status,
    summary,
    result: {
      findings,
      findings_by_severity: bySeverity,
      checked_rows: checkedRows,
      scope_rows: scope.length,
      scale_errors: scaleErrors,
      cell_mismatches: cellMismatches,
      rows_without_ahsp: withoutAhsp,
      unavailable_rows: unavailable.length,
      rab_recalculation: {
        computed_total: rab.value,
        source_total: Number(sourceTotal.toFixed(2)),
        difference: totalDiff,
        status: rab.status,
        counts: rab.extra?.counts ?? null,
      },
      claims: verifiedClaims,
      documents: documents.map((doc) => ({
        file_id: doc.file_id ?? null,
        file_name: doc.file_name,
        extraction_status: doc.extraction_status || 'pending',
        extracted_chars: doc.extracted_chars ?? 0,
      })),
      not_assessed: ['STRUCTURAL_SAFETY_NOT_ASSESSED', 'REGULATION_COMPLIANCE_NOT_ASSESSED'],
    },
    assumptions,
    missingInformation: missing,
    warnings,
    sources,
    nextActions,
    calculations,
  });
}

export async function runQualityAssurance({ input = {}, llm, narrate, db } = {}) {
  const parsed = qualityAssuranceInputSchema.parse(input);
  return runSpecialist({
    agent: 'quality_assurance',
    compute: (valid) => computeQualityAssurance(valid, { db }),
    inputs: parsed,
    llm,
    narrate,
  });
}

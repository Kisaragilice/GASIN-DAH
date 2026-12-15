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
}).strict();

/** Toleransi selisih pembulatan sel (Rupiah). */
const CELL_TOLERANCE = 1;
/** Rasio yang menandakan skala seribu kali salah. */
const SCALE_ERROR_FACTOR = 100;

function makeFinding({ code, severity, message, evidence, traceable = true }) {
  return {
    code,
    severity,
    message,
    // Setiap temuan wajib punya bukti yang bisa ditelusuri.
    evidence: evidence || null,
    traceable,
    // Pembedaan wajib: terbukti / potensi / belum terverifikasi.
    category: 'proven',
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
        })),
        truncated: unavailable.length > 30,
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
  // Klaim diperiksa hanya bila bisa dibandingkan ke angka tool.
  const verifiedClaims = [];
  for (const claim of input.claims || []) {
    const wbs = claim.wbs_code ? String(claim.wbs_code) : null;
    const row = wbs ? findWorkByWbs(catalog, wbs) : null;
    if (!row) {
      verifiedClaims.push({
        claim,
        verdict: 'unverifiable',
        note: 'Tidak ada baris katalog yang bisa dipakai sebagai pembanding.',
      });
      continue;
    }
    const claimedVolume = Number(claim.volume);
    const verdict = Number.isFinite(claimedVolume) && row.volume !== null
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

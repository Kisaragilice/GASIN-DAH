/**
 * Structural Design Engine — baja dan sambungan berdasarkan rumus SNI 1729:2020.
 *
 * Semua properti penampang, mutu baja, dimensi, dan gaya desain WAJIB berasal
 * dari input eksplisit. Tidak ada katalog profil yang dikarang di sini: bila
 * properti belum ada, hasil berstatus `requires_data`. Hasil bukan sertifikasi
 * kepatuhan SNI dan tetap perlu ditinjau engineer penanggung jawab.
 */
import {
  DESIGN_CODES,
  SNI1729,
  STANDARD_NOTE,
  positive,
  r,
  requireFields,
} from './standards.js';

function missing(element, fields, input, extra = {}) {
  const required = fields.map((field) => `input.${field}`);
  return {
    element,
    status: 'requires_data',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input || {},
    outputs: null,
    formulas: [],
    assumptions: [],
    warnings: ['Parameter baja wajib belum lengkap; perhitungan tidak dijalankan agar tidak mengarang data teknis.'],
    issues: [{ severity: 'warning', code: 'REQUIRED_DATA_MISSING', message: 'Data desain baja belum lengkap.', required_data: required }],
    required_data: required,
    trace: [],
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_evaluated',
    ...extra,
  };
}

function checkRequired(input, fields, element, extra = {}) {
  const miss = [];
  for (const field of fields) {
    const value = input?.[field];
    if (value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value))) {
      miss.push(field);
    }
  }
  return miss.length ? missing(element, miss, input, extra) : null;
}

function toSteelParams(input) {
  return {
    E: Number(input.E_kPa) / 1000, // MPa
    Fy: Number(input.Fy_kPa) / 1000,
    Fu: Number(input.Fu_kPa) / 1000,
    A: Number(input.A_m2) * 1e6, // mm2
    Ix: Number(input.Ix_m4) * 1e12, // mm4
    Sx: Number(input.Sx_m3) * 1e9, // mm3
    Zx: Number(input.Zx_m3) * 1e9, // mm3
    ry: Number(input.ry_m) * 1000, // mm
    rts: Number(input.rts_m ?? input.ry_m) * 1000,
    J: Number(input.J_m4 ?? 0) * 1e12,
    Cw: Number(input.Cw_m6 ?? 0) * 1e18,
    ho: Number(input.ho_m ?? input.depth_m) * 1000,
    d: Number(input.depth_m) * 1000,
    bf: Number(input.bf_m) * 1000,
    tf: Number(input.tf_m) * 1000,
    tw: Number(input.tw_m) * 1000,
  };
}

function flexureCapacityMPa({ E, Fy, Zx, Sx, J, rts, ho, ry, d, bf, tf, tw, Lb_mm, Cb = 1.0, c = 1.0 }) {
  const lambdaF = bf / (2 * tf);
  const lambdaPf = 0.38 * Math.sqrt(E / Fy);
  const lambdaRf = 1.0 * Math.sqrt(E / Fy);
  const h = Math.max(1, d - 2 * tf);
  const lambdaW = h / tw;
  const lambdaPw = 3.76 * Math.sqrt(E / Fy);

  const Mp = Fy * Zx; // N*mm
  const Mr = 0.7 * Fy * Sx; // N*mm (Lr boundary)
  const Lp = 1.76 * ry * Math.sqrt(E / Fy);
  const ratio = J / (Sx * ho);
  const Lr = 1.95 * rts * (E / (0.7 * Fy)) * Math.sqrt(ratio + Math.sqrt(ratio * ratio + 6.76 * (0.7 * Fy / E) ** 2));

  const compactFlange = lambdaF <= lambdaPf;
  const compactWeb = lambdaW <= lambdaPw;
  let flangeClass = compactFlange ? 'compact' : (lambdaF <= lambdaRf ? 'noncompact' : 'slender');
  let webClass = compactWeb ? 'compact' : 'noncompact';
  let Mn = Mp;
  let regime = 'plastic';
  let Fcr = null;
  let ltb = null;

  if (compactFlange && compactWeb) {
    if (Lb_mm <= Lp) {
      Mn = Mp;
      regime = 'plastic (Lb <= Lp)';
    } else if (Lb_mm <= Lr) {
      const slope = (Mp - Mr) * (Lb_mm - Lp) / (Lr - Lp);
      Mn = Math.min(Mp, Cb * (Mp - slope));
      regime = 'inelastic LTB (Lp < Lb <= Lr)';
    } else {
      Fcr = Cb * Math.PI ** 2 * E / (Lb_mm / rts) ** 2 * Math.sqrt(1 + 0.078 * c * J / (Sx * ho) * (Lb_mm / rts) ** 2);
      Mn = Math.min(Mp, Fcr * Sx);
      regime = 'elastic LTB (Lb > Lr)';
    }
    ltb = { Lp_mm: Lp, Lr_mm: Lr, regime };
  } else {
    // Penampang tidak kompak: pakai batas leleh/Flange local buckling F3 secara konservatif, LTB tetap dicek.
    const Fl = Fy - 0.3 * Fy * (lambdaF - lambdaPf) / Math.max(1e-9, lambdaRf - lambdaPf);
    const MnLocalFlange = compactFlange ? Mp : (lambdaF <= lambdaRf ? Math.min(Mp, Fl * Sx) : Math.min(Mp, 0.9 * 0.76 * E / (lambdaF * lambdaF) * Sx));
    const LpF = 1.1 * ry * Math.sqrt(E / Fy);
    let MnLtb;
    if (Lb_mm <= LpF) MnLtb = Mp;
    else if (Lb_mm <= Lr) MnLtb = Cb * Math.min(Mp, Mp - (Mp - Mr) * (Lb_mm - LpF) / Math.max(1e-9, Lr - LpF));
    else {
      Fcr = Cb * Math.PI ** 2 * E / (Lb_mm / rts) ** 2 * Math.sqrt(1 + 0.078 * c * J / (Sx * ho) * (Lb_mm / rts) ** 2);
      MnLtb = Math.min(Mp, Fcr * Sx);
    }
    Mn = Math.min(MnLocalFlange, MnLtb);
    regime = compactFlange ? 'noncompact web' : `flange ${flangeClass}; LTB dicek`;
    ltb = { Lp_mm: Lp, Lr_mm: Lr, Lp_fnm_mm: LpF, regime: 'noncompact_section_conservative' };
  }

  return {
    phiMn_kN_m: SNI1729.phi_flexure * Mn / 1e6,
    Mp_kN_m: Mp / 1e6,
    Mr_kN_m: Mr / 1e6,
    Lp_mm: Lp,
    Lr_mm: Lr,
    lambda_f: lambdaF,
    lambda_pf: lambdaPf,
    lambda_rf: lambdaRf,
    lambda_w: lambdaW,
    lambda_pw: lambdaPw,
    flange_class: flangeClass,
    web_class: webClass,
    regime,
    Cb,
    Fcr_MPa: Fcr,
    ltb,
  };
}

/* ------------------------------- Balok baja ------------------------------- */

export function designSteelBeam(input = {}) {
  const required = [
    'E_kPa', 'Fy_kPa', 'A_m2', 'Ix_m4', 'Sx_m3', 'Zx_m3', 'ry_m', 'rts_m',
    'J_m4', 'Cw_m6', 'depth_m', 'bf_m', 'tf_m', 'tw_m', 'ho_m',
    'Lb_m', 'Mu_kN_m', 'Vu_kN',
  ];
  const base = checkRequired(input, required, 'steel_beam');
  if (base) return base;
  const p = toSteelParams(input);
  if (!(p.Zx > 0) || !(p.Sx > 0) || !(p.ry > 0) || !(p.d > 0) || !(p.bf > 0) || !(p.tf > 0) || !(p.tw > 0)) {
    return missing('steel_beam', ['Sx_m3', 'Zx_m3', 'ry_m', 'rts_m', 'depth_m', 'bf_m', 'tf_m', 'tw_m'], input);
  }
  const Mu = Math.abs(Number(input.Mu_kN_m));
  const Vu = Math.abs(Number(input.Vu_kN));
  const Lb_mm = Math.max(0, Number(input.Lb_m) * 1000);
  const Cb = Number(input.Cb ?? 1.0);
  const flex = flexureCapacityMPa({ ...p, Lb_mm, Cb });
  const flexUtil = Mu / Math.max(flex.phiMn_kN_m, 1e-9);

  // Geser SNI 1729 G2/G3 (tanpa pengaku: kv=5, Aw=d*tw)
  const Aw = p.d * p.tw;
  const hOverTw = Math.max(1, p.d - 2 * p.tf) / p.tw;
  const kv = Number(input.kv ?? 5.0);
  const limit1 = 1.10 * Math.sqrt(kv * p.E / p.Fy);
  const limit2 = 1.37 * Math.sqrt(kv * p.E / p.Fy);
  let Cv1;
  let shearRegime;
  if (hOverTw <= limit1) { Cv1 = 1; shearRegime = 'yielding'; }
  else if (hOverTw <= limit2) { Cv1 = limit1 / hOverTw; shearRegime = 'inelastic web buckling'; }
  else { Cv1 = 1.51 * kv * p.E / (hOverTw * hOverTw * p.Fy); shearRegime = 'elastic web buckling'; }
  const phiVn_kN = SNI1729.phi_shear * 0.6 * p.Fy * Aw * Cv1 / 1000;
  const shearUtil = Vu / Math.max(phiVn_kN, 1e-9);

  const issues = [];
  const warnings = [];
  const trace = [
    { step: 'classification', formula: 'λf=bf/(2tf), λw=(d-2tf)/tw', ...flex },
    { step: 'flexure', formula: 'φMn = 0.90 · Mn (AISC F2/F3 equivalent SNI 1729)', Mu_kN_m: Mu, phiMn_kN_m: r(flex.phiMn_kN_m, 3), utilization: r(flexUtil, 4) },
    { step: 'shear', formula: 'φVn = 1.0 · 0.6 Fy · d · tw · Cv1', Vu_kN: Vu, phiVn_kN: r(phiVn_kN, 3), Cv1: r(Cv1, 5), regime: shearRegime, utilization: r(shearUtil, 4) },
  ];
  if (flex.flange_class === 'noncompact' || flex.flange_class === 'slender' || flex.web_class !== 'compact') {
    warnings.push(`Penampang tidak kompak (flange ${flex.flange_class}, web ${flex.web_class}); kapasitas memakai batas lokal konservatif.`);
  }
  if (flexUtil > 1) issues.push({ severity: 'error', code: 'STEEL_FLEXURE_CAPACITY_EXCEEDED', message: 'φMn balok baja lebih kecil dari momen desain.' });
  if (shearUtil > 1) issues.push({ severity: 'error', code: 'STEEL_SHEAR_CAPACITY_EXCEEDED', message: 'φVn balok baja lebih kecil dari gaya geser desain.' });

  let deflection = { status: 'not_evaluated', note: 'Bentang/beban layan/limit lendutan tidak diberikan.' };
  if (input.span_m && input.service_load_kN_m) {
    const L = Number(input.span_m);
    const w = Number(input.service_load_kN_m); // kN/m = N/mm
    const deltaMm = (5 * w * (L * 1000) ** 4) / (384 * p.E * p.Ix);
    if (input.deflection_limit_mm || input.deflection_limit_ratio) {
      const limitMm = input.deflection_limit_mm
        ? Number(input.deflection_limit_mm)
        : (L * 1000) / Number(input.deflection_limit_ratio);
      const ok = deltaMm <= limitMm;
      deflection = {
        status: 'calculated',
        method: 'Lendutan elastis balok sederhana beban terbagi rata (5wL⁴/384EI)',
        service_load_kN_m: w,
        span_m: L,
        deflection_mm: r(deltaMm, 3),
        limit_mm: r(limitMm, 3),
        limit_basis: input.deflection_limit_mm ? 'eksplisit' : `L/${input.deflection_limit_ratio}`,
        ratio: r(deltaMm / limitMm, 4),
        ok,
      };
      if (!ok) issues.push({ severity: 'error', code: 'STEEL_DEFLECTION_EXCEEDED', message: 'Lendutan layan melebihi batas.' });
      trace.push({ step: 'deflection', formula: 'δ = 5wL⁴/(384 E Ix)', ...deflection });
    } else {
      deflection = {
        status: 'requires_limit',
        deflection_mm: r(deltaMm, 3),
        required_data: ['deflection_limit_mm atau deflection_limit_ratio'],
        note: 'Lendutan terhitung, tetapi batas layan wajib diberikan eksplisit.',
      };
    }
  } else {
    warnings.push('Lendutan tidak dihitung: isi span_m, service_load_kN_m, dan batas lendutan eksplisit.');
  }

  const strengthOk = flexUtil <= 1 && shearUtil <= 1;
  const deflectionFailed = deflection.status === 'calculated' && !deflection.ok;
  const deflectionMissing = deflection.status === 'requires_limit' || deflection.status === 'not_evaluated';
  const status = !strengthOk || deflectionFailed
    ? 'design_check_failed'
    : (deflectionMissing ? 'requires_data' : 'calculated');
  const requiredData = deflection.status === 'requires_limit'
    ? ['deflection_limit_mm atau deflection_limit_ratio']
    : (deflection.status === 'not_evaluated'
      ? ['span_m', 'service_load_kN_m', 'deflection_limit_mm atau deflection_limit_ratio']
      : []);
  return {
    element: 'steel_beam',
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      section: { depth_mm: p.d, bf_mm: p.bf, tf_mm: p.tf, tw_mm: p.tw, A_mm2: p.A, Ix_mm4: p.Ix, Sx_mm3: p.Sx, Zx_mm3: p.Zx },
      flexure: {
        Mu_kN_m: Mu,
        Mn_kN_m: r(flex.Mp_kN_m, 3),
        phiMn_kN_m: r(flex.phiMn_kN_m, 3),
        utilization: r(flexUtil, 4),
        ok: flexUtil <= 1,
        ...flex,
      },
      shear: {
        Vu_kN: Vu,
        Aw_mm2: r(Aw, 1),
        h_over_tw: r(hOverTw, 3),
        Cv1: r(Cv1, 5),
        regime: shearRegime,
        phiVn_kN: r(phiVn_kN, 3),
        utilization: r(shearUtil, 4),
        ok: shearUtil <= 1,
      },
      deflection,
    },
    formulas: trace,
    assumptions: [
      `Properti penampang dari input eksplisit (bukan katalog): E=${input.E_kPa} kPa, Fy=${input.Fy_kPa} kPa.`,
      'Balok sederhana satu bentang; momen dan geser maksimum dari analisis/beban yang diberikan.',
      'Cb diberikan atau 1.0; tanpa pengaku web (kv=5).',
    ],
    warnings,
    issues,
    required_data: requiredData,
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

/* ---------------------------------- Kolom --------------------------------- */

export function designSteelColumn(input = {}) {
  const required = [
    'E_kPa', 'Fy_kPa', 'A_m2', 'rx_m', 'ry_m', 'Kx', 'Ky', 'Lx_m', 'Ly_m', 'Pu_kN',
  ];
  const base = checkRequired(input, required, 'steel_column');
  if (base) return base;
  const E = Number(input.E_kPa) / 1000;
  const Fy = Number(input.Fy_kPa) / 1000;
  const A = Number(input.A_m2) * 1e6;
  const rx = Number(input.rx_m) * 1000;
  const ry = Number(input.ry_m) * 1000;
  const Kx = Number(input.Kx);
  const Ky = Number(input.Ky);
  const Lx = Number(input.Lx_m) * 1000;
  const Ly = Number(input.Ly_m) * 1000;
  const KLrX = Kx * Lx / rx;
  const KLrY = Ky * Ly / ry;
  const controlling = KLrX >= KLrY ? 'x' : 'y';
  const KLr = Math.max(KLrX, KLrY);
  const Fe = Math.PI ** 2 * E / (KLr * KLr);
  const Fcr = Fe >= 0.44 * Fy ? (0.658 ** (Fy / Fe)) * Fy : 0.877 * Fe;
  const Pn = Fcr * A / 1000; // kN
  const phiPn = SNI1729.phi_compression * Pn;
  const Pu = Math.abs(Number(input.Pu_kN));
  const axialUtil = Pu / Math.max(phiPn, 1e-9);
  const warnings = [];
  const issues = [];
  const trace = [
    { step: 'slenderness', formula: 'KL/r per sumbu; sumbu terkontrol = maks', KLr_x: r(KLrX, 3), KLr_y: r(KLrY, 3), controlling_axis: controlling, KLr: r(KLr, 3) },
    { step: 'compression', formula: 'Fe=π²E/(KL/r)²; Fcr=0.658^(Fy/Fe)Fy bila Fe≥0.44Fy, else 0.877Fe; φPn=0.90 Fcr A', Fe_MPa: r(Fe, 3), Fcr_MPa: r(Fcr, 3), Pn_kN: r(Pn, 3), phiPn_kN: r(phiPn, 3), utilization: r(axialUtil, 4) },
  ];
  if (KLr > 200) {
    warnings.push(`Kelangsingan KL/r=${r(KLr, 1)} melebihi 200 (batas rekomendasi SNI 1729 E2); periksa ulang.`);
  }
  if (axialUtil > 1) issues.push({ severity: 'error', code: 'STEEL_COMPRESSION_CAPACITY_EXCEEDED', message: 'φPn kolom baja lebih kecil dari beban aksial desain.' });

  let combined = { status: 'not_evaluated', note: 'Momen tidak diberikan; interaksi aksial-lentur belum diperiksa.' };
  const MuX = Math.abs(Number(input.Mu_kN_m || 0));
  const MuY = Math.abs(Number(input.Muy_kN_m || 0));
  if (MuX > 0 || MuY > 0) {
    const Mcx = positive(input.phiMnx_kN_m);
    const Mcy = positive(input.phiMny_kN_m);
    if (!Mcx || (MuY > 0 && !Mcy)) {
      return {
        ...missing('steel_column', ['phiMnx_kN_m', 'phiMny_kN_m (atau kapasitas lentur terfaktor)'], input, {
          outputs: { axial: { phiPn_kN: r(phiPn, 3), utilization: r(axialUtil, 4), ok: axialUtil <= 1 } },
        }),
      };
    }
    const Pr = axialUtil;
    const Mrx = MuX / Mcx;
    const Mry = MuY / (Mcy || Infinity);
    const interaction = Pr >= 0.2 ? Pr + (8 / 9) * (Mrx + Mry) : Pr / 2 + (Mrx + Mry);
    const ok = interaction <= 1;
    combined = {
      status: 'calculated',
      formula: 'H1-1a/b SNI 1729: Pr/Pc + 8/9(Mrx/Mcx+Mry/Mcy) ≤ 1 bila Pr/Pc ≥ 0.2; else Pr/(2Pc)+(Mrx/Mcx+Mry/Mcy) ≤ 1',
      Pu_kN: Pu,
      Mu_x_kN_m: MuX,
      Mu_y_kN_m: MuY,
      phiMnx_kN_m: Mcx,
      phiMny_kN_m: Mcy,
      Pr_over_Pc: r(Pr, 4),
      Mrx_over_Mcx: r(Mrx, 4),
      Mry_over_Mcy: Number.isFinite(Mry) ? r(Mry, 4) : null,
      interaction: r(interaction, 4),
      ok,
    };
    trace.push({ step: 'combined_axial_flexure', ...combined });
    if (!ok) issues.push({ severity: 'error', code: 'STEEL_INTERACTION_EXCEEDED', message: 'Interaksi aksial-lentur kolom baja melebihi 1.0.' });
  }
  const ok = axialUtil <= 1 && (combined.status !== 'calculated' || combined.ok);
  return {
    element: 'steel_column',
    status: ok ? 'calculated' : 'design_check_failed',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      compression: {
        Pu_kN: Pu,
        Fe_MPa: r(Fe, 3),
        Fcr_MPa: r(Fcr, 3),
        Pn_kN: r(Pn, 3),
        phiPn_kN: r(phiPn, 3),
        utilization: r(axialUtil, 4),
        ok: axialUtil <= 1,
        controlling_axis: controlling,
        KLr: r(KLr, 3),
        KLr_x: r(KLrX, 3),
        KLr_y: r(KLrY, 3),
        slenderness_warning: KLr > 200,
      },
      combined,
    },
    formulas: trace,
    assumptions: [
      `Properti penampang eksplisit: A=${input.A_m2} m2, rx=${input.rx_m} m, ry=${input.ry_m} m.`,
      'Faktor panjang efektif Kx/Ky diberikan pengguna; tekuk torsional/flexural-torsional belum dicakup.',
      'Momen orde kedua (P-delta) dan efek orde kedua belum dimodelkan bila Mu diberikan langsung.',
    ],
    warnings,
    issues,
    required_data: [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

/* --------------------------- Elemen tarik/tekan --------------------------- */

export function designSteelTensionMember(input = {}) {
  const required = ['E_kPa', 'Fy_kPa', 'Fu_kPa', 'A_m2', 'Ae_m2', 'Pu_kN'];
  const base = checkRequired(input, required, 'steel_tension_member');
  if (base) return base;
  const Fy = Number(input.Fy_kPa); // kPa
  const Fu = Number(input.Fu_kPa);
  const Ag = Number(input.A_m2);
  const Ae = Number(input.Ae_m2);
  const Pu = Math.abs(Number(input.Pu_kN));
  const phiPnY = SNI1729.phi_tension_yield * Fy * Ag; // kPa*m2 = kN
  const phiPnR = SNI1729.phi_tension_rupture * Fu * Ae;
  const phiPn = Math.min(phiPnY, phiPnR);
  const util = Pu / Math.max(phiPn, 1e-9);
  const governing = phiPnY <= phiPnR ? 'yielding_gross' : 'rupture_net';
  const trace = [{ step: 'tension', formula: 'φt Fy Ag (yield 0.90) dan φt Fu Ae (rupture 0.75); ambil minimum', phiPn_yield_kN: r(phiPnY, 3), phiPn_rupture_kN: r(phiPnR, 3), phiPn_kN: r(phiPn, 3), governing, utilization: r(util, 4) }];
  return {
    element: 'steel_tension_member',
    status: util <= 1 ? 'calculated' : 'design_check_failed',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: { Pu_kN: Pu, phiPn_yield_kN: r(phiPnY, 3), phiPn_rupture_kN: r(phiPnR, 3), phiPn_kN: r(phiPn, 3), governing, utilization: r(util, 4), ok: util <= 1 },
    formulas: trace,
    assumptions: ['Ae (luas efektif netto) diberikan eksplisit; faktor U/sambungan tidak dikarang.'],
    warnings: [],
    issues: util > 1 ? [{ severity: 'error', code: 'STEEL_TENSION_CAPACITY_EXCEEDED', message: 'Kapasitas tarik baja kurang dari beban desain.' }] : [],
    required_data: [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

export function designSteelCompressionMember(input = {}) {
  const required = ['E_kPa', 'Fy_kPa', 'A_m2', 'r_min_m', 'K', 'L_m', 'Pu_kN'];
  const base = checkRequired(input, required, 'steel_compression_member');
  if (base) return base;
  const E = Number(input.E_kPa) / 1000;
  const Fy = Number(input.Fy_kPa) / 1000;
  const A = Number(input.A_m2) * 1e6;
  const rMin = Number(input.r_min_m) * 1000;
  const KLr = Number(input.K) * Number(input.L_m) * 1000 / rMin;
  const Fe = Math.PI ** 2 * E / (KLr * KLr);
  const Fcr = Fe >= 0.44 * Fy ? (0.658 ** (Fy / Fe)) * Fy : 0.877 * Fe;
  const phiPn = SNI1729.phi_compression * Fcr * A / 1000;
  const Pu = Math.abs(Number(input.Pu_kN));
  const util = Pu / Math.max(phiPn, 1e-9);
  const trace = [{ step: 'compression', formula: 'Fe=π²E/(KL/r)²; Fcr sesuai SNI 1729 E3; φPn=0.90 Fcr A', KLr: r(KLr, 3), Fe_MPa: r(Fe, 3), Fcr_MPa: r(Fcr, 3), phiPn_kN: r(phiPn, 3), utilization: r(util, 4) }];
  return {
    element: 'steel_compression_member',
    status: util <= 1 ? 'calculated' : 'design_check_failed',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: { Pu_kN: Pu, KLr: r(KLr, 3), Fe_MPa: r(Fe, 3), Fcr_MPa: r(Fcr, 3), phiPn_kN: r(phiPn, 3), utilization: r(util, 4), ok: util <= 1 },
    formulas: trace,
    assumptions: ['Tekuk lentur sumbu lemah; tekuk torsional/lentur-torsi belum dicakup.'],
    warnings: KLr > 200 ? [`KL/r=${r(KLr, 1)} melebihi 200 (rekomendasi).`] : [],
    issues: util > 1 ? [{ severity: 'error', code: 'STEEL_COMPRESSION_CAPACITY_EXCEEDED', message: 'Kapasitas tekan baja kurang dari beban desain.' }] : [],
    required_data: [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

/* -------------------------------- Sambungan ------------------------------- */

export function designSteelConnection(input = {}) {
  const type = input.type;
  if (type !== 'bolts' && type !== 'weld') {
    return missing('steel_connection', ['type (bolts|weld)'], input);
  }
  const Vu = Math.abs(Number(input.Vu_kN || 0));
  const Tu = Math.abs(Number(input.Tu_kN || 0));
  if (type === 'bolts') {
    const required = ['bolt_diameter_mm', 'bolt_count', 'shear_planes', 'bolt_fu_kPa', 'plate_thickness_mm', 'plate_fu_kPa', 'edge_distance_mm'];
    const base = checkRequired(input, required, 'steel_connection');
    if (base) return base;
    const d = Number(input.bolt_diameter_mm);
    const n = Number(input.bolt_count);
    const ns = Number(input.shear_planes);
    const Ab = Math.PI * d * d / 4;
    const FuBolt = Number(input.bolt_fu_kPa) / 1000; // MPa
    const FuPlate = Number(input.plate_fu_kPa) / 1000;
    const t = Number(input.plate_thickness_mm);
    const threadsExcluded = Boolean(input.threads_excluded);
    const Fnv = (threadsExcluded ? 0.563 : 0.450) * FuBolt;
    const RnShearPer = Fnv * Ab * ns;
    const phiRnShearPer = SNI1729.phi_bolt_shear * RnShearPer / 1000;
    const RnbBearing = 2.4 * d * t * FuPlate;
    const phiRnBearingPer = SNI1729.phi_bolt_bearing * RnbBearing / 1000;
    const RnTensionPer = 0.75 * FuBolt * Ab;
    const phiRnTensionPer = SNI1729.phi_tension_rupture * RnTensionPer / 1000;
    const phiRnShearGroup = n * Math.min(phiRnShearPer, phiRnBearingPer);
    const phiRnTensionGroup = n * phiRnTensionPer;
    const shearUtil = Vu / Math.max(phiRnShearGroup, 1e-9);
    const tensionUtil = Tu / Math.max(phiRnTensionGroup, 1e-9);
    let interaction = null;
    let interactionOk = true;
    if (Tu > 0 && Vu > 0) {
      const ratio = tensionUtil;
      interaction = ratio <= 0.2 ? ratio / 2 + shearUtil : ratio + shearUtil;
      interactionOk = interaction <= 1;
    } else if (Tu > 0) {
      interactionOk = tensionUtil <= 1;
    } else {
      interactionOk = shearUtil <= 1;
    }
    const ok = interactionOk;
    const trace = [
      { step: 'bolt_shear', formula: 'φRn = 0.75 · Fnv · Ab · ns · n; Fnv=0.45Fu (ulir di bidang geser) / 0.563Fu (tidak)', per_bolt_phiRn_kN: r(phiRnShearPer, 3), group_phiRn_kN: r(phiRnShearGroup, 3), Vu_kN: Vu, utilization: r(shearUtil, 4) },
      { step: 'bolt_bearing', formula: 'φRn = 0.75 · 2.4 · d · t · Fu_plate per baut', per_bolt_phiRn_kN: r(phiRnBearingPer, 3) },
      { step: 'bolt_tension', formula: 'φRn = 0.75 · 0.75 Fu_bolt · Ab per baut', per_bolt_phiRn_kN: r(phiRnTensionPer, 3), group_phiRn_kN: r(phiRnTensionGroup, 3), Tu_kN: Tu, utilization: r(tensionUtil, 4) },
    ];
    return {
      element: 'steel_connection',
      status: ok ? 'calculated' : 'design_check_failed',
      design_method: 'deterministic_sni_formulas',
      standard_reference: DESIGN_CODES.steel,
      standard_note: STANDARD_NOTE,
      inputs: input,
      outputs: {
        type: 'bolts',
        bolt_diameter_mm: d,
        bolt_count: n,
        shear_planes: ns,
        Fnv_MPa: r(Fnv, 3),
        bolt_area_mm2: r(Ab, 2),
        per_bolt: { shear_kN: r(phiRnShearPer, 3), bearing_kN: r(phiRnBearingPer, 3), tension_kN: r(phiRnTensionPer, 3) },
        group: { shear_kN: r(phiRnShearGroup, 3), tension_kN: r(phiRnTensionGroup, 3) },
        shear_utilization: r(shearUtil, 4),
        tension_utilization: r(tensionUtil, 4),
        interaction: interaction === null ? null : r(interaction, 4),
        ok,
      },
      formulas: trace,
      assumptions: [
        'Baut mutu dan jarak tepi diberikan eksplisit; jarak antar-baut, spasi minimum, dan block shear belum diperiksa terpisah kecuali edge distance diterima begitu saja.',
        `threads_in_shear_plane: ${!threadsExcluded}.`,
      ],
      warnings: [],
      issues: ok ? [] : [{ severity: 'error', code: 'STEEL_CONNECTION_CAPACITY_EXCEEDED', message: 'Kapasitas sambungan baut kurang dari gaya desain.' }],
      required_data: [],
      trace,
      safety_verified: false,
      requires_engineer_review: true,
      standard_compliance: 'not_certified',
      generated_at: new Date().toISOString(),
    };
  }
  // weld
  const required = ['weld_size_mm', 'weld_length_m', 'Fexx_kPa', 'weld_count'];
  const base = checkRequired(input, required, 'steel_connection');
  if (base) return base;
  const w = Number(input.weld_size_mm);
  const L = Number(input.weld_length_m);
  const Fexx = Number(input.Fexx_kPa); // kPa
  const count = Number(input.weld_count || 1);
  const throat = 0.707 * w;
  const Rn = 0.6 * Fexx * (throat / 1000) * L; // Fexx kPa * throat m * panjang m = kN per las
  const phiRn = SNI1729.phi_weld * Rn * count;
  const util = Vu / Math.max(phiRn, 1e-9);
  const ok = util <= 1 && Tu === 0;
  const trace = [
    { step: 'fillet_weld', formula: 'φRn = 0.75 · 0.60 Fexx · 0.707 w · L · jumlah las (geser longitudinal)', weld_size_mm: w, throat_mm: r(throat, 2), length_m: L, Fexx_kPa: Fexx, phiRn_kN: r(phiRn, 3), Vu_kN: Vu, utilization: r(util, 4) },
  ];
  return {
    element: 'steel_connection',
    status: ok ? 'calculated' : (Tu > 0 ? 'requires_engineer_check' : 'design_check_failed'),
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: { type: 'weld', throat_mm: r(throat, 2), phiRn_kN: r(phiRn, 3), shear_utilization: r(util, 4), ok: util <= 1 },
    formulas: trace,
    assumptions: [
      'Las sudut menerima geser longitudinal searah las; beban tegak lurus las, eksentrisitas, dan kombinasi tarik belum dihitung (requires_engineer_check).',
    ],
    warnings: Tu > 0 ? ['Beban tarik pada las memerlukan pemeriksaan arah/elektroda tersendiri; tidak dihitung di sini.'] : [],
    issues: util > 1 ? [{ severity: 'error', code: 'STEEL_CONNECTION_CAPACITY_EXCEEDED', message: 'Kapasitas las kurang dari gaya geser desain.' }] : [],
    required_data: Tu > 0 ? ['pemeriksaan las untuk tarik (belum diimplementasikan)'] : [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

export const STEEL_DESIGN_CAPABILITIES = Object.freeze({
  elements: ['steel_beam', 'steel_column', 'steel_tension_member', 'steel_compression_member', 'steel_connection', 'roof_purlin', 'roof_truss'],
  standard: DESIGN_CODES.steel,
  checks: ['klasifikasi kompak/nonkompak', 'lentur + LTB (Lp/Lr)', 'geser web', 'lendutan elastis', 'tekan lentur (E3)', 'interaksi aksial-lentur (H1)', 'tarik leleh/putus', 'baut (geser/bearing/tarik/interaksi)', 'las sudut geser'],
  note: STANDARD_NOTE,
});

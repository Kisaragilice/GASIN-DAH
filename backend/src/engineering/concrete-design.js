/**
 * Structural Design Engine — beton bertulang berdasarkan rumus SNI 2847:2019.
 *
 * Semua fungsi deterministik dan hanya memakai parameter eksplisit. Data yang
 * belum tersedia dikembalikan sebagai `required_data` (status requires_data),
 * bukan diisi nilai karangan. Hasil adalah perhitungan desain awal, bukan
 * sertifikasi kepatuhan SNI; tetap wajib ditinjau engineer.
 */
import {
  DESIGN_CODES,
  SNI2847,
  STANDARD_NOTE,
  barAreaMm2,
  beta1,
  concreteEcMPa,
  phiFlexureFromStrain,
  positive,
  r,
  requireFields,
} from './standards.js';
import {
  computeBeamDetailing,
  computeColumnDetailing,
  computeSlabDetailing,
  computeFoundationDetailing,
  DETAILING_CAPABILITIES,
} from './detailing.js';

function req(data) {
  return requireFields(data, data.__required || [], data.__context || 'input');
}

function missingResult(element, fields, input, context = 'input', extra = {}) {
  const required = fields.map((field) => `${context}.${field}`);
  return {
    element,
    status: 'requires_data',
    design_method: 'deterministic_sni_formulas',
    standard_reference: context === 'foundation' ? `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}` : DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs: input || {},
    outputs: null,
    formulas: [],
    assumptions: [],
    warnings: ['Parameter wajib belum lengkap; perhitungan tidak dijalankan agar tidak mengarang data teknis.'],
    issues: [{ severity: 'warning', code: 'REQUIRED_DATA_MISSING', message: 'Data desain belum lengkap.', required_data: required }],
    required_data: required,
    trace: [],
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_evaluated',
    ...extra,
  };
}

function inputCheck(input, fields, element, context = 'input') {
  const missing = fields.filter((field) => input?.[field] === null || input?.[field] === undefined || input?.[field] === '' || (typeof input?.[field] === 'number' && !Number.isFinite(input[field])));
  return missing.length ? missingResult(element, missing, input, context) : null;
}

function baseConcreteParams(input) {
  return {
    b_mm: Number(input.b_m) * 1000,
    h_mm: Number(input.h_m) * 1000,
    cover_mm: Number(input.cover_m) * 1000,
    fc: Number(input.fc_kPa) / 1000,
    fy: Number(input.fy_kPa) / 1000,
    fyt: Number(input.fyt_kPa ?? input.fy_kPa) / 1000,
    mainDia: Number(input.bar_diameter_mm),
    stirrupDia: Number(input.stirrup_diameter_mm ?? input.tie_diameter_mm),
    lengthM: positive(input.span_m ?? input.length_m),
  };
}

function flexureSingly({ b, d, fc, fy, MuNm }) {
  const phi = SNI2847.phi_flexure;
  if (!(MuNm > 0)) {
    const asMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy) * b * d;
    return { phi, as_req_flex_mm2: 0, as_min_mm2: asMin, as_req_mm2: asMin, rho_req: null, section_ok: true, note: 'Momen nol; tulangan minimum tetap menentukan.' };
  }
  const MnReq = MuNm / phi;
  const Rn = MnReq / (b * d * d);
  const disc = 1 - (2 * Rn) / (0.85 * fc);
  if (disc < 0) {
    return { phi, section_ok: false, reason: 'Kapasitas lentur penampang tunggal tidak cukup untuk momen desain (diskriminan blok tegangan < 0).', Rn_MPa: Rn };
  }
  const rho = ((0.85 * fc) / fy) * (1 - Math.sqrt(disc));
  const asFlex = rho * b * d;
  const asMin = Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy) * b * d;
  const rhoMax = ((0.85 * beta1(fc) * fc) / fy) * (0.003 / (0.003 + 0.005));
  const asReq = Math.max(asFlex, asMin);
  return {
    phi,
    Rn_MPa: r(rn(Rn), 6),
    rho_req: r(rho, 8),
    rho_min: r(Math.max((0.25 * Math.sqrt(fc)) / fy, 1.4 / fy), 8),
    rho_max: r(rhoMax, 8),
    as_req_flex_mm2: asFlex,
    as_min_mm2: asMin,
    as_req_mm2: asReq,
    section_ok: asReq <= rhoMax * b * d,
    over_reinforced: asReq > rhoMax * b * d,
  };
}

function rn(value) {
  return Math.round(Number(value) * 1e6) / 1e6;
}

function providedBars(asReq, diaMm, minCount = 2) {
  const ab = barAreaMm2(diaMm);
  const count = Math.max(minCount, Math.ceil(asReq / ab));
  return { bar_diameter_mm: diaMm, bar_area_mm2: r(ab, 2), bars_count: count, as_provided_mm2: r(count * ab, 2) };
}

function momentCapacityRect({ asProv, b, d, fc, fy }) {
  const a = (asProv * fy) / (0.85 * fc * b);
  const phiMnNmm = SNI2847.phi_flexure * asProv * fy * (d - a / 2);
  return { a_mm: a, phiMn_kN_m: phiMnNmm / 1e6 };
}

function crackedInertia({ b, h, d, asProv, fc, es = SNI2847.es_MPa }) {
  const ec = concreteEcMPa(fc);
  const n = es / ec;
  const nAs = n * asProv;
  const x = (-nAs + Math.sqrt(nAs * nAs + 2 * b * nAs * d)) / b;
  const ig = (b * h ** 3) / 12;
  const icr = (b * x ** 3) / 3 + nAs * (d - x) ** 2;
  return { ec_MPa: ec, n, x_mm: x, ig_mm4: ig, icr_mm4: icr };
}

function effectiveInertia({ b, h, d, asProv, fc, maNm }) {
  const { ec_MPa, ig_mm4, icr_mm4 } = crackedInertia({ b, h, d, asProv, fc });
  const fr = 0.62 * Math.sqrt(fc); // MPa (SNI 2847 19.2.3.1, beton normal)
  const mcrNm = fr * ig_mm4 / (h / 2);
  let ie;
  if (!(maNm > 0) || maNm <= mcrNm) ie = ig_mm4;
  else {
    const ratio = Math.min(1, (mcrNm / maNm) ** 3);
    ie = ratio * ig_mm4 + (1 - ratio) * icr_mm4;
    ie = Math.min(ig_mm4, Math.max(icr_mm4, ie));
  }
  return { ec_MPa, fr_MPa: fr, mcr_kN_m: mcrNm / 1e6, ig_mm4, icr_mm4, ie_mm4: ie, ie_ratio: ie / ig_mm4 };
}

function deflectionUDL({ wService_kN_m, L_m, ei_Nmm2, limit_ratio, limit_m }) {
  if (!(wService_kN_m > 0) || !(L_m > 0)) return { status: 'requires_service_load', note: 'Beban layan atau bentang tidak diberikan; lendutan tidak dihitung.' };
  const wNmm = wService_kN_m; // 1 kN/m = 1 N/mm
  const Lmm = L_m * 1000;
  const deltaMm = (5 * wNmm * Lmm ** 4) / (384 * ei_Nmm2);
  const limitMm = limit_m ? limit_m * 1000 : (Lmm / (limit_ratio || 240));
  return {
    status: 'calculated',
    method: 'elastic UDL dengan inersia efektif Branson (SNI 2847 24.2.3)',
    service_load_kN_per_m: wService_kN_m,
    span_m: L_m,
    deflection_mm: r(deltaMm, 3),
    limit_mm: r(limitMm, 3),
    limit_basis: limit_m ? `eksplisit ${limit_m} m` : `L/${limit_ratio || 240}`,
    ratio: r(deltaMm / limitMm, 4),
    ok: deltaMm <= limitMm,
    note: 'Lendutan jangka panjang (faktor sustained) dan retak tidak dimodelkan; perlu verifikasi engineer.',
  };
}

/* ------------------------------ Balok / Sloof ----------------------------- */

export function designRcBeam(input = {}, options = {}) {
  const element = options.element || 'rc_beam';
  const inputError = inputCheck(input, ['b_m', 'h_m', 'fc_kPa', 'fy_kPa', 'cover_m', 'bar_diameter_mm', 'stirrup_diameter_mm', 'Mu_kN_m', 'Vu_kN'], element);
  if (inputError) return inputError;
  const p = baseConcreteParams(input);
  const d = p.h_mm - p.cover_mm - p.stirrupDia - p.mainDia / 2;
  const dPrime = p.cover_mm + p.stirrupDia + p.mainDia / 2;
  if (!(d > 0) || !(d < p.h_mm)) {
    return missingResult(element, ['cover_m', 'bar_diameter_mm', 'stirrup_diameter_mm'], input, 'input', { warnings: ['Selimut + diameter tulangan melebihi tinggi penampang.'] });
  }
  const MuNm = Math.abs(Number(input.Mu_kN_m)) * 1e6;
  const VuN = Math.abs(Number(input.Vu_kN)) * 1000;
  const flex = flexureSingly({ b: p.b_mm, d, fc: p.fc, fy: p.fy, MuNm });
  const assumptions = [
    `Penampang persegi b=${input.b_m} m, h=${input.h_m} m; selimut ${input.cover_m} m; tulangan utama Ø${p.mainDia} mm; sengkang Ø${p.stirrupDia} mm.`,
    'Distribusi tulangan dianggap satu lapis (atau hasil hitung kebutuhan luas; cek kelayakan lebar jika multi-lapis).',
    'Beton berat normal (λ=1.0); penampang tanpa tulangan tekan pada perhitungan lentur.',
  ];
  const warnings = [];
  const issues = [];
  const trace = [
    { step: 'd_eff', formula: 'd = h - cover - stirrup_dia - main_dia/2', value_mm: r(d, 2) },
    { step: 'flexure', formula: 'Rn = Mu/(φ b d²); ρ = (0.85 fc/fy)(1-√(1-2Rn/(0.85 fc)))', phi: flex.phi, Rn_MPa: flex.Rn_MPa, rho_req: flex.rho_req },
  ];
  if (!flex.section_ok) {
    issues.push({ severity: 'error', code: flex.over_reinforced ? 'FLEXURE_OVER_REINFORCED' : 'FLEXURE_SECTION_INSUFFICIENT', message: flex.reason || 'Rasio tulangan melebihi batas penampang terkontrol tarik.' });
    return {
      element,
      status: 'section_insufficient',
      design_method: 'deterministic_sni_formulas',
      standard_reference: DESIGN_CODES.concrete,
      standard_note: STANDARD_NOTE,
      inputs: input,
      outputs: { d_eff_mm: r(d, 2), flexure: flex },
      formulas: trace,
      assumptions,
      warnings: ['Penampang tidak cukup; perbesar penampang atau ubah parameter secara eksplisit.'],
      issues,
      required_data: [],
      trace,
      safety_verified: false,
      requires_engineer_review: true,
      standard_compliance: 'not_certified',
      generated_at: new Date().toISOString(),
    };
  }
  const bars = providedBars(flex.as_req_mm2, p.mainDia, 2);
  const capacity = momentCapacityRect({ asProv: bars.as_provided_mm2, b: p.b_mm, d, fc: p.fc, fy: p.fy });
  const flexUtil = MuNm / 1e6 / capacity.phiMn_kN_m;
  trace.push({ step: 'provided_flexure', formula: 'a = As fy/(0.85 fc b); φMn = φ As fy (d-a/2)', as_provided_mm2: bars.as_provided_mm2, a_mm: r(capacity.a_mm, 2), phiMn_kN_m: r(capacity.phiMn_kN_m, 3), utilization: r(flexUtil, 4) });

  // Cek kelayakan lebar satu lapis (spasi bersih minimum SNI 25.2.1: max(25 mm, db) dan 1.5 db agregat tidak diketahui)
  const clearWidth = p.b_mm - 2 * p.cover_mm - 2 * p.stirrupDia - bars.bars_count * p.mainDia;
  const minClear = Math.max(25, p.mainDia);
  const fitsSingleLayer = clearWidth >= (bars.bars_count - 1) * minClear;
  if (!fitsSingleLayer) {
    warnings.push(`Tulangan ${bars.bars_count}Ø${p.mainDia} tidak muat satu lapis pada lebar ${input.b_m} m; perlu beberapa lapis atau diameter lebih besar (belum dihitung ulang).`);
  }

  // Geser
  const Av = Number(input.stirrup_legs || 2) * barAreaMm2(p.stirrupDia);
  const Vc = 0.17 * SNI2847.lambda_normal_weight * Math.sqrt(p.fc) * p.b_mm * d;
  const phiVc = SNI2847.phi_shear * Vc;
  const maxVs = 0.66 * Math.sqrt(p.fc) * p.b_mm * d;
  const shearDemand = VuN;
  let vsReq = 0;
  let shearSectionOk = true;
  if (shearDemand > SNI2847.phi_shear * (Vc + maxVs)) {
    shearSectionOk = false;
    issues.push({ severity: 'error', code: 'SHEAR_SECTION_INSUFFICIENT', message: 'Gaya geser melebihi kapasitas maksimum penampang beton + sengkang.' });
  } else if (shearDemand > phiVc) {
    vsReq = shearDemand / SNI2847.phi_shear - Vc;
  }
  const avMinPerS = Math.max((0.062 * Math.sqrt(p.fc) * p.b_mm) / p.fyt, (0.35 * p.b_mm) / p.fyt);
  const sForVs = vsReq > 0 ? (Av * p.fyt * d) / vsReq : Infinity;
  const sForMin = Av / avMinPerS;
  const sMax = Math.min(d / 2, 600);
  let spacing = Math.min(sForVs, sForMin, sMax);
  if (!Number.isFinite(spacing) || spacing <= 0) spacing = 0;
  const spacingAdopted = spacing > 0 ? Math.floor(spacing / 25) * 25 : 0;
  if (spacingAdopted < 50) {
    warnings.push(`Spasi sengkang hasil hitung ${r(spacing, 1)} mm sangat rapat; pertimbangkan diameter sengkang lebih besar atau perbesar penampang.`);
  }
  const phiVn = SNI2847.phi_shear * (Vc + (vsReq > 0 ? (Av * p.fyt * d) / Math.max(spacingAdopted, 1) : 0));
  const shearUtil = VuN / phiVn;
  trace.push({
    step: 'shear',
    formula: 'φVc = 0.75·0.17√fc·b·d; Vs = Av·fyt·d/s; s ≤ min(d/2, 600mm) dan syarat Av,min/s',
    phiVc_kN: r(phiVc / 1000, 3),
    vs_required_kN: r(vsReq / 1000, 3),
    av_mm2: r(Av, 2),
    spacing_required_mm: r(spacing, 1),
    spacing_adopted_mm: spacingAdopted,
    phiVn_kN: r(phiVn / 1000, 3),
    utilization: r(shearUtil, 4),
  });

  // Lendutan (opsional, butuh layan + bentang)
  let deflection = { status: 'not_evaluated', note: 'Bentang/beban layan tidak diberikan; lendutan belum dihitung.' };
  if (input.span_m && input.service_load_kN_m) {
    const L = Number(input.span_m);
    const wService = Number(input.service_load_kN_m);
    const maNm = (wService * L * L / 8) * 1e6;
    const inertia = effectiveInertia({ b: p.b_mm, h: p.h_mm, d, asProv: bars.as_provided_mm2, fc: p.fc, maNm });
    deflection = {
      ...deflectionUDL({ wService_kN_m: wService, L_m: L, ei_Nmm2: inertia.ec_MPa * inertia.ie_mm4, limit_ratio: input.deflection_limit_ratio, limit_m: input.deflection_limit_m }),
      inertia,
    };
  } else {
    warnings.push('Lendutan tidak dihitung: isi span_m dan service_load_kN_m (beban layan eksplisit).');
  }

  const deflectionOk = deflection.status !== 'calculated' || deflection.ok;
  const status = shearSectionOk && flexUtil <= 1 && deflectionOk ? 'calculated' : 'design_check_failed';
  const detailing = computeBeamDetailing({
    element_kind: element,
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    bar_diameter_mm: p.mainDia,
    stirrup_diameter_mm: p.stirrupDia,
    cover_m: input.cover_m,
    b_m: input.b_m,
    h_m: input.h_m,
    span_m: input.span_m ?? input.length_m,
    support_width_m: input.support_width_m ?? input.beam_support_width_m,
    as_required_mm2: flex.as_req_mm2,
    as_provided_mm2: bars.as_provided_mm2,
  });
  trace.push({
    step: 'detailing',
    formula: 'ld, lewatan, kait, dan panjang potong dari diameter selimut/bentang (lihat outputs.detailing)',
    ld_mm: detailing.development_length_tension_mm,
    lap_mm: detailing.lap_splice_tension?.selected_mm ?? null,
    cut_main_m: detailing.cut_length?.main_bar_straight_m ?? null,
  });
  if (flexUtil > 1) issues.push({ severity: 'error', code: 'FLEXURE_CAPACITY_EXCEEDED', message: 'φMn lebih kecil dari momen desain.' });
  if (shearUtil > 1) issues.push({ severity: 'error', code: 'SHEAR_CAPACITY_EXCEEDED', message: 'φVn lebih kecil dari geser desain.' });
  if (!deflectionOk) issues.push({ severity: 'error', code: 'DEFLECTION_EXCEEDED', message: 'Lendutan layan balok melebihi batas yang diberikan.' });
  return {
    element,
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      d_eff_mm: r(d, 2),
      d_prime_mm: r(dPrime, 2),
      flexure: {
        Mu_kN_m: Math.abs(Number(input.Mu_kN_m)),
        as_required_mm2: r(flex.as_req_mm2, 2),
        as_min_mm2: r(flex.as_min_mm2, 2),
        bars,
        fits_single_layer: fitsSingleLayer,
        clear_width_mm: r(clearWidth, 1),
        a_mm: r(capacity.a_mm, 2),
        phiMn_kN_m: r(capacity.phiMn_kN_m, 3),
        utilization: r(flexUtil, 4),
        ok: flexUtil <= 1,
      },
      shear: {
        Vu_kN: Math.abs(Number(input.Vu_kN)),
        Vc_kN: r(Vc / 1000, 3),
        phiVc_kN: r(phiVc / 1000, 3),
        vs_required_kN: r(vsReq / 1000, 3),
        Av_mm2: r(Av, 2),
        stirrup_legs: Number(input.stirrup_legs || 2),
        spacing_required_mm: r(spacing, 1),
        spacing_adopted_mm: spacingAdopted,
        max_spacing_mm: r(sMax, 1),
        phiVn_kN: r(phiVn / 1000, 3),
        utilization: r(shearUtil, 4),
        ok: shearSectionOk && shearUtil <= 1,
      },
      deflection,
      detailing,
    },
    formulas: trace,
    assumptions,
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

/* --------------------------------- Kolom ---------------------------------- */

function perimeterBarPositions({ b, h, cover, tieDia, barDia, count }) {
  const inset = cover + tieDia + barDia / 2;
  const x0 = inset, x1 = b - inset, y0 = inset, y1 = h - inset;
  if (!(x1 > x0) || !(y1 > y0)) return null;
  const w = x1 - x0, d = y1 - y0;
  const perimeter = 2 * (w + d);
  const positions = [];
  for (let i = 0; i < count; i += 1) {
    let s = (i * perimeter) / count;
    let x; let y;
    if (s <= w) { x = x0 + s; y = y0; }
    else if (s <= w + d) { x = x1; y = y0 + (s - w); }
    else if (s <= 2 * w + d) { x = x1 - (s - w - d); y = y1; }
    else { x = x0; y = y1 - (s - 2 * w - d); }
    positions.push({ x_mm: x, y_mm: y, dist_top_mm: y });
  }
  return positions;
}

function interactionCurve({ b, h, fc, fy, bars, cover, tieDia, barDia, tied = true }) {
  const ab = barAreaMm2(barDia);
  const positions = perimeterBarPositions({ b, h, cover, tieDia, barDia, count: bars });
  if (!positions) return null;
  const dTension = Math.max(...positions.map((p) => p.dist_top_mm));
  const points = [{ phiPn_kN: 0.80 * (tied ? SNI2847.phi_compression_tied : SNI2847.phi_compression_spiral) * (0.85 * fc * (b * h - bars * ab) + fy * bars * ab) / 1000, phiMn_kN_m: 0, c_mm: null, extreme_tension_strain: -0.001 }];
  const maxC = Math.max(2 * h, dTension * 4);
  const steps = 160;
  for (let i = 1; i <= steps; i += 1) {
    const c = (maxC * i) / steps;
    const a = Math.min(beta1(fc) * c, h);
    const Cc = 0.85 * fc * b * a;
    let Pn = Cc;
    let Mn = Cc * (h / 2 - a / 2);
    for (const pos of positions) {
      const y = pos.dist_top_mm;
      const eps = 0.003 * (c - y) / c;
      let fs = Math.max(-fy, Math.min(fy, SNI2847.es_MPa * eps));
      if (y <= a) fs -= 0.85 * fc;
      const force = fs * ab;
      Pn += force;
      Mn += force * (h / 2 - y);
    }
    let et = 0.003 * (dTension - c) / c;
    if (et < 0) et = 0;
    const phi = phiFlexureFromStrain(et, tied);
    points.push({ phiPn_kN: phi * Pn / 1000, phiMn_kN_m: Math.abs(phi * Mn / 1e6), c_mm: c, extreme_tension_strain: et });
  }
  points.sort((p1, p2) => p1.phiPn_kN - p2.phiPn_kN);
  return points;
}

function capacityAtAxial(curve, Pu_kN) {
  if (!curve || !curve.length) return null;
  const maxP = curve.reduce((m, p) => Math.max(m, p.phiPn_kN), -Infinity);
  if (Pu_kN > maxP) return { phiMn_kN_m: 0, max_phiPn_kN: maxP, outside: true };
  // Cari segmen yang melintasi Pu; ambil kapasitas momen maksimum dari interpolasi.
  let best = 0;
  for (let i = 1; i < curve.length; i += 1) {
    const a = curve[i - 1]; const b = curve[i];
    if ((a.phiPn_kN - Pu_kN) * (b.phiPn_kN - Pu_kN) <= 0 && Math.abs(b.phiPn_kN - a.phiPn_kN) > 1e-9) {
      const t = (Pu_kN - a.phiPn_kN) / (b.phiPn_kN - a.phiPn_kN);
      const m = a.phiMn_kN_m + t * (b.phiMn_kN_m - a.phiMn_kN_m);
      if (m > best) best = m;
    }
  }
  return { phiMn_kN_m: best, max_phiPn_kN: maxP, outside: false };
}

export function designRcColumn(input = {}) {
  const element = 'rc_column';
  const inputError = inputCheck(input, ['b_m', 'h_m', 'fc_kPa', 'fy_kPa', 'cover_m', 'bar_diameter_mm', 'tie_diameter_mm', 'Pu_kN', 'Mu_kN_m', 'Vu_kN'], element);
  if (inputError) return inputError;
  const p = baseConcreteParams(input);
  if (!(p.h_mm > 2 * p.cover_mm + 2 * p.stirrupDia + p.mainDia)) {
    return missingResult(element, ['b_m', 'h_m', 'cover_m'], input, 'input', { warnings: ['Dimensi kolom terlalu kecil untuk selimut dan tulangan yang diberikan.'] });
  }
  const Ag = p.b_mm * p.h_mm;
  const PuN = Number(input.Pu_kN) * 1000;
  const MuBaseNm = Math.abs(Number(input.Mu_kN_m)) * 1e6;
  const VuN = Math.abs(Number(input.Vu_kN)) * 1000;
  const tied = input.tie_type !== 'spiral';
  const assumptions = [
    `Diagram interaksi P-M dihitung dengan kompatibilitas regangan (εcu=0.003) penampang persegi ${input.b_m}×${input.h_m} m, tulangan tersebar merata di keliling.`,
    'Momen desain satu sumbu; momen dua arah dan torsi belum dicakup.',
    'Faktor reduksi φ mengikuti SNI 2847 (0.65–0.90 untuk sengkang ikat).',
  ];
  const warnings = [];
  if (input.bars_count) {
    const count = Number(input.bars_count);
    const ab = barAreaMm2(p.mainDia);
    const rho = (count * ab) / Ag;
    const curve = interactionCurve({ b: p.b_mm, h: p.h_mm, fc: p.fc, fy: p.fy, bars: count, cover: p.cover_mm, tieDia: p.stirrupDia, barDia: p.mainDia, tied });
    if (!curve) return missingResult(element, ['cover_m', 'bar_diameter_mm', 'tie_diameter_mm', 'bars_count'], input, 'input');
    const cap = capacityAtAxial(curve, PuN / 1000);
    const rhoOk = rho >= 0.01 && rho <= 0.08;
    if (!rhoOk) warnings.push(`Rasio tulangan yang diberikan ${r(rho, 4)} di luar 1%–8%; hasil ditandai gagal.`);
    return finishColumn({ input, p, Ag, PuN, MuBaseNm, VuN, count, ab, rho, rhoOk, curve, cap, tied, assumptions, warnings });
  }
  // Cari jumlah tulangan minimum yang memenuhi (kelipatan 2, min 4).
  const ab = barAreaMm2(p.mainDia);
  let selected = null;
  let lastFailure = null;
  const maxCount = Math.floor(((p.b_mm - 2 * (p.cover_mm + p.stirrupDia + p.mainDia / 2)) * (p.h_mm - 2 * (p.cover_mm + p.stirrupDia + p.mainDia / 2))) / Math.max(1, ab * 4)) * 1; // batas kasar
  const upper = Math.max(4, Math.min(40, maxCount));
  for (let count = 4; count <= upper; count += 2) {
    const rho = (count * ab) / Ag;
    if (rho < 0.01) continue;
    if (rho > 0.08) break;
    const curve = interactionCurve({ b: p.b_mm, h: p.h_mm, fc: p.fc, fy: p.fy, bars: count, cover: p.cover_mm, tieDia: p.stirrupDia, barDia: p.mainDia, tied });
    if (!curve) break;
    const cap = capacityAtAxial(curve, PuN / 1000);
    if (!cap || cap.outside) { lastFailure = { count, rho, cap }; continue; }
    const util = MuBaseNm / 1e6 / Math.max(cap.phiMn_kN_m, 1e-9);
    lastFailure = { count, rho, cap, utilization: util };
    if (util <= 1) { selected = { count, rho, curve, cap, utilization: util }; break; }
  }
  if (!selected) {
    return {
      element,
      status: 'section_insufficient',
      design_method: 'deterministic_sni_formulas',
      standard_reference: DESIGN_CODES.concrete,
      standard_note: STANDARD_NOTE,
      inputs: input,
      outputs: { Ag_mm2: r(Ag, 0), last_attempt: lastFailure },
      formulas: [{ step: 'interaction', formula: 'kurva P-M dari regangan εcu=0.003; cari rasio tulangan 1%–8%' }],
      assumptions,
      warnings: ['Tidak ada jumlah tulangan dalam batas 1%–8% yang memenuhi kombinasi Pu–Mu; perbesar penampang atau perkuat data.'],
      issues: [{ severity: 'error', code: 'COLUMN_CAPACITY_INSUFFICIENT', message: 'Penampang/tulangan tidak cukup untuk Pu dan Mu yang diberikan.' }],
      required_data: [],
      trace: [],
      safety_verified: false,
      requires_engineer_review: true,
      standard_compliance: 'not_certified',
      generated_at: new Date().toISOString(),
    };
  }
  return finishColumn({ input, p, Ag, PuN, MuBaseNm, VuN, count: selected.count, ab, rho: selected.rho, curve: selected.curve, cap: selected.cap, tied, assumptions, warnings });
}

function finishColumn({ input, p, Ag, PuN, MuBaseNm, VuN, count, ab, rho, rhoOk = true, curve, cap, tied, assumptions, warnings }) {
  let delta = 1;
  let slenderness = null;
  let MuDesignNm = MuBaseNm;
  if (input.Lu_m) {
    const LuMm = Number(input.Lu_m) * 1000;
    const k = Number(input.effective_length_factor ?? 1.0);
    if (input.effective_length_factor === undefined) assumptions.push('Faktor panjang efektif k diasumsikan 1.0 (pinned-pinned) karena tidak diberikan.');
    const radius = 0.3 * p.h_mm;
    const ratioKLr = (k * LuMm) / radius;
    const Ec = concreteEcMPa(p.fc);
    const Ig = (p.b_mm * p.h_mm ** 3) / 12;
    const betaDns = Number(input.beta_dns ?? 0);
    const EI = (0.4 * Ec * Ig) / (1 + betaDns);
    const PcN = (Math.PI ** 2 * EI) / (k * LuMm) ** 2;
    const cm = Number(input.Cm ?? 1.0);
    let stable = true;
    if (PuN >= 0.75 * PcN) {
      stable = false;
      delta = null;
      warnings.push('Beban aksial melebihi 0,75 Pc; efek orde kedua tidak dapat dihitung — perbesar penampang.');
    } else {
      delta = Math.max(1, cm / (1 - PuN / (0.75 * PcN)));
      MuDesignNm = MuBaseNm * delta;
    }
    slenderness = {
      k, Lu_m: Number(input.Lu_m), radius_gyration_mm: r(radius, 2), kLu_over_r: r(ratioKLr, 2),
      slender: ratioKLr > 22, EI_Nmm2: r(EI, 2), Pc_kN: r(PcN / 1000, 3), Cm: cm, beta_dns: betaDns,
      delta_ns: delta === null ? null : r(delta, 4), stable,
      note: 'Pemeriksaan kelangsingan memakai ambang 22 dan rumus pembesaran momen SNI 2847 6.6.4; pembatasan detail perlu verifikasi engineer.',
    };
  } else {
    warnings.push('Panjang tak terduga Lu_m tidak diberikan; pembesaran momen (efek kelangsingan) belum diperiksa.');
  }
  const capAtPu = capacityAtAxial(curve, PuN / 1000);
  const phiMn = capAtPu?.phiMn_kN_m ?? 0;
  const designMoment = MuDesignNm / 1e6;
  const flexUtil = designMoment / Math.max(phiMn, 1e-9);
  // Geser kolom
  const d = p.h_mm - p.cover_mm - p.stirrupDia - p.mainDia / 2;
  const NuComp = Math.max(0, PuN);
  const Vc = 0.17 * (1 + NuComp / (14 * Ag)) * Math.sqrt(p.fc) * p.b_mm * d;
  const phiVc = SNI2847.phi_shear * Vc;
  const AvTie = Number(input.tie_legs || 2) * barAreaMm2(p.stirrupDia);
  const vsReq = VuN > phiVc ? VuN / SNI2847.phi_shear - Vc : 0;
  const sShear = vsReq > 0 ? (AvTie * p.fyt * d) / vsReq : Infinity;
  const sMaxTie = Math.min(16 * p.mainDia, 48 * p.stirrupDia, Math.min(p.b_mm, p.h_mm));
  let spacing = Math.min(sShear, sMaxTie);
  const spacingAdopted = spacing < Infinity && spacing > 0 ? Math.max(25, Math.floor(spacing / 25) * 25) : 0;
  const phiVn = SNI2847.phi_shear * (Vc + (spacingAdopted ? (AvTie * p.fyt * d) / spacingAdopted : 0));
  const shearUtil = VuN / phiVn;
  const issues = [];
  if (flexUtil > 1 || (slenderness && !slenderness.stable)) issues.push({ severity: 'error', code: 'COLUMN_CAPACITY_EXCEEDED', message: 'Kapasitas P-M atau stabilitas kolom tidak memenuhi demand.' });
  if (shearUtil > 1) issues.push({ severity: 'error', code: 'SHEAR_CAPACITY_EXCEEDED', message: 'Kapasitas geser kolom tidak memenuhi demand.' });
  if (!rhoOk) issues.push({ severity: 'error', code: 'COLUMN_REINFORCEMENT_RATIO_OUT_OF_RANGE', message: 'Rasio tulangan kolom di luar batas 1%–8%.' });
  const detailing = computeColumnDetailing({
    element_kind: 'column',
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    bar_diameter_mm: p.mainDia,
    stirrup_diameter_mm: p.stirrupDia,
    cover_m: input.cover_m,
    b_m: input.b_m,
    h_m: input.h_m,
    length_m: input.Lu_m ?? input.length_m,
    as_required_mm2: count * ab,
    as_provided_mm2: count * ab,
  });
  const trace = [
    { step: 'interaction', formula: 'kurva P-M dari regangan εcu=0.003; interpolasi φMn pada Pu', Pu_kN: r(PuN / 1000, 3), phiMn_kN_m: r(phiMn, 3), utilization: r(flexUtil, 4) },
    ...(slenderness ? [{ step: 'slenderness', formula: 'δns = Cm/(1 - Pu/(0.75 Pc)); EI = 0.4 Ec Ig/(1+βdns)', ...slenderness }] : []),
    { step: 'shear', formula: 'φVc = 0.75·0.17(1+Nu/(14Ag))√fc·b·d; s ≤ min(16db, 48dtie, dimensi terkecil)', phiVc_kN: r(phiVc / 1000, 3), vs_required_kN: r(vsReq / 1000, 3), spacing_adopted_mm: spacingAdopted, max_spacing_mm: r(sMaxTie, 1), phiVn_kN: r(phiVn / 1000, 3), utilization: r(shearUtil, 4) },
    { step: 'detailing', formula: 'ld, lewatan, kait, dan panjang potong (lihat outputs.detailing)', ld_mm: detailing.development_length_tension_mm, lap_mm: detailing.lap_splice_tension?.selected_mm ?? null, cut_main_m: detailing.cut_length?.main_bar_story_m ?? null },
  ];
  return {
    element: 'rc_column',
    status: flexUtil <= 1 && shearUtil <= 1 && rhoOk && (!slenderness || slenderness.stable) ? 'calculated' : 'design_check_failed',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      Ag_mm2: r(Ag, 0),
      reinforcement: {
        bars_count: count,
        bar_diameter_mm: p.mainDia,
        bar_area_mm2: r(ab, 2),
        tie_diameter_mm: p.stirrupDia,
        tie_legs: Number(input.tie_legs || 2),
        rho: r(rho, 5),
        rho_min: 0.01,
        rho_max: 0.08,
        rho_ok: rhoOk,
      },
      axial_flexure: {
        Pu_kN: r(PuN / 1000, 3),
        Mu_kN_m: r(MuBaseNm / 1e6, 3),
        design_Mu_kN_m: r(designMoment, 3),
        phiPn_max_kN: r(capAtPu?.max_phiPn_kN ?? 0, 3),
        phiMn_at_Pu_kN_m: r(phiMn, 3),
        utilization: r(flexUtil, 4),
        ok: flexUtil <= 1 && !(slenderness && !slenderness.stable),
      },
      slenderness,
      shear: {
        Vu_kN: r(VuN / 1000, 3),
        Vc_kN: r(Vc / 1000, 3),
        phiVc_kN: r(phiVc / 1000, 3),
        spacing_adopted_mm: spacingAdopted,
        max_tie_spacing_mm: r(sMaxTie, 1),
        phiVn_kN: r(phiVn / 1000, 3),
        utilization: r(shearUtil, 4),
        ok: shearUtil <= 1,
      },
      detailing,
    },
    formulas: trace,
    assumptions,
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

/* ---------------------------------- Pelat --------------------------------- */

const SLAB_CONDITIONS = {
  simply_supported: { positive: 1 / 8, negative: 0, minThicknessDivisor: 20, label: 'ditumpu sederhana' },
  one_end_continuous: { positive: 1 / 11, negative: 1 / 10, minThicknessDivisor: 24, label: 'menerus satu ujung' },
  both_ends_continuous: { positive: 1 / 16, negative: 1 / 12, minThicknessDivisor: 28, label: 'menerus dua ujung' },
  cantilever: { positive: 0, negative: 1 / 2, minThicknessDivisor: 10, label: 'kantilever' },
};

export function designRcSlab(input = {}, options = {}) {
  const element = options.element || 'rc_slab';
  const required = ['span_m', 'thickness_m', 'fc_kPa', 'fy_kPa', 'cover_m', 'bar_diameter_mm', 'dead_load_kN_m2', 'live_load_kN_m2', 'support_condition'];
  const inputError = inputCheck(input, required, element);
  if (inputError) return inputError;
  const cond = SLAB_CONDITIONS[input.support_condition];
  if (!cond) return missingResult(element, ['support_condition (simply_supported|one_end_continuous|both_ends_continuous|cantilever)'], input, 'input');
  const b = 1000; // mm per meter
  const h = Number(input.thickness_m) * 1000;
  const cover = Number(input.cover_m) * 1000;
  const dia = Number(input.bar_diameter_mm);
  const d = h - cover - dia / 2;
  const fc = Number(input.fc_kPa) / 1000;
  const fy = Number(input.fy_kPa) / 1000;
  const L = Number(input.span_m);
  const dead = Number(input.dead_load_kN_m2);
  const live = Number(input.live_load_kN_m2);
  const wu = input.factored_load_kN_m2 !== undefined ? Number(input.factored_load_kN_m2) : 1.2 * dead + 1.6 * live;
  const ws = dead + live;
  const assumptions = [
    `Desain pelat satu arah per 1 m lebar, tebal ${input.thickness_m} m, kondisi tumpuan ${cond.label}.`,
    input.factored_load_kN_m2 !== undefined ? 'Beban terfaktor diberikan eksplisit.' : 'Beban terfaktor dari kombinasi SNI 1.2D + 1.6L dengan D/L eksplisit.',
    'Momen memakai koefisien pendekatan SNI/ACI untuk pelat satu arah; pelat dua arah butuh analisis tersendiri.',
  ];
  const warnings = [];
  const issues = [];
  const minH = (L * 1000 / cond.minThicknessDivisor) * (0.4 + fy / 700);
  if (h < minH) warnings.push(`Tebal pelat ${input.thickness_m} m di bawah tebal minimum pendekatan SNI ${r(minH / 1000, 3)} m untuk ${cond.label}; lendutan harus diperiksa ketat.`);
  const MuPos = cond.positive * wu * L * L; // kN*m per m
  const MuNeg = cond.negative * wu * L * L;
  const Mu = Math.max(MuPos, MuNeg);
  const flex = flexureSingly({ b, d, fc, fy, MuNm: Mu * 1e6 });
  if (!flex.section_ok) {
    return { ...missingResult(element, [], input), status: 'section_insufficient', issues: [{ severity: 'error', code: 'SLAB_FLEXURE_INSUFFICIENT', message: flex.reason || 'Tebal pelat tidak cukup untuk momen lentur.' }] };
  }
  // Minimum susut/suhu SNI 2847 24.4.3.2: 0.0018 Ag untuk fy = 420 MPa; untuk fy lain 0.0018*420/fy * Ag (>= 0.0014).
  const rhoShrink = Math.max(0.0014, (0.0018 * 420) / fy);
  const asShrink = rhoShrink * b * h;
  const asReq = Math.max(flex.as_req_mm2, asShrink);
  const bars = providedBars(asReq, dia, 1);
  const spacingCalc = (b * barAreaMm2(dia)) / asReq;
  const spacingMax = Math.min(3 * h, 450);
  const spacingAdoptedRaw = Math.floor(Math.min(spacingCalc, spacingMax) / 10) * 10;
  const spacingAdopted = Math.max(50, spacingAdoptedRaw > 0 ? spacingAdoptedRaw : spacingMax);
  const asProvidedPerM = (b * barAreaMm2(dia)) / spacingAdopted;
  const capacity = momentCapacityRect({ asProv: asProvidedPerM, b, d, fc, fy });
  const flexUtil = Mu / capacity.phiMn_kN_m;
  const shrinkageSpacingMax = Math.min(5 * h, 450);
  const shearVu = wu * L / 2; // kN per m (conservative simply supported)
  const Vc = 0.17 * Math.sqrt(fc) * b * d;
  const phiVc = SNI2847.phi_shear * Vc / 1000;
  const shearOk = shearVu <= phiVc;
  if (!shearOk) issues.push({ severity: 'error', code: 'SLAB_SHEAR_INSUFFICIENT', message: 'Geser satu arah pelat melebihi φVc.' });
  let deflection;
  if (input.span_m && ws > 0) {
    const maNm = (ws * L * L / 8) * 1e6;
    const inertia = effectiveInertia({ b, h, d, asProv: asProvidedPerM, fc, maNm });
    deflection = {
      ...deflectionUDL({ wService_kN_m: ws, L_m: L, ei_Nmm2: inertia.ec_MPa * inertia.ie_mm4, limit_ratio: input.deflection_limit_ratio || 240 }),
      inertia,
    };
  }
  const detailing = computeSlabDetailing({
    element_kind: element,
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    bar_diameter_mm: dia,
    cover_m: input.cover_m,
    span_m: L,
    support_width_m: input.support_width_m ?? input.beam_width_m,
    width_m: input.width_m ?? input.transverse_span_m,
    as_required_mm2: asReq,
    as_provided_mm2: asProvidedPerM,
  });
  const trace = [
    { step: 'load', formula: 'wu = 1.2D + 1.6L (atau eksplisit)', D_kN_m2: dead, L_kN_m2: live, wu_kN_m2: r(wu, 3), w_service_kN_m2: r(ws, 3) },
    { step: 'moment', formula: `M = koefisien × wu × L² (${input.support_condition})`, coefficient: Math.max(cond.positive, cond.negative), Mu_kN_m: r(Mu, 3) },
    { step: 'flexure', formula: 'Rn = Mu/(φ b d²); As = max(As_flex, 0.0018×420/fy×b×h)', as_required_mm2: r(asReq, 2), as_shrinkage_mm2: r(asShrink, 2) },
    { step: 'detailing', formula: 's = min(3h, 450 mm) dan s_required = Ab×1000/As', spacing_adopted_mm: spacingAdopted, shrinkage_max_spacing_mm: r(shrinkageSpacingMax, 1), bars, ld_mm: detailing.development_length_tension_mm, lap_mm: detailing.lap_splice_tension?.selected_mm ?? null, cut_main_m: detailing.cut_length?.main_bar_m ?? null },
    { step: 'shear', formula: 'φVc = 0.75·0.17√fc·b·d; Vu = wu·L/2 (konservatif)', Vu_kN: r(shearVu, 3), phiVc_kN: r(phiVc, 3), ok: shearOk },
  ];
  if (flexUtil > 1) issues.push({ severity: 'error', code: 'SLAB_FLEXURE_CAPACITY_EXCEEDED', message: 'φMn pelat lebih kecil dari momen desain.' });
  const deflectionOk = !deflection || deflection.status !== 'calculated' || deflection.ok;
  if (deflection && deflection.status === 'calculated' && !deflection.ok) {
    issues.push({ severity: 'error', code: 'SLAB_DEFLECTION_EXCEEDED', message: 'Lendutan layan pelat melebihi batas.' });
  }
  return {
    element: element === 'stair_waist' ? 'rc_stair' : element,
    status: flexUtil <= 1 && shearOk && deflectionOk ? 'calculated' : 'design_check_failed',
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      thickness_mm: h,
      min_thickness_mm: r(minH, 1),
      thickness_ok: h >= minH,
      d_eff_mm: r(d, 2),
      loads: { dead_kN_m2: dead, live_kN_m2: live, ultimate_kN_m2: r(wu, 3), service_kN_m2: r(ws, 3) },
      moment: { Mu_pos_kN_m_per_m: r(MuPos, 3), Mu_neg_kN_m_per_m: r(MuNeg, 3), governing_kN_m_per_m: r(Mu, 3) },
      flexure: {
        as_required_mm2_per_m: r(asReq, 2),
        as_provided_mm2_per_m: r(asProvidedPerM, 2),
        as_shrinkage_mm2_per_m: r(asShrink, 2),
        rho: r(asReq / (b * h), 5),
        bar_diameter_mm: dia,
        bars,
        spacing_calculated_mm: r(spacingCalc, 1),
        spacing_adopted_mm: spacingAdopted,
        max_primary_spacing_mm: r(spacingMax, 1),
        max_shrinkage_spacing_mm: r(shrinkageSpacingMax, 1),
        phiMn_kN_m_per_m: r(capacity.phiMn_kN_m, 3),
        utilization: r(flexUtil, 4),
        ok: flexUtil <= 1,
      },
      shear: { Vu_kN_per_m: r(shearVu, 3), Vc_kN_per_m: r(Vc / 1000, 3), phiVc_kN_per_m: r(phiVc, 3), ok: shearOk },
      deflection,
      detailing,
    },
    formulas: trace,
    assumptions,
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

/* ---------------------------------- Tangga --------------------------------- */

export function designRcStair(input = {}) {
  const element = 'rc_stair';
  const required = ['floor_height_m', 'riser_m', 'tread_m', 'waist_thickness_m', 'landing_length_m', 'width_m', 'fc_kPa', 'fy_kPa', 'cover_m', 'bar_diameter_mm', 'live_load_kN_m2', 'finish_load_kN_m2', 'concrete_density_kN_m3'];
  const inputError = inputCheck(input, required, element);
  if (inputError) return inputError;
  const H = Number(input.floor_height_m);
  const riser = Number(input.riser_m);
  const tread = Number(input.tread_m);
  const stepsRaw = H / riser;
  const steps = Math.round(stepsRaw);
  const actualRiser = H / steps;
  const treads = Math.max(1, steps - 1);
  const flightHorizontal = treads * tread;
  const theta = Math.atan2(actualRiser, tread);
  const cosT = Math.cos(theta);
  const flightInclined = flightHorizontal / cosT;
  const t = Number(input.waist_thickness_m);
  const density = Number(input.concrete_density_kN_m3);
  const finish = Number(input.finish_load_kN_m2);
  const live = Number(input.live_load_kN_m2);
  const waistDead = density * (t / cosT + actualRiser / 2);
  const dead = waistDead + finish;
  const warnings = [];
  if (Math.abs(stepsRaw - steps) > 0.05) warnings.push(`Tinggi lantai ${H} m tidak habis dibagi riser ${riser} m; tinggi riser aktual ${r(actualRiser, 4)} m dipakai.`);
  if (actualRiser > 0.18) warnings.push(`Riser aktual ${r(actualRiser, 3)} m melebihi 0,18 m (batas kenyamanan umum); periksa geometri tangga.`);
  if (tread < 0.28) warnings.push(`Antrede ${tread} m kurang dari 0,28 m (batas kenyamanan umum); periksa geometri tangga.`);
  if (flightHorizontal + Number(input.landing_length_m) > Math.sqrt(Number(input.width_m) * 100)) { /* no-op; geometri tapak dicek di architecture */ }
  const assumptions = [
    `Tangga ${steps} riser (riser aktual ${r(actualRiser, 4)} m), ${treads} antrede ${tread} m; sudut ${r(theta * 180 / Math.PI, 2)}°, bentang miring ${r(flightInclined, 3)} m.`,
    'Pelat waist dimodelkan sebagai pelat satu arah ditumpu sederhana per 1 m lebar; beban finishing diberikan eksplisit.',
    'Beban sendiri anak tangga dihitung dari volume rata-rata 0.5×riser per m² horizontal + waist miring.',
  ];
  // Beban untuk pelat miring: w per m² horizontal dikonversi ke per m² miring = w * cos(theta)
  const flightInput = {
    span_m: flightInclined,
    thickness_m: t,
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    cover_m: input.cover_m,
    bar_diameter_mm: input.bar_diameter_mm,
    dead_load_kN_m2: dead * cosT,
    live_load_kN_m2: live * cosT,
    support_condition: 'simply_supported',
    deflection_limit_ratio: input.deflection_limit_ratio || 240,
  };
  const flight = designRcSlab(flightInput, { element: 'rc_stair_flight' });
  const landingInput = {
    span_m: Number(input.landing_length_m),
    thickness_m: t,
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    cover_m: input.cover_m,
    bar_diameter_mm: input.bar_diameter_mm,
    dead_load_kN_m2: density * t + finish,
    live_load_kN_m2: live,
    support_condition: 'simply_supported',
    deflection_limit_ratio: input.deflection_limit_ratio || 240,
  };
  const landing = designRcSlab(landingInput, { element: 'rc_stair_landing' });
  const issues = [...(flight.issues || []), ...(landing.issues || [])];
  const status = [flight.status, landing.status].includes('section_insufficient')
    ? 'section_insufficient'
    : (flight.status === 'calculated' && landing.status === 'calculated' ? 'calculated' : 'design_check_failed');
  const trace = [
    { step: 'geometry', formula: 'n_riser = H/riser; L_miring = (n_riser-1)·tread/cos(θ)', n_riser: steps, actual_riser_m: r(actualRiser, 4), flight_horizontal_m: r(flightHorizontal, 3), flight_inclined_m: r(flightInclined, 3), angle_deg: r(theta * 180 / Math.PI, 2) },
    { step: 'load', formula: 'D = ρc(t/cosθ + riser/2) + finishing; wu = 1.2D + 1.6L', waist_dead_kN_m2: r(waistDead, 3), finish_kN_m2: finish, dead_total_kN_m2: r(dead, 3), live_kN_m2: live },
    ...flight.trace.map((item) => ({ ...item, step: `flight.${item.step}` })),
    ...landing.trace.map((item) => ({ ...item, step: `landing.${item.step}` })),
  ];
  return {
    element,
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      geometry: {
        steps, treads, actual_riser_m: r(actualRiser, 4), tread_m: tread, angle_deg: r(theta * 180 / Math.PI, 2),
        flight_horizontal_m: r(flightHorizontal, 3), flight_inclined_m: r(flightInclined, 3), landing_length_m: Number(input.landing_length_m), width_m: Number(input.width_m),
      },
      loads: { self_weight_flight_kN_m2: r(waistDead, 3), finish_kN_m2: finish, dead_total_kN_m2: r(dead, 3), live_kN_m2: live },
      flight,
      landing,
      detailing: {
        flight: flight.outputs?.detailing || null,
        landing: landing.outputs?.detailing || null,
        note: 'Detail waist/landing diturunkan dari pelat miring dan bordes; tulangan sengkang/anchorage khusus tangga perlu dituangkan dalam gambar kerja.',
      },
      reinforcement: {
        main_flight: flight.outputs?.flexure || null,
        distribution_flight: { bar_diameter_mm: Number(input.bar_diameter_mm), max_spacing_mm: flight.outputs?.flexure?.max_shrinkage_spacing_mm ?? null },
        main_landing: landing.outputs?.flexure || null,
      },
    },
    formulas: trace,
    assumptions,
    warnings: [...warnings, ...(flight.warnings || []), ...(landing.warnings || [])],
    issues,
    required_data: [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

/* --------------------------------- Fondasi -------------------------------- */

export function designRcShallowFoundation(input = {}) {
  const element = 'rc_foundation';
  const required = ['type', 'column_b_m', 'column_h_m', 'fc_kPa', 'fy_kPa', 'cover_m', 'bar_diameter_mm', 'service_axial_kN', 'factored_axial_kN', 'factored_moment_kN_m', 'factored_shear_kN', 'soil_bearing_kPa', 'concrete_density_kN_m3'];
  const inputError = inputCheck(input, required, element);
  if (inputError) return { ...inputError, standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}` };
  const type = input.type;
  if (!['spread_footing', 'strip_footing', 'pile_cap'].includes(type)) {
    return { ...missingResult(element, ['type (spread_footing|strip_footing|pile_cap)'], input, 'input'), standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}` };
  }
  const fc = Number(input.fc_kPa) / 1000;
  const fy = Number(input.fy_kPa) / 1000;
  const cover = Number(input.cover_m) * 1000;
  const dia = Number(input.bar_diameter_mm);
  const c1 = Number(input.column_b_m) * 1000;
  const c2 = Number(input.column_h_m) * 1000;
  const Pservice = Number(input.service_axial_kN) * 1000;
  const Pu = Number(input.factored_axial_kN) * 1000;
  const Mu = Math.abs(Number(input.factored_moment_kN_m)) * 1e6;
  const VuDemand = Math.abs(Number(input.factored_shear_kN)) * 1000;
  const qa = Number(input.soil_bearing_kPa); // kPa = kN/m2
  const density = Number(input.concrete_density_kN_m3);
  const assumptions = [
    `Fondasi ${type}; tekan izin tanah ${qa} kPa dan berat jenis beton ${density} kN/m3 dari input eksplisit.`,
    'Tekanan kontak dianggap linear (P/A ± M/S); tahanan geser tanah dasar dan stabilitas global belum diperiksa.',
    'Untuk pile_cap: kapasitas tiang izin dan konfigurasi tiang harus diberikan lewat pile_capacity_kN & pile_count; desain pelat pile cap memakai tekanan rata-rata.',
  ];
  const warnings = [];
  const issues = [];
  const trace = [];

  if (type === 'pile_cap') {
    const Pallow = positive(input.pile_capacity_kN);
    const missingPile = [];
    if (!Pallow) missingPile.push('pile_capacity_kN');
    if (!positive(input.thickness_m)) missingPile.push('thickness_m');
    const hasPlan = positive(input.B_m) && positive(input.L_m);
    const spacing = positive(input.pile_spacing_m);
    if (!hasPlan && !spacing) missingPile.push('B_m & L_m (atau pile_spacing_m)');
    if (missingPile.length) {
      return {
        ...missingResult(element, missingPile, input, 'foundation'),
        standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}`,
        warnings: ['Data pile cap wajib eksplisit (kapasitas tiang, tebal, dan dimensi/spasi tiang); tidak ada asumsi ukuran yang dikarang.'],
      };
    }
    const pileCountCalc = Math.ceil((Pservice / 1000) / Pallow);
    const pileCount = Number(input.pile_count) || pileCountCalc;
    const H = Number(input.thickness_m);
    const capArea = hasPlan ? Number(input.B_m) * Number(input.L_m) : spacing * spacing * pileCount;
    const q = Pu / capArea;
    const capacityRatio = (Pservice / 1000) / (pileCount * Pallow);
    const As = Math.max(0.0014, (0.0018 * 420) / fy) * 1000 * (H * 1000);
    if (capacityRatio > 1) issues.push({ severity: 'error', code: 'PILE_CAPACITY_INSUFFICIENT', message: 'Kapasitas izin tiang kurang untuk beban aksial layan.' });
    return {
      element,
      status: capacityRatio > 1 ? 'design_check_failed' : 'calculated',
      design_method: 'deterministic_sni_formulas',
      standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}`,
      standard_note: STANDARD_NOTE,
      inputs: input,
      outputs: {
        foundation_type: 'pile_cap',
        pile_count_required: pileCountCalc,
        pile_count_used: pileCount,
        pile_capacity_allow_kN: Pallow,
        capacity_ratio: r(capacityRatio, 4),
        thickness_m: H,
        cap_plan_area_m2: r(capArea, 3),
        factored_pressure_kPa: r(q / 1000, 3),
        shrinkage_rebar_mm2_per_m: r(As, 2),
        detailing: hasPlan ? computeFoundationDetailing({
          element_kind: 'pile_cap',
          fc_kPa: input.fc_kPa,
          fy_kPa: input.fy_kPa,
          bar_diameter_mm: dia,
          cover_m: input.cover_m,
          B_m: input.B_m,
          L_m: input.L_m,
        }) : null,
        note: 'Desain detail pile cap (geser pons, lentur, penulangan tiang) butuh geometri & data tiang lengkap; hasil ini hanya pemeriksaan jumlah tiang dan penulangan susut awal.',
      },
      formulas: [{ step: 'pile_count', formula: 'n = ceil(P_service / P_allow); rasio = P_service/(n·P_allow)', pile_count_required: pileCountCalc, utilization: r(capacityRatio, 4) }],
      assumptions,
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

  // Ukuran telapak/strip: pakai dimensi eksplisit bila ada; jika tidak hitung luas minimum dari daya dukung.
  if (type === 'strip_footing' && !positive(input.thickness_m) && !positive(input.B_m)) {
    return {
      ...missingResult(element, ['thickness_m'], input, 'foundation'),
      standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}`,
    };
  }
  let B = positive(input.B_m);
  let L = positive(input.L_m);
  if (type === 'strip_footing') {
    if (!B) B = 1.0;
  }
  const areaReqNoSelf = (Pservice / 1000) / qa; // m2
  if (!B || !L) {
    if (type === 'strip_footing') {
      if (!L) L = 1.0;
      const assumedThickness = positive(input.thickness_m) || 0.3;
      const selfWeight = 1.0 * assumedThickness * density * (B * 1.0) / 1.0; // kN per m
      const qNet = qa - assumedThickness * density;
      if (!(qNet > 0)) return missingResult(element, ['B_m (atau kurangi ketebalan)'], input, 'foundation');
      const Bcalc = (Pservice / 1000) / qNet; // lebar per m panjang
      B = positive(input.B_m) || Bcalc;
      L = 1.0;
      warnings.push(`Lebar strip footing dihitung dari P_service/(q_izin - γ·H) = ${r(B, 3)} m; tebal ${assumedThickness} m dipakai untuk berat sendiri.`);
      void selfWeight;
    } else {
      if (input.aspect_ratio) {
        const aspect = Number(input.aspect_ratio);
        B = Math.sqrt(areaReqNoSelf * aspect);
        L = Math.sqrt(areaReqNoSelf / aspect);
      } else {
        B = Math.sqrt(areaReqNoSelf);
        L = B;
        assumptions.push('Rasio B/L tidak diberikan; telapak dianggap persegi (asumsi desain awal).');
      }
      warnings.push(`Dimensi telapak dihitung minimum dari daya dukung: B=${r(B, 3)} m, L=${r(L, 3)} m; belum termasuk berat sendiri dan momen.`);
    }
  }
  const H = positive(input.thickness_m);
  if (!H) {
    return {
      ...missingResult(element, ['thickness_m'], input, 'foundation'),
      warnings: ['Dimensi B/L dapat dihitung, tetapi tebal fondasi wajib diberikan untuk pemeriksaan geser & lentur agar tidak mengarang ketebalan.'],
      outputs: { B_m: r(B, 3), L_m: r(L, 3), required_plan_area_m2: r(areaReqNoSelf, 3) },
      standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}`,
    };
  }
  const area = B * L;
  const selfWeight = area * H * density; // kN
  const totalService = Pservice / 1000 + selfWeight;
  const qService = totalService / area;
  const qFactoredAvg = Pu / (area * 1000); // kPa
  const sectionModulus = (B * L * L) / 6;
  const qMaxMoment = qFactoredAvg + Mu / 1e6 / sectionModulus; // kPa (kN/m2)
  const hasServiceMoment = Number.isFinite(Number(input.service_moment_kN_m));
  const qMaxServiceMoment = hasServiceMoment
    ? totalService / area + Math.abs(Number(input.service_moment_kN_m)) / sectionModulus
    : null;
  const d = H * 1000 - cover - dia; // mm
  const cantilever = Math.max(0, (L * 1000 - c2) / 2); // mm, bending in L direction
  const cantileverB = Math.max(0, (B * 1000 - c1) / 2);
  // Momen lentur pada muka kolom per m lebar = q_u * c² / 2 (kPa*kN/m3? kN/m2 * m2 = kN*m/m)
  const quMax = Math.max(qMaxMoment, 0); // kN/m2
  const MuFace = (quMax * (cantilever / 1000) ** 2) / 2; // kN*m per m width
  const flex = flexureSingly({ b: 1000, d, fc, fy, MuNm: MuFace * 1e6 });
  const asShrink = Math.max(0.0014, (0.0018 * 420) / fy) * 1000 * (H * 1000);
  const asReq = Math.max(flex.section_ok ? flex.as_req_mm2 : Infinity, asShrink);
  const bars = Number.isFinite(asReq) ? providedBars(asReq, dia, 1) : null;
  const spacing = bars ? Math.max(50, Math.floor(Math.min((1000 * barAreaMm2(dia)) / asReq, Math.min(3 * H * 1000, 450)) / 10) * 10) : null;
  const flexUtil = bars ? MuFace / momentCapacityRect({ asProv: bars.as_provided_mm2, b: 1000, d, fc, fy }).phiMn_kN_m : Infinity;
  // Geser satu arah pada jarak d dari muka kolom
  const cantM = Math.max(0, (L * 1000 - c2) / 2 - d) / 1000;
  const VuOneWay = quMax * cantM; // kN per m width
  const VcOneWay = SNI2847.phi_shear * 0.17 * Math.sqrt(fc) * 1000 * d / 1000;
  // Geser pons pada d/2 dari muka kolom
  const b0 = 2 * (c1 + d + c2 + d);
  const punchingArea = (c1 + d) * (c2 + d) / 1e6;
  const VuPunch = Math.max(0, Pu / 1000 - qFactoredAvg * punchingArea);
  const phiVcPunch = SNI2847.phi_shear * 0.33 * Math.sqrt(fc) * b0 * d / 1000;
  if (qService > qa) issues.push({ severity: 'error', code: 'SOIL_BEARING_EXCEEDED', message: `Tekanan layan ${r(qService, 2)} kPa melebihi daya dukung izin ${qa} kPa.` });
  if (qMaxServiceMoment !== null && qMaxServiceMoment > qa) issues.push({ severity: 'error', code: 'SOIL_BEARING_MOMENT_EXCEEDED', message: `Tekanan layan dengan momen ${r(qMaxServiceMoment, 2)} kPa melebihi daya dukung izin ${qa} kPa.` });
  if (flexUtil > 1) issues.push({ severity: 'error', code: 'FOOTING_FLEXURE_INSUFFICIENT', message: 'Kapasitas lentur telapak tidak cukup.' });
  if (VuOneWay > VcOneWay) issues.push({ severity: 'error', code: 'FOOTING_ONE_WAY_SHEAR', message: 'Geser satu arah telapak melebihi φVc.' });
  if (VuPunch > phiVcPunch) issues.push({ severity: 'error', code: 'FOOTING_PUNCHING_SHEAR', message: 'Geser pons telapak melebihi φVc.' });
  trace.push(
    { step: 'sizing', formula: 'A_required = P_service/q_izin; q_service = (P + W_footing)/A', area_m2: r(area, 3), self_weight_kN: r(selfWeight, 3), q_service_kPa: r(qService, 3), qa_kPa: qa, ok: qService <= qa },
    { step: 'contact', formula: 'q_u,max = Pu/A + Mu/(B·L²/6)', q_u_avg_kPa: r(qFactoredAvg, 3), q_u_max_kPa: r(qMaxMoment, 3), q_service_with_M_kPa: r(qMaxServiceMoment, 3) },
    { step: 'flexure', formula: 'Mu = q_u,max × cantilever²/2 per m; As = max(As_flex, 0.0018×420/fy×b×H)', cantilever_m: r(cantilever / 1000, 3), Mu_kN_m_per_m: r(MuFace, 3), as_required_mm2_per_m: Number.isFinite(asReq) ? r(asReq, 2) : null },
    { step: 'shear_one_way', formula: 'φVc = 0.75·0.17√fc·b·d; Vu = q_u·(cantilever - d)', Vu_kN_per_m: r(VuOneWay, 3), phiVc_kN_per_m: r(VcOneWay, 3), ok: VuOneWay <= VcOneWay },
    { step: 'punching', formula: 'b0 = 2(c1+d+c2+d); φVc = 0.75·0.33√fc·b0·d', b0_mm: r(b0, 1), Vu_kN: r(VuPunch, 3), phiVc_kN: r(phiVcPunch, 3), ok: VuPunch <= phiVcPunch },
  );
  const status = issues.length ? 'design_check_failed' : 'calculated';
  const detailing = computeFoundationDetailing({
    element_kind: type,
    fc_kPa: input.fc_kPa,
    fy_kPa: input.fy_kPa,
    bar_diameter_mm: dia,
    cover_m: input.cover_m,
    B_m: B,
    L_m: L,
    as_required_mm2: Number.isFinite(asReq) ? asReq : null,
    as_provided_mm2: bars?.as_provided_mm2 ?? null,
  });
  trace.push({
    step: 'detailing',
    formula: 'ld, lewatan, kait, dan panjang potong tulang pondasi (lihat outputs.detailing)',
    ld_mm: detailing.development_length_tension_mm,
    lap_mm: detailing.lap_splice_tension?.selected_mm ?? null,
    cut_x_m: detailing.cut_length?.main_bar_x_straight_m ?? null,
    cut_y_m: detailing.cut_length?.main_bar_y_straight_m ?? null,
  });
  return {
    element,
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}`,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      foundation_type: type,
      dimensions_m: { B_m: r(B, 3), L_m: r(L, 3), H_m: r(H, 3) },
      detailing,
      plan_area_m2: r(area, 3),
      required_plan_area_m2: r(areaReqNoSelf, 3),
      self_weight_kN: r(selfWeight, 3),
      soil: { qa_kPa: qa, q_service_kPa: r(qService, 3), q_service_with_moment_kPa: qMaxServiceMoment === null ? null : r(qMaxServiceMoment, 3), q_u_avg_kPa: r(qFactoredAvg, 3), q_u_max_kPa: r(qMaxMoment, 3), ok: qService <= qa && (qMaxServiceMoment === null || qMaxServiceMoment <= qa) },
      flexure: {
        Mu_kN_m_per_m: r(MuFace, 3),
        section_ok: flex.section_ok,
        as_required_mm2_per_m: Number.isFinite(asReq) ? r(asReq, 2) : null,
        bars_per_m: bars,
        spacing_adopted_mm: spacing,
        utilization: Number.isFinite(flexUtil) ? r(flexUtil, 4) : null,
        ok: flexUtil <= 1,
      },
      shear: {
        one_way: { Vu_kN_per_m: r(VuOneWay, 3), phiVc_kN_per_m: r(VcOneWay, 3), ok: VuOneWay <= VcOneWay },
        punching: { b0_mm: r(b0, 1), Vu_kN: r(VuPunch, 3), phiVc_kN: r(phiVcPunch, 3), ok: VuPunch <= phiVcPunch },
        applied_shear_kN: r(VuDemand / 1000, 3),
      },
      column_moment_kN_m: r(Mu / 1e6, 3),
    },
    formulas: trace,
    assumptions,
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

export const CONCRETE_DESIGN_CAPABILITIES = Object.freeze({
  elements: ['rc_beam', 'rc_sloof', 'rc_column', 'rc_slab', 'rc_stair', 'rc_foundation_shallow', 'rc_pile_cap'],
  standard: DESIGN_CODES.concrete,
  checks: ['lentur', 'geser', 'tulangan minimum/maksimum', 'spasi sengkang', 'lendutan elastis orde pertama', 'interaksi P-M', 'kelangsingan & pembesaran momen', 'daya dukung tanah izin', 'geser satu arah & pons'],
  detailing: DETAILING_CAPABILITIES,
  note: STANDARD_NOTE,
});

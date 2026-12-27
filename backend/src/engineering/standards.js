/**
 * Acuan standar dan konstanta desain Engineering Engine.
 *
 * Nilai faktor di bawah adalah ketentuan umum SNI yang dikutip untuk
 * perhitungan deterministik. Semua dimensi, mutu material, beban, dan
 * parameter proyek tetap WAJIB berasal dari input — tidak ada yang dikarang.
 * Hasil perhitungan bukan sertifikasi kepatuhan SNI dan tetap perlu
 * verifikasi engineer penanggung jawab.
 */
export const DESIGN_CODES = Object.freeze({
  concrete: 'SNI 2847:2019 (persyaratan beton struktural untuk bangunan gedung)',
  steel: 'SNI 1729:2020 (spesifikasi untuk bangunan gedung baja struktural)',
  loads: 'SNI 1727:2020 (beban desain minimum)',
  seismic: 'SNI 1726:2019 (ketahanan gempa)',
  soil: 'SNI 8460:2017 (persyaratan perancangan geoteknik)',
});

export const SNI2847 = Object.freeze({
  phi_flexure: 0.90,
  phi_shear: 0.75,
  phi_compression_tied: 0.65,
  phi_compression_spiral: 0.75,
  phi_bearing: 0.65,
  concrete_unit_weight_kN_m3_default: null, // wajib input
  lambda_normal_weight: 1.0,
  es_MPa: 200000,
});

export const SNI1729 = Object.freeze({
  E_MPa: 200000,
  phi_flexure: 0.90,
  phi_shear: 1.00,
  phi_compression: 0.90,
  phi_tension_yield: 0.90,
  phi_tension_rupture: 0.75,
  phi_bolt_shear: 0.75,
  phi_bolt_bearing: 0.75,
  phi_weld: 0.75,
});

export const STANDARD_NOTE = 'Perhitungan mengikuti rumus acuan SNI yang disebutkan; bukan sertifikasi kepatuhan dan wajib ditinjau engineer.';

export function num(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function positive(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function r(value, digits = 4) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function requireFields(input, fields, context = 'input') {
  const missing = [];
  for (const field of fields) {
    const value = input?.[field];
    if (value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value))) {
      missing.push(field);
    }
  }
  return missing.length ? { ok: false, missing: missing.map((field) => `${context}.${field}`), required_data: missing.map((field) => `${context}.${field}`) } : { ok: true };
}

export function concreteEcMPa(fcMPa) {
  return 4700 * Math.sqrt(fcMPa);
}

export function beta1(fcMPa) {
  if (fcMPa <= 28) return 0.85;
  return Math.max(0.65, 0.85 - (0.05 * (fcMPa - 28)) / 7);
}

export function phiFlexureFromStrain(et, tied = true) {
  const phiComp = tied ? SNI2847.phi_compression_tied : SNI2847.phi_compression_spiral;
  if (et >= 0.005) return SNI2847.phi_flexure;
  if (et <= 0.002) return phiComp;
  return phiComp + ((SNI2847.phi_flexure - phiComp) * (et - 0.002)) / 0.003;
}

export function makeDesignResult({ element, status, inputs, outputs, formulas = [], assumptions = [], warnings = [], issues = [], required_data = [], standard_reference = null, trace = [] }) {
  const safeStatus = status || (required_data.length ? 'requires_data' : 'calculated');
  return {
    element,
    status: safeStatus,
    design_method: 'deterministic_sni_formulas',
    standard_reference: standard_reference || DESIGN_CODES.concrete,
    standard_note: STANDARD_NOTE,
    inputs,
    outputs,
    formulas,
    assumptions,
    warnings,
    issues,
    required_data,
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

export function barAreaMm2(diameterMm) {
  return (Math.PI * diameterMm * diameterMm) / 4;
}

export function defaultMaxAggregateCheck(barDiameterMm, spacingMm) {
  return { bar_diameter_mm: barDiameterMm, spacing_mm: spacingMm };
}

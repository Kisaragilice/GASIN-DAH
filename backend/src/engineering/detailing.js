/**
 * Detailing beton bertulang deterministik (panjang penyaluran, kait,
 * sambungan lewatan, dan panjang potong).
 *
 * Seluruh nilai diturunkan dari parameter eksplisit (fc, fy, diameter
 * tulangan, selimut, dimensi, dan bentang) memakai rumus pendekatan SNI
 * 2847:2019 yang disebutkan. Tidak ada dimensi/bentang yang dikarang: field
 * yang belum tersedia dikembalikan `null` dan dicatat di `required_data`.
 * Hasil tetap perhitungan awal, bukan sertifikasi kepatuhan.
 */
import { DESIGN_CODES } from './standards.js';

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function pos(value) {
  const n = num(value);
  return n !== null && n > 0 ? n : null;
}

function round(value, digits = 1) {
  const n = num(value);
  if (n === null) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** Panjang penyaluran tarik batang ulir (SNI 2847:2019 Tabel 25.4.2.3, pendekatan). */
export function tensionDevelopmentLengthMm({
  fc_kPa,
  fy_kPa,
  bar_diameter_mm,
  psi_t = 1,
  psi_e = 1,
  lambda = 1,
} = {}) {
  const fc = pos(fc_kPa);
  const fy = pos(fy_kPa);
  const db = pos(bar_diameter_mm);
  const lam = pos(lambda) ?? 1;
  if (!fc || !fy || !db) return null;
  const fcMPa = fc / 1000;
  const fyMPa = fy / 1000;
  const psiS = db <= 19 ? 0.8 : 1.0;
  const denom = db <= 19 ? 2.1 : 1.7;
  const raw = ((fyMPa * (pos(psi_t) ?? 1) * (pos(psi_e) ?? 1) * psiS) / (denom * lam * Math.sqrt(fcMPa))) * db;
  return Math.max(300, raw);
}

/** Panjang penyaluran tekan batang ulir (SNI 2847:2019 25.4.9.2). */
export function compressionDevelopmentLengthMm({
  fc_kPa, fy_kPa, bar_diameter_mm, lambda = 1,
} = {}) {
  const fc = pos(fc_kPa);
  const fy = pos(fy_kPa);
  const db = pos(bar_diameter_mm);
  const lam = pos(lambda) ?? 1;
  if (!fc || !fy || !db) return null;
  const fcMPa = fc / 1000;
  const fyMPa = fy / 1000;
  return Math.max(
    200,
    (0.24 * fyMPa * db) / (lam * Math.sqrt(fcMPa)),
    0.043 * fyMPa * db,
  );
}

/** Sambungan lewatan tarik kelas A/B (1.0 ld / 1.3 ld). */
export function tensionLapSpliceMm({
  fc_kPa, fy_kPa, bar_diameter_mm, as_required_mm2, as_provided_mm2,
} = {}) {
  const ld = tensionDevelopmentLengthMm({ fc_kPa, fy_kPa, bar_diameter_mm });
  if (ld === null) return null;
  const req = pos(as_required_mm2);
  const prov = pos(as_provided_mm2);
  // Kelas A hanya diizinkan bila As terpasang >= 2 x As diperlukan dan
  // setengah atau kurang batang disambung; tanpa rasio, Kelas B (konservatif).
  const classAllowed = req && prov ? prov >= 2 * req : false;
  return {
    class_a_mm: round(ld, 1),
    class_b_mm: round(1.3 * ld, 1),
    selected_class: classAllowed ? 'A' : 'B',
    selected_mm: round(classAllowed ? ld : 1.3 * ld, 1),
    selection_basis: classAllowed
      ? 'As terpasang >= 2 x As diperlukan; kelas A dipakai (asumsi <= 50% batang disambung).'
      : (req && prov
        ? 'As terpasang < 2 x As diperlukan; kelas B dipakai (1,3 ld).'
        : 'Rasio As terpasang/required tidak lengkap; kelas B (konservatif, 1,3 ld) dipakai.'),
  };
}

/** Sambungan lewatan tekan (SNI 2847:2019 25.5.5.1). */
export function compressionLapSpliceMm({ fy_kPa, bar_diameter_mm } = {}) {
  const fy = pos(fy_kPa);
  const db = pos(bar_diameter_mm);
  if (!fy || !db) return null;
  const fyMPa = fy / 1000;
  const base = fyMPa <= 420 ? 0.071 * fyMPa * db : (0.13 * fyMPa - 24) * db;
  return Math.max(300, base);
}

/** Panjang kait standar (SNI 2847:2019 25.3.1). */
export function hookExtensionsMm({ bar_diameter_mm, stirrup_diameter_mm } = {}) {
  const db = pos(bar_diameter_mm);
  const dt = pos(stirrup_diameter_mm);
  return {
    standard_90_mm: db ? round(Math.max(12 * db, 75), 1) : null,
    standard_180_mm: db ? round(Math.max(4 * db, 65), 1) : null,
    tie_135_mm: dt ? round(Math.max(6 * dt, 75), 1) : null,
    tie_90_mm: dt ? round(Math.max(6 * dt, 75), 1) : null,
  };
}

function stirrupCutLengthMm({ b_m, h_m, cover_m, stirrup_diameter_mm }) {
  const b = pos(b_m);
  const h = pos(h_m);
  const cover = pos(cover_m);
  if (!b || !h || cover === null) return null;
  const bMm = b * 1000;
  const hMm = h * 1000;
  const coverMm = cover * 1000;
  if (!(bMm > 2 * coverMm) || !(hMm > 2 * coverMm)) return null;
  const hooks = hookExtensionsMm({ stirrup_diameter_mm });
  if (hooks.tie_135_mm === null) return null;
  // Keliling bersih dua sisi + 2 kait 135 derajat (pendekatan).
  const length = 2 * ((bMm - 2 * coverMm) + (hMm - 2 * coverMm)) + 2 * hooks.tie_135_mm;
  return { length_mm: round(length, 1), formula: '2×((b-2c)+(h-2c)) + 2×kait_135°' };
}

function baseDetailing(required, extra = {}) {
  return {
    standard_reference: DESIGN_CODES.concrete,
    psi_factors: { psi_t: 1, psi_e: 1, lambda: 1 },
    assumptions: [
      'Faktor lokasi ψt, pelapisan ψe, dan λ diambil 1,0 (konservatif) kecuali diberikan eksplisit.',
      'Batang dianggap ulir (deformed) dengan beton berat normal.',
      'Panjang penyaluran memakai pendekatan SNI 2847:2019 tanpa reduksi faktor selimut/konfinemen tambahan.',
    ],
    required_data: [...new Set(required.filter(Boolean))],
    status: required.length ? 'partial' : 'available',
    ...extra,
  };
}

function commonLengthFields(ctx) {
  const fc_kPa = ctx.fc_kPa;
  const fy_kPa = ctx.fy_kPa;
  const bar_diameter_mm = ctx.bar_diameter_mm;
  const stirrup_diameter_mm = ctx.stirrup_diameter_mm;
  const tension = tensionDevelopmentLengthMm({
    fc_kPa,
    fy_kPa,
    bar_diameter_mm,
    psi_t: ctx.psi_t,
    psi_e: ctx.psi_e,
    lambda: ctx.lambda,
  });
  const compression = compressionDevelopmentLengthMm({
    fc_kPa, fy_kPa, bar_diameter_mm, lambda: ctx.lambda,
  });
  const lapTension = tensionLapSpliceMm({
    fc_kPa,
    fy_kPa,
    bar_diameter_mm,
    as_required_mm2: ctx.as_required_mm2,
    as_provided_mm2: ctx.as_provided_mm2,
  });
  const lapCompression = compressionLapSpliceMm({ fy_kPa, bar_diameter_mm });
  const hooks = hookExtensionsMm({ bar_diameter_mm, stirrup_diameter_mm });
  const missing = [];
  if (tension === null) missing.push('fc_kPa/fy_kPa/bar_diameter_mm');
  if (hooks.standard_90_mm === null) missing.push('bar_diameter_mm');
  if (hooks.tie_135_mm === null) missing.push('stirrup_diameter_mm');
  return { tension, compression, lapTension, lapCompression, hooks, missing };
}

/** Detailing balok/sloof: tulangan lentur + sengkang + panjang potong. */
export function computeBeamDetailing(ctx = {}) {
  const common = commonLengthFields(ctx);
  const missing = [...common.missing];
  const span = pos(ctx.span_m);
  const support = pos(ctx.support_width_m);
  const cover = pos(ctx.cover_m);
  const b = pos(ctx.b_m);
  const h = pos(ctx.h_m);
  let mainStraight = null;
  let mainHooked = null;
  if (!span) missing.push('span_m');
  if (!support) missing.push('support_width_m');
  if (!cover) missing.push('cover_m');
  if (span && support && cover) {
    const clearSpan = Math.max(0, span - support);
    const embedEach = Math.max(0, support - cover);
    mainStraight = clearSpan + 2 * embedEach;
    mainHooked = common.hooks.standard_90_mm !== null
      ? mainStraight + 2 * (common.hooks.standard_90_mm / 1000)
      : null;
  }
  const stirrup = stirrupCutLengthMm({
    b_m: b, h_m: h, cover_m: cover, stirrup_diameter_mm: ctx.stirrup_diameter_mm,
  });
  if (!stirrup) missing.push('b_m/h_m/cover_m/stirrup_diameter_mm');
  const detailing = baseDetailing(missing, {
    element_kind: ctx.element_kind || 'beam',
    development_length_tension_mm: round(common.tension, 1),
    development_length_compression_mm: round(common.compression, 1),
    lap_splice_tension: common.lapTension,
    lap_splice_compression_mm: round(common.lapCompression, 1),
    hooks: {
      standard_90_extension_mm: common.hooks.standard_90_mm,
      standard_180_extension_mm: common.hooks.standard_180_mm,
      tie_135_extension_mm: common.hooks.tie_135_mm,
    },
    cut_length: {
      main_bar_straight_m: round(mainStraight, 3),
      main_bar_with_90_hooks_m: round(mainHooked, 3),
      main_bar_basis: mainStraight !== null
        ? 'bentang as-as - lebar tumpuan + 2×(lebar tumpuan - selimut); kait 90° ditambahkan terpisah'
        : null,
      stirrup_length_mm: stirrup?.length_mm ?? null,
      stirrup_basis: stirrup?.formula ?? null,
    },
    formulas: [
      { step: 'ld_tension', formula: 'ld = max(300; (fy·ψt·ψe·ψs)/(k·λ·√fc)·db), ψs=0,8 (db≤19)/1,0, k=2,1/1,7 mm', value_mm: round(common.tension, 1) },
      { step: 'lap_tension', formula: 'kelas A = ld; kelas B = 1,3 ld', selected_mm: common.lapTension?.selected_mm ?? null },
      { step: 'hooks', formula: 'kait 90° = max(12db; 75); 180° = max(4db; 65); sengkang 135° = max(6dt; 75) mm', ...common.hooks },
      { step: 'cut_length', formula: 'potong utama = bentang bersih + 2×(lebar tumpuan - selimut); sengkang = keliling bersih + 2 kait', main_m: round(mainStraight, 3), stirrup_mm: stirrup?.length_mm ?? null },
    ],
  });
  return detailing;
}

/** Detailing kolom: tulangan utama per lantai + sengkang. */
export function computeColumnDetailing(ctx = {}) {
  const common = commonLengthFields(ctx);
  const missing = [...common.missing];
  const length = pos(ctx.length_m);
  const b = pos(ctx.b_m);
  const h = pos(ctx.h_m);
  const cover = pos(ctx.cover_m);
  if (!length) missing.push('length_m');
  if (!b || !h || !cover) missing.push('b_m/h_m/cover_m');
  const lap = common.lapTension?.selected_mm ?? null;
  const mainCut = length && lap !== null ? length + lap / 1000 : null;
  const stirrup = stirrupCutLengthMm({
    b_m: b, h_m: h, cover_m: cover, stirrup_diameter_mm: ctx.stirrup_diameter_mm,
  });
  if (!stirrup) missing.push('stirrup_diameter_mm');
  return baseDetailing(missing, {
    element_kind: 'column',
    development_length_tension_mm: round(common.tension, 1),
    development_length_compression_mm: round(common.compression, 1),
    lap_splice_tension: common.lapTension,
    lap_splice_compression_mm: round(common.lapCompression, 1),
    hooks: {
      standard_90_extension_mm: common.hooks.standard_90_mm,
      standard_180_extension_mm: common.hooks.standard_180_mm,
      tie_135_extension_mm: common.hooks.tie_135_mm,
    },
    cut_length: {
      main_bar_story_m: round(mainCut, 3),
      main_bar_basis: mainCut !== null
        ? 'tinggi lantai + sambungan lewatan tarik (penyaluran ke lantai berikutnya)'
        : null,
      stirrup_length_mm: stirrup?.length_mm ?? null,
      stirrup_basis: stirrup?.formula ?? null,
    },
    formulas: [
      { step: 'ld_tension', formula: 'ld = max(300; (fy·ψt·ψe·ψs)/(k·λ·√fc)·db) mm', value_mm: round(common.tension, 1) },
      { step: 'lap_tension', formula: 'kelas A = ld; kelas B = 1,3 ld', selected_mm: lap },
      { step: 'cut_length', formula: 'potong utama = tinggi lantai + lewatan; sengkang = keliling bersih + 2 kait 135°', main_m: round(mainCut, 3), stirrup_mm: stirrup?.length_mm ?? null },
    ],
  });
}

/** Detailing pelat: tulangan utama + bagi/susut + panjang potong. */
export function computeSlabDetailing(ctx = {}) {
  const common = commonLengthFields(ctx);
  const missing = [...common.missing];
  const span = pos(ctx.span_m);
  const cover = pos(ctx.cover_m);
  const support = pos(ctx.support_width_m);
  const width = pos(ctx.width_m);
  if (!span) missing.push('span_m');
  if (!cover) missing.push('cover_m');
  let mainCut = null;
  if (span && cover && support) {
    mainCut = span + support - 2 * cover;
  } else if (span && cover) {
    missing.push('support_width_m');
  }
  let distributionCut = null;
  if (width && cover) distributionCut = Math.max(0, width - 2 * cover);
  else missing.push('width_m (bentang arah bagi)');
  return baseDetailing(missing, {
    element_kind: 'slab',
    development_length_tension_mm: round(common.tension, 1),
    development_length_compression_mm: round(common.compression, 1),
    lap_splice_tension: common.lapTension,
    lap_splice_compression_mm: round(common.lapCompression, 1),
    hooks: {
      standard_90_extension_mm: common.hooks.standard_90_mm,
      standard_180_extension_mm: common.hooks.standard_180_mm,
      tie_135_extension_mm: common.hooks.tie_135_mm,
    },
    cut_length: {
      main_bar_m: round(mainCut, 3),
      main_bar_basis: mainCut !== null
        ? 'bentang as-as + lebar tumpuan - 2×selimut (penyaluran ke tumpuan)'
        : null,
      distribution_bar_m: round(distributionCut, 3),
      distribution_bar_basis: distributionCut !== null ? 'panjang arah bagi - 2×selimut' : null,
      stirrup_length_mm: null,
      stirrup_basis: null,
    },
    formulas: [
      { step: 'ld_tension', formula: 'ld = max(300; (fy·ψt·ψe·ψs)/(k·λ·√fc)·db) mm', value_mm: round(common.tension, 1) },
      { step: 'lap_tension', formula: 'kelas A = ld; kelas B = 1,3 ld', selected_mm: common.lapTension?.selected_mm ?? null },
      { step: 'cut_length', formula: 'potong utama = bentang + lebar tumpuan - 2 selimut; bagi = lebar - 2 selimut', main_m: round(mainCut, 3), distribution_m: round(distributionCut, 3) },
    ],
  });
}

/** Detailing pondasi telapak/strip: tulangan dua arah + panjang potong. */
export function computeFoundationDetailing(ctx = {}) {
  const common = commonLengthFields(ctx);
  const missing = [...common.missing];
  const B = pos(ctx.B_m);
  const L = pos(ctx.L_m);
  const cover = pos(ctx.cover_m);
  if (!B || !L) missing.push('B_m/L_m');
  if (!cover) missing.push('cover_m');
  const hook = common.hooks.standard_90_mm;
  const straightX = B && cover ? Math.max(0, L - 2 * cover) : null;
  const straightY = L && cover ? Math.max(0, B - 2 * cover) : null;
  const hookedX = straightX !== null && hook !== null ? straightX + 2 * (hook / 1000) : null;
  const hookedY = straightY !== null && hook !== null ? straightY + 2 * (hook / 1000) : null;
  return baseDetailing(missing, {
    element_kind: 'foundation',
    development_length_tension_mm: round(common.tension, 1),
    development_length_compression_mm: round(common.compression, 1),
    lap_splice_tension: common.lapTension,
    lap_splice_compression_mm: round(common.lapCompression, 1),
    hooks: {
      standard_90_extension_mm: common.hooks.standard_90_mm,
      standard_180_extension_mm: common.hooks.standard_180_mm,
      tie_135_extension_mm: common.hooks.tie_135_mm,
    },
    cut_length: {
      main_bar_x_straight_m: round(straightX, 3),
      main_bar_y_straight_m: round(straightY, 3),
      main_bar_x_with_hooks_m: round(hookedX, 3),
      main_bar_y_with_hooks_m: round(hookedY, 3),
      main_bar_basis: 'dimensi pondasi arah tegak lurus dikurangi 2×selimut; opsi kait 90° ditambahkan terpisah',
      stirrup_length_mm: null,
      stirrup_basis: null,
    },
    formulas: [
      { step: 'ld_tension', formula: 'ld = max(300; (fy·ψt·ψe·ψs)/(k·λ·√fc)·db) mm', value_mm: round(common.tension, 1) },
      { step: 'hooks', formula: 'kait 90° = max(12db; 75) mm', value_mm: hook },
      { step: 'cut_length', formula: 'potong x = L - 2c (+2 kait); potong y = B - 2c (+2 kait)', x_m: round(straightX, 3), y_m: round(straightY, 3) },
    ],
  });
}

export const DETAILING_CAPABILITIES = Object.freeze({
  outputs: [
    'development_length_tension_mm',
    'development_length_compression_mm',
    'lap_splice_tension',
    'lap_splice_compression_mm',
    'hooks',
    'cut_length',
  ],
  note: 'Detailing memakai pendekatan SNI 2847:2019 Tabel 25.4.2.3/25.4.9.2 dan 25.3.1; bukan sertifikasi kepatuhan dan wajib ditinjau engineer.',
});

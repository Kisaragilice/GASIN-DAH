/**
 * Desain rangka atap baja deterministik: gording (purlin) dan kuda-kuda
 * (truss) dari geometri serta beban eksplisit.
 *
 * Tidak ada profil baja, beban atap, atau geometri kuda-kuda yang dikarang.
 * Gaya batang dihitung dengan analisis rangka batang elastis linier
 * (`truss.js`); kapasitas batang diperiksa dengan `steel-design.js` (SNI 1729).
 */
import { DESIGN_CODES, STANDARD_NOTE, r } from './standards.js';
import { designSteelBeam, designSteelTensionMember, designSteelCompressionMember } from './steel-design.js';
import { analyzeTruss2D } from './truss.js';

function missingResult(element, required, input, extra = {}) {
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
    warnings: ['Data wajib belum lengkap; perhitungan tidak dijalankan agar tidak mengarang data teknis.'],
    issues: [{ severity: 'warning', code: 'REQUIRED_DATA_MISSING', message: 'Data wajib belum lengkap.', required_data: required }],
    required_data: required,
    trace: [],
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_evaluated',
    ...extra,
  };
}

function requireAll(input, fields) {
  const missing = fields.filter((field) => {
    const value = input?.[field];
    return value === null || value === undefined || value === '' || (typeof value === 'number' && !Number.isFinite(value));
  });
  return missing;
}

/* ------------------------------ Gording baja ------------------------------ */

export function designSteelPurlin(input = {}) {
  const required = [
    'span_m', 'spacing_m', 'dead_load_kN_m2', 'live_load_kN_m2',
    'E_kPa', 'Fy_kPa', 'A_m2', 'Ix_m4', 'Sx_m3', 'Zx_m3', 'ry_m', 'rts_m',
    'J_m4', 'Cw_m6', 'depth_m', 'bf_m', 'tf_m', 'tw_m', 'ho_m', 'Lb_m',
  ];
  const missingFields = requireAll(input, required);
  if (missingFields.length) return missingResult('roof_purlin', missingFields.map((f) => `input.${f}`), input);
  const span = Number(input.span_m);
  const spacing = Number(input.spacing_m);
  const D = Number(input.dead_load_kN_m2) * spacing; // kN/m
  const L = Number(input.live_load_kN_m2) * spacing;
  const W = Number(input.wind_uplift_kN_m2 || 0) * spacing;
  const cases = [];
  const addCase = (name, wDown) => {
    const absW = Math.abs(wDown);
    const Mu = absW * span * span / 8;
    const Vu = absW * span / 2;
    const design = designSteelBeam({
      ...input,
      Mu_kN_m: Mu,
      Vu_kN: Vu,
      span_m: span,
      service_load_kN_m: name.startsWith('service') ? Math.abs(wDown) : Math.abs(D + L),
      deflection_limit_mm: input.deflection_limit_mm,
      deflection_limit_ratio: input.deflection_limit_ratio,
    });
    cases.push({ name, w_kN_per_m: r(wDown, 4), Mu_kN_m: r(Mu, 3), Vu_kN: r(Vu, 3), design });
  };
  addCase('1.2D+1.6L', -1.2 * D - 1.6 * L);
  if (W > 0) addCase('0.9D-1.0W_uplift', -(0.9 * D) + W);
  addCase('service_D+L', -(D + L));
  const strengthCases = cases.filter((item) => item.name !== 'service_D+L');
  const governing = strengthCases.reduce((worst, item) => {
    const util = Math.max(item.design.outputs?.flexure?.utilization || 0, item.design.outputs?.shear?.utilization || 0);
    const worstUtil = worst ? Math.max(worst.design.outputs?.flexure?.utilization || 0, worst.design.outputs?.shear?.utilization || 0) : -1;
    return util > worstUtil ? item : worst;
  }, null);
  const service = cases.find((item) => item.name === 'service_D+L');
  const deflection = service?.design?.outputs?.deflection || { status: 'not_evaluated' };
  const issues = [...new Set(summarizeIssues(cases))];
  const anyFailed = strengthCases.some((item) => item.design.status === 'design_check_failed');
  const anyRequires = cases.some((item) => item.design.status === 'requires_data');
  let status = anyRequires ? 'requires_data' : (anyFailed ? 'design_check_failed' : 'calculated');
  if (deflection.status === 'requires_limit' || deflection.status === 'not_evaluated') {
    status = anyFailed ? 'design_check_failed' : 'requires_data';
    issues.push({ severity: 'warning', code: 'DEFLECTION_LIMIT_MISSING', message: 'Batas lendutan gording belum diberikan eksplisit.' });
  }
  if (deflection.status === 'calculated' && !deflection.ok) {
    status = 'design_check_failed';
  }
  return {
    element: 'roof_purlin',
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: input,
    outputs: {
      line_loads_kN_per_m: { dead: r(D, 4), live: r(L, 4), wind_uplift: r(W, 4) },
      cases: cases.map((item) => ({
        name: item.name,
        w_kN_per_m: item.w_kN_per_m,
        Mu_kN_m: item.Mu_kN_m,
        Vu_kN: item.Vu_kN,
        design_status: item.design.status,
        flexure_utilization: item.design.outputs?.flexure?.utilization ?? null,
        shear_utilization: item.design.outputs?.shear?.utilization ?? null,
      })),
      governing_case: governing?.name || null,
      strength: governing?.design || null,
      deflection,
      ok: status === 'calculated',
    },
    formulas: [{ step: 'line_load', formula: 'w = q(kN/m2) × spacing(m); M=wL²/8; V=wL/2; kombinasi 1.2D+1.6L dan 0.9D-1.0W' }],
    assumptions: [
      'Gording dimodelkan balok sederhana satu bentang dengan beban terbagi rata dari tributary spacing eksplisit.',
      'Beban angin diberikan sebagai uplift positif (kN/m²) pada bidang atap; faktor kemiringan atap tidak diterapkan otomatis.',
      'Profil gording dari properti eksplisit pengguna; bukan katalog produsen.',
    ],
    warnings: [
      'Analisis gording hanya satu bentang sederhana; continuous/lap joint dan torsi akibat kemiringan atap belum dicakup.',
    ],
    issues,
    required_data: status === 'requires_data' && deflection.status !== 'calculated' ? ['deflection_limit_mm atau deflection_limit_ratio'] : [],
    trace: [{ step: 'cases', cases: cases.map((c) => ({ name: c.name, w_kN_per_m: c.w_kN_per_m, Mu_kN_m: c.Mu_kN_m, Vu_kN: c.Vu_kN })) }],
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

function summarizeIssues(cases) {
  const out = [];
  for (const item of cases) {
    for (const issue of item.design.issues || []) out.push({ ...issue, case: item.name });
  }
  return out;
}

/* ------------------------------- Kuda-kuda -------------------------------- */

export function buildTriangularTrussGeometry({ span_m, rise_m, panels }) {
  const span = Number(span_m);
  const rise = Number(rise_m);
  const n = Number(panels);
  if (!(span > 0) || !(rise > 0) || !Number.isInteger(n) || n < 2 || n % 2 !== 0) {
    return { error: 'span_m > 0, rise_m > 0, dan panels bilangan genap ≥ 2 wajib.' };
  }
  const mid = n / 2;
  const xAt = (i) => (span * i) / n;
  const roofY = (i) => rise * (1 - Math.abs(2 * i / n - 1));
  const nodes = [];
  for (let i = 0; i <= n; i += 1) nodes.push({ id: `B${i}`, x_m: xAt(i), y_m: 0 });
  for (let i = 1; i < n; i += 1) nodes.push({ id: `T${i}`, x_m: xAt(i), y_m: roofY(i) });
  const elements = [];
  const add = (id, a, b, group) => elements.push({ id, node_i: a, node_j: b, group });
  for (let i = 0; i < n; i += 1) add(`BC-${i + 1}`, `B${i}`, `B${i + 1}`, 'bottom_chord');
  add('TC-1', 'B0', 'T1', 'top_chord');
  for (let i = 1; i < n - 1; i += 1) add(`TC-${i + 1}`, `T${i}`, `T${i + 1}`, 'top_chord');
  add(`TC-${n}`, `T${n - 1}`, `B${n}`, 'top_chord');
  for (let i = 1; i < n; i += 1) add(`VT-${i}`, `B${i}`, `T${i}`, 'web_vertical');
  let d = 0;
  for (let i = 1; i <= mid - 1; i += 1) { d += 1; add(`DG-${d}`, `B${i}`, `T${i + 1}`, 'web_diagonal'); }
  for (let i = mid; i <= n - 2; i += 1) { d += 1; add(`DG-${d}`, `B${i + 1}`, `T${i}`, 'web_diagonal'); }
  return { span_m: span, rise_m: rise, panels: n, nodes, elements, roof_line: Array.from({ length: n + 1 }, (_, i) => ({ i, x_m: xAt(i), y_m: roofY(i) })) };
}

function loadNodesFor(qLine_kN_per_m, span, n, uplift = 0) {
  const loads = [];
  for (let i = 0; i <= n; i += 1) {
    const nodeId = i === 0 ? 'B0' : (i === n ? `B${n}` : `T${i}`);
    const trib = (i === 0 || i === n) ? span / (2 * n) : span / n;
    const downward = qLine_kN_per_m - uplift; // uplift positive reduces downward
    loads.push({ node_id: nodeId, Fx_kN: 0, Fy_kN: -downward * trib });
  }
  return loads;
}

export function designRoofTruss(input = {}) {
  const required = ['E_kPa', 'Fy_kPa', 'span_m', 'rise_m', 'panels', 'spacing_m', 'dead_load_kN_m2', 'live_load_kN_m2'];
  const missingFields = requireAll(input, required);
  if (missingFields.length) return missingResult('roof_truss', missingFields.map((f) => `input.${f}`), input);
  const geometry = buildTriangularTrussGeometry(input);
  if (geometry.error) return missingResult('roof_truss', [geometry.error], input);
  const groups = [...new Set(geometry.elements.map((e) => e.group))];
  const memberConfig = input.members || {};
  const missingMembers = [];
  for (const group of groups) {
    const cfg = memberConfig[group];
    if (!cfg || typeof cfg !== 'object') { missingMembers.push(`members.${group}`); continue; }
    for (const field of ['A_m2', 'Ae_m2', 'r_min_m']) {
      if (!(Number(cfg[field]) > 0)) missingMembers.push(`members.${group}.${field}`);
    }
  }
  const baseInfo = {
    geometry: { span_m: geometry.span_m, rise_m: geometry.rise_m, panels: geometry.panels, nodes: geometry.nodes, elements: geometry.elements },
  };
  if (missingMembers.length) {
    return missingResult('roof_truss', missingMembers, input, {
      outputs: {
        ...baseInfo,
        required_members: groups.map((group) => ({ group, required_fields: ['A_m2', 'Ae_m2', 'r_min_m', 'Fu_kPa (opsional per grup)', 'K (opsional, default 1.0)'] })),
      },
      warnings: ['Penampang tiap grup batang (chord/web) belum diberikan; gaya batang belum dihitung karena kekakuan A belum lengkap.'],
    });
  }
  const span = geometry.span_m;
  const n = geometry.panels;
  const spacing = Number(input.spacing_m);
  const D = Number(input.dead_load_kN_m2) * spacing;
  const L = Number(input.live_load_kN_m2) * spacing;
  const W = Number(input.wind_uplift_kN_m2 || 0) * spacing;
  const cases = [
    { id: '1.2D+1.6L', q: 1.2 * D + 1.6 * L, uplift: 0 },
    ...(W > 0 ? [{ id: '0.9D-1.0W_uplift', q: 0.9 * D, uplift: W }] : []),
    { id: 'service_D+L', q: D + L, uplift: 0 },
  ];
  const caseResults = [];
  for (const loadCase of cases) {
    const loads = loadNodesFor(loadCase.q, span, n, loadCase.uplift);
    const elements = geometry.elements.map((el) => ({
      id: el.id,
      node_i: el.node_i,
      node_j: el.node_j,
      group: el.group,
      A_m2: Number(memberConfig[el.group].A_m2),
      E_kPa: Number(input.E_kPa),
    }));
    const supports = [
      { node_id: 'B0', ux: true, uy: true },
      { node_id: `B${n}`, ux: false, uy: true },
    ];
    const analysis = analyzeTruss2D({ nodes: geometry.nodes, elements, supports, loads });
    if (analysis.status !== 'completed') {
      return {
        ...missingResult('roof_truss', [analysis.error || 'rangka tidak stabil'], input),
        outputs: { ...baseInfo, case: loadCase.id, analysis_error: analysis.error || analysis.reason || null },
      };
    }
    caseResults.push({ ...loadCase, analysis });
  }

  // Selubung gaya batang per elemen
  const envelope = new Map();
  for (const member of caseResults[0].analysis.member_forces) {
    envelope.set(member.element_id, {
      element_id: member.element_id,
      group: member.group,
      length_m: member.length_m,
      max_tension_kN: 0,
      max_compression_kN: 0,
      governing_tension_case: null,
      governing_compression_case: null,
    });
  }
  for (const result of caseResults) {
    for (const member of result.analysis.member_forces) {
      const entry = envelope.get(member.element_id);
      if (member.tension_kN > entry.max_tension_kN) {
        entry.max_tension_kN = member.tension_kN;
        entry.governing_tension_case = result.id;
      }
      if (member.compression_kN > entry.max_compression_kN) {
        entry.max_compression_kN = member.compression_kN;
        entry.governing_compression_case = result.id;
      }
    }
  }
  const groupDesigns = {};
  const issues = [];
  let anyFailed = false;
  for (const group of groups) {
    const cfg = memberConfig[group];
    const members = [...envelope.values()].filter((m) => m.group === group);
    const maxTension = members.reduce((m, item) => item.max_tension_kN > m.max_tension_kN ? item : m, members[0]);
    const maxCompression = members.reduce((m, item) => item.max_compression_kN > m.max_compression_kN ? item : m, members[0]);
    const Fu_kPa = Number(cfg.Fu_kPa ?? input.Fu_kPa);
    const K = Number(cfg.K ?? 1.0);
    const tension = maxTension.max_tension_kN > 0
      ? designSteelTensionMember({
        E_kPa: Number(input.E_kPa),
        Fy_kPa: Number(input.Fy_kPa),
        Fu_kPa: Number.isFinite(Fu_kPa) ? Fu_kPa : Number(input.Fy_kPa),
        A_m2: Number(cfg.A_m2),
        Ae_m2: Number(cfg.Ae_m2),
        Pu_kN: maxTension.max_tension_kN,
      })
      : { status: 'not_applicable', outputs: null };
    const compression = maxCompression.max_compression_kN > 0
      ? designSteelCompressionMember({
        E_kPa: Number(input.E_kPa),
        Fy_kPa: Number(input.Fy_kPa),
        A_m2: Number(cfg.A_m2),
        r_min_m: Number(cfg.r_min_m),
        K,
        L_m: maxCompression.length_m,
        Pu_kN: maxCompression.max_compression_kN,
      })
      : { status: 'not_applicable', outputs: null };
    const statuses = [tension.status, compression.status];
    const groupStatus = statuses.includes('design_check_failed')
      ? 'design_check_failed'
      : (statuses.includes('requires_data') ? 'requires_data' : 'calculated');
    if (groupStatus === 'design_check_failed') anyFailed = true;
    for (const item of [tension, compression]) {
      for (const issue of item.issues || []) issues.push({ ...issue, group });
    }
    groupDesigns[group] = {
      status: groupStatus,
      section_used: { A_m2: Number(cfg.A_m2), Ae_m2: Number(cfg.Ae_m2), r_min_m: Number(cfg.r_min_m), Fu_kPa: Number.isFinite(Fu_kPa) ? Fu_kPa : null, K },
      elements_count: members.length,
      max_tension: { force_kN: r(maxTension.max_tension_kN, 3), element_id: maxTension.element_id, case: maxTension.governing_tension_case },
      max_compression: { force_kN: r(maxCompression.max_compression_kN, 3), element_id: maxCompression.element_id, length_m: maxCompression.length_m, case: maxCompression.governing_compression_case },
      tension_check: tension,
      compression_check: compression,
    };
  }

  const serviceCase = caseResults.find((item) => item.id === 'service_D+L');
  let serviceability;
  if (input.deflection_limit_ratio || input.deflection_limit_mm) {
    const limit = input.deflection_limit_mm ? Number(input.deflection_limit_mm) : span * 1000 / Number(input.deflection_limit_ratio);
    const maxDispMm = (serviceCase?.analysis.max_displacement_m || 0) * 1000;
    serviceability = {
      status: 'calculated',
      service_displacement_mm: r(maxDispMm, 3),
      limit_mm: r(limit, 3),
      limit_basis: input.deflection_limit_mm ? 'eksplisit' : `L/${input.deflection_limit_ratio}`,
      ok: maxDispMm <= limit,
    };
    if (!serviceability.ok) issues.push({ severity: 'error', code: 'ROOF_DEFLECTION_EXCEEDED', message: 'Lendutan layan kuda-kuda melebihi batas.' });
  } else {
    serviceability = { status: 'requires_data', service_displacement_mm: r((serviceCase?.analysis.max_displacement_m || 0) * 1000, 3), required_data: ['deflection_limit_mm atau deflection_limit_ratio'] };
  }
  const anyRequires = Object.values(groupDesigns).some((d) => d.status === 'requires_data') || serviceability.status === 'requires_data';
  const status = anyFailed || (serviceability.status === 'calculated' && !serviceability.ok)
    ? 'design_check_failed'
    : (anyRequires ? 'requires_data' : 'calculated');
  const reactions = caseResults.map((result) => ({
    case: result.id,
    q_kN_per_m: r(result.q, 3),
    uplift_kN_per_m: r(result.uplift, 3),
    reactions: result.analysis.reactions,
    equilibrium: result.analysis.equilibrium,
    max_displacement_mm: r(result.analysis.max_displacement_m * 1000, 3),
  }));
  const trace = [
    { step: 'geometry', formula: 'Kuda-kuda segitiga: node bawah B0..Bn dan atas T1..T(n-1) pada garis atap y=rise·(1-|2i/n-1|)', panels: n, span_m: span, rise_m: geometry.rise_m },
    { step: 'loads', formula: 'q = beban atap (kN/m²) × spacing (m); tributary joint interior = span/n, ujung = span/(2n)', cases: cases.map((c) => ({ id: c.id, q_kN_per_m: r(c.q, 3), uplift_kN_per_m: r(c.uplift, 3) })) },
    { step: 'truss_analysis', formula: 'Direct stiffness rangka batang 2D (truss.js), tumpuan sendi-rol', reactions },
    { step: 'member_envelope', elements: [...envelope.values()] },
    { step: 'member_design', groups: Object.fromEntries(Object.entries(groupDesigns).map(([k, v]) => [k, { status: v.status, section_used: v.section_used }])) },
  ];
  return {
    element: 'roof_truss',
    status,
    design_method: 'deterministic_sni_formulas',
    standard_reference: DESIGN_CODES.steel,
    standard_note: STANDARD_NOTE,
    inputs: { ...input, geometry },
    outputs: {
      geometry: { span_m: span, rise_m: geometry.rise_m, panels: n, nodes: geometry.nodes.length, elements: geometry.elements.length },
      cases: reactions,
      member_envelope: [...envelope.values()],
      groups: groupDesigns,
      serviceability,
      ok: status === 'calculated',
    },
    formulas: trace,
    assumptions: [
      `Beban atap dibagi ke joint atas kuda-kuda dengan lebar tributary spacing ${spacing} m; beban angin uplift positif.`,
      'Sambungan joint dianggap sendi sempurna dan rangka bidang 2D; eksentrisitas joint, tekuk torsional, dan torsi belum dicakup.',
      'Penampang tiap grup batang (A, Ae, r_min) dari input eksplisit; bukan katalog profil.',
      'Faktor panjang efektif K default 1.0 bila tidak diberikan per grup.',
    ],
    warnings: [
      'Hubungan sambungan kuda-kuda (gusset/baut/las) tidak dihitung di sini; pakai designSteelConnection dengan gaya batang maksimum.',
      'Stabilitas lateral sistem atap (ikatan angin/bracing) belum dimodelkan.',
    ],
    issues,
    required_data: serviceability.status === 'requires_data' ? ['deflection_limit_mm atau deflection_limit_ratio'] : [],
    trace,
    safety_verified: false,
    requires_engineer_review: true,
    standard_compliance: 'not_certified',
    generated_at: new Date().toISOString(),
  };
}

export const ROOF_DESIGN_CAPABILITIES = Object.freeze({
  elements: ['roof_purlin', 'roof_truss'],
  standard: DESIGN_CODES.steel,
  checks: ['gording lentur/geser/lendutan', 'analisis rangka batang 2D elastis linier', 'kapasitas tarik/tekan batang', 'lendutan layan kuda-kuda'],
  note: STANDARD_NOTE,
});

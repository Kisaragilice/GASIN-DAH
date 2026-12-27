/**
 * Design Engine — orkestrasi desain deterministik dari input eksplisit dan
 * hasil analisis. Analisis dan desain tetap dipisah: hasil solver tidak
 * otomatis dianggap memenuhi SNI; desain memakai rumus SNI 2847/1729 dan
 * melaporkan `requires_data` bila parameter belum lengkap.
 */
import { EngineeringError } from './errors.js';
import { DESIGN_CODES, STANDARD_NOTE } from './standards.js';
import {
  designRcBeam,
  designRcColumn,
  designRcSlab,
  designRcStair,
  designRcShallowFoundation,
  CONCRETE_DESIGN_CAPABILITIES,
} from './concrete-design.js';
import {
  designSteelBeam,
  designSteelColumn,
  designSteelTensionMember,
  designSteelCompressionMember,
  designSteelConnection,
  STEEL_DESIGN_CAPABILITIES,
} from './steel-design.js';
import {
  designSteelPurlin,
  designRoofTruss,
  ROOF_DESIGN_CAPABILITIES,
} from './roof.js';

export const DESIGN_SEPARATION_NOTE = 'Analisis struktur (OpenSeesPy) terpisah dari desain elemen. Hasil solver tidak otomatis menjadi desain tulangan/profil yang memenuhi SNI; desain memakai input eksplisit dan wajib ditinjau engineer.';

const RUNNERS = {
  rc_beam: (input) => designRcBeam(input, { element: 'rc_beam' }),
  rc_sloof: (input) => designRcBeam(input, { element: 'rc_sloof' }),
  rc_column: (input) => designRcColumn(input),
  rc_slab: (input) => designRcSlab(input, { element: 'rc_slab' }),
  rc_stair: (input) => designRcStair(input),
  rc_foundation: (input) => designRcShallowFoundation(input),
  steel_beam: (input) => designSteelBeam(input),
  steel_column: (input) => designSteelColumn(input),
  steel_tension_member: (input) => designSteelTensionMember(input),
  steel_compression_member: (input) => designSteelCompressionMember(input),
  steel_connection: (input) => designSteelConnection(input),
  roof_purlin: (input) => designSteelPurlin(input),
  roof_truss: (input) => designRoofTruss(input),
};

const ALIASES = {
  'rc.beam.flexure': 'rc_beam',
  'rc.beam.shear': 'rc_beam',
  'rc.column.axial_flexure': 'rc_column',
  'rc.slab.flexure': 'rc_slab',
  'foundation.shallow': 'rc_foundation',
  'steel.beam': 'steel_beam',
  'steel.column': 'steel_column',
  'steel.connection': 'steel_connection',
  'roof.purlin': 'roof_purlin',
  'roof.truss': 'roof_truss',
};

const MODULE_INFO = [
  { id: 'rc_beam', domain: 'beton_bertulang', title: 'Balok/sloof beton bertulang — lentur, geser, lendutan', standard: DESIGN_CODES.concrete },
  { id: 'rc_column', domain: 'beton_bertulang', title: 'Kolom beton bertulang — interaksi P-M, kelangsingan, geser', standard: DESIGN_CODES.concrete },
  { id: 'rc_slab', domain: 'beton_bertulang', title: 'Pelat beton bertulang satu arah', standard: DESIGN_CODES.concrete },
  { id: 'rc_stair', domain: 'beton_bertulang', title: 'Tangga beton bertulang (pelat waist + landing)', standard: DESIGN_CODES.concrete },
  { id: 'rc_foundation', domain: 'fondasi', title: 'Fondasi dangkal/telapak/strip/pile cap — daya dukung, lentur, geser, pons', standard: `${DESIGN_CODES.concrete}; ${DESIGN_CODES.soil}` },
  { id: 'steel_beam', domain: 'baja', title: 'Balok baja — lentur/LTB, geser, lendutan', standard: DESIGN_CODES.steel },
  { id: 'steel_column', domain: 'baja', title: 'Kolom baja — tekan lentur, interaksi aksial-lentur', standard: DESIGN_CODES.steel },
  { id: 'steel_tension_member', domain: 'baja', title: 'Batang tarik baja — leleh/putus', standard: DESIGN_CODES.steel },
  { id: 'steel_compression_member', domain: 'baja', title: 'Batang tekan baja — tekuk lentur', standard: DESIGN_CODES.steel },
  { id: 'steel_connection', domain: 'baja', title: 'Sambungan baja — baut dan las sudut', standard: DESIGN_CODES.steel },
  { id: 'roof_purlin', domain: 'atap', title: 'Gording atap baja — beban gravitasi & uplift angin', standard: DESIGN_CODES.steel },
  { id: 'roof_truss', domain: 'atap', title: 'Kuda-kuda rangka atap baja — analisis truss & kapasitas batang', standard: DESIGN_CODES.steel },
];

function resolveKind(kind) {
  const direct = String(kind || '').trim();
  const resolved = ALIASES[direct] || direct;
  if (!RUNNERS[resolved]) {
    throw new EngineeringError(404, 'UNKNOWN_DESIGN_MODULE', `Modul desain tidak dikenal: ${kind}`, {
      available: Object.keys(RUNNERS),
    });
  }
  return resolved;
}

export function requestDesign(kind, input = {}, options = {}) {
  const resolved = resolveKind(kind);
  const result = RUNNERS[resolved](input, options);
  return { ...result, design_kind: resolved };
}

export function getDesignCapabilities() {
  return {
    separation_of_analysis_and_design: true,
    implemented: MODULE_INFO.map((item) => item.id),
    modules: MODULE_INFO.map((item) => ({ ...item, status: 'implemented' })),
    concrete: CONCRETE_DESIGN_CAPABILITIES,
    steel: STEEL_DESIGN_CAPABILITIES,
    roof: ROOF_DESIGN_CAPABILITIES,
    standards: DESIGN_CODES,
    note: STANDARD_NOTE,
  };
}

export function listDesignModules() {
  return MODULE_INFO.map((item) => ({ ...item, status: 'implemented' }));
}

export function buildDesignRecord(designResult = null) {
  if (!designResult) {
    return {
      status: 'not_performed',
      implemented: true,
      separate_from_analysis: true,
      safety_verified: false,
      standard_compliance: 'not_evaluated',
      note: DESIGN_SEPARATION_NOTE,
    };
  }
  const items = Array.isArray(designResult) ? designResult : [designResult];
  const counts = {
    calculated: items.filter((item) => item.status === 'calculated').length,
    design_check_failed: items.filter((item) => item.status === 'design_check_failed').length,
    requires_data: items.filter((item) => item.status === 'requires_data').length,
    section_insufficient: items.filter((item) => item.status === 'section_insufficient').length,
  };
  return {
    status: designResult.status || (items.every((item) => item.status === 'calculated') ? 'calculated' : 'check_required'),
    implemented: true,
    separate_from_analysis: true,
    safety_verified: false,
    standard_compliance: 'not_certified',
    counts,
    elements: items.map((item) => ({
      element: item.element,
      status: item.status,
      standard_reference: item.standard_reference,
      issues: item.issues || [],
      required_data: item.required_data || [],
    })),
    note: DESIGN_SEPARATION_NOTE,
  };
}

/** Ekstrak selubung gaya absolut per elemen dari hasil analisis rangka. */
export function extractElementForceEnvelope(analysisResult) {
  const forces = analysisResult?.results?.element_forces || [];
  const envelope = {};
  for (const item of forces) {
    const ends = item.local_end_forces || [];
    const values = {
      max_abs_N_kN: 0,
      max_abs_V_kN: 0,
      max_abs_M_kN_m: 0,
    };
    for (const end of ends) {
      values.max_abs_N_kN = Math.max(values.max_abs_N_kN, Math.abs(Number(end.N_kN) || 0));
      values.max_abs_V_kN = Math.max(values.max_abs_V_kN, Math.abs(Number(end.V_kN) || 0));
      values.max_abs_M_kN_m = Math.max(values.max_abs_M_kN_m, Math.abs(Number(end.M_kN_m) || 0));
    }
    envelope[item.element_id] = {
      element_id: item.element_id,
      ...values,
      basis: 'envelope_nilai_absolut_semua_ujung_elemen',
    };
  }
  return envelope;
}

function applyEnvelopeDemand(kind, inputs, envelope, elementId) {
  const demand = envelope[elementId];
  if (!demand) return { inputs: { ...inputs }, demand_used: null };
  const merged = { ...inputs };
  const used = {};
  if (['rc_beam', 'rc_sloof', 'steel_beam', 'roof_purlin'].includes(kind)) {
    if (merged.Mu_kN_m === undefined) { merged.Mu_kN_m = demand.max_abs_M_kN_m; used.Mu_kN_m = demand.max_abs_M_kN_m; }
    if (merged.Vu_kN === undefined) { merged.Vu_kN = demand.max_abs_V_kN; used.Vu_kN = demand.max_abs_V_kN; }
  } else if (['rc_column', 'steel_column'].includes(kind)) {
    if (merged.Mu_kN_m === undefined) { merged.Mu_kN_m = demand.max_abs_M_kN_m; used.Mu_kN_m = demand.max_abs_M_kN_m; }
    if (merged.Vu_kN === undefined) { merged.Vu_kN = demand.max_abs_V_kN; used.Vu_kN = demand.max_abs_V_kN; }
    if (merged.Pu_kN === undefined) { merged.Pu_kN = demand.max_abs_N_kN; used.Pu_kN = demand.max_abs_N_kN; }
  } else if (kind === 'steel_tension_member') {
    if (merged.Pu_kN === undefined) { merged.Pu_kN = demand.max_abs_N_kN; used.Pu_kN = demand.max_abs_N_kN; }
  } else if (kind === 'steel_compression_member') {
    if (merged.Pu_kN === undefined) { merged.Pu_kN = demand.max_abs_N_kN; used.Pu_kN = demand.max_abs_N_kN; }
  }
  return {
    inputs: merged,
    demand_used: Object.keys(used).length ? {
      ...used,
      element_id: elementId,
      source: 'analysis_result.element_forces',
      basis: demand.basis,
      sign_note: 'Nilai absolut konservatif; tanda tarik/tekan tidak dibedakan otomatis. Ganti dengan demand eksplisit bila arah gaya penting.',
    } : null,
  };
}

/**
 * Desain elemen dari hasil analisis rangka.
 * @param {object} params
 * @param {object} params.analysisResult hasil runFrameAnalysis
 * @param {Array<{element_id:string, kind:string, inputs?:object}>} params.members
 */
export function designFrameMembers({ analysisResult, members = [] } = {}) {
  const envelope = extractElementForceEnvelope(analysisResult);
  const results = [];
  for (const member of members) {
    if (!member || !member.element_id || !member.kind) {
      results.push({
        element_id: member?.element_id ?? null,
        design_kind: member?.kind ?? null,
        status: 'requires_data',
        element: member?.kind || 'unknown',
        required_data: ['member.element_id dan member.kind'],
        issues: [{ severity: 'warning', code: 'MEMBER_SPEC_INCOMPLETE', message: 'Spesifikasi anggota tidak lengkap.' }],
        required_engineer_review: true,
        safety_verified: false,
      });
      continue;
    }
    const kind = resolveKind(member.kind);
    const { inputs, demand_used } = applyEnvelopeDemand(kind, member.inputs || {}, envelope, member.element_id);
    const result = requestDesign(kind, inputs);
    results.push({
      ...result,
      design_kind: kind,
      source_element_id: member.element_id,
      demand_source: demand_used ? 'analysis_result.element_forces' : 'explicit_input',
      demand_used,
    });
  }
  return {
    engine: 'design-engine',
    design_method: 'deterministic_sni_formulas',
    separate_from_analysis: true,
    generated_at: new Date().toISOString(),
    source_analysis: {
      status: analysisResult?.status ?? null,
      created_at: analysisResult?.created_at ?? null,
      frame: analysisResult?.analysis_input?.frame ?? null,
    },
    envelope,
    members: results,
    summary: {
      total: results.length,
      calculated: results.filter((item) => item.status === 'calculated').length,
      design_check_failed: results.filter((item) => item.status === 'design_check_failed').length,
      requires_data: results.filter((item) => item.status === 'requires_data').length,
      section_insufficient: results.filter((item) => item.status === 'section_insufficient').length,
    },
    safety_verified: false,
    standard_compliance: 'not_certified',
    note: DESIGN_SEPARATION_NOTE,
  };
}

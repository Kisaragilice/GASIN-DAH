/**
 * Orkestrasi analisis rangka: Building Model -> pemilihan rangka -> validasi
 * input -> solver OpenSeesPy (layanan terisolasi) -> validasi hasil.
 *
 * Tidak ada perhitungan struktur di LLM. Semua angka berasal dari model dan
 * solver; hasilnya tidak pernah diklaim aman/memenuhi SNI.
 */
import { EngineeringError } from './errors.js';
import { UNITS } from './units.js';
import { selectFrame } from './frame.js';
import {
  analyzeFrameWithSolver,
  getSolverHealth,
} from './solver-client.js';
import {
  validateAnalysisInput,
  validateAnalysisResult,
} from './validation.js';
import { buildDesignRecord, DESIGN_SEPARATION_NOTE } from './design.js';
import { summarizeEngineeringModel } from './building-model.js';

export const ENGINEERING_LIMITATIONS = [
  'Prototipe analisis hanya rangka bidang 2D elastis linier (OpenSeesPy).',
  'Beban gempa, kombinasi beban, 3D, pelat, dan efek orde kedua belum dimodelkan.',
  'Hasil solver tidak otomatis menjadi desain tulangan/profil dan bukan bukti memenuhi SNI.',
  'Pemeriksaan kapasitas, stabilitas, drift, dan detailing belum diimplementasikan.',
];

function solverPayload(frameInput) {
  return {
    model_type: 'planar_frame_2d',
    units: { ...UNITS },
    nodes: frameInput.nodes.map((node) => ({
      id: node.id,
      x_m: node.x_m,
      y_m: node.y_m,
    })),
    elements: frameInput.elements.map((element) => ({
      id: element.id,
      node_i: element.node_i,
      node_j: element.node_j,
      section_id: element.section_id,
      material_id: element.material_id,
    })),
    materials: frameInput.materials.map((material) => ({
      id: material.id,
      type: material.type,
      E_kPa: material.E_kPa,
      nu: material.nu,
    })),
    sections: frameInput.sections.map((section) => ({
      id: section.id,
      type: section.type,
      material_id: section.material_id,
      A_m2: section.A_m2,
      I_m4: section.I_m4,
      width_m: section.width_m,
      depth_m: section.depth_m,
    })),
    supports: frameInput.supports.map((support) => ({
      node_id: support.node_id,
      ux: support.ux,
      uy: support.uy,
      rz: support.rz,
    })),
    loads: {
      nodes: frameInput.loads.nodes.map((load) => ({
        node_id: load.node_id,
        Fx_kN: load.Fx_kN,
        Fy_kN: load.Fy_kN,
        Mz_kN_m: load.Mz_kN_m,
      })),
      elements: frameInput.loads.elements.map((load) => ({
        element_id: load.element_id,
        wx_kN_per_m: load.wx_kN_per_m,
        wy_kN_per_m: load.wy_kN_per_m,
      })),
    },
  };
}

export async function runFrameAnalysis(buildingModel, options = {}, deps = {}) {
  const solverAnalyze = deps.analyzeFrameWithSolver || analyzeFrameWithSolver;
  const frameInput = selectFrame(buildingModel, options);
  const preValidation = validateAnalysisInput(buildingModel, frameInput);
  if (preValidation.status === 'invalid') {
    throw new EngineeringError(422, 'MODEL_VALIDATION_FAILED', 'Model gagal validasi input analisis', {
      validation: preValidation,
    });
  }

  const payload = solverPayload(frameInput);
  const solverResult = await solverAnalyze(payload);
  const completed = solverResult?.status === 'completed' && solverResult?.success !== false;

  let postValidation = null;
  if (completed) {
    postValidation = validateAnalysisResult(
      { results: solverResult.results || {} },
      frameInput,
      solverResult,
    );
    postValidation.checks = [...preValidation.checks, ...postValidation.checks];
    postValidation.counts = {
      fail: postValidation.checks.filter((item) => item.status === 'fail').length,
      warning: postValidation.checks.filter((item) => item.status === 'warning').length,
      info: postValidation.checks.filter((item) => item.status === 'info').length,
    };
  } else {
    const failedCheck = validateAnalysisResult({ results: {} }, frameInput, solverResult);
    const checks = [...preValidation.checks, ...failedCheck.checks];
    postValidation = {
      ...failedCheck,
      checks,
      counts: {
        fail: checks.filter((item) => item.status === 'fail').length,
        warning: checks.filter((item) => item.status === 'warning').length,
        info: checks.filter((item) => item.status === 'info').length,
      },
    };
  }

  const design = buildDesignRecord(null);
  const result = {
    analyzer: 'engineering-engine',
    created_at: new Date().toISOString(),
    status: completed ? 'completed' : 'failed',
    building_model: summarizeEngineeringModel(buildingModel),
    analysis_input: {
      units: { ...UNITS },
      frame: frameInput.frame,
      nodes: payload.nodes,
      elements: payload.elements,
      materials: payload.materials,
      sections: payload.sections,
      supports: payload.supports,
      loads: payload.loads,
      notes: frameInput.warnings,
    },
    solver: solverResult?.solver || { name: 'openseespy', analysis_type: 'linear_static', model_type: 'planar_frame_2d' },
    results: completed ? solverResult.results : null,
    solver_error: completed ? null : (solverResult?.error || { code: 'SOLVER_FAILED', message: 'Analisis gagal tanpa detail' }),
    solver_warnings: solverResult?.warnings || [],
    solver_limitations: solverResult?.limitations || [],
    validation: postValidation,
    design,
    safety_verified: false,
    standard_compliance: 'not_evaluated',
    design_separation_note: DESIGN_SEPARATION_NOTE,
    limitations: ENGINEERING_LIMITATIONS,
  };
  return result;
}

export async function engineeringStatus() {
  const solver = await getSolverHealth();
  return {
    service: 'engineering-engine',
    schema: 'gasin-dah.engineering-building-model/1',
    modules: {
      building_model: 'implemented',
      geometry_engine: 'implemented_basic_from_building_model',
      structural_engine: solver.available ? 'available_via_openseespy' : 'solver_unavailable',
      design_engine: 'foundation_only_not_implemented',
      validation_engine: 'implemented_basic_checks',
      drawing_engine: 'integrated_existing',
      cost_engine: 'integrated_existing',
    },
    solver,
    notes: {
      solver_isolation: 'Solver berjalan di service Docker Compose terpisah (CPU, tanpa GPU AMD).',
      safety: 'Status solver tersedia BUKAN pernyataan model aman atau memenuhi SNI.',
    },
  };
}

/**
 * Orkestrasi analisis rangka: Building Model -> pemilihan rangka -> validasi
 * input -> solver OpenSeesPy (layanan terisolasi) -> kombinasi beban ->
 * validasi hasil -> (opsional) desain elemen deterministik.
 *
 * Tidak ada perhitungan struktur di LLM. Semua angka berasal dari model dan
 * solver; hasilnya tidak pernah diklaim aman/memenuhi SNI.
 */
import { EngineeringError } from './errors.js';
import { UNITS } from './units.js';
import { selectFrame } from './frame.js';
import { analyzeFrameWithSolver, getSolverHealth } from './solver-client.js';
import { validateAnalysisInput, validateAnalysisResult } from './validation.js';
import { buildDesignRecord, designFrameMembers, DESIGN_SEPARATION_NOTE } from './design.js';
import { summarizeEngineeringModel } from './building-model.js';
import { availableCombinations, combineCaseResults, envelopeResults } from './loads.js';

export const ENGINEERING_LIMITATIONS = [
  'Analisis rangka utama 2D elastis linier (OpenSeesPy); kombinasi beban linear dari load case eksplisit.',
  'Beban gempa, 3D, pelat, torsi, dan efek orde kedua belum dimodelkan oleh solver.',
  'Hasil solver tidak otomatis menjadi desain tulangan/profil dan bukan bukti memenuhi SNI.',
  'Desain elemen memakai rumus deterministik SNI 2847/1729 dari input eksplisit; wajib ditinjau engineer.',
];

function solverPayload(frameInput, loadOverride = null) {
  const loads = loadOverride || frameInput.loads;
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
      nodes: (loads.nodes || []).map((load) => ({
        node_id: load.node_id,
        Fx_kN: load.Fx_kN,
        Fy_kN: load.Fy_kN,
        Mz_kN_m: load.Mz_kN_m,
      })),
      elements: (loads.elements || []).map((load) => ({
        element_id: load.element_id,
        wx_kN_per_m: load.wx_kN_per_m,
        wy_kN_per_m: load.wy_kN_per_m,
      })),
    },
  };
}

async function runLoadCases(frameInput, solverAnalyze, caseLoads) {
  const caseResults = {};
  const failures = [];
  for (const [name, loads] of Object.entries(caseLoads)) {
    const hasLoad = loads.nodes.length > 0 || loads.elements.length > 0;
    if (!hasLoad) {
      failures.push({ case: name, code: 'EMPTY_LOAD_CASE', message: `Load case ${name} tidak memiliki beban.` });
      continue;
    }
    const solverResult = await solverAnalyze(solverPayload(frameInput, loads));
    const completed = solverResult?.status === 'completed' && solverResult?.success !== false;
    if (!completed) {
      failures.push({
        case: name,
        code: solverResult?.error?.code || 'SOLVER_FAILED',
        message: solverResult?.error?.message || `Analisis load case ${name} gagal`,
      });
      continue;
    }
    caseResults[name] = { results: solverResult.results || {} };
  }
  return { caseResults, failures };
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

  const caseNames = Object.keys(frameInput.load_cases || {});
  let solverResult;
  let combinationMeta = null;
  let combinedResults = null;
  let caseFailures = [];

  if (caseNames.length) {
    const run = await runLoadCases(frameInput, solverAnalyze, frameInput.load_cases);
    caseFailures = run.failures;
    if (caseFailures.length) {
      solverResult = {
        success: false,
        status: 'failed',
        error: {
          code: 'LOAD_CASE_FAILED',
          message: `Load case gagal: ${caseFailures.map((item) => `${item.case} (${item.code})`).join(', ')}`,
          details: caseFailures,
        },
        solver: { name: 'openseespy', version: null, analysis_type: 'linear_static', model_type: 'planar_frame_2d' },
        warnings: [],
        limitations: [],
      };
    } else {
      const comboInfo = availableCombinations(Object.keys(run.caseResults));
      const combinationResults = {};
      const skipped = [...comboInfo.skipped];
      for (const combo of comboInfo.usable) {
        combinationResults[combo.id] = combineCaseResults(run.caseResults, combo.factors);
      }
      let effectiveResults;
      let basis;
      if (Object.keys(combinationResults).length) {
        const envelope = envelopeResults(combinationResults);
        effectiveResults = {
          ...envelope,
          combinations: combinationResults,
          load_case_results: Object.fromEntries(Object.entries(run.caseResults).map(([name, data]) => [name, data.results])),
          envelope_source: 'load_combinations',
        };
        basis = 'combination_envelope';
      } else {
        const first = Object.entries(run.caseResults)[0];
        effectiveResults = {
          ...first[1].results,
          load_case_results: Object.fromEntries(Object.entries(run.caseResults).map(([name, data]) => [name, data.results])),
          envelope_source: 'single_load_case',
        };
        basis = 'single_load_case';
        skipped.push({ id: '(semua kombinasi)', missing_cases: [], note: 'Tidak ada kombinasi lengkap; dipakai load case pertama.' });
      }
      combinedResults = effectiveResults;
      combinationMeta = {
        load_cases: Object.keys(run.caseResults),
        combinations_used: comboInfo.usable.map((item) => item.id),
        combinations_skipped: skipped,
        envelope_basis: basis,
      };
      solverResult = {
        success: true,
        status: 'completed',
        solver: { name: 'openseespy', version: null, analysis_type: 'linear_static', model_type: 'planar_frame_2d', load_cases: Object.keys(run.caseResults) },
        results: combinedResults,
        warnings: [],
        limitations: [],
      };
    }
  } else {
    solverResult = await solverAnalyze(solverPayload(frameInput));
  }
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

  const baseResult = {
    analyzer: 'engineering-engine',
    created_at: new Date().toISOString(),
    status: completed ? 'completed' : 'failed',
    building_model: summarizeEngineeringModel(buildingModel),
    analysis_input: {
      units: { ...UNITS },
      frame: frameInput.frame,
      nodes: solverPayload(frameInput).nodes,
      elements: solverPayload(frameInput).elements,
      materials: solverPayload(frameInput).materials,
      sections: solverPayload(frameInput).sections,
      supports: solverPayload(frameInput).supports,
      loads: solverPayload(frameInput).loads,
      load_cases: Object.fromEntries(Object.entries(frameInput.load_cases || {}).map(([name, loads]) => [name, loads])),
      combination_plan: combinationMeta,
      notes: frameInput.warnings,
    },
    solver: solverResult?.solver || { name: 'openseespy', analysis_type: 'linear_static', model_type: 'planar_frame_2d' },
    results: completed ? solverResult.results : null,
    solver_error: completed ? null : (solverResult?.error || { code: 'SOLVER_FAILED', message: 'Analisis gagal tanpa detail' }),
    solver_warnings: solverResult?.warnings || [],
    solver_limitations: solverResult?.limitations || [],
    validation: postValidation,
    design: null,
    safety_verified: false,
    standard_compliance: 'not_evaluated',
    design_separation_note: DESIGN_SEPARATION_NOTE,
    limitations: ENGINEERING_LIMITATIONS,
  };

  if (Array.isArray(options.members) && options.members.length) {
    if (!completed) {
      baseResult.design = {
        ...buildDesignRecord(null),
        status: 'not_performed_analysis_failed',
        note: 'Desain tidak dijalankan karena analisis struktur gagal.',
      };
    } else {
      baseResult.design = designFrameMembers({ analysisResult: baseResult, members: options.members });
    }
  } else {
    baseResult.design = buildDesignRecord(null);
  }
  return baseResult;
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
      load_combinations: 'implemented_sni1720_linear_superposition',
      design_engine: 'implemented_deterministic_rc_steel_roof_with_review_flags',
      validation_engine: 'implemented_basic_and_design_checks',
      coordination_engine: 'implemented_architecture_structure_mep_checks',
      drawing_engine: 'integrated_existing',
      cost_engine: 'integrated_existing',
    },
    solver,
    notes: {
      solver_isolation: 'Solver berjalan di service Docker Compose terpisah (CPU, tanpa GPU AMD).',
      safety: 'Status solver tersedia BUKAN pernyataan model aman atau memenuhi SNI.',
      design: 'Desain memakai rumus SNI deterministik dan parameter eksplisit; hasil wajib ditinjau engineer.',
    },
  };
}

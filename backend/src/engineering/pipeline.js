/**
 * Pipeline otomatis Engineering Engine:
 * Building Model (satu sumber geometri) -> koordinasi arsitektur/struktur/MEP
 * -> analisis solver (opsional) -> kombinasi beban -> desain elemen -> validasi
 * -> sinkronisasi gambar kerja/volume/RAB.
 *
 * LLM/Qwen/RAG tidak menghitung apa pun. Bila parameter belum ada, tahap
 * terkait melaporkan `requires_data` dan tidak mengarang nilai.
 */
import { buildProjectEngineeringModel, buildExplicitEngineeringModel } from './building-model.js';
import { runFrameAnalysis } from './analysis.js';
import { designFrameMembers, requestDesign, buildDesignRecord } from './design.js';
import { analyzeCoordination } from './coordination.js';
import { buildDrawingSheets } from '../construction/drawings.js';
import { computeCostEstimate } from '../ai/specialists/legacy.js';
import { explainEngineeringPipeline } from './narration.js';

function summarizeDesign(members) {
  return {
    total: members.length,
    calculated: members.filter((item) => item.status === 'calculated').length,
    design_check_failed: members.filter((item) => item.status === 'design_check_failed').length,
    requires_data: members.filter((item) => item.status === 'requires_data').length,
    section_insufficient: members.filter((item) => item.status === 'section_insufficient').length,
  };
}

export async function runEngineeringPipeline({
  project = null,
  floors = [],
  engineering = {},
  frame = null,
  members = [],
  designElements = [],
  mep = {},
  specifications = null,
  includeDrawings = true,
  includeCost = false,
  narrate: shouldNarrate = false,
  llm = undefined,
  solverDeps = {},
} = {}) {
  const startedAt = new Date().toISOString();
  const engineeringModel = project
    ? buildProjectEngineeringModel({ project, floors, engineering })
    : buildExplicitEngineeringModel({ ...engineering, ...(engineering.model || {}) });

  const coordination = analyzeCoordination({
    project,
    floors,
    engineeringModel,
    mep,
    specifications,
  });

  let analysis = null;
  if (frame) {
    analysis = await runFrameAnalysis(engineeringModel, { frame }, solverDeps);
  }

  const allMembers = [...(Array.isArray(members) ? members : [])];
  const standalone = [];
  for (const item of Array.isArray(designElements) ? designElements : []) {
    if (!item || !item.kind) continue;
    if (item.element_id) allMembers.push({ element_id: item.element_id, kind: item.kind, inputs: item.inputs || {} });
    else standalone.push(item);
  }

  const designMembers = [];
  if (analysis?.status === 'completed' && allMembers.length) {
    const result = designFrameMembers({ analysisResult: analysis, members: allMembers });
    designMembers.push(...result.members);
  } else if (allMembers.length) {
    for (const member of allMembers) {
      designMembers.push({
        ...requestDesign(member.kind, member.inputs || {}),
        source_element_id: member.element_id || null,
        demand_source: 'explicit_input',
        status_note: analysis ? 'analisis gagal; demand harus diberikan eksplisit' : 'analisis tidak dijalankan; demand harus diberikan eksplisit',
      });
    }
  }
  for (const item of standalone) {
    const result = requestDesign(item.kind, item.inputs || {});
    designMembers.push({ ...result, source_element_id: item.element_id || null, demand_source: 'explicit_input' });
  }
  const summary = summarizeDesign(designMembers);
  const designStatus = designMembers.length
    ? (summary.design_check_failed || summary.section_insufficient
      ? 'design_check_failed'
      : (summary.requires_data ? 'requires_data' : 'calculated'))
    : 'not_run';
  const design = designMembers.length
    ? {
      engine: 'design-engine',
      status: designStatus,
      design_method: 'deterministic_sni_formulas',
      separate_from_analysis: true,
      members: designMembers,
      summary,
      safety_verified: false,
      standard_compliance: 'not_certified',
      generated_at: new Date().toISOString(),
    }
    : buildDesignRecord(null);

  let drawings = null;
  if (includeDrawings && project) {
    try {
      const sheets = buildDrawingSheets({ project, floors, analysis });
      drawings = {
        status: 'synchronized',
        sheet_count: sheets.meta?.sheet_count ?? (sheets.sheets?.length ?? null),
        sheet_ids: (sheets.sheets || []).map((sheet) => sheet.id),
        volume_lines: sheets.meta?.volume_lines ?? null,
        shared_model: 'construction/building-model.js dari project_floors yang sama',
      };
    } catch (error) {
      drawings = { status: 'error', error: error.message };
    }
  }

  let cost = null;
  if (includeCost && project) {
    try {
      const buildingArea = floors.reduce((sum, floor) => sum + Number(floor.width_m || 0) * Number(floor.depth_m || 0), 0) || null;
      const rab = await computeCostEstimate(project, null, buildingArea);
      cost = {
        status: 'synchronized',
        building_area_m2: buildingArea,
        total: rab?.total ?? null,
        volume_source: rab?.volume_source ?? null,
        assumptions: rab?.assumptions || [],
        note: 'RAB memakai take-off dari geometri proyek yang sama; perubahan denah memengaruhi volume/RAB saat dihitung ulang.',
      };
    } catch (error) {
      cost = { status: 'unavailable', error: error.message };
    }
  }

  const failures = [];
  for (const member of designMembers) {
    if (member.status === 'design_check_failed' || member.status === 'section_insufficient') {
      failures.push({ stage: 'design', element: member.element || member.source_element_id, issues: member.issues || [] });
    }
  }
  if (coordination.counts.error) {
    failures.push({ stage: 'coordination', detail: `${coordination.counts.error} konflik error` });
  }
  const missing = [
    ...(coordination.required_data || []),
    ...(analysis ? [] : ['frame (untuk analisis solver) bila ingin pemeriksaan struktur)']),
    ...(designMembers.length ? [] : ['design_elements/members (untuk desain elemen)']),
  ];
  const stageStatus = {
    building_model: engineeringModel.status,
    coordination: coordination.status,
    analysis: analysis ? analysis.status : 'not_run',
    design: designMembers.length ? (designMembers.every((item) => item.status === 'calculated') ? 'calculated' : (designMembers.some((item) => item.status === 'design_check_failed' || item.status === 'section_insufficient') ? 'check_failed' : 'requires_data')) : 'not_run',
    drawings: drawings?.status || 'not_run',
    cost: cost?.status || 'not_run',
  };
  const result = {
    engine: 'engineering-pipeline',
    status: failures.length ? 'check_failed' : (missing.length ? 'requires_data' : 'completed_with_review_flags'),
    started_at: startedAt,
    completed_at: new Date().toISOString(),
    stage_status: stageStatus,
    building_model: {
      schema: engineeringModel.schema,
      status: engineeringModel.status,
      summary: engineeringModel.summary,
      required_data: engineeringModel.required_data,
      validation: engineeringModel.validation,
    },
    coordination,
    analysis,
    design,
    drawings,
    cost,
    synchronization: {
      geometry_source: engineeringModel.source?.architecture_source || 'explicit',
      shared_building_model: true,
      note: 'Building Model engineering, denah, gambar kerja, volume, dan RAB memakai geometri proyek yang sama; perubahan model wajib dihitung ulang.',
    },
    failures,
    required_data: [...new Set(missing.filter(Boolean))],
    safety_verified: false,
    standard_compliance: 'not_certified',
    limitations: [
      'Pipeline tidak pernah menyatakan struktur aman atau memenuhi SNI.',
      'LLM/Qwen/RAG hanya dapat menjelaskan hasil; seluruh angka berasal dari solver/desain deterministik.',
      'Beban, dimensi, material, dan parameter tanah wajib diberikan eksplisit.',
    ],
  };
  if (shouldNarrate) {
    result.narration = await explainEngineeringPipeline(result, { llm });
    result.completed_at = new Date().toISOString();
  } else {
    result.narration = {
      status: 'not_requested',
      narration: null,
      source_of_truth: false,
      note: 'Narasi AI opsional (aktifkan dengan narrate:true); angka tetap dari perhitungan deterministik.',
    };
  }
  return result;
}

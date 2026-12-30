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
import { buildAutoDesignMembers } from './mapping.js';
import { buildDrawingBridge } from './drawing-bridge.js';
import {
  saveEngineeringRecord, summarizeRecord, updateEngineeringRecordMetadata,
} from './record.js';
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
  designParameters = null,
  inputSource = 'request',
  llm = undefined,
  solverDeps = {},
  saveRecord = null,
  recordSource = 'pipeline',
  createdBy = null,
} = {}) {
  const startedAt = new Date().toISOString();
  const resolvedDesignParameters = engineering?.design_parameters || designParameters || null;
  const engineeringWithParams = resolvedDesignParameters && !engineering.design_parameters
    ? { ...engineering, design_parameters: resolvedDesignParameters }
    : engineering;
  const engineeringModel = project
    ? buildProjectEngineeringModel({ project, floors, engineering: engineeringWithParams })
    : buildExplicitEngineeringModel({ ...engineeringWithParams, ...(engineeringWithParams.model || {}) });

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
  // Pemetaan otomatis elemen model -> spesifikasi desain hanya bila pengguna
  // memberikan parameter desain eksplisit. Member manual tetap diutamakan.
  const autoMembers = project
    ? buildAutoDesignMembers({
      model: engineeringModel,
      designParameters: resolvedDesignParameters,
      existingMembers: allMembers,
    })
    : [];
  allMembers.push(...autoMembers);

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

  // Bangun bridge murni (tanpa menghitung ulang) lalu simpan sebagai
  // Engineering Record baru. Revision lama tidak ditimpa.
  let engineeringRecord = null;
  let recordError = null;
  const bridge = buildDrawingBridge({
    model: engineeringModel,
    design,
    floors,
    specifications: Array.isArray(specifications) ? specifications : [],
  });
  const bridgeCounts = bridge.counts || {};
  const hasCalculatedElements = Number(bridgeCounts.calculated) > 0;
  const missing = [
    ...(coordination.required_data || []),
    ...(analysis ? [] : ['frame (untuk analisis solver) bila ingin pemeriksaan struktur)']),
    ...(designMembers.length
      ? (hasCalculatedElements ? [] : ['hasil desain calculated (semua elemen masih requires_data/check_failed)'])
      : ['design_elements/members (untuk desain elemen)']),
  ];
  if (project?.id && saveRecord !== false) {
    try {
      const persist = typeof saveRecord === 'function' ? saveRecord : saveEngineeringRecord;
      engineeringRecord = persist({
        projectId: project.id,
        floors,
        source: recordSource,
        input: {
          frame: frame || null,
          engineering: engineeringWithParams || {},
          design_parameters: resolvedDesignParameters,
          members: Array.isArray(members) ? members : [],
          design_elements: Array.isArray(designElements) ? designElements : [],
          mep: mep || {},
          specifications: Array.isArray(specifications) ? specifications : [],
          input_source: inputSource,
        },
        specifications: Array.isArray(specifications) ? specifications : [],
        model: engineeringModel,
        analysis,
        design,
        bridge,
        metadata: {
          pipeline_status: (summary.design_check_failed + summary.section_insufficient + (coordination.counts?.error || 0)) > 0
            ? 'check_failed'
            : (missing.length || !hasCalculatedElements ? 'requires_data' : 'completed_with_review_flags'),
          stage_status: null,
          bridge_status: bridge.status,
          geometry_source: engineeringModel.source?.architecture_source || 'explicit',
          has_calculated_elements: hasCalculatedElements,
          input_source: inputSource,
        },
        status: bridge.status,
        createdBy,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      recordError = error.message;
      engineeringRecord = null;
    }
  }
  const appliedBridge = engineeringRecord?.bridge || bridge;

  let drawings = null;
  if (includeDrawings && project) {
    try {
      const sheets = buildDrawingSheets({ project, floors, analysis, engineeringRecord });
      drawings = {
        status: 'synchronized',
        sheet_count: sheets.meta?.sheet_count ?? (sheets.sheets?.length ?? null),
        sheet_ids: (sheets.sheets || []).map((sheet) => sheet.id),
        volume_lines: sheets.meta?.volume_lines ?? null,
        shared_model: 'construction/building-model.js dari project_floors yang sama',
        drawing_basis: sheets.drawing_basis || null,
        engineering_record_revision: sheets.engineering_record?.revision ?? null,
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
  const stageStatus = {
    building_model: engineeringModel.status,
    coordination: coordination.status,
    analysis: analysis ? analysis.status : 'not_run',
    design: designMembers.length ? (designMembers.every((item) => item.status === 'calculated') ? 'calculated' : (designMembers.some((item) => item.status === 'design_check_failed' || item.status === 'section_insufficient') ? 'check_failed' : (hasCalculatedElements ? 'partial' : 'requires_data'))) : 'not_run',
    drawings: drawings?.status || 'not_run',
    cost: cost?.status || 'not_run',
  };
  const recordSummary = engineeringRecord
    ? {
      ...summarizeRecord(engineeringRecord),
      revision: engineeringRecord.revision,
      id: engineeringRecord.id,
      geometry_signature: engineeringRecord.geometry_signature,
      saved: true,
    }
    : (recordError
      ? { present: false, saved: false, error: recordError }
      : { present: false, saved: false, revision: null, status: 'not_saved', stale: null, drawing_basis: 'schematic' });
  const result = {
    engine: 'engineering-pipeline',
    status: failures.length ? 'check_failed' : (missing.length || !hasCalculatedElements ? 'requires_data' : 'completed_with_review_flags'),
    has_calculated_elements: hasCalculatedElements,
    input_source: inputSource,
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
    engineering_record: recordSummary,
    bridge: appliedBridge,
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
  // Simpan snapshot hasil ke metadata record agar hasil lengkap dapat
  // dipulihkan setelah refresh tanpa menjalankan ulang pipeline.
  if (engineeringRecord?.revision && project?.id) {
    try {
      updateEngineeringRecordMetadata(project.id, engineeringRecord.revision, {
        pipeline_status: result.status,
        result_snapshot: {
          status: result.status,
          has_calculated_elements: result.has_calculated_elements,
          input_source: result.input_source,
          started_at: result.started_at,
          completed_at: result.completed_at,
          stage_status: result.stage_status,
          building_model: result.building_model,
          coordination: result.coordination,
          drawings: result.drawings,
          cost: result.cost,
          synchronization: result.synchronization,
          failures: result.failures,
          required_data: result.required_data,
          safety_verified: result.safety_verified,
          standard_compliance: result.standard_compliance,
          limitations: result.limitations,
          narration: result.narration,
        },
      });
    } catch {
      // Kegagalan menyimpan snapshot tidak boleh membatalkan hasil hitung.
    }
  }
  return result;
}

/**
 * Pulihkan bentuk `EngineeringPipelineResult` dari record tersimpan.
 * Record baru memakai snapshot metadata lengkap; record lama tanpa snapshot
 * direkonstruksi dari model/analysis/design/bridge apa adanya (tanpa
 * mengarang koordinasi/biaya yang tidak tersimpan).
 */
export function restorePipelineResult(record) {
  if (!record) return null;
  const metadata = record.metadata && typeof record.metadata === 'object' ? record.metadata : {};
  const snapshot = metadata.result_snapshot && typeof metadata.result_snapshot === 'object'
    ? metadata.result_snapshot
    : null;
  const model = record.model || {};
  const analysis = record.analysis ?? null;
  const design = record.design || {};
  const bridge = record.bridge || {};
  const counts = bridge.counts || {};
  const hasCalculated = Number(counts.calculated) > 0;
  const engineeringRecord = {
    ...summarizeRecord(record),
    saved: true,
    id: record.id ?? null,
    revision: record.revision ?? null,
    geometry_signature: record.geometry_signature ?? null,
  };

  if (snapshot) {
    return {
      engine: 'engineering-pipeline',
      status: snapshot.status || metadata.pipeline_status || record.status || 'requires_data',
      has_calculated_elements: snapshot.has_calculated_elements ?? metadata.has_calculated_elements ?? hasCalculated,
      input_source: snapshot.input_source || metadata.input_source || record.input?.input_source || 'saved',
      started_at: snapshot.started_at || null,
      completed_at: snapshot.completed_at || record.generated_at || null,
      stage_status: snapshot.stage_status || {},
      building_model: snapshot.building_model || {
        schema: model.schema || null,
        status: model.status || null,
        summary: model.summary || {},
        required_data: model.required_data || [],
        validation: model.validation || {},
      },
      coordination: snapshot.coordination || null,
      analysis,
      design,
      engineering_record: engineeringRecord,
      bridge,
      drawings: snapshot.drawings || null,
      cost: snapshot.cost || null,
      synchronization: snapshot.synchronization || null,
      failures: snapshot.failures || [],
      required_data: snapshot.required_data || [],
      safety_verified: snapshot.safety_verified ?? false,
      standard_compliance: snapshot.standard_compliance || 'not_certified',
      limitations: snapshot.limitations || [],
      narration: snapshot.narration || null,
      restored: true,
    };
  }

  const stageStatus = {
    building_model: model.status || 'recorded',
    coordination: 'not_recorded',
    analysis: analysis?.status || 'not_run',
    design: design.status || (hasCalculated ? 'calculated' : 'requires_data'),
    drawings: record.stale ? 'stale' : (hasCalculated ? 'synchronized' : 'not_run'),
    cost: 'not_run',
  };
  return {
    engine: 'engineering-pipeline',
    status: record.status || (hasCalculated ? 'completed_with_review_flags' : 'requires_data'),
    has_calculated_elements: hasCalculated,
    input_source: record.input?.input_source || 'saved',
    started_at: null,
    completed_at: record.generated_at || null,
    stage_status: stageStatus,
    building_model: {
      schema: model.schema || null,
      status: model.status || 'recorded',
      summary: model.summary || {},
      required_data: model.required_data || [],
      validation: model.validation || {},
    },
    coordination: {
      engine: 'coordination',
      status: 'not_recorded',
      counts: { total: 0, error: 0, warning: 0 },
      conflicts: [],
      required_data: [],
    },
    analysis,
    design,
    engineering_record: engineeringRecord,
    bridge,
    drawings: {
      status: record.stale ? 'stale' : (hasCalculated ? 'synchronized' : 'not_run'),
      sheet_count: null,
      drawing_basis: null,
      restored_from_legacy_record: true,
    },
    cost: null,
    synchronization: null,
    failures: [],
    required_data: model.required_data || [],
    safety_verified: false,
    standard_compliance: 'not_certified',
    limitations: [
      'Dipulihkan dari record lama tanpa snapshot hasil lengkap; jalankan ulang bila butuh rincian koordinasi/biaya.',
    ],
    narration: {
      status: 'not_requested',
      narration: null,
      source_of_truth: false,
      note: 'Riwayat lama tidak menyimpan narasi.',
    },
    restored: true,
    restored_from_legacy_record: true,
  };
}

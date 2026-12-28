import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import { ApiError, ok, safeJson, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { parseProject } from '../ai/orchestrator.js';
import { buildFloorPlans } from '../construction/floors.js';
import { buildBuildingModel } from '../construction/building-model.js';
import {
  UNITS,
  ENGINEERING_LIMITATIONS,
  buildProjectEngineeringModel,
  buildExplicitEngineeringModel,
  runFrameAnalysis,
  engineeringStatus,
  getDesignCapabilities,
  validationCapabilities,
  requestDesign,
  designFrameMembers,
  analyzeCoordination,
  runEngineeringPipeline,
  buildDrawingBridge,
} from '../engineering/index.js';
import {
  saveEngineeringRecord,
  getLatestEngineeringRecord,
  getEngineeringRecordByRevision,
  listEngineeringRecords,
  deleteEngineeringRecords,
  summarizeRecord,
} from '../engineering/record.js';

const router = Router();

/* ------------------------------ Schemas ---------------------------------- */

const gridItemSchema = z.object({
  id: z.string().trim().min(1).max(20).optional(),
  label: z.string().trim().min(1).max(20).optional(),
  coordinate_m: z.number().finite().optional(),
}).strict();

const gridAxisSchema = z.array(z.union([z.number().finite(), gridItemSchema])).max(40);

const frameSchema = z.object({
  axis: z.enum(['x', 'y']),
  line: z.string().trim().min(1).max(20),
  levels: z.array(z.string().trim().min(1).max(20)).min(2).max(20).optional(),
}).strict();

const materialSchema = z.object({
  id: z.string().trim().min(1).max(60),
  type: z.string().trim().max(60).optional(),
  E_kPa: z.number().positive().optional(),
  nu: z.number().finite().optional(),
  fc_kPa: z.number().positive().optional(),
  fy_kPa: z.number().positive().optional(),
  density_kN_m3: z.number().positive().optional(),
  notes: z.string().max(300).optional(),
}).strict();

const sectionSchema = z.object({
  id: z.string().trim().min(1).max(60),
  type: z.string().trim().max(60).optional(),
  material_id: z.string().trim().min(1).max(60).optional(),
  A_m2: z.number().positive().optional(),
  I_m4: z.number().positive().optional(),
  width_m: z.number().positive().optional(),
  depth_m: z.number().positive().optional(),
  thickness_m: z.number().positive().optional(),
  notes: z.string().max(300).optional(),
}).strict();

const assignmentEntrySchema = z.union([
  z.string().trim().min(1).max(60),
  z.object({
    default: z.string().trim().min(1).max(60).optional(),
    elements: z.record(z.string(), z.string().trim().min(1).max(60)).optional(),
  }).strict(),
]);

const assignmentsSchema = z.object({
  columns: assignmentEntrySchema.optional(),
  beams: assignmentEntrySchema.optional(),
  slabs: assignmentEntrySchema.optional(),
  foundations: assignmentEntrySchema.optional(),
}).strict();

const supportSchema = z.object({
  level_id: z.string().trim().min(1).max(20),
  grid_x: z.string().trim().min(1).max(20).optional(),
  grid_y: z.string().trim().min(1).max(20).optional(),
  ux: z.boolean(),
  uy: z.boolean(),
  rz: z.boolean(),
}).strict();

const nodeLoadSchema = z.object({
  level_id: z.string().trim().min(1).max(20),
  grid_x: z.string().trim().min(1).max(20).optional(),
  grid_y: z.string().trim().min(1).max(20).optional(),
  Fx_kN: z.number().finite().optional(),
  Fy_kN: z.number().finite().optional(),
  Mz_kN_m: z.number().finite().optional(),
}).strict();

const elementLoadSchema = z.object({
  element_id: z.string().trim().min(1).max(80),
  wx_kN_per_m: z.number().finite().optional(),
  wy_kN_per_m: z.number().finite().optional(),
}).strict();

const loadsSchema = z.object({
  nodes: z.array(nodeLoadSchema).max(500).optional(),
  elements: z.array(elementLoadSchema).max(500).optional(),
}).strict();

const loadCasesSchema = z.record(z.string().trim().min(1).max(10), loadsSchema);

const memberDesignSchema = z.object({
  element_id: z.string().trim().min(1).max(120),
  kind: z.string().trim().min(1).max(60),
  inputs: z.any().optional(),
}).strict();

const designElementSchema = z.object({
  element_id: z.string().trim().min(1).max(120).optional(),
  kind: z.string().trim().min(1).max(60),
  inputs: z.any().optional(),
}).strict();

const engineeringSpecSchema = z.object({
  materials: z.array(materialSchema).max(100).optional(),
  sections: z.array(sectionSchema).max(200).optional(),
  assignments: assignmentsSchema.optional(),
  supports: z.array(supportSchema).max(500).optional(),
  loads: loadsSchema.optional(),
  load_cases: loadCasesSchema.optional(),
  design_parameters: z.any().optional(),
}).strict();

const projectAnalyzeSchema = z.object({
  frame: frameSchema,
  materials: z.array(materialSchema).max(100).optional(),
  sections: z.array(sectionSchema).max(200).optional(),
  assignments: assignmentsSchema.optional(),
  supports: z.array(supportSchema).max(500).optional(),
  loads: loadsSchema.optional(),
  load_cases: loadCasesSchema.optional(),
  members: z.array(memberDesignSchema).max(200).optional(),
}).strict();

const explicitAnalyzeSchema = z.object({
  name: z.string().trim().max(120).optional(),
  levels: z.array(z.object({
    id: z.string().trim().min(1).max(20).optional(),
    floor_index: z.number().int().min(1).max(100).nullable().optional(),
    elevation_m: z.number().finite(),
  }).strict()).min(2).max(12),
  grid: z.object({
    x: gridAxisSchema,
    y: gridAxisSchema,
  }).strict(),
  frame: frameSchema,
  rooms: z.array(z.object({}).passthrough()).max(300).optional(),
  materials: z.array(materialSchema).max(100).optional(),
  sections: z.array(sectionSchema).max(200).optional(),
  assignments: assignmentsSchema.optional(),
  supports: z.array(supportSchema).max(500).optional(),
  loads: loadsSchema.optional(),
  load_cases: loadCasesSchema.optional(),
  members: z.array(memberDesignSchema).max(200).optional(),
}).strict();

const designRequestSchema = z.object({
  kind: z.string().trim().min(1).max(60),
  input: z.any().optional(),
}).strict();

const designBatchSchema = z.object({
  elements: z.array(designElementSchema).max(200),
  analysis_result: z.any().optional(),
  members: z.array(memberDesignSchema).max(200).optional(),
}).strict();

const projectPipelineSchema = z.object({
  frame: frameSchema.optional(),
  engineering: engineeringSpecSchema.optional(),
  members: z.array(memberDesignSchema).max(200).optional(),
  design_elements: z.array(designElementSchema).max(200).optional(),
  mep: z.any().optional(),
  specifications: z.array(z.any()).max(500).optional(),
  include_drawings: z.boolean().optional(),
  include_cost: z.boolean().optional(),
  narrate: z.boolean().optional(),
  design_parameters: z.any().optional(),
}).strict();

const engineeringRecordSchema = z.object({
  status: z.string().trim().min(1).max(60).optional(),
  source: z.string().trim().min(1).max(60).optional(),
  input: z.any().optional(),
  specifications: z.array(z.any()).max(500).optional(),
  model: z.any().optional(),
  analysis: z.any().nullable().optional(),
  design: z.any().optional(),
  bridge: z.any().optional(),
  metadata: z.any().optional(),
  geometry_signature: z.string().trim().max(128).optional(),
}).strict();

const coordinationSchema = z.object({
  engineering: engineeringSpecSchema.optional(),
  mep: z.any().optional(),
  specifications: z.array(z.any()).max(500).optional(),
}).strict();

/* ------------------------------ Helpers ---------------------------------- */

function getOwnedProject(req) {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
  if (row.user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke proyek ini');
  }
  return parseProject(row);
}

function serializeFloor(row) {
  return {
    floor_index: row.floor_index,
    width_m: row.width_m,
    depth_m: row.depth_m,
    ceiling_height_m: row.ceiling_height_m ?? 3,
    rooms: JSON.parse(row.rooms || '[]'),
    is_custom: Boolean(row.is_custom),
  };
}

function loadOrGenerateFloors(project) {
  let rows = getDb().prepare(
    'SELECT * FROM project_floors WHERE project_id = ? ORDER BY floor_index'
  ).all(project.id);
  if (!rows.length) {
    const generated = buildFloorPlans(project, project.building_requirements?.floors);
    transaction((db) => {
      const stmt = db.prepare(
        `INSERT INTO project_floors (project_id, floor_index, width_m, depth_m, ceiling_height_m, rooms, is_custom)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id, floor_index) DO NOTHING`
      );
      for (const floor of generated) {
        stmt.run(
          project.id,
          floor.floor_index,
          floor.width_m ?? null,
          floor.depth_m ?? null,
          floor.ceiling_height_m ?? null,
          safeJson(floor.rooms || []),
          0,
        );
      }
    });
    rows = getDb().prepare(
      'SELECT * FROM project_floors WHERE project_id = ? ORDER BY floor_index'
    ).all(project.id);
  }
  return rows.map(serializeFloor);
}

function explicitInput(body) {
  return {
    name: body.name,
    levels: body.levels,
    grid: body.grid,
    rooms: body.rooms,
    materials: body.materials,
    sections: body.sections,
    assignments: body.assignments,
    supports: body.supports,
    loads: body.loads,
    load_cases: body.load_cases,
  };
}

/* ------------------------------- Routes ---------------------------------- */

router.get('/capabilities', wrap(async (req, res) => {
  const status = await engineeringStatus();
  return ok(res, {
    modules: status.modules,
    schema: status.schema,
    units: UNITS,
    design: getDesignCapabilities(),
    validation: validationCapabilities(),
    limitations: ENGINEERING_LIMITATIONS,
    safety_note: 'Hasil analisis tidak menyatakan struktur aman atau memenuhi SNI.',
  }, 'Kemampuan Engineering Engine');
}));

router.get('/status', wrap(async (req, res) => {
  return ok(res, await engineeringStatus(), 'Status Engineering Engine');
}));

router.post('/frame/analyze', authRequired, wrap(async (req, res) => {
  const body = validate(explicitAnalyzeSchema, req.body || {});
  const model = buildExplicitEngineeringModel(explicitInput(body));
  const result = await runFrameAnalysis(model, { frame: body.frame, members: body.members });
  return ok(res, result, result.status === 'completed' ? 'Analisis rangka selesai' : 'Analisis rangka gagal');
}));

router.get('/projects/:id/model', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const floors = loadOrGenerateFloors(project);
  const model = buildProjectEngineeringModel({ project, floors });
  return ok(res, model, 'Engineering Building Model proyek');
}));

router.post('/projects/:id/analyze', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const body = validate(projectAnalyzeSchema, req.body || {});
  const floors = loadOrGenerateFloors(project);
  const model = buildProjectEngineeringModel({
    project,
    floors,
    engineering: {
      materials: body.materials,
      sections: body.sections,
      assignments: body.assignments,
      supports: body.supports,
      loads: body.loads,
      load_cases: body.load_cases,
    },
  });
  const result = await runFrameAnalysis(model, { frame: body.frame, members: body.members });
  return ok(res, result, result.status === 'completed' ? 'Analisis rangka proyek selesai' : 'Analisis rangka proyek gagal');
}));


router.post('/design', authRequired, wrap(async (req, res) => {
  const body = validate(designRequestSchema, req.body || {});
  const result = requestDesign(body.kind, body.input || {});
  return ok(res, result, `Desain ${body.kind} selesai`);
}));

router.post('/design/batch', authRequired, wrap(async (req, res) => {
  const body = validate(designBatchSchema, req.body || {});
  const elements = body.elements || [];
  if (body.analysis_result) {
    const memberSpecs = elements.filter((item) => item.element_id).map((item) => ({ element_id: item.element_id, kind: item.kind, inputs: item.inputs || {} }));
    if (body.members?.length) memberSpecs.push(...body.members);
    const result = designFrameMembers({ analysisResult: body.analysis_result, members: memberSpecs });
    const standalone = elements.filter((item) => !item.element_id).map((item) => ({ ...requestDesign(item.kind, item.inputs || {}), source_element_id: null, demand_source: 'explicit_input' }));
    return ok(res, { ...result, members: [...result.members, ...standalone] }, 'Desain batch dari hasil analisis selesai');
  }
  const results = elements.map((item) => ({ ...requestDesign(item.kind, item.inputs || {}), source_element_id: item.element_id || null, demand_source: 'explicit_input' }));
  return ok(res, { engine: 'design-engine', generated_at: new Date().toISOString(), members: results, count: results.length, safety_verified: false, standard_compliance: 'not_certified' }, 'Desain batch selesai');
}));

router.post('/projects/:id/coordination', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const body = validate(coordinationSchema, req.body || {});
  const floors = loadOrGenerateFloors(project);
  const engineeringModel = buildProjectEngineeringModel({ project, floors, engineering: body.engineering || {} });
  const architecturalModel = buildBuildingModel({ project, floors });
  const result = analyzeCoordination({
    project,
    floors,
    architecturalModel,
    engineeringModel,
    mep: body.mep || {},
    specifications: body.specifications || null,
  });
  return ok(res, result, 'Koordinasi arsitektur-struktur-MEP selesai');
}));

async function handleProjectPipeline(req, res, { designOnly = false } = {}) {
  const project = getOwnedProject(req);
  const body = validate(projectPipelineSchema, req.body || {});
  const floors = loadOrGenerateFloors(project);
  const result = await runEngineeringPipeline({
    project,
    floors,
    engineering: { ...(body.engineering || {}), ...(body.design_parameters ? { design_parameters: body.design_parameters } : {}) },
    frame: body.frame || null,
    members: body.members || [],
    designElements: body.design_elements || [],
    mep: body.mep || {},
    specifications: body.specifications || null,
    includeDrawings: designOnly ? false : body.include_drawings !== false,
    includeCost: designOnly ? false : body.include_cost === true,
    narrate: body.narrate === true,
    recordSource: designOnly ? 'design' : 'pipeline',
    createdBy: req.user?.id ?? null,
    designParameters: body.design_parameters || body.engineering?.design_parameters || null,
  });
  return ok(res, result, 'Pipeline Engineering Engine selesai');
}

/* ---------------------- Project Engineering Record ---------------------- */

router.get('/projects/:id/engineering-record', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const floors = loadOrGenerateFloors(project);
  const record = getLatestEngineeringRecord(project.id, { floors });
  const summary = summarizeRecord(record);
  return ok(res, {
    ...summary,
    record,
    history: listEngineeringRecords(project.id, { floors, limit: 20 }),
  }, record ? 'Record engineering terbaru' : 'Belum ada record engineering');
}));

router.get('/projects/:id/engineering-record/:revision', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const revision = Number(req.params.revision);
  if (!Number.isInteger(revision) || revision < 1) {
    throw new ApiError(422, 'INVALID_REVISION', 'Revision harus bilangan bulat positif');
  }
  const floors = loadOrGenerateFloors(project);
  const record = getEngineeringRecordByRevision(project.id, revision, { floors });
  if (!record) throw new ApiError(404, 'RECORD_NOT_FOUND', `Record engineering revisi ${revision} tidak ditemukan`);
  return ok(res, { ...summarizeRecord(record), record }, `Record engineering revisi ${revision}`);
}));

router.put('/projects/:id/engineering-record', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const body = validate(engineeringRecordSchema, req.body || {});
  const floors = loadOrGenerateFloors(project);
  let model = body.model;
  if (!model) {
    model = buildProjectEngineeringModel({ project, floors, engineering: body.input?.engineering || {} });
  }
  const design = body.design || {};
  const specifications = Array.isArray(body.specifications) ? body.specifications : [];
  const bridge = body.bridge || buildDrawingBridge({ model, design, floors, specifications });
  const record = saveEngineeringRecord({
    projectId: project.id,
    floors,
    source: body.source || 'manual',
    input: body.input || {},
    specifications,
    model,
    analysis: body.analysis ?? null,
    design,
    bridge,
    metadata: body.metadata || {},
    status: body.status || bridge.status || 'requires_data',
    createdBy: req.user?.id ?? null,
  });
  return ok(res, { ...summarizeRecord(record), record }, `Record engineering revisi ${record.revision} disimpan`);
}));

router.delete('/projects/:id/engineering-record', authRequired, wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const revision = req.query.revision !== undefined ? Number(req.query.revision) : null;
  if (revision !== null && (!Number.isInteger(revision) || revision < 1)) {
    throw new ApiError(422, 'INVALID_REVISION', 'Revision harus bilangan bulat positif');
  }
  const deleted = deleteEngineeringRecords(project.id, { revision });
  return ok(res, { deleted, revision }, deleted ? 'Record engineering dihapus' : 'Tidak ada record engineering yang dihapus');
}));

router.post('/projects/:id/pipeline', authRequired, wrap(async (req, res) => handleProjectPipeline(req, res)));
router.post('/projects/:id/full', authRequired, wrap(async (req, res) => handleProjectPipeline(req, res)));
router.post('/projects/:id/design', authRequired, wrap(async (req, res) => handleProjectPipeline(req, res, { designOnly: true })));

export default router;

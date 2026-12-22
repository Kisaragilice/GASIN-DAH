import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import {
  ApiError, ok, parseJson, parsePagination, safeJson, validate, wrap,
} from '../http.js';
import { authRequired } from '../middleware/auth.js';
import {
  buildTimeline, createAnalysis, formatIDR, getAnalysisDetail, getLatestAnalysis, parseProject, runAnalysis,
} from '../ai/orchestrator.js';

function getAnalysisDetailById(id) {
  return getAnalysisDetail(id);
}
import { computeCostEstimate, computeOptimization } from '../ai/agents.js';
import { executeTool } from '../ai/tools.js';
import { resolveStoredPath } from './files.js';
import { buildRabWorkbook, rabExportFilename } from '../export/rab-export.js';
import { enforceQuota, runQueuedAi } from '../ai/queue.js';

const router = Router();
router.use(authRequired);

const landSchema = z.object({
  length: z.number().positive().optional(),
  width: z.number().positive().optional(),
  area: z.number().positive().optional(),
  location: z.string().optional(),
}).passthrough();

const roomSchema = z.object({
  key: z.string().min(1).max(40).optional(),
  type: z.string().min(1).max(40).optional(),
  label: z.string().max(80).optional(),
  count: z.number().int().min(1).max(20).optional(),
  area: z.number().positive().max(500).optional(),
  // Penugasan ruang ke lantai tertentu (1-8); kosong = lantai 1 / semua.
  floor: z.number().int().min(1).max(8).optional(),
}).passthrough().refine((room) => Boolean(room.key || room.type), {
  message: 'Ruang butuh key atau type',
});

const qualityLevel = z.enum(['hemat', 'standar', 'premium']);

const buildingSchema = z.object({
  // Jenis bangunan bebas: tidak dibatasi kategori tetap.
  building_type: z.string().max(120).optional(),
  floors: z.number().int().min(1).max(8).optional(),
  bedrooms: z.number().int().min(1).max(10).optional(),
  bathrooms: z.number().int().min(1).max(10).optional(),
  occupants: z.number().int().min(1).max(5000).optional(),
  style: z.string().max(120).optional(),
  quality: qualityLevel.optional(),
  // Kombinasi kualitas per kelompok pekerjaan.
  quality_mix: z.record(z.string().max(40), qualityLevel).optional(),
  rooms: z.array(roomSchema).max(30).optional(),
  priorities: z.array(z.string().max(80)).max(10).optional(),
  timeline_enabled: z.boolean().optional(),
  ceiling_height_m: z.number().optional(),
  ventilation_ratio: z.number().optional(),
}).passthrough();

const createProjectSchema = z.object({
  name: z.string().min(2).max(255),
  location: z.string().max(255).optional(),
  budget_limit: z.number().int().positive().optional(),
  land_info: landSchema.optional(),
  building_requirements: buildingSchema.optional(),
  land: landSchema.optional(),
  building: buildingSchema.optional(),
});

const updateProjectSchema = createProjectSchema.partial().omit({ land: true, building: true });

const statusSchema = z.object({
  status: z.enum(['draft', 'in_analysis', 'waiting_approval', 'in_progress', 'completed', 'failed', 'archived']),
  progress: z.number().min(0).max(100).optional(),
});

const analyzeSchema = z.object({
  mode: z.enum(['auto', 'deterministic']).optional(),
  wait: z.boolean().optional(),
});

const timelineUpdateSchema = z.object({
  progress: z.number().min(0).max(100),
  phase_id: z.string().optional(),
});

function getOwnedProject(req) {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
  if (row.user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke proyek ini');
  }
  return parseProject(row);
}

function serialize(row) {
  return parseProject(row);
}

const toolCaller = async (name, args) => (await executeTool(name, args || {}, { db: getDb() })).result;

function budgetSummary(project, rab) {
  const total = Number(rab?.total_estimate) || 0;
  const limit = Number(project.budget_limit) || 0;
  return {
    total_estimate: total,
    budget_limit: limit,
    remaining: limit > 0 ? limit - total : null,
    utilization_pct: limit > 0 ? Math.round((total / limit) * 1000) / 10 : null,
    over_budget: limit > 0 && total > limit,
  };
}

/* ------------------------------ Projects ------------------------------ */

router.get('/', wrap(async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const status = req.query.status ? String(req.query.status) : null;
  const q = req.query.q ? String(req.query.q) : null;

  const clauses = ['user_id = ?'];
  const params = [req.user.id];
  if (status) { clauses.push('status = ?'); params.push(status); }
  if (q) { clauses.push('(lower(name) LIKE ? OR lower(location) LIKE ?)'); params.push(`%${q.toLowerCase()}%`, `%${q.toLowerCase()}%`); }

  const where = clauses.join(' AND ');
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM projects WHERE ${where}`).get(...params).n;
  const rows = db.prepare(
    `SELECT * FROM projects WHERE ${where} ORDER BY datetime(updated_at) DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);

  return ok(res, {
    items: rows.map(serialize),
    total,
    limit,
    offset,
  }, 'Daftar proyek');
}));

router.post('/', wrap(async (req, res) => {
  const input = validate(createProjectSchema, req.body);
  const land = input.land_info || input.land || {};
  const building = input.building_requirements || input.building || {};

  const result = getDb().prepare(
    `INSERT INTO projects (user_id, name, location, budget_limit, land_info, building_requirements)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    req.user.id,
    input.name,
    input.location || land.location || null,
    input.budget_limit || null,
    safeJson(land),
    safeJson(building)
  );

  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(result.lastInsertRowid);
  return ok(res, serialize(row), 'Proyek berhasil dibuat', 201);
}));

router.get('/:id', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const steps = getDb().prepare('SELECT * FROM project_steps WHERE project_id = ? ORDER BY step_number').all(project.id)
    .map((row) => ({ ...row, data: parseJson(row.data, {}) }));
  return ok(res, { ...project, steps }, 'Detail proyek');
}));

router.put('/:id', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(updateProjectSchema, req.body);

  const land = input.land_info !== undefined ? input.land_info : project.land_info;
  const building = input.building_requirements !== undefined ? input.building_requirements : project.building_requirements;

  getDb().prepare(
    `UPDATE projects
     SET name = ?, location = ?, budget_limit = ?, land_info = ?, building_requirements = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    input.name ?? project.name,
    input.location ?? project.location,
    // Anggaran tidak lagi diinput saat membuat proyek (sistem yang menghitung
    // RAB). Bila klien lama mengirimnya, nilai tersebut tetap disimpan; null
    // eksplisit menghapus batas, undefined mempertahankan yang ada.
    input.budget_limit === undefined ? project.budget_limit : input.budget_limit,
    safeJson(land),
    safeJson(building),
    project.id
  );

  return ok(res, serialize(getDb().prepare('SELECT * FROM projects WHERE id = ?').get(project.id)), 'Proyek diperbarui');
}));

router.delete('/:id', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const files = getDb().prepare('SELECT id, file_path FROM project_files WHERE project_id = ?').all(project.id);

  // Baris turunan (analisis, agen, approval, file, langkah) terhapus lewat
  // ON DELETE CASCADE. Berkas fisik dibersihkan dulu agar tidak menjadi sampah
  // di folder upload; kegagalan menghapus berkas tidak membatalkan penghapusan.
  transaction((db) => {
    db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
  });
  for (const file of files) {
    try {
      const absolute = resolveStoredPath(file.file_path);
      if (fs.existsSync(absolute)) fs.unlinkSync(absolute);
    } catch (error) {
      console.warn('[projects] gagal menghapus berkas proyek', project.id, error.message);
    }
  }

  return ok(res, { id: project.id, deleted_files: files.length }, 'Proyek dihapus');
}));

router.patch('/:id/status', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(statusSchema, req.body);
  const progress = input.progress ?? project.progress;

  getDb().prepare(
    `UPDATE projects SET status = ?, progress = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(input.status, progress, project.id);

  return ok(res, serialize(getDb().prepare('SELECT * FROM projects WHERE id = ?').get(project.id)), 'Status proyek diperbarui');
}));

/* ------------------------------ Wizard steps ------------------------------ */

async function saveStep(req, res, stepNumber) {
  const project = getOwnedProject(req);
  const step = Number(stepNumber);
  if (!Number.isInteger(step) || step < 1 || step > 4) {
    throw new ApiError(422, 'INVALID_STEP', 'Langkah harus 1 sampai 4');
  }

  const data = req.body && typeof req.body === 'object' ? req.body : {};
  getDb().prepare(
    `INSERT INTO project_steps (project_id, step_number, data) VALUES (?, ?, ?)
     ON CONFLICT(project_id, step_number) DO UPDATE SET data = excluded.data, created_at = datetime('now')`
  ).run(project.id, step, safeJson(data));

  const updates = [];
  const params = [];
  if (step === 1) {
    updates.push('land_info = ?'); params.push(safeJson(data));
    if (data.location) { updates.push('location = ?'); params.push(data.location); }
  }
  if (step === 2) { updates.push('building_requirements = ?'); params.push(safeJson(data)); }
  if (step === 3) {
    const budget = data.budget_limit ?? data.budget ?? data.budget_total;
    if (budget !== undefined) { updates.push('budget_limit = ?'); params.push(Number(budget)); }
  }
  if (step === 4) {
    updates.push(`status = CASE WHEN status = 'draft' THEN 'draft' ELSE status END`);
  }
  updates.push(`updated_at = datetime('now')`);
  getDb().prepare(`UPDATE projects SET ${updates.join(', ')} WHERE id = ?`).run(...params, project.id);

  return ok(res, { project_id: project.id, step_number: step, data }, `Langkah ${step} tersimpan`);
}

router.get('/:id/steps', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const steps = getDb().prepare('SELECT * FROM project_steps WHERE project_id = ? ORDER BY step_number').all(project.id)
    .map((row) => ({ ...row, data: parseJson(row.data, {}) }));
  return ok(res, steps, 'Langkah wizard');
}));

router.post('/:id/steps/:step', wrap(async (req, res) => saveStep(req, res, req.params.step)));

// Kompatibilitas kontrak prompt: /step1 ... /step4
for (let step = 1; step <= 4; step += 1) {
  router.post(`/:id/step${step}`, wrap(async (req, res) => saveStep(req, res, step)));
}

/* ------------------------------ Analysis ------------------------------ */

function queuedAnalysis(req, project, created, mode) {
  return runQueuedAi({
    user: req.user,
    kind: 'analysis',
    label: project.name,
    projectId: project.id,
    meta: { analysis_id: created.id, mode },
    run: () => runAnalysis({ analysisId: created.id, mode }),
  });
}

/** Tangani kegagalan analisis latar belakang tanpa mencatat error palsu. */
function reportAnalysisFailure(created, error, label = 'analysis') {
  if (error?.code === 'ANALYSIS_CANCELLED') return;
  console.error(`[${label}]`, created.id, error.message);
  try {
    getDb().prepare(
      `UPDATE analysis_results SET status = 'failed', error = ?, completed_at = datetime('now') WHERE id = ?`
    ).run(error.message, created.id);
  } catch { /* abaikan */ }
}

router.post('/:id/analyze', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(analyzeSchema, req.body || {});
  enforceQuota(req.user);
  const created = createAnalysis(project.id, input.mode);

  if (input.wait) {
    const detail = await queuedAnalysis(req, project, created, input.mode);
    return ok(res, detail, 'Analisis selesai');
  }

  queuedAnalysis(req, project, created, input.mode)
    .catch((error) => reportAnalysisFailure(created, error, 'analysis'));

  return ok(res, {
    analysis_id: created.id,
    status: 'queued',
    poll_url: `/api/projects/${project.id}/analysis`,
  }, 'Analisis dijadwalkan', 202);
}));

router.get('/:id/analysis', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const analysis = getLatestAnalysis(project.id);
  if (!analysis) throw new ApiError(404, 'ANALYSIS_NOT_FOUND', 'Belum ada analisis untuk proyek ini');
  return ok(res, analysis, 'Hasil analisis terbaru');
}));

router.post('/:id/analysis/re-run', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(analyzeSchema, req.body || {});
  enforceQuota(req.user);
  const created = createAnalysis(project.id, input.mode);

  if (input.wait) {
    const detail = await queuedAnalysis(req, project, created, input.mode);
    return ok(res, detail, 'Analisis ulang selesai');
  }

  queuedAnalysis(req, project, created, input.mode)
    .catch((error) => reportAnalysisFailure(created, error, 'analysis re-run'));

  return ok(res, {
    analysis_id: created.id,
    status: 'queued',
    poll_url: `/api/projects/${project.id}/analysis`,
  }, 'Analisis ulang dijadwalkan', 202);
}));

router.get('/:id/agents', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const analysis = getLatestAnalysis(project.id);
  const agents = analysis?.agents || [];
  return ok(res, {
    analysis_id: analysis?.id || null,
    status: analysis?.status || 'idle',
    progress: analysis?.progress || 0,
    agents: agents.map((agent) => ({
      id: agent.id,
      name: agent.agent_name,
      label: agent.agent_label,
      status: agent.status,
      progress: agent.progress,
      mode: agent.mode,
      tool_calls: analysis.tool_calls.filter((call) => call.execution_id === agent.id).length,
      tokens_input: agent.tokens_input,
      tokens_output: agent.tokens_output,
      cost: agent.cost,
    })),
  }, 'Status agen');
}));

/* ------------------------------ Budget & RAB ------------------------------ */

router.get('/:id/budget', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const analysis = getLatestAnalysis(project.id);
  if (!analysis?.rab_estimate) throw new ApiError(404, 'BUDGET_NOT_FOUND', 'Belum ada estimasi RAB');
  return ok(res, {
    analysis_id: analysis.id,
    ...budgetSummary(project, analysis.rab_estimate),
    rab_status: analysis.rab_status || 'unvalidated',
    rab: analysis.rab_estimate,
    optimization: analysis.optimization,
  }, 'Ringkasan anggaran');
}));

/**
 * Export RAB ke Excel (.xlsx) dari data RAB aktual hasil analisis terakhir
 * (atau `?analysis_id=` tertentu milik proyek ini).
 */
router.get('/:id/rab/export', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const db = getDb();
  let analysisId = project.latest_analysis_id;
  if (req.query.analysis_id) {
    const requested = Number(req.query.analysis_id);
    const owned = db.prepare('SELECT id FROM analysis_results WHERE id = ? AND project_id = ?')
      .get(requested, project.id);
    if (!owned) throw new ApiError(404, 'ANALYSIS_NOT_FOUND', 'Analisis tidak ditemukan untuk proyek ini');
    analysisId = requested;
  }
  if (!analysisId) throw new ApiError(404, 'BUDGET_NOT_FOUND', 'Belum ada analisis/RAB untuk diekspor');
  const detail = getLatestAnalysis(project.id);
  const analysis = (detail && detail.id === analysisId) ? detail : getAnalysisDetailById(analysisId);
  if (!analysis?.rab_estimate) throw new ApiError(404, 'BUDGET_NOT_FOUND', 'RAB belum tersedia untuk diekspor');

  const auditTrail = db.prepare(
    `SELECT e.*, u.name AS user_name
     FROM approval_events e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.analysis_id = ? ORDER BY e.id`
  ).all(analysisId);
  const floors = db.prepare('SELECT * FROM project_floors WHERE project_id = ? ORDER BY floor_index')
    .all(project.id).map((row) => ({ ...row, rooms: parseJson(row.rooms, []) }));
  const buffer = buildRabWorkbook({
    project,
    analysis,
    auditTrail,
    floors: floors.length ? floors : null,
    timeline: analysis.timeline,
  });
  const filename = rabExportFilename({ project, analysis });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  return res.send(buffer);
}));

router.post('/:id/budget/estimate', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const analysis = getLatestAnalysis(project.id);
  const buildingArea = analysis?.rab_estimate?.building_area
    || analysis?.zonations?.find((zone) => zone.recommended)?.building_area
    || analysis?.zonations?.[0]?.building_area;
  const rab = await computeCostEstimate(project, toolCaller, buildingArea);
  return ok(res, {
    ...budgetSummary(project, rab),
    rab,
    generated_at: new Date().toISOString(),
  }, 'Estimasi RAB dibuat');
}));

router.post('/:id/budget/optimization', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const analysis = getLatestAnalysis(project.id);
  const rab = analysis?.rab_estimate;
  if (!rab) throw new ApiError(409, 'RAB_REQUIRED', 'Jalankan estimasi RAB terlebih dahulu');

  const optimization = await computeOptimization(project, rab, toolCaller);
  return ok(res, optimization, 'Saran optimasi anggaran');
}));

/* ------------------------------ Timeline & phases ------------------------------ */

function currentTimeline(project) {
  const analysis = getLatestAnalysis(project.id);
  if (analysis?.timeline) return { analysis_id: analysis.id, timeline: analysis.timeline };
  const rab = analysis?.rab_estimate || {};
  return { analysis_id: analysis?.id || null, timeline: buildTimeline({ project, cost: rab, house: {} }) };
}

router.get('/:id/timeline', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  return ok(res, currentTimeline(project), 'Timeline konstruksi');
}));

router.get('/:id/phases', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const { timeline } = currentTimeline(project);
  return ok(res, timeline.phases, 'Fase konstruksi');
}));

router.post('/:id/timeline/update', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(timelineUpdateSchema, req.body);

  const analysis = getLatestAnalysis(project.id);
  const updatedProject = { ...project, progress: input.progress };
  let timeline;
  if (analysis?.rab_estimate) {
    timeline = buildTimeline({
      project: updatedProject,
      cost: analysis.rab_estimate,
      house: { phases: analysis.timeline?.phases_from_planning },
    });
  } else {
    timeline = buildTimeline({ project: updatedProject, cost: {}, house: {} });
  }

  transaction((db) => {
    db.prepare(`UPDATE projects SET progress = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(input.progress, project.id);
    if (analysis?.rab_estimate) {
      db.prepare(`UPDATE analysis_results SET timeline = ? WHERE id = ?`).run(safeJson(timeline), analysis.id);
    }
  });

  return ok(res, { project_id: project.id, progress: input.progress, timeline }, 'Progres konstruksi diperbarui');
}));

export default router;

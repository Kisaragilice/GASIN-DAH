import { Router } from 'express';
import { ZodError } from 'zod';
import { ApiError, ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getKnowledgeEngine } from '../knowledge/retrieve.js';
import { getDb } from '../db.js';
import {
  PIPELINE, detectStages, orchestratorInputSchema, runPipeline, summarizePipeline, ensureConversationTable,
  buildContext,
} from '../ai/pipeline.js';
import { getProjectDocuments } from '../ai/documents.js';
import { runQueuedAi } from '../ai/queue.js';
import { parseProject } from '../ai/orchestrator.js';
import { parseBudgetNominal, consultBudget } from '../ai/budget-consult.js';

/**
 * Fase 5 — endpoint AI Orchestrator.
 *
 * Mengoordinasikan empat specialist. Tidak menghitung apa pun: angka tetap dari
 * `construction/` lewat specialist.
 */
const router = Router();

function toApiError(error) {
  if (error instanceof ZodError) {
    return new ApiError(422, 'VALIDATION_ERROR', 'Input tidak valid', error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    })));
  }
  return error;
}

async function engineOrThrow() {
  try {
    return await getKnowledgeEngine();
  } catch (error) {
    throw new ApiError(503, 'KNOWLEDGE_NOT_READY', 'Indeks pengetahuan belum dibangun', {
      hint: 'jalankan: npm run knowledge:build',
      cause: error.message,
    });
  }
}

/** Ambil proyek milik user, atau 404. */
function loadProject(db, userId, projectId) {
  const row = db.prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?').get(projectId, userId);
  if (!row) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
  return row;
}

function parseJson(value, fallback) {
  if (!value) return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

router.get('/', wrap(async (req, res) => ok(res, {
  pipeline: [...PIPELINE],
  stages: PIPELINE.map((stage) => ({
    stage,
    depends_on: PIPELINE.slice(0, PIPELINE.indexOf(stage)),
  })),
  note: 'Orchestrator mengoordinasikan specialist; angka tetap dari construction tools.',
}, 'AI Orchestrator Fase 5')));

/**
 * POST /api/orchestrator/:projectId
 * Body: { message?, stages?, run_all?, conversation_id?, narrate?, planning?, cost?, optimization?, qa? }
 */
router.post('/:projectId', authRequired, wrap(async (req, res) => {
  const body = orchestratorInputSchema.parse(req.body || {});
  const appDb = getDb();
  ensureConversationTable(appDb);

  const project = parseProject(loadProject(appDb, req.user.id, Number(req.params.projectId)));
  const engine = await engineOrThrow();

  // Konteks dari percakapan sebelumnya pada proyek yang sama.
  let previousContext = {};
  if (body.conversation_id) {
    const prior = appDb.prepare(
      'SELECT context FROM orchestrator_runs WHERE id = ? AND user_id = ? AND project_id = ?'
    ).get(body.conversation_id, req.user.id, project.id);
    if (!prior) throw new ApiError(404, 'CONVERSATION_NOT_FOUND', 'Percakapan tidak ditemukan');
    previousContext = parseJson(prior.context, {});
  }

  // Anggaran dari pesan ("100 juta") menggantikan batas anggaran proyek untuk
  // percakapan ini; nominal juga dipakai konsultasi anggaran deterministik.
  const message = body.message || '';
  const parsedNominal = parseBudgetNominal(message);
  const mentionsBudget = /\b(anggaran|budget|dana|biaya|cukup|rumah tumbuh)\b/i.test(message);
  const projectBudget = Number(project.budget_limit) || null;
  const priorBudget = Number(previousContext?.project?.budget_limit) || null;
  const explicitBudget = parsedNominal?.amount || (mentionsBudget ? (projectBudget || priorBudget) : null);
  const contextBudget = explicitBudget || projectBudget || priorBudget || null;
  const wantsConsultation = Boolean(parsedNominal) || Boolean(mentionsBudget && contextBudget);
  if (contextBudget) {
    project.budget_limit = contextBudget;
  }

  let stages = detectStages(body);
  if (explicitBudget) {
    const needed = new Set([...stages, 'house_planning', 'cost_estimation']);
    stages = PIPELINE.filter((stage) => needed.has(stage));
  }
  if (stages.length === 0) {
    throw new ApiError(422, 'NO_STAGES', 'Tidak ada tahap yang dipilih', { pipeline: [...PIPELINE] });
  }

  const insert = appDb.prepare(
    `INSERT INTO orchestrator_runs (user_id, project_id, message, stages, status, context)
     VALUES (?, ?, ?, ?, 'running', ?)`
  ).run(
    req.user.id, project.id, body.message || null,
    JSON.stringify(stages), JSON.stringify(previousContext),
  );
  const runId = Number(insert.lastInsertRowid);

  const overrides = {};
  for (const key of ['planning', 'cost', 'optimization', 'qa']) {
    if (body[key]) {
      const stage = { planning: 'house_planning', cost: 'cost_estimation', optimization: 'budget_optimization', qa: 'quality_assurance' }[key];
      overrides[stage] = body[key];
    }
  }

  const documents = getProjectDocuments(appDb, project.id);
  const pipelineContext = buildContext(project, previousContext);
  if (contextBudget) {
    pipelineContext.project = { ...(pipelineContext.project || {}), budget_limit: contextBudget };
  }
  // Antrean + kuota harian + prioritas peran (Tahap 3).
  let run;
  try {
    run = await runQueuedAi({
      user: req.user,
      kind: 'orchestrator',
      label: project.name,
      projectId: project.id,
      meta: { stages, conversation_id: runId, narrate: body.narrate === true },
      run: () => runPipeline({
        stages,
        context: { ...pipelineContext, ...(documents.length ? { documents } : {}) },
        overrides,
        db: engine.db,
        narrate: body.narrate === true,
      }),
    });
  } catch (error) {
    // Tandai percakapan gagal bila antrean menolak/timeout.
    appDb.prepare(
      `UPDATE orchestrator_runs SET status = 'failed', error = ?, completed_at = datetime('now')
       WHERE id = ?`
    ).run(JSON.stringify([{ stage: 'orchestrator', error: error.message }]), runId);
    throw error;
  }

  const summary = summarizePipeline(run);

  let budgetConsultation = null;
  if (wantsConsultation && contextBudget) {
    try {
      budgetConsultation = await consultBudget({
        project,
        planning: run.context.planning || run.results.house_planning?.result || null,
        cost: run.context.cost || run.results.cost_estimation?.result || null,
        nominal: parsedNominal?.amount || contextBudget,
        nominalSource: parsedNominal
          ? `pesan: "${parsedNominal.raw}"`
          : (projectBudget ? 'batas anggaran proyek' : 'pesan sebelumnya'),
        db: engine.db,
      });
    } catch (error) {
      budgetConsultation = {
        engine: 'budget-consultation',
        status: 'error',
        summary: `Konsultasi anggaran gagal dihitung: ${error.message}`,
        budget: {
          nominal: parsedNominal?.amount || contextBudget,
          source: parsedNominal ? `pesan: "${parsedNominal.raw}"` : 'konteks percakapan',
          formatted: `Rp${Number(parsedNominal?.amount || contextBudget || 0).toLocaleString('id-ID')}`,
        },
        assessment: {
          status: 'error',
          estimate: null,
          remaining: null,
          over_budget: null,
          utilization_pct: null,
        },
        land: {},
        error: error.message,
        suggestions: [],
        warnings: [],
        assumptions: [],
      };
    }
  }

  appDb.prepare(
    `UPDATE orchestrator_runs SET status = ?, context = ?, specialists = ?, error = ?,
       completed_at = datetime('now') WHERE id = ?`
  ).run(
    summary.status,
    JSON.stringify(run.context),
    JSON.stringify(summary.specialists),
    run.failures.length > 0 ? JSON.stringify(run.failures) : null,
    runId,
  );

  return ok(res, {
    conversation_id: runId,
    ...summary,
    summary: budgetConsultation?.summary
      ? `${summary.summary} ${budgetConsultation.summary}`.trim()
      : summary.summary,
    timeline: run.timeline,
    results: run.results,
    budget_consultation: budgetConsultation,
  }, 'Hasil AI Orchestrator');
}));

/** Riwayat percakapan orchestrator untuk satu proyek. */
router.get('/:projectId/history', authRequired, wrap(async (req, res) => {
  const appDb = getDb();
  ensureConversationTable(appDb);
  const project = loadProject(appDb, req.user.id, Number(req.params.projectId));
  const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 50);
  const rows = appDb.prepare(
    `SELECT id, message, stages, status, specialists, error, created_at, completed_at
     FROM orchestrator_runs WHERE user_id = ? AND project_id = ? ORDER BY id DESC LIMIT ?`
  ).all(req.user.id, project.id, limit);
  return ok(res, rows.map((row) => ({
    ...row,
    stages: parseJson(row.stages, []),
    specialists: parseJson(row.specialists, []),
    error: parseJson(row.error, null),
  })), 'Riwayat orchestrator');
}));

export default router;

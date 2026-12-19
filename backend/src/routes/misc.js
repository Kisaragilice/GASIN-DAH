import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { getDb } from '../db.js';
import { ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { config } from '../config.js';
import { LLMClient } from '../ai/llm.js';
import { AGENTS } from '../ai/agents.js';
import { TOOLS } from '../ai/tools.js';
import { getKnowledgeEngine } from '../knowledge/retrieve.js';

const router = Router();

// Liveness ringan untuk Docker healthcheck (tanpa memanggil LLM).
router.get('/live', (req, res) => ok(res, { status: 'ok' }, 'Alive'));

/**
 * Foto profil publik berdasarkan nama file acak (bukan enumerable). Nama file
 * dibuat backend dengan token acak; path divalidasi ketat agar tidak traversal.
 */
router.get('/avatar/:file', (req, res, next) => {
  const file = String(req.params.file || '');
  if (!/^[A-Za-z0-9_-]+\.(jpg|jpeg|png|webp|gif|bmp)$/.test(file)) {
    return res.status(404).end();
  }
  const dir = path.resolve(config.uploadDir, 'avatars');
  const target = path.resolve(dir, file);
  if (path.dirname(target) !== dir || !fs.existsSync(target)) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(target, (error) => {
    if (error && !res.headersSent) next(error);
  });
});

router.get('/health', wrap(async (req, res) => {
  let dbStatus = 'ok';
  try { getDb().prepare('SELECT 1 AS ok').get(); } catch { dbStatus = 'error'; }

  const llm = new LLMClient({ timeoutMs: 3000 });
  const ai = await llm.health();

  let knowledge = { ready: false };
  try {
    const engine = await getKnowledgeEngine();
    knowledge = {
      ready: true,
      documents: engine.stats?.documents ?? 0,
      provider: engine.provider,
      model: engine.model,
      indexed_at: engine.meta.indexed_at || null,
    };
  } catch (error) {
    knowledge = { ready: false, error: error.message };
  }

  return ok(res, {
    status: 'ok',
    database: dbStatus,
    agent_mode: config.ai.mode,
    ai,
    knowledge,
    timestamp: new Date().toISOString(),
  }, 'Health check');
}));

router.get('/meta/agents', (req, res) => ok(res, AGENTS.map((agent) => ({
  name: agent.name,
  label: agent.label,
  tools: agent.tools,
  description: agent.description || agent.systemPrompt.split('\n')[0],
})), 'Daftar agen'));

router.get('/meta/tools', (req, res) => ok(res, Object.entries(TOOLS).map(([name, tool]) => ({
  name,
  description: tool.description,
  parameters: tool.parameters,
})), 'Daftar tool'));

router.get('/meta/materials', (req, res) => {
  const materials = getDb().prepare('SELECT * FROM materials ORDER BY category, name').all();
  return ok(res, materials, 'Katalog material');
});

// Informasi topologi LLM (URL internal) sensitif: wajib login dan hanya
// admin yang melihat base_url. Pengguna biasa cukup status ketersediaan model.
router.get('/meta/llm', authRequired, wrap(async (req, res) => {
  const llm = new LLMClient({ timeoutMs: 5000 });
  const health = await llm.health();
  const isAdmin = req.user?.role === 'admin';
  return ok(res, {
    ...(isAdmin ? { base_url: config.ai.baseUrl } : {}),
    model: config.ai.model,
    temperature: config.ai.temperature,
    max_tokens: config.ai.maxTokens,
    max_steps: config.ai.maxSteps,
    analysis_budget_ms: config.ai.analysisBudgetMs,
    mode: config.ai.mode,
    ...health,
    models: isAdmin ? health.models : undefined,
  }, 'Konfigurasi LLM');
}));

/* ------------------------------ Dashboard ------------------------------ */

router.get('/dashboard', authRequired, wrap(async (req, res) => {
  const db = getDb();
  const userId = req.user.id;

  const aggregate = db.prepare(
    `SELECT COUNT(*) AS projects,
            COALESCE(SUM(budget_limit), 0) AS total_budget,
            COALESCE(AVG(progress), 0) AS avg_progress
     FROM projects WHERE user_id = ?`
  ).get(userId);

  const analyses = db.prepare(
    `SELECT COUNT(*) AS n FROM analysis_results a
     JOIN projects p ON p.id = a.project_id WHERE p.user_id = ?`
  ).get(userId).n;

  const pendingApprovals = db.prepare(
    `SELECT COUNT(*) AS n FROM approvals ap
     JOIN analysis_results a ON a.id = ap.analysis_id
     JOIN projects p ON p.id = a.project_id
     WHERE p.user_id = ? AND ap.status = 'pending'`
  ).get(userId).n;

  const toolCalls = db.prepare(
    `SELECT COUNT(*) AS n FROM tool_calls t
     JOIN analysis_results a ON a.id = t.analysis_id
     JOIN projects p ON p.id = a.project_id WHERE p.user_id = ?`
  ).get(userId).n;

  const unread = db.prepare(
    'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0'
  ).get(userId).n;

  const latest = db.prepare(
    `SELECT p.id AS project_id, p.latest_analysis_id AS analysis_id
     FROM projects p WHERE p.user_id = ?
     ORDER BY datetime(p.updated_at) DESC, p.id DESC LIMIT 1`
  ).get(userId);

  const recent = db.prepare(
    `SELECT a.id, a.project_id, a.status, a.confidence_score, a.summary, a.completed_at,
            p.name AS project_name
     FROM analysis_results a JOIN projects p ON p.id = a.project_id
     WHERE p.user_id = ? ORDER BY a.id DESC LIMIT 5`
  ).all(userId);

  return ok(res, {
    projects: aggregate.projects,
    total_budget: aggregate.total_budget,
    avg_progress: Math.round(Number(aggregate.avg_progress) * 10) / 10,
    analyses,
    pending_approvals: pendingApprovals,
    tool_calls: toolCalls,
    unread_notifications: unread,
    latest_project_id: latest?.project_id || null,
    latest_analysis_id: latest?.analysis_id || null,
    recent_analyses: recent,
  }, 'Ringkasan dashboard');
}));

/* ------------------------------ Notifications ------------------------------ */

router.get('/notifications', authRequired, wrap(async (req, res) => {
  const unreadOnly = String(req.query.unread || '') === '1';
  const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const clauses = ['user_id = ?'];
  if (unreadOnly) clauses.push('is_read = 0');
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${clauses.join(' AND ')}`)
    .get(req.user.id).n;
  const rows = db.prepare(
    `SELECT * FROM notifications WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT ? OFFSET ?`
  ).all(req.user.id, limit, offset);
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user.id).n;
  return ok(res, { items: rows, unread, total, limit, offset }, 'Daftar notifikasi');
}));

router.patch('/notifications/:id/read', authRequired, wrap(async (req, res) => {
  const result = getDb().prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?')
    .run(req.params.id, req.user.id);
  return ok(res, { updated: result.changes }, 'Notifikasi ditandai dibaca');
}));

router.post('/notifications/read-all', authRequired, wrap(async (req, res) => {
  const result = getDb().prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  return ok(res, { updated: result.changes }, 'Semua notifikasi ditandai dibaca');
}));

export default router;

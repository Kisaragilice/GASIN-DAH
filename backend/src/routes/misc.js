import { Router } from 'express';
import { getDb } from '../db.js';
import { ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { config } from '../config.js';
import { LLMClient } from '../ai/llm.js';
import { AGENTS } from '../ai/agents.js';
import { TOOLS } from '../ai/tools.js';

const router = Router();

router.get('/health', wrap(async (req, res) => {
  let dbStatus = 'ok';
  try { getDb().prepare('SELECT 1 AS ok').get(); } catch { dbStatus = 'error'; }

  const llm = new LLMClient({ timeoutMs: 3000 });
  const ai = await llm.health();

  return ok(res, {
    status: 'ok',
    database: dbStatus,
    agent_mode: config.ai.mode,
    ai,
    timestamp: new Date().toISOString(),
  }, 'Health check');
}));

router.get('/meta/agents', (req, res) => ok(res, AGENTS.map((agent) => ({
  name: agent.name,
  label: agent.label,
  tools: agent.tools,
  description: agent.systemPrompt.split('\n')[0],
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

router.get('/meta/llm', wrap(async (req, res) => {
  const llm = new LLMClient({ timeoutMs: 5000 });
  const health = await llm.health();
  return ok(res, {
    base_url: config.ai.baseUrl,
    model: config.ai.model,
    temperature: config.ai.temperature,
    max_tokens: config.ai.maxTokens,
    max_steps: config.ai.maxSteps,
    analysis_budget_ms: config.ai.analysisBudgetMs,
    mode: config.ai.mode,
    ...health,
  }, 'Konfigurasi LLM');
}));

/* ------------------------------ Notifications ------------------------------ */

router.get('/notifications', authRequired, wrap(async (req, res) => {
  const unreadOnly = String(req.query.unread || '') === '1';
  const clauses = ['user_id = ?'];
  if (unreadOnly) clauses.push('is_read = 0');
  const rows = getDb().prepare(
    `SELECT * FROM notifications WHERE ${clauses.join(' AND ')} ORDER BY id DESC LIMIT 100`
  ).all(req.user.id);
  const unread = getDb().prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND is_read = 0')
    .get(req.user.id).n;
  return ok(res, { items: rows, unread }, 'Daftar notifikasi');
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

import os from 'node:os';
import { Router } from 'express';
import { getDb } from '../db.js';
import { ApiError, ok, parseJson, wrap } from '../http.js';
import { authRequired, adminOnly } from '../middleware/auth.js';
import { config } from '../config.js';
import { LLMClient } from '../ai/llm.js';
import { getAiQueue } from '../ai/queue.js';
import { getKnowledgeEngine } from '../knowledge/retrieve.js';

/**
 * Tahap 3 — dashboard monitoring administrator.
 *
 * Semua route dilindungi authRequired + adminOnly. Informasi sensitif
 * (path model, email pengguna lain, kredensial) tidak pernah dikirim ke
 * pengguna biasa; endpoint ini pun tidak membocorkan path filesystem.
 */
const router = Router();

router.use(authRequired, adminOnly);

function round(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

function databaseStatus(db) {
  try {
    db.prepare('SELECT 1 AS ok').get();
    const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
    return {
      status: 'ok',
      counts: {
        users: count('users'),
        projects: count('projects'),
        analyses: count('analysis_results'),
        ai_usage: count('ai_usage'),
        system_logs: count('system_logs'),
      },
    };
  } catch (error) {
    return { status: 'error', error: error.message };
  }
}

function serverStatus() {
  const mem = process.memoryUsage();
  const load = os.loadavg();
  return {
    status: 'ok',
    uptime_s: Math.round(process.uptime()),
    node: process.version,
    platform: os.platform(),
    env: config.env,
    cpu_count: os.cpus().length,
    load_avg: [round(load[0]), round(load[1]), round(load[2])],
    memory: {
      process_rss_mb: round(mem.rss / 1024 / 1024),
      heap_used_mb: round(mem.heapUsed / 1024 / 1024),
      heap_total_mb: round(mem.heapTotal / 1024 / 1024),
      system_total_mb: round(os.totalmem() / 1024 / 1024),
      system_free_mb: round(os.freemem() / 1024 / 1024),
    },
  };
}

function usagePerUser(db) {
  return db.prepare(
    `SELECT u.id AS user_id, u.name, u.email, u.role,
            COUNT(x.id) AS used_today,
            COALESCE(SUM(CASE WHEN x.status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_today,
            COALESCE(SUM(CASE WHEN x.status = 'failed' THEN 1 ELSE 0 END), 0) AS failed_today,
            COALESCE(SUM(x.tokens_input), 0) AS tokens_input,
            COALESCE(SUM(x.tokens_output), 0) AS tokens_output,
            MAX(x.queued_at) AS last_request_at
     FROM users u
     LEFT JOIN ai_usage x
       ON x.user_id = u.id AND x.status != 'cancelled' AND date(x.queued_at) = date('now')
     GROUP BY u.id
     ORDER BY used_today DESC, u.id ASC`
  ).all();
}

function recentUsage(db, limit = 20) {
  return db.prepare(
    `SELECT x.id, x.user_id, u.name AS user_name, u.role AS user_role,
            x.kind, x.label, x.status, x.project_id,
            x.queued_at, x.started_at, x.finished_at,
            x.wait_ms, x.duration_ms, x.tokens_input, x.tokens_output, x.error
     FROM ai_usage x LEFT JOIN users u ON u.id = x.user_id
     ORDER BY x.id DESC LIMIT ?`
  ).all(limit);
}

function logs(db, { level, category, limit = 50, offset = 0 } = {}) {
  const clauses = [];
  const params = [];
  if (level) { clauses.push('l.level = ?'); params.push(level); }
  if (category) { clauses.push('l.category = ?'); params.push(category); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM system_logs l ${where}`).get(...params).n;
  const items = db.prepare(
    `SELECT l.*, u.name AS user_name, u.role AS user_role
     FROM system_logs l LEFT JOIN users u ON u.id = l.user_id
     ${where} ORDER BY l.id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset).map((row) => ({ ...row, meta: parseJson(row.meta, {}) }));
  return { items, total, limit, offset };
}

router.get('/overview', wrap(async (req, res) => {
  const db = getDb();
  const llm = new LLMClient({ timeoutMs: 3000 });
  const [aiHealth, inferenceHealth, knowledge] = await Promise.all([
    llm.health(),
    llm.inferenceHealth({ timeoutMs: 2500 }),
    (async () => {
      try {
        const engine = await getKnowledgeEngine();
        return {
          ready: true,
          documents: engine.stats?.documents ?? 0,
          provider: engine.provider,
          model: engine.model,
          indexed_at: engine.meta?.indexed_at || null,
        };
      } catch (error) {
        return { ready: false, error: error.message };
      }
    })(),
  ]);

  const queue = getAiQueue().stats();
  const gpu = inferenceHealth.gpu && typeof inferenceHealth.gpu === 'object'
    ? { available: true, ...inferenceHealth.gpu }
    : {
      available: false,
      source: 'inference',
      note: 'Metrik GPU tidak tersedia dari inference service.',
    };
  const system = inferenceHealth.system && typeof inferenceHealth.system === 'object'
    ? { available: true, ...inferenceHealth.system }
    : {
      available: false,
      source: 'inference',
      note: 'Metrik RAM proses inference tidak tersedia.',
    };

  return ok(res, {
    timestamp: new Date().toISOString(),
    server: serverStatus(),
    database: databaseStatus(db),
    ai: {
      model: aiHealth,
      inference: inferenceHealth,
      knowledge,
      // Klaim GPU/RAM hanya dari metrik yang benar-benar dilaporkan service.
      gpu,
      system_memory: system,
    },
    queue,
    recent_requests: recentUsage(db, 20),
    usage_per_user: usagePerUser(db),
    recent_errors: logs(db, { level: 'error', limit: 20 }).items,
    recent_activity: logs(db, { limit: 30 }).items,
  }, 'Ringkasan monitoring admin');
}));

/**
 * Lepas model AI dari VRAM sekarang.
 *
 * Inference service juga melepas model otomatis setelah `IDLE_UNLOAD_SECONDS`
 * tanpa permintaan (default 300 s); endpoint ini untuk kasus darurat atau saat
 * admin ingin memastikan VRAM benar-benar kosong tanpa menunggu timer.
 * Kegagalan tidak pernah dilaporkan sebagai sukses: `released` diambil dari
 * jawaban service.
 */
router.post('/inference/unload', wrap(async (req, res) => {
  const llm = new LLMClient({ timeoutMs: 10000 });
  if (!llm.configured) throw new ApiError(409, 'AI_NOT_CONFIGURED', 'AI_BASE_URL belum dikonfigurasi');
  const response = await fetch(`${llm.inferenceBase()}/admin/unload`, {
    method: 'POST',
    headers: llm.apiKey ? { Authorization: `Bearer ${llm.apiKey}` } : {},
    signal: AbortSignal.timeout(15000),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(
      response.status === 409 ? 409 : 502,
      response.status === 409 ? 'INFERENCE_BUSY' : 'INFERENCE_ERROR',
      body?.reason || body?.detail || `Inference menolak pelepasan model (HTTP ${response.status})`,
      body || undefined,
    );
  }
  return ok(res, body, body?.released ? 'Model dilepas dari VRAM' : 'Tidak ada model yang dilepas');
}));

router.get('/users', wrap(async (req, res) => {
  const db = getDb();
  const rows = db.prepare(
    `SELECT u.id, u.name, u.email, u.role, u.level, u.institution, u.student_id,
            u.is_verified, u.created_at,
            (SELECT COUNT(*) FROM ai_usage x WHERE x.user_id = u.id AND x.status != 'cancelled') AS ai_requests_total,
            (SELECT COUNT(*) FROM ai_usage x
               WHERE x.user_id = u.id AND x.status != 'cancelled'
                 AND date(x.queued_at) = date('now')) AS ai_requests_today,
            (SELECT MAX(x.queued_at) FROM ai_usage x WHERE x.user_id = u.id) AS last_ai_at
     FROM users u ORDER BY u.role DESC, u.id ASC`
  ).all();
  return ok(res, rows.map((row) => ({ ...row, is_verified: Boolean(row.is_verified) })), 'Daftar pengguna (admin)');
}));

router.get('/logs', wrap(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const level = req.query.level ? String(req.query.level) : undefined;
  const category = req.query.category ? String(req.query.category) : undefined;
  if (level && !['info', 'warn', 'error'].includes(level)) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Level log tidak valid');
  }
  return ok(res, logs(getDb(), { level, category, limit, offset }), 'Log sistem');
}));

export default router;

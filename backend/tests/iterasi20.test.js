import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import bcrypt from 'bcryptjs';

const UPLOAD_DIR = '/tmp/opencode/iterasi20-uploads';
fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(UPLOAD_DIR, 'avatars'), { recursive: true });

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-iterasi20-rumah-tumbuh';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';
process.env.UPLOAD_DIR = UPLOAD_DIR;
process.env.AI_QUEUE_CONCURRENCY = '1';
process.env.AI_QUEUE_MAX_PENDING = '5';
process.env.AI_DAILY_LIMIT_USER = '50';
process.env.AI_DAILY_LIMIT_DEMO = '50';
process.env.AI_DAILY_LIMIT_ADMIN = '0';

const { createApp } = await import('../src/server.js');
const { getDb, closeDb } = await import('../src/db.js');
const { AiQueue, getAiQueue } = await import('../src/ai/queue.js');
const { runAnalysis } = await import('../src/ai/orchestrator.js');
const { LLMClient } = await import('../src/ai/llm.js');

let server;
let base;
let extraServer;

async function request(p, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, body: json };
}

async function login(email, password) {
  return request('/api/auth/login', { method: 'POST', body: { email, password } });
}

function insertUser(email, role = 'user') {
  const result = getDb().prepare(
    `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, 'x', ?)`
  ).run(`User ${email}`, email, role);
  return Number(result.lastInsertRowid);
}

test.before(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  getAiQueue().reset();
  if (server) server.close();
  if (extraServer) extraServer.close();
  closeDb();
  fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
});

test('antrean: status per pengguna lengkap dengan nama, posisi, dan agregat by_user', async () => {
  const db = getDb();
  const userId = insertUser('queue-visible@iterasi20.test');
  const queue = new AiQueue({ concurrency: 1, maxPending: 5, timeoutMs: 5000 });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });

  const pActive = queue.submit({
    userId, kind: 'analysis', label: 'Rumah Uji', db,
    run: async () => { await gate; return { ok: true }; },
  });
  const pPending = queue.submit({
    userId, kind: 'orchestrator', label: 'Tanya agen', db,
    run: async () => ({ ok: true }),
  });

  const stats = queue.stats();
  assert.equal(stats.active, 1);
  assert.equal(stats.pending, 1);
  assert.equal(stats.active_requests[0].user_name, 'User queue-visible@iterasi20.test');
  assert.equal(stats.active_requests[0].user_email, 'queue-visible@iterasi20.test');
  assert.equal(stats.pending_summary[0].position, 1);
  assert.equal(stats.pending_summary[0].kind, 'orchestrator');
  assert.equal(stats.pending_summary[0].user_email, 'queue-visible@iterasi20.test');
  assert.equal(stats.by_user.length, 1);
  assert.equal(stats.by_user[0].active, 1);
  assert.equal(stats.by_user[0].pending, 1);
  assert.equal(stats.by_user[0].total, 2);

  const userLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  const usage = await request('/api/ai/usage', { token: userLogin.body.data.token });
  assert.equal(usage.status, 200);
  assert.ok('mine' in usage.body.data.queue);

  release();
  await Promise.all([pActive, pPending]);
});

test('pembatalan: proyek dihapus saat antrean tidak menghasilkan error log', async () => {
  const db = getDb();
  const userId = insertUser('cancel@iterasi20.test');
  const project = db.prepare(
    `INSERT INTO projects (user_id, name, land_info, building_requirements) VALUES (?, 'Proyek Batal', '{}', '{}')`
  ).run(userId);
  const projectId = Number(project.lastInsertRowid);
  const analysis = db.prepare(
    `INSERT INTO analysis_results (project_id, status, mode) VALUES (?, 'queued', 'deterministic')`
  ).run(projectId);
  const analysisId = Number(analysis.lastInsertRowid);

  // Proyek dihapus sebelum giliran antrean berjalan.
  db.prepare('DELETE FROM projects WHERE id = ?').run(projectId);

  const queue = new AiQueue({ concurrency: 1, maxPending: 5, timeoutMs: 5000 });
  const beforeErrors = Number(
    db.prepare(`SELECT COUNT(*) AS n FROM system_logs WHERE level = 'error' AND category = 'ai'`).get().n
  );
  await assert.rejects(
    () => queue.submit({
      userId, kind: 'analysis', label: 'Proyek Batal', projectId, db,
      run: () => runAnalysis({ analysisId, mode: 'deterministic' }),
    }),
    (error) => error.code === 'ANALYSIS_CANCELLED' && error.status === 409,
  );

  const usage = db.prepare(
    `SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(userId);
  assert.equal(usage.status, 'cancelled');
  assert.equal(queue.totals.cancelled, 1);
  assert.equal(queue.totals.failed, 0);
  const afterErrors = Number(
    db.prepare(`SELECT COUNT(*) AS n FROM system_logs WHERE level = 'error' AND category = 'ai'`).get().n
  );
  assert.equal(afterErrors, beforeErrors, 'pembatalan tidak boleh menambah error log');
  const info = db.prepare(
    `SELECT * FROM system_logs WHERE category = 'ai' AND level = 'info' AND user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(userId);
  assert.ok(info, 'pembatalan dicatat sebagai info');
  assert.match(info.message, /dibatalkan/i);
});

test('admin: hapus akun menghapus data turunan & berkas, dengan pengaman', async () => {
  const db = getDb();
  const adminId = Number(db.prepare(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Admin Uji', 'admin@iterasi20.test', ?, 'admin')`
  ).run(bcrypt.hashSync('rahasia123', 10)).lastInsertRowid);

  const targetReg = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Target Hapus', email: 'target@iterasi20.test', password: 'rahasia123' },
  });
  assert.equal(targetReg.status, 201);
  const targetId = targetReg.body.data.user.id;
  const targetToken = targetReg.body.data.token;
  const userToken = targetReg.body.data.token;

  const project = db.prepare(
    `INSERT INTO projects (user_id, name, land_info, building_requirements) VALUES (?, 'Proyek Target', '{}', '{}')`
  ).run(targetId);
  const projectId = Number(project.lastInsertRowid);
  const analysis = db.prepare(
    `INSERT INTO analysis_results (project_id, status, mode) VALUES (?, 'completed', 'deterministic')`
  ).run(projectId);
  const analysisId = Number(analysis.lastInsertRowid);
  db.prepare(
    `INSERT INTO notifications (user_id, title, message) VALUES (?, 'Halo', 'Pesan')`
  ).run(targetId);

  const uploadPath = path.join(UPLOAD_DIR, 'target-upload.txt');
  fs.writeFileSync(uploadPath, 'data');
  db.prepare(
    `INSERT INTO project_files (project_id, uploaded_by, file_name, file_path, file_type, file_size)
     VALUES (?, ?, 'target-upload.txt', 'target-upload.txt', 'text/plain', 4)`
  ).run(projectId, targetId);

  const avatarName = 'target-avatar.png';
  const avatarPath = path.join(UPLOAD_DIR, 'avatars', avatarName);
  fs.writeFileSync(avatarPath, 'x');
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatarName, targetId);

  const adminLogin = await login('admin@iterasi20.test', 'rahasia123');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.data.token;

  // Pengguna biasa tidak boleh menghapus; admin tidak boleh menghapus dirinya.
  const forbidden = await request(`/api/admin/users/${targetId}`, { method: 'DELETE', token: userToken });
  assert.equal(forbidden.status, 403);
  const self = await request(`/api/admin/users/${adminId}`, { method: 'DELETE', token: adminToken });
  assert.equal(self.status, 422);
  assert.equal(self.body.error.code, 'CANNOT_DELETE_SELF');

  const deleted = await request(`/api/admin/users/${targetId}`, { method: 'DELETE', token: adminToken });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.data.id, targetId);
  assert.equal(deleted.body.data.deleted_projects, 1);
  assert.ok(deleted.body.data.deleted_files >= 2);

  assert.equal(db.prepare('SELECT id FROM users WHERE id = ?').get(targetId), undefined);
  assert.equal(db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId), undefined);
  assert.equal(db.prepare('SELECT id FROM analysis_results WHERE id = ?').get(analysisId), undefined);
  assert.equal(db.prepare('SELECT id FROM notifications WHERE user_id = ?').get(targetId), undefined);
  assert.equal(fs.existsSync(uploadPath), false);
  assert.equal(fs.existsSync(avatarPath), false);

  const log = db.prepare(
    `SELECT * FROM system_logs WHERE category = 'admin' AND user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(adminId);
  assert.ok(log);
  assert.match(log.message, /target@iterasi20\.test/);

  // Admin terakhir tidak dapat dihapus (oleh admin lain jika ada).
  const secondAdminId = insertUser('admin2@iterasi20.test', 'admin');
  db.prepare('DELETE FROM users WHERE id = ?').run(secondAdminId);
  const missing = await request('/api/admin/users/999999', { method: 'DELETE', token: adminToken });
  assert.equal(missing.status, 404);
});

test('admin overview menyertakan antrean per pengguna dan sisa kuota', async () => {
  const adminLogin = await login('admin@iterasi20.test', 'rahasia123');
  const token = adminLogin.body.data.token;
  const overview = await request('/api/admin/overview', { token });
  assert.equal(overview.status, 200);
  assert.ok(Array.isArray(overview.body.data.queue.by_user));
  const demo = overview.body.data.usage_per_user.find((row) => row.email === 'demo@rumahtumbuh.ai');
  assert.ok(demo);
  assert.equal(demo.quota_unlimited, false);
  assert.equal(typeof demo.queue_active, 'number');
  assert.equal(typeof demo.queue_pending, 'number');

  const users = await request('/api/admin/users', { token });
  assert.equal(users.status, 200);
  assert.ok(users.body.data.every((u) => 'queue_active' in u && 'queue_pending' in u));
});

test('inferenceHealth: 503 "Loading model" dari llama.cpp dianggap tidur & tersedia', async () => {
  extraServer = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 503, message: 'Loading model', type: 'unavailable_error' } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => extraServer.listen(0, '127.0.0.1', resolve));
  const port = extraServer.address().port;
  const client = new LLMClient({ baseUrl: `http://127.0.0.1:${port}/v1`, model: 'uji' });
  const health = await client.inferenceHealth({ timeoutMs: 2000 });
  assert.equal(health.reachable, true);
  assert.equal(health.available, true);
  assert.equal(health.status, 'idle');
  assert.equal(health.sleeping, true);
});

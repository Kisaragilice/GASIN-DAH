import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-tahap3-rumah-tumbuh';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';
process.env.AI_QUEUE_CONCURRENCY = '1';
process.env.AI_QUEUE_MAX_PENDING = '2';
process.env.AI_DAILY_LIMIT_USER = '2';
process.env.AI_DAILY_LIMIT_DEMO = '5';
process.env.AI_DAILY_LIMIT_ADMIN = '0';
process.env.ADMIN_EMAILS = 'admin@tahap3.test';

const { createApp } = await import('../src/server.js');
const { getDb, closeDb } = await import('../src/db.js');
const { AiQueue, quotaStatus, getAiQueue } = await import('../src/ai/queue.js');
const { LLMClient } = await import('../src/ai/llm.js');
const { logSystem } = await import('../src/logger.js');

let server;
let base;

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + path, {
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

async function register(email, password = 'rahasia123') {
  const result = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Pengguna Uji', email, password, level: 'Mahasiswa' },
  });
  return result;
}

function insertUser(email, role) {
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
  closeDb();
});

/* ------------------------------------------------------------------ */
/* Peran, privilege, privasi akun                                      */
/* ------------------------------------------------------------------ */

test('seed demo memiliki role demo dan kuota demo', async () => {
  const db = getDb();
  const demo = db.prepare(`SELECT * FROM users WHERE email = 'demo@rumahtumbuh.ai'`).get();
  assert.equal(demo.role, 'demo');
  const res = await login('demo@rumahtumbuh.ai', 'demo123');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.role, 'demo');
  assert.equal(res.body.data.user.password_hash, undefined);

  const usage = await request('/api/ai/usage', { token: res.body.data.token });
  assert.equal(usage.status, 200);
  assert.equal(usage.body.data.quota.role, 'demo');
  assert.equal(usage.body.data.quota.limit, 0);
  assert.equal(usage.body.data.quota.unlimited, true);
  assert.equal(usage.body.data.queue.concurrency, 1);
});

test('privilege admin: hanya admin yang dapat mengakses /api/admin', async () => {
  const user = await register('biasa@tahap3.test');
  assert.equal(user.status, 201);
  assert.equal(user.body.data.user.role, 'user');
  const userToken = user.body.data.token;

  const demoLogin = await login('demo@rumahtumbuh.ai', 'demo123');
  const demoToken = demoLogin.body.data.token;

  // Admin dibuat lewat CLI/DB (registrasi publik untuk email admin ditolak),
  // lalu dipromosikan lewat ADMIN_EMAILS saat login.
  const adminReg = await register('admin@tahap3.test');
  assert.equal(adminReg.status, 409);
  getDb().prepare(
    `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'user')`
  ).run('Administrator', 'admin@tahap3.test', bcrypt.hashSync('rahasia123', 10));
  const adminLogin = await login('admin@tahap3.test', 'rahasia123');
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.body.data.user.role, 'admin');
  const adminToken = adminLogin.body.data.token;

  assert.equal((await request('/api/admin/overview')).status, 401);
  assert.equal((await request('/api/admin/overview', { token: userToken })).status, 403);
  assert.equal((await request('/api/admin/overview', { token: demoToken })).status, 403);
  assert.equal((await request('/api/admin/users', { token: userToken })).status, 403);
  assert.equal((await request('/api/admin/logs', { token: userToken })).status, 403);

  const overview = await request('/api/admin/overview', { token: adminToken });
  assert.equal(overview.status, 200);
  const data = overview.body.data;
  assert.equal(data.server.status, 'ok');
  assert.equal(data.database.status, 'ok');
  assert.ok(data.queue && typeof data.queue.concurrency === 'number');
  assert.ok(Array.isArray(data.usage_per_user));
  assert.ok(Array.isArray(data.recent_activity));
  // Inference tidak berjalan di 127.0.0.1:1 -> jangan mengklaim metrik GPU.
  assert.equal(data.ai.inference.reachable, false);
  assert.equal(data.ai.gpu.available, false);
  assert.equal(data.ai.system_memory.available, false);

  const users = await request('/api/admin/users', { token: adminToken });
  assert.equal(users.status, 200);
  assert.ok(users.body.data.some((entry) => entry.email === 'demo@rumahtumbuh.ai'));
  assert.ok(users.body.data.every((entry) => entry.password_hash === undefined));
});

test('privasi akun: email demo/admin tidak dapat didaftarkan ulang & tidak bocor', async () => {
  const demoAttempt = await register('demo@rumahtumbuh.ai');
  assert.equal(demoAttempt.status, 409);
  assert.equal(demoAttempt.body.success, false);
  const adminAttempt = await register('ADMIN@tahap3.test');
  assert.equal(adminAttempt.status, 409);

  // Pesan login tidak membedakan email tidak ada vs password salah.
  const unknown = await login('tidak-ada@tahap3.test', 'apapun123');
  const wrong = await login('biasa@tahap3.test', 'salah-sekali');
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.body.error.message, wrong.body.error.message);

  // /api/meta/llm tidak lagi publik; non-admin tidak melihat base_url internal.
  assert.equal((await request('/api/meta/llm')).status, 401);
  const userLogin = await login('biasa@tahap3.test', 'rahasia123');
  const userMeta = await request('/api/meta/llm', { token: userLogin.body.data.token });
  assert.equal(userMeta.status, 200);
  assert.equal(userMeta.body.data.base_url, undefined);
  assert.equal(userMeta.body.data.models, undefined);

  const adminLogin = await login('admin@tahap3.test', 'rahasia123');
  const adminMeta = await request('/api/meta/llm', { token: adminLogin.body.data.token });
  assert.equal(adminMeta.status, 200);
  assert.equal(adminMeta.body.data.base_url, 'http://127.0.0.1:1/v1');
});

/* ------------------------------------------------------------------ */
/* Kuota AI per pengguna                                               */
/* ------------------------------------------------------------------ */

test('kuota harian per pengguna menolak permintaan berlebih dengan 429', async () => {
  const reg = await register('kuota@tahap3.test');
  assert.equal(reg.status, 201);
  const token = reg.body.data.token;
  const body = {
    input: { occupants: 4, floors: 1, land: { length: 10, width: 8 } },
    narrate: false,
  };
  const first = await request('/api/specialists/house_planning', { method: 'POST', body, token });
  const second = await request('/api/specialists/house_planning', { method: 'POST', body, token });
  const third = await request('/api/specialists/house_planning', { method: 'POST', body, token });

  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.equal(third.status, 429);
  assert.equal(third.body.error.code, 'AI_QUOTA_EXCEEDED');
  assert.equal(third.body.error.details.limit, 2);
  assert.equal(third.body.error.details.used, 2);

  const usage = await request('/api/ai/usage', { token });
  assert.equal(usage.body.data.quota.used, 2);
  assert.equal(usage.body.data.quota.remaining, 0);
  assert.equal(usage.body.data.recent.length, 2);
  assert.equal(usage.body.data.recent[0].status, 'completed');
  assert.equal(usage.body.data.recent[0].kind, 'specialist');

  // Admin tidak dibatasi (limit 0 = unlimited).
  const adminLogin = await login('admin@tahap3.test', 'rahasia123');
  const adminToken = adminLogin.body.data.token;
  const adminDb = getDb().prepare(`SELECT * FROM users WHERE email = 'admin@tahap3.test'`).get();
  const adminQuota = quotaStatus(adminDb);
  assert.equal(adminQuota.unlimited, true);
  for (let i = 0; i < 3; i += 1) {
    const res = await request('/api/specialists/house_planning', { method: 'POST', body, token: adminToken });
    assert.equal(res.status, 200);
  }
});

/* ------------------------------------------------------------------ */
/* Antrean AI                                                          */
/* ------------------------------------------------------------------ */

test('antrean: konkurensi 1, antrean penuh ditolak, prioritas peran', async () => {
  const db = getDb();
  const queue = new AiQueue({ concurrency: 1, maxPending: 1, timeoutMs: 5000 });
  const userA = insertUser('queue-a@tahap3.test', 'user');
  const userB = insertUser('queue-b@tahap3.test', 'user');
  const userC = insertUser('queue-c@tahap3.test', 'user');

  const order = [];
  let releaseFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });

  const p1 = queue.submit({
    userId: userA, kind: 'test', label: 'pertama',
    run: async () => { order.push('A'); await firstGate; return { ok: 1 }; },
    db,
  });
  const p2 = queue.submit({
    userId: userB, kind: 'test', label: 'kedua', db,
    run: async () => { order.push('B'); return { ok: 2 }; },
  });
  // Slot aktif 1 + pending 1 (maks) -> submit ketiga harus ditolak.
  await assert.rejects(
    () => queue.submit({ userId: userC, kind: 'test', db, run: async () => ({ ok: 3 }) }),
    (error) => error.code === 'AI_QUEUE_FULL' && error.status === 503,
  );
  assert.equal(queue.stats().active, 1);
  assert.equal(queue.stats().pending, 1);

  releaseFirst();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepEqual(r1, { ok: 1 });
  assert.deepEqual(r2, { ok: 2 });
  assert.deepEqual(order, ['A', 'B'], 'permintaan kedua baru mulai setelah pertama selesai');

  // Prioritas: admin > demo > user saat antrean padat.
  const q2 = new AiQueue({ concurrency: 1, maxPending: 5, timeoutMs: 5000 });
  const adminId = insertUser('queue-admin@tahap3.test', 'admin');
  const demoId = insertUser('queue-demo@tahap3.test', 'demo');
  const userId = insertUser('queue-user@tahap3.test', 'user');
  let releaseBlocker;
  const gate = new Promise((resolve) => { releaseBlocker = resolve; });
  const seq = [];
  const blocker = q2.submit({
    userId: adminId, kind: 'test', db, run: async () => { seq.push('blocker'); await gate; },
  });
  const pUser = q2.submit({ userId, kind: 'test', db, run: async () => { seq.push('user'); } });
  const pDemo = q2.submit({ userId: demoId, kind: 'test', db, run: async () => { seq.push('demo'); } });
  const pAdmin = q2.submit({ userId: adminId, kind: 'test', db, run: async () => { seq.push('admin'); } });
  releaseBlocker();
  await Promise.all([blocker, pUser, pDemo, pAdmin]);
  assert.deepEqual(seq, ['blocker', 'admin', 'demo', 'user']);

  // Riwayat tercatat di ai_usage.
  const done = db.prepare(`SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1`).get(adminId);
  assert.equal(done.status, 'completed');
  assert.equal(done.kind, 'test');
});

test('antrean: admin tidak menunggu antrean, demo tanpa batas & didahulukan dari user', async () => {
  const db = getDb();
  const queue = new AiQueue({ concurrency: 1, maxPending: 2, timeoutMs: 5000 });
  const userId = insertUser('langsung-user@tahap3.test', 'user');
  const demoId = insertUser('langsung-demo@tahap3.test', 'demo');
  const adminId = insertUser('langsung-admin@tahap3.test', 'admin');
  const order = [];
  let releaseUser;
  const gate = new Promise((resolve) => { releaseUser = resolve; });

  const pUser = queue.submit({
    userId, kind: 'test', db,
    run: async () => { order.push('user'); await gate; return { who: 'user' }; },
  });
  // Meski slot reguler sedang dipakai user, admin tetap langsung berjalan.
  const pAdmin = queue.submit({
    userId: adminId, kind: 'test', db,
    run: async () => { order.push('admin'); return { who: 'admin' }; },
  });
  await pAdmin;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ['user', 'admin'], 'admin mulai tanpa menunggu antrean/slot');
  assert.equal(queue.stats().active, 1, 'user masih aktif');

  const demoQuota = quotaStatus(db.prepare('SELECT * FROM users WHERE id = ?').get(demoId));
  assert.equal(demoQuota.unlimited, true, 'demo selalu tanpa batas');
  const pDemo = queue.submit({
    userId: demoId, kind: 'test', db,
    run: async () => { order.push('demo'); return { who: 'demo' }; },
  });
  releaseUser();
  const [u, d] = await Promise.all([pUser, pDemo]);
  assert.deepEqual(u, { who: 'user' });
  assert.deepEqual(d, { who: 'demo' });
  assert.deepEqual(order, ['user', 'admin', 'demo']);
});

test('antrean: timeout menunggu menghasilkan AI_QUEUE_TIMEOUT dan kegagalan tercatat di log', async () => {
  const db = getDb();
  const queue = new AiQueue({ concurrency: 1, maxPending: 2, timeoutMs: 5000 });
  const blockerId = insertUser('timeout-a@tahap3.test', 'admin');
  const waiterId = insertUser('timeout-b@tahap3.test', 'user');
  const failId = insertUser('timeout-c@tahap3.test', 'user');

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const pBlock = queue.submit({
    userId: blockerId, kind: 'test', timeoutMs: 5000, db, run: async () => { await gate; },
  });
  const pWait = queue.submit({
    userId: waiterId, kind: 'test', timeoutMs: 1000, db, run: async () => ({ never: true }),
  });
  await assert.rejects(() => pWait, (error) => error.code === 'AI_QUEUE_TIMEOUT' && error.status === 504);
  release();
  await pBlock;

  const timedOut = db.prepare(
    `SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(waiterId);
  assert.equal(timedOut.status, 'timeout');

  const q2 = new AiQueue({ concurrency: 1, maxPending: 2, timeoutMs: 5000 });
  await assert.rejects(
    () => q2.submit({
      userId: failId, kind: 'test', db,
      run: async () => { throw new Error('model meledak'); },
    }),
    (error) => error.message === 'model meledak',
  );
  const failed = db.prepare(
    `SELECT * FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(failId);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /model meledak/);

  const logRow = db.prepare(
    `SELECT * FROM system_logs WHERE category = 'ai' AND user_id = ? ORDER BY id DESC LIMIT 1`
  ).get(failId);
  assert.ok(logRow, 'kegagalan AI harus tercatat di system_logs');
  assert.equal(logRow.level, 'error');
});

test('log sistem dapat dibaca admin dan difilter berdasarkan level', async () => {
  logSystem('error', 'api', 'uji error admin', { meta: { sumber: 'test' } });
  logSystem('info', 'system', 'uji aktivitas admin');
  const adminLogin = await login('admin@tahap3.test', 'rahasia123');
  const token = adminLogin.body.data.token;

  const all = await request('/api/admin/logs?limit=10', { token });
  assert.equal(all.status, 200);
  assert.ok(all.body.data.total >= 2);
  assert.ok(all.body.data.items.every((item) => typeof item.meta === 'object'));

  const errors = await request('/api/admin/logs?level=error', { token });
  assert.equal(errors.status, 200);
  assert.ok(errors.body.data.items.length >= 1);
  assert.ok(errors.body.data.items.every((item) => item.level === 'error'));

  const bad = await request('/api/admin/logs?level=ngawur', { token });
  assert.equal(bad.status, 422);

  const overview = await request('/api/admin/overview', { token });
  assert.ok(overview.body.data.recent_errors.some((item) => item.message === 'uji error admin'));
});

/* ------------------------------------------------------------------ */
/* Komunikasi AI server & timeout                                      */
/* ------------------------------------------------------------------ */

test('LLM client: timeout dan 503 inference terklasifikasi jelas + metrik nyata', async () => {
  let mode = 'slow';
  const mock = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        status: 'ready',
        model: 'qwen-mock',
        cuda: false,
        gpu: null,
        system: { ram_total_gb: 16, ram_available_gb: 8 },
        queue: { active: 0, waiting: 0, concurrency: 1 },
      }));
      return;
    }
    if (mode === 'slow') {
      setTimeout(() => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'lambat' } }] }));
      }, 200);
      return;
    }
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ detail: 'Model masih dimuat; coba lagi sebentar' }));
  });
  await new Promise((resolve) => mock.listen(0, '127.0.0.1', resolve));
  const mockBase = `http://127.0.0.1:${mock.address().port}/v1`;
  try {
    const slowClient = new LLMClient({ baseUrl: mockBase, model: 'qwen-mock', timeoutMs: 50 });
    await assert.rejects(
      () => slowClient.chat({ messages: [{ role: 'user', content: 'hai' }] }),
      (error) => error.code === 'AI_TIMEOUT' && /timeout/.test(error.message),
    );

    mode = 'loading';
    const readyClient = new LLMClient({ baseUrl: mockBase, model: 'qwen-mock', timeoutMs: 1000 });
    await assert.rejects(
      () => readyClient.chat({ messages: [{ role: 'user', content: 'hai' }] }),
      (error) => error.code === 'AI_NOT_READY' && /belum siap/.test(error.message),
    );

    // Health meneruskan metrik apa adanya; tidak mengarang GPU saat gpu=null.
    const health = await readyClient.inferenceHealth({ timeoutMs: 1000 });
    assert.equal(health.reachable, true);
    assert.equal(health.available, true);
    assert.equal(health.gpu, null);
    assert.equal(health.system.ram_total_gb, 16);
    assert.equal(health.queue.concurrency, 1);
  } finally {
    await new Promise((resolve) => mock.close(resolve));
  }
});

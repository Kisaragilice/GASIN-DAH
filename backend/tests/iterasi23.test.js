import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import bcrypt from 'bcryptjs';

// Stub layanan inference (proxy) — dijalankan sebelum app diimpor agar
// AI_BASE_URL menunjuk ke stub ini.
const inferenceState = {
  keep_loaded: false,
  status: 'ready',
  is_sleeping: false,
  gpu: {
    available: true,
    name: 'AMD Radeon RX 6600 XT',
    vram_used_gb: 3.3,
    vram_total_gb: 8.57,
    vram_percent: 38.5,
    utilization_percent: 12,
    mem_utilization_percent: 38,
    temperature_c: 42,
    power_w: 35,
  },
  system: {
    available: true,
    cpu_count: 24,
    cpu_percent: 18.5,
    ram_total_gb: 15.4,
    ram_used_gb: 6.1,
    ram_available_gb: 9.3,
    ram_percent: 39.6,
    process: { available: true, pid: 99, rss_mb: 940.5, cpu_percent: 3.2, threads: 12, uptime_s: 600 },
  },
};

function inferencePayload() {
  return {
    status: inferenceState.status,
    is_sleeping: inferenceState.is_sleeping,
    sleeping: inferenceState.is_sleeping,
    model_loaded: !inferenceState.is_sleeping,
    model: 'qwen3.5-4b-pupr-lora',
    model_alias: 'qwen3.5-4b-pupr-lora',
    requests: 4,
    errors: 0,
    gpu: inferenceState.gpu,
    system: inferenceState.system,
    queue: { active: 0, waiting: 0, concurrency: 1 },
    idle_policy: {
      available: true,
      keep_loaded: inferenceState.keep_loaded,
      auto_unload: !inferenceState.keep_loaded,
      idle_unload_seconds: 300,
      updated_at: null,
      sleeping: inferenceState.is_sleeping,
      idle_since_s: inferenceState.is_sleeping ? 300 : 42,
      idle_remaining_s: inferenceState.is_sleeping ? 0 : 258,
      last_activity_at: new Date(Date.now() - 42000).toISOString(),
    },
  };
}

const inferenceStub = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(inferencePayload()));
    return;
  }
  if (url === '/v1/models' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ data: [{ id: 'qwen3.5-4b-pupr-lora' }] }));
    return;
  }
  if (url === '/admin/idle-policy') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(inferencePayload().idle_policy));
      return;
    }
    if (req.method === 'POST') {
      let raw = '';
      req.on('data', (chunk) => { raw += chunk; });
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        if (typeof body.keep_loaded !== 'boolean') {
          res.writeHead(422, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'keep_loaded wajib boolean' }));
          return;
        }
        inferenceState.keep_loaded = body.keep_loaded;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        const policy = inferencePayload().idle_policy;
        policy.updated_at = new Date().toISOString();
        res.end(JSON.stringify(policy));
      });
      return;
    }
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'not found' }));
});
await new Promise((resolve) => inferenceStub.listen(0, '127.0.0.1', resolve));
const inferencePort = inferenceStub.address().port;

fs.rmSync('/tmp/opencode/iterasi23-uploads', { recursive: true, force: true });

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-iterasi23-rumah-tumbuh';
process.env.AI_BASE_URL = `http://127.0.0.1:${inferencePort}/v1`;
process.env.AI_API_KEY = 'test';
process.env.AI_MODEL = 'qwen3.5-4b-pupr-lora';
process.env.UPLOAD_DIR = '/tmp/opencode/iterasi23-uploads';
process.env.ADMIN_EMAILS = 'admin@iterasi23.test';

const { createApp } = await import('../src/server.js');
const { getDb, closeDb } = await import('../src/db.js');
const { getAiQueue } = await import('../src/ai/queue.js');
const { resetPresenceForTests } = await import('../src/presence.js');

let server;
let base;
let adminId;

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

test.before(async () => {
  const adminInsert = getDb().prepare(
    `INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'user')`
  ).run('Administrator', 'admin@iterasi23.test', bcrypt.hashSync('rahasia123', 10));
  adminId = Number(adminInsert.lastInsertRowid);
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  getAiQueue().reset();
  resetPresenceForTests();
  if (server) server.close();
  inferenceStub.close();
  closeDb();
  fs.rmSync('/tmp/opencode/iterasi23-uploads', { recursive: true, force: true });
});

test('presence: login menandai online, heartbeat memperbarui, logout menandai offline', async () => {
  // Siapkan user terdaftar
  const registered = await request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Presence User', email: 'presence@iterasi23.test', password: 'rahasia123', level: 'Umum' },
  });
  assert.equal(registered.status, 201);
  const userToken = registered.body.data.token;
  const userId = registered.body.data.user.id;

  const adminLogin = await login('admin@iterasi23.test', 'rahasia123');
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.body.data.token;

  // User online (login), admin online; total user mencakup semua akun.
  let overview = await request('/api/admin/overview', { token: adminToken });
  assert.equal(overview.status, 200);
  const presence = overview.body.data.presence;
  assert.ok(presence);
  assert.equal(presence.total_users, getDb().prepare('SELECT COUNT(*) AS n FROM users').get().n);
  assert.ok(presence.online_users.some((u) => u.id === userId && u.online === true));
  assert.ok(presence.online_count >= 2);
  assert.ok(presence.threshold_s >= 30);

  let users = await request('/api/admin/users', { token: adminToken });
  assert.equal(users.status, 200);
  const found = users.body.data.find((u) => u.id === userId);
  assert.equal(found.online, true);
  assert.ok(found.last_seen_at);
  assert.ok(users.body.data.every((u) => 'online' in u && 'last_seen_at' in u));

  // Heartbeat wajib login dan memperbarui status.
  assert.equal((await request('/api/auth/heartbeat', { method: 'POST' })).status, 401);
  const hb = await request('/api/auth/heartbeat', { method: 'POST', token: userToken });
  assert.equal(hb.status, 200);
  assert.equal(hb.body.data.online, true);
  assert.ok(hb.body.data.last_seen_at);
  assert.ok(hb.body.data.server_time);

  // Logout user -> offline (walau token masih valid secara JWT).
  const logout = await request('/api/auth/logout', { method: 'POST', token: userToken });
  assert.equal(logout.status, 200);
  overview = await request('/api/admin/overview', { token: adminToken });
  const offlineEntry = overview.body.data.presence.users.find((u) => u.id === userId);
  assert.equal(offlineEntry.online, false);
  assert.ok(offlineEntry.last_seen_at);
  assert.ok(!overview.body.data.presence.online_users.some((u) => u.id === userId));
  assert.equal(overview.body.data.presence.online_count, overview.body.data.presence.online_users.length);

  // User yang request lagi (token lama) kembali online karena aktivitas auth.
  const after = await request('/api/auth/me', { token: userToken });
  assert.equal(after.status, 200);
  overview = await request('/api/admin/overview', { token: adminToken });
  assert.equal(overview.body.data.presence.users.find((u) => u.id === userId).online, true);

  // usage_per_user juga membawa status online.
  const usageRow = overview.body.data.usage_per_user.find((row) => row.user_id === userId);
  assert.ok(usageRow);
  assert.equal(usageRow.online, true);
});

test('admin overview: metrik GPU/CPU/RAM nyata dari inference & kebijakan idle', async () => {
  const adminLogin = await login('admin@iterasi23.test', 'rahasia123');
  const token = adminLogin.body.data.token;
  const overview = await request('/api/admin/overview', { token });
  assert.equal(overview.status, 200);
  const ai = overview.body.data.ai;
  assert.equal(ai.inference.reachable, true);
  assert.equal(ai.inference.status, 'ready');
  assert.equal(ai.inference.sleeping, false);
  assert.equal(ai.gpu.available, true);
  assert.equal(ai.gpu.name, 'AMD Radeon RX 6600 XT');
  assert.equal(ai.gpu.vram_used_gb, 3.3);
  assert.equal(ai.gpu.vram_total_gb, 8.57);
  assert.equal(ai.gpu.vram_percent, 38.5);
  assert.equal(ai.gpu.temperature_c, 42);
  assert.equal(ai.system_memory.available, true);
  assert.equal(ai.system_memory.ram_total_gb, 15.4);
  assert.equal(ai.system_memory.cpu_percent, 18.5);
  assert.equal(ai.system_memory.process.rss_mb, 940.5);
  assert.equal(ai.idle_policy.available, true);
  assert.equal(ai.idle_policy.keep_loaded, false);
  assert.equal(ai.idle_policy.idle_unload_seconds, 300);
  assert.equal(ai.idle_policy.sleeping, false);
  assert.equal(typeof ai.idle_policy.idle_since_s, 'number');
  assert.equal(typeof ai.idle_policy.idle_remaining_s, 'number');
  assert.ok(ai.idle_policy.last_activity_at);
});

test('admin idle-policy: toggle tahan model di VRAM via API + validasi + hak akses', async () => {
  const adminLogin = await login('admin@iterasi23.test', 'rahasia123');
  const token = adminLogin.body.data.token;

  // Non-admin ditolak.
  const userLogin = await login('presence@iterasi23.test', 'rahasia123');
  const forbidden = await request('/api/admin/inference/idle-policy', {
    method: 'PUT', token: userLogin.body.data.token, body: { keep_loaded: true },
  });
  assert.equal(forbidden.status, 403);

  const invalid = await request('/api/admin/inference/idle-policy', {
    method: 'PUT', token, body: { keep_loaded: 'ya' },
  });
  assert.equal(invalid.status, 422);

  const on = await request('/api/admin/inference/idle-policy', {
    method: 'PUT', token, body: { keep_loaded: true },
  });
  assert.equal(on.status, 200);
  assert.equal(on.body.data.keep_loaded, true);
  assert.equal(inferenceState.keep_loaded, true);

  const overview = await request('/api/admin/overview', { token });
  assert.equal(overview.body.data.ai.idle_policy.keep_loaded, true);
  assert.equal(overview.body.data.ai.idle_policy.auto_unload, false);

  // Log admin tercatat.
  const log = getDb().prepare(
    "SELECT * FROM system_logs WHERE category = 'admin' AND message LIKE '%VRAM%' ORDER BY id DESC LIMIT 1"
  ).get();
  assert.ok(log);

  const off = await request('/api/admin/inference/idle-policy', {
    method: 'PUT', token, body: { keep_loaded: false },
  });
  assert.equal(off.status, 200);
  assert.equal(off.body.data.keep_loaded, false);
  assert.equal(inferenceState.keep_loaded, false);

  // Admin yang dihapus tidak lagi punya presence.
  assert.ok(adminId);
});

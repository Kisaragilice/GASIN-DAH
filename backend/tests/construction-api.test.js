import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const tmpDb = path.join(process.cwd(), 'tmp-test-tools-api.db');
process.env.KNOWLEDGE_DB_PATH = tmpDb;
process.env.EMBEDDING_PROVIDER = 'hash';

const { buildKnowledgeIndex } = await import('../src/knowledge/build.js');
const { resetKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');

let server;
let base;
let token;

async function request(pathname, { method = 'GET', body, auth = true } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  fs.rmSync(tmpDb, { force: true });
  await buildKnowledgeIndex({
    dbPath: tmpDb, provider: 'hash', includePrices: true, includeProjectData: true, batchSize: 16,
  });
  // Pastikan engine baru dipakai (bukan cache dari build).
  resetKnowledgeEngine();
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  token = login.body.data.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  resetKnowledgeEngine();
  closeDb();
  fs.rmSync(tmpDb, { force: true });
  fs.rmSync(`${tmpDb}-wal`, { force: true });
  fs.rmSync(`${tmpDb}-shm`, { force: true });
});

test('GET /api/tools mendaftar kalkulasi dan penanda kebutuhan knowledge', async () => {
  const result = await request('/api/tools', { auth: false });
  assert.equal(result.status, 200);
  const { calculations, requires_knowledge: requiresKnowledge } = result.body.data;
  assert.ok(calculations.includes('geometry.area.rectangle'));
  assert.ok(calculations.includes('rab.total'));
  assert.ok(requiresKnowledge.includes('rab.total'));
  assert.ok(!requiresKnowledge.includes('geometry.area.rectangle'),
    'geometri tidak boleh butuh knowledge.db');
});

test('POST /api/tools/calculations/geometry.area.wall menghitung tanpa knowledge', async () => {
  const result = await request('/api/tools/calculations/geometry.area.wall', {
    method: 'POST',
    body: { length: 10, height: 3, openings: [2, 1.5] },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.value, 26.5);
  assert.equal(result.body.data.status, 'complete');
  assert.equal(result.body.data.method, 'geometry');
});

test('POST endpoint butuh autentikasi', async () => {
  const result = await request('/api/tools/calculations/geometry.area.rectangle', {
    method: 'POST', auth: false, body: { length: 2, width: 3 },
  });
  assert.equal(result.status, 401);
});

test('input negatif menghasilkan 422 dengan kode yang bisa dibaca UI', async () => {
  const result = await request('/api/tools/calculations/geometry.volume.block', {
    method: 'POST', body: { length: -2, width: 1, height: 1 },
  });
  assert.equal(result.status, 422);
});

test('field tak dikenal ditolak validasi ketat', async () => {
  const result = await request('/api/tools/calculations/geometry.area.rectangle', {
    method: 'POST', body: { length: 2, width: 3, bogus_field: true },
  });
  assert.equal(result.status, 422);
});

test('kalkulasi tidak dikenal menghasilkan 404 + daftar', async () => {
  const result = await request('/api/tools/calculations/geometry.area.hexagon', {
    method: 'POST', body: {},
  });
  assert.equal(result.status, 404);
  assert.equal(result.body.error.code, 'UNKNOWN_CALCULATION');
  assert.ok(result.body.error.details.available.length > 0);
});

test('ahsp.lookup mengembalikan komponen nyata dari knowledge engine', async () => {
  const result = await request('/api/tools/calculations/ahsp.lookup', {
    method: 'POST', body: { work_code: 'A.2.2.1.9' },
  });
  assert.equal(result.status, 200);
  const data = result.body.data;
  assert.equal(data.status, 'complete');
  assert.equal(data.value, 21645);
  assert.ok(data.components.tenaga_kerja.length > 0);
  assert.equal(data.extra.price_status, 'unknown');
});

test('ahsp.unit_price menghitung harga satuan dengan overhead sumber', async () => {
  const result = await request('/api/tools/calculations/ahsp.unit_price', {
    method: 'POST', body: { work_code: 'A.2.2.1.9', use_source_overhead: true },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.value, 21645);
  assert.equal(result.body.data.extra.subtotal, 19500);
});

test('requirements.work mengalikan volume dengan koefisien', async () => {
  const result = await request('/api/tools/calculations/requirements.work', {
    method: 'POST', body: { work_code: 'A.3.2.1.1', volume: 10, unit: 'm3' },
  });
  assert.equal(result.status, 200);
  const labor = result.body.data.components.tenaga_kerja[0];
  assert.equal(labor.quantity, Number((10 * labor.koefisien).toFixed(4)));
});

test('requirements.work menolak satuan tidak cocok dengan 422', async () => {
  const result = await request('/api/tools/calculations/requirements.work', {
    method: 'POST', body: { work_code: 'A.3.2.1.1', volume: 5, unit: 'm2' },
  });
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, 'INCOMPATIBLE_UNIT');
});

test('cost.total memakai overhead dan pajak hanya dari parameter', async () => {
  const result = await request('/api/tools/calculations/cost.total', {
    method: 'POST',
    body: { materialCost: 1000, laborCost: 500, overheadRate: 0.1, taxRate: 0.11 },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.value, 1831.5);
});

test('rab.total menyusun RAB nyata dan membawa jejak sumber', async () => {
  const result = await request('/api/tools/calculations/rab.total', {
    method: 'POST',
    body: {
      items: [{ work_code: 'A.2.2.1.9', volume: 397.5, unit: 'm2', wbs_code: '1.1.1' }],
      reconcile: true,
    },
  });
  assert.equal(result.status, 200);
  const data = result.body.data;
  assert.equal(data.value, 8603887.5);
  assert.equal(data.status, 'complete');
  assert.equal(data.components[0].trace.ahsp.source.item_id.length > 0, true);
  assert.equal(data.extra.reconciliation.comparisons[0].difference, 0);
});

test('rab.total melaporkan baris tidak lengkap tanpa menyembunyikannya', async () => {
  const result = await request('/api/tools/calculations/rab.total', {
    method: 'POST',
    body: {
      items: [
        { work_code: 'A.2.2.1.9', volume: 10, unit: 'm2' },
        { work_code: 'ZZ.0.0.0', volume: 1, unit: 'm2' },
      ],
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.status, 'partial');
  assert.equal(result.body.data.extra.counts.unavailable, 1);
});

test('ringkasan untuk LLM berisi angka asli dan status', async () => {
  const result = await request('/api/tools/calculations/rab.total/summary', {
    method: 'POST',
    body: { items: [{ work_code: 'A.2.2.1.9', volume: 397.5, unit: 'm2' }] },
  });
  assert.equal(result.status, 200);
  const { summary, result: calc } = result.body.data;
  assert.match(summary, /Kalkulasi: rab\.total/);
  assert.match(summary, /Status: complete/);
  assert.ok(summary.includes(String(calc.value)), 'angka asli harus ada di ringkasan');
});

test('route tools tidak memanggil LLM (tetap jalan saat inference mati)', async () => {
  // AI_BASE_URL menunjuk port mati untuk seluruh file test ini.
  const result = await request('/api/tools/calculations/geometry.volume.concrete', {
    method: 'POST', body: { length: 10, width: 0.2, height: 0.3 },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.value, 0.6);
});

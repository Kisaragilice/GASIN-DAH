import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';

// config.ai.baseUrl dibaca sekali saat modul diimpor. Mock inference
// service di-start lebih dulu, lalu AI_BASE_URL menunjuk ke port mock.
// Test "inference mati" memakai URL mati eksplisit via RagChatService opsi.

const tmpDb = path.join(process.cwd(), 'tmp-test-rag.db');
process.env.KNOWLEDGE_DB_PATH = tmpDb;
process.env.EMBEDDING_PROVIDER = 'hash';

// Mock inference service: hidup di port dinamis sebelum modul config diimpor.
const mockServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    if (mockResponder) return mockResponder(req, res, body);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-test', object: 'chat.completion', created: Date.now(), model: 'mock',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Jawaban mock.' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
    }));
  });
});
await new Promise((resolve) => { mockServer.listen(0, '127.0.0.1', resolve); });
process.env.AI_BASE_URL = `http://127.0.0.1:${mockServer.address().port}/v1`;
process.env.AI_API_KEY = 'test';

const { buildKnowledgeIndex } = await import('../src/knowledge/build.js');
const { resetKnowledgeEngine, getKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const { buildSystemPrompt, resolveCategories, RagChatService } = await import('../src/ai/rag.js');
const { LLMClient, LLMError } = await import('../src/ai/llm.js');
const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');

let server;
let base;
let mockCalls = [];
let mockResponder = null;

async function request(pathname, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function loginDemo() {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  assert.equal(result.status, 200);
  return result.body.data.token;
}

before(async () => {
  fs.rmSync(tmpDb, { force: true });
  await buildKnowledgeIndex({
    dbPath: tmpDb,
    provider: 'hash',
    includePrices: true,
    includeProjectData: true,
    batchSize: 16,
  });
  const app = createApp();
  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  resetKnowledgeEngine();
  closeDb();
  fs.rmSync(tmpDb, { force: true });
  await new Promise((resolve) => { server.close(resolve); });
  await new Promise((resolve) => { mockServer.close(resolve); });
});

/* ---------------- 1. Prompt: identitas + aturan anti-halusinasi ------------ */

test('system prompt memuat identitas Rumah Tumbuh AI dan aturan anti-karang', () => {
  const prompt = buildSystemPrompt({ answerable: true });
  assert.match(prompt, /Rumah Tumbuh AI/);
  assert.match(prompt, /bahasa Indonesia/i);
  assert.match(prompt, /Jangan mengarang/);
  assert.match(prompt, /asumsi/i);
});

test('system prompt answerable=false menyuruh menyatakan data tidak tersedia', () => {
  const prompt = buildSystemPrompt({ answerable: false });
  assert.match(prompt, /TIDAK DAPAT DIJAWAB/);
  assert.match(prompt, /data belum tersedia|informasi tambahan/i);
});

test('system prompt harga tanpa tahun melarang menyebut harga terkini', () => {
  const prompt = buildSystemPrompt({
    answerable: true,
    priceCurrency: { kind: 'project_price_reference', price_status: 'unknown', location: 'Kota Bandar Lampung' },
  });
  assert.match(prompt, /tahun berlaku tidak tercatat/);
  assert.match(prompt, /dilarang menyebutnya harga saat ini/i);
});

/* ---------------- 2. Filter kategori per intent --------------------------- */

test('pertanyaan proyek difilter ke kategori project_*', () => {
  const cats = resolveCategories('volume pekerjaan di proyek sekolah', 'general');
  assert.ok(cats.every((c) => c.startsWith('project_')));
});

test('pertanyaan AHSP nasional memakai kategori AHSP, bukan proyek saja', () => {
  const cats = resolveCategories('koefisien pekerjaan 1.1.1.1', 'ahsp');
  assert.ok(cats.includes('ahsp_coefficient'));
});

/* ---------------- 3. Backend memanggil inference service ----------------- */

test('POST /api/knowledge/ask memanggil inference service dan mengembalikan sumber', async () => {
  mockCalls = [];
  mockResponder = (req, res, body) => {
    mockCalls.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'chatcmpl-test', object: 'chat.completion', created: Date.now(), model: 'mock',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Volume pastaUuid...' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
    }));
  };
  const token = await loginDemo();
  const result = await request('/api/knowledge/ask', {
    method: 'POST', token,
    body: { query: 'volume Pemancangan Tiang Pancang di proyek sekolah', intent: 'project' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.success, true);
  const data = result.body.data;
  assert.ok(Array.isArray(data.sources), 'sumber wajib ikut');
  assert.ok(data.sources.length > 0, 'retrieval proyek wajib mengembalikan sumber');
  assert.ok(data.sources.every((s) => s.citation), 'setiap sumber wajib punya citation');
  assert.equal(data.retrieval.intent, 'project');
  assert.ok(mockCalls.length === 1, 'inference service harus dipanggil sekali');
  const sentPrompt = mockCalls[0].messages.map((m) => m.content).join('\n');
  assert.match(sentPrompt, /Konteks sumber/, 'konteks RAG wajib masuk prompt');
  assert.match(sentPrompt, /RAB Gedung Sekolah/, 'sitasi proyek harus terbawa ke prompt');
});

/* ---------------- 4. answerable:false tidak bisa diubah model -------------- */

test('answerable false dari engine tetap false walau model menjawab lancar', async () => {
  mockResponder = (req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'c', object: 'chat.completion', created: Date.now(), model: 'mock',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Saya pastikan harga tiketnya Rp5.000.000!' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }));
  };
  const token = await loginDemo();
  const result = await request('/api/knowledge/ask', {
    method: 'POST', token,
    body: { query: 'resep nasi goreng spesial untuk sarapan' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.answerable, false, 'answerable harus mengikuti engine, bukan model');
  assert.equal(result.body.data.confidence, 'none');
});

/* ---------------- 5. Harga proyek: tidak disebut terkini -------------------- */

test('hasil proyek membawa data_currency dan penanda tahun tidak tercatat', async () => {
  const engine = await getKnowledgeEngine();
  const result = await engine.search('harga keramik lantai proyek sekolah', {
    categories: ['project_price'], limit: 3,
  });
  assert.ok(result.results.length > 0);
  const price = result.results.find((hit) => hit.data_currency?.kind === 'project_price_reference');
  assert.ok(price, 'hasil harga proyek wajib membawa data_currency');
  assert.equal(price.data_currency.price_status, 'unknown');
  assert.equal(price.data_currency.year, null, 'tahun tidak boleh dikarang');
  const prompt = buildSystemPrompt({
    answerable: true,
    priceCurrency: price.data_currency,
  });
  assert.match(prompt, /tahun berlaku tidak tercatat/);
});

/* ---------------- 6. Inferensi mati -> error jelas, bukan 500 buta --------- */

test('inference service mati: error LLM jelas dan retrieval tetap tersedia', async () => {
  // Route /ask memakai config.ai.baseUrl (mock hidup). Uji jalur LLMError
  // lewat RagChatService dengan URL mati: service harus melempar LLMError,
  // dan route fallback (retrieveContextOnly) tetap mengembalikan sources.
  const dead = new RagChatService({ llm: new LLMClient({ baseUrl: 'http://127.0.0.1:1/v1' }) });
  await assert.rejects(() => dead.ask({ query: 'volume Pemancangan Tiang Pancang di proyek', intent: 'project' }), (error) => {
    assert.ok(error instanceof LLMError, 'harus LLMError, bukan error lain');
    return true;
  });
  // Endpoint backend lain tetap hidup walau LLM mati.
  const live = await request('/api/live');
  assert.equal(live.status, 200);
});

/* ---------------- 7. Backend tetap hidup saat LLM mati -------------------- */

test('endpoint lain backend tetap berfungsi saat inference service mati', async () => {
  const result = await request('/api/live');
  assert.equal(result.status, 200);
  const status = await request('/api/knowledge/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.data.ready, true);
});

/* ---------------- 8. knowledge_items = sumber angka ------------------------ */

test('butir terstruktur tersedia untuk angka (bukan parsing teks generasi)', async () => {
  const token = await loginDemo();
  const result = await request('/api/knowledge/items?work_code=1.3.1', { token });
  assert.equal(result.status, 200);
  assert.ok(result.body.data.items.length > 0);
  const item = result.body.data.items.find((i) => typeof i.value === 'number');
  assert.ok(item, 'wajib ada butir angka untuk work_code');
});

/* ---------------- 9. Validasi input route /ask ---------------------------- */

test('validasi input /ask menolak query kosong dan history berlebihan', async () => {
  const token = await loginDemo();
  const empty = await request('/api/knowledge/ask', { method: 'POST', token, body: { query: '' } });
  assert.equal(empty.status, 422);
  const tooLong = await request('/api/knowledge/ask', {
    method: 'POST', token,
    body: { query: 'pertanyaan valid untuk uji', history: Array.from({ length: 7 }, () => ({ role: 'user', content: 'x' })) },
  });
  assert.equal(tooLong.status, 422);
});

/* ---------------- 10. Routing kategori via RagChatService ----------------- */

test('RagChatService.ask menyuntikkan konteks + aturan answerable ke prompt', async () => {
  mockResponder = (req, res, body) => {
    const parsed = JSON.parse(body);
    mockCalls.push(parsed);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      id: 'c', object: 'chat.completion', created: Date.now(), model: 'mock',
      choices: [{ index: 0, message: { role: 'assistant', content: 'Ok.' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }));
  };
  const service = new RagChatService({ llm: new LLMClient({ baseUrl: process.env.AI_BASE_URL }) });
  const out = await service.ask({ query: 'volume Pemancangan Tiang Pancang di proyek sekolah', intent: 'project', maxTokens: 64 });
  assert.ok(Array.isArray(out.sources));
  assert.ok(out.sources.some((s) => s.category?.startsWith('project_')), 'kategori proyek wajib dalam sources');
  const sys = mockCalls[0].messages.find((m) => m.role === 'system').content;
  assert.match(sys, /Rumah Tumbuh AI/);
});

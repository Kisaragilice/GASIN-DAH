import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { getDb, closeDb } = await import('../src/db.js');
const { getKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const {
  PIPELINE, detectStages, runPipeline, summarizePipeline, ensureConversationTable,
} = await import('../src/ai/pipeline.js');

/**
 * Fase 5 — AI Orchestrator.
 *
 * Memakai Knowledge Engine nyata. Yang dibuktikan: orkestrasi, penerusan hasil
 * antar tahap, konteks percakapan, dan penanganan kegagalan/partial.
 * Angka tetap dari construction tools (tidak dihitung di sini).
 */

let server;
let base;
let token;
let projectId;

async function request(path, { method = 'GET', body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, body: json };
}

test.before(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  token = login.body.data.token;

  const project = await request('/api/projects', {
    method: 'POST',
    body: {
      name: 'Orkestrasi Fase 5',
      location: 'Bandar Lampung',
      budget_limit: 2000000000,
      land_info: { length: 15, width: 12 },
      building_requirements: { occupants: 4, floors: 1 },
    },
  });
  projectId = project.body.data.id;
  assert.ok(projectId, 'proyek uji harus dibuat');
});

test.after(() => {
  if (server) server.close();
  closeDb();
});

/* ------------------------------------------------------------------ */
/* Deteksi tahap                                                       */
/* ------------------------------------------------------------------ */

test('detectStages: perintah biaya menarik planning + cost', () => {
  assert.deepEqual(detectStages({ message: 'berapa RAB rumah ini?' }), ['house_planning', 'cost_estimation']);
});

test('detectStages: optimasi membutuhkan planning + cost', () => {
  const stages = detectStages({ message: 'tolong optimasi anggaran' });
  assert.deepEqual(stages, ['house_planning', 'cost_estimation', 'budget_optimization']);
});

test('detectStages: QA tanpa permintaan biaya tetap menyertakan prasyarat', () => {
  assert.deepEqual(
    detectStages({ message: 'periksa konsistensi datanya' }),
    ['house_planning', 'cost_estimation', 'quality_assurance'],
  );
});

test('detectStages: urutan selalu pipeline, bukan urutan permintaan', () => {
  assert.deepEqual(
    detectStages({ stages: ['quality_assurance', 'house_planning'] }),
    ['house_planning', 'quality_assurance'],
  );
});

test('detectStages: run_all menjalankan seluruh pipeline', () => {
  assert.deepEqual(detectStages({ run_all: true }), [...PIPELINE]);
});

test('detectStages: tanpa pesan cukup planning + cost (tidak menebak QA)', () => {
  assert.deepEqual(detectStages({}), ['house_planning', 'cost_estimation']);
});

/* ------------------------------------------------------------------ */
/* Pipeline                                                            */
/* ------------------------------------------------------------------ */

test('runPipeline: hasil tiap tahap diteruskan ke tahap berikutnya', async () => {
  const engine = await getKnowledgeEngine();
  const run = await runPipeline({ stages: [...PIPELINE], db: engine.db, narrate: false });

  assert.equal(run.failures.length, 0);
  assert.deepEqual(Object.keys(run.results), [...PIPELINE]);

  // Konteks membawa hasil antar tahap.
  assert.ok(run.context.planning.building_area > 0);
  assert.ok(run.context.cost.lines.length > 0);
  assert.ok(Array.isArray(run.context.baseline_wbs) && run.context.baseline_wbs.length > 0);
});

test('runPipeline: angka identik dengan specialist yang dipanggil langsung', async () => {
  const engine = await getKnowledgeEngine();
  const { runCostEstimation } = await import('../src/ai/specialists/index.js');

  const run = await runPipeline({ stages: ['cost_estimation'], db: engine.db, narrate: false });
  const direct = await runCostEstimation({ input: {}, db: engine.db, narrate: false });

  // Orkestrasi tidak boleh mengubah angka.
  assert.equal(run.results.cost_estimation.result.total, direct.result.total);
  assert.equal(run.results.cost_estimation.result.grand_total, direct.result.grand_total);
});

test('runPipeline: kegagalan satu tahap tidak menghilangkan hasil lain', async () => {
  const engine = await getKnowledgeEngine();
  // Override qa dengan input tidak valid -> tahap itu gagal.
  const run = await runPipeline({
    stages: [...PIPELINE],
    db: engine.db,
    narrate: false,
    overrides: { quality_assurance: { planning: { building_area: -5 } } },
  });

  const failed = run.failures.map((item) => item.stage);
  assert.deepEqual(failed, ['quality_assurance']);
  // Tahap lain tetap lengkap.
  assert.ok(run.results.cost_estimation.result.total > 0);
  assert.ok(run.results.house_planning.result.building_area > 0);

  const summary = summarizePipeline(run);
  assert.ok(summary.failures.length === 1);
  assert.equal(summary.specialists.quality_assurance, undefined);
});

test('summarizePipeline: status unavailable bila tidak ada tahap berhasil', async () => {
  const summary = summarizePipeline({ results: {}, failures: [{ stage: 'x', error: 'y' }], skipped: [] });
  assert.equal(summary.status, 'unavailable');
});

test('summarizePipeline: partial dipertahankan, bukan dinaikkan jadi complete', async () => {
  const engine = await getKnowledgeEngine();
  const run = await runPipeline({ stages: ['cost_estimation'], db: engine.db, narrate: false });
  const summary = summarizePipeline(run);
  // Data proyek memang punya baris tidak lengkap.
  assert.equal(summary.status, 'partial');
  assert.ok(summary.missing_information.length > 0);
});

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

test('POST /api/orchestrator/:id menjalankan pipeline dan menyimpan percakapan', async () => {
  const response = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST',
    body: { message: 'berapa RAB dan periksa konsistensinya?' },
  });
  assert.equal(response.status, 200);

  const data = response.body.data;
  assert.ok(data.conversation_id > 0);
  assert.deepEqual(data.stages_run, ['house_planning', 'cost_estimation', 'quality_assurance']);
  assert.ok(data.summary.length > 0);
  // Angka dari tools.
  assert.ok(data.results.cost_estimation.result.total > 0);
  assert.ok(data.timeline.length === 3);
});

test('percakapan lanjutan membawa konteks percakapan sebelumnya', async () => {
  const first = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST',
    body: { message: 'berapa RAB?' },
  });
  const conversationId = first.body.data.conversation_id;

  const second = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST',
    body: { message: 'sekarang optimasi anggarannya', conversation_id: conversationId },
  });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body.data.stages_run,
    ['house_planning', 'cost_estimation', 'budget_optimization']);
  // Konteks percakapan dipakai: baseline mengikuti RAB tahap sebelumnya.
  assert.ok(second.body.data.results.budget_optimization.result.baseline.total > 0);

  const history = await request(`/api/orchestrator/${projectId}/history`);
  assert.ok(history.body.data.length >= 2);
});

test('orchestrator menolak input tidak valid dan conversation asing', async () => {
  const bad = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST', body: { stages: ['tahap_karangan'] },
  });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.error.code, 'VALIDATION_ERROR');

  const missing = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST', body: { message: 'rab', conversation_id: 999999 },
  });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'CONVERSATION_NOT_FOUND');
});

test('orchestrator butuh autentikasi', async () => {
  const saved = token;
  token = null;
  const response = await request(`/api/orchestrator/${projectId}`, { method: 'POST', body: {} });
  token = saved;
  assert.equal(response.status, 401);
});

test('kontrak respons cocok dengan tipe frontend (Fase 6)', async () => {
  const response = await request(`/api/orchestrator/${projectId}`, {
    method: 'POST', body: { message: 'berapa RAB dan periksa konsistensinya?' },
  });
  const data = response.body.data;

  // Field wajib yang dikonsumsi `frontend/src/types.ts`.
  for (const key of ['conversation_id', 'status', 'summary', 'stages_run', 'stages_skipped',
    'failures', 'assumptions', 'missing_information', 'warnings', 'sources',
    'next_actions', 'specialists', 'timeline', 'results']) {
    assert.ok(key in data, `respons orchestrator harus punya ${key}`);
  }
  assert.ok(['complete', 'partial', 'unavailable'].includes(data.status));
  assert.ok(Array.isArray(data.timeline));
  for (const entry of data.timeline) {
    for (const key of ['stage', 'status', 'duration_ms', 'summary']) {
      assert.ok(key in entry, `timeline harus punya ${key}`);
    }
  }
  // Bentuk envelope specialist yang dipakai kartu progres UI.
  const envelope = data.results.cost_estimation;
  for (const key of ['agent', 'status', 'summary', 'result', 'assumptions',
    'missing_information', 'warnings', 'sources', 'next_actions']) {
    assert.ok(key in envelope, `envelope specialist harus punya ${key}`);
  }
  assert.ok(Array.isArray(envelope.assumptions));
  assert.ok(Array.isArray(envelope.sources));

  // Riwayat memakai bentuk yang sama dengan daftar di UI.
  const history = await request(`/api/orchestrator/${projectId}/history?limit=5`);
  assert.ok(Array.isArray(history.body.data));
  for (const row of history.body.data) {
    for (const key of ['id', 'message', 'stages', 'status', 'specialists', 'created_at']) {
      assert.ok(key in row, `riwayat harus punya ${key}`);
    }
    assert.ok(Array.isArray(row.stages));
  }
});

test('tabel percakapan dibuat idempoten', () => {
  const db = getDb();
  ensureConversationTable(db);
  ensureConversationTable(db);
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='orchestrator_runs'").get();
  assert.ok(row);
});

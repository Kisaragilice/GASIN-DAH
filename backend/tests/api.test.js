import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { createAnalysis, runAnalysis } = await import('../src/ai/orchestrator.js');
const { closeDb, getDb } = await import('../src/db.js');

let server;
let base;

async function request(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  return { status: response.status, body: json };
}

async function loginDemo() {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  assert.equal(result.status, 200);
  return result.body.data.token;
}

async function createProject(token, overrides = {}) {
  const result = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: `Proyek Test ${Date.now()}`,
      location: 'Bogor, Jawa Barat',
      budget_limit: 450000000,
      land_info: { length: 12, width: 10, area: 120, location: 'Bogor, Jawa Barat' },
      building_requirements: { floors: 2, bedrooms: 3, bathrooms: 2, style: 'Minimalis' },
      ...overrides,
    },
  });
  assert.equal(result.status, 201);
  return result.body.data;
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

test('health check dan auth guard', async () => {
  const health = await request('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.data.database, 'ok');

  const unauthorized = await request('/api/projects');
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.body.error.code, 'UNAUTHORIZED');
});

test('alur lengkap: login, proyek, wizard, analisis deterministik, approval, budget, timeline', async () => {
  const token = await loginDemo();

  const project = await createProject(token, {
    budget_limit: 200000000,
    building_requirements: { floors: 2, bedrooms: 3, bathrooms: 1, ventilation_ratio: 0.08 },
  });

  const step = await request(`/api/projects/${project.id}/step1`, {
    method: 'POST',
    token,
    body: { length: 12, width: 10, location: 'Bogor, Jawa Barat', floors: 2 },
  });
  assert.equal(step.status, 200);

  const analysisResponse = await request(`/api/projects/${project.id}/analyze?wait=1`, {
    method: 'POST',
    token,
    body: { mode: 'deterministic', wait: true },
  });
  assert.equal(analysisResponse.status, 200);

  const analysis = analysisResponse.body.data;
  assert.equal(analysis.agents.length, 4);
  // Fase 4: jejak berisi langkah deterministik sungguhan (geometry, RAB, QA),
  // bukan tool-calling LLM. Tiap agen menyumbang beberapa langkah.
  assert.ok(analysis.tool_calls.length >= 8, 'langkah deterministik harus tercatat');
  assert.ok(analysis.rab_estimate.total_estimate > 0);
  assert.ok(analysis.timeline.phases.length >= 4);
  assert.equal(analysis.status, 'waiting_approval');
  assert.ok(analysis.approvals.length >= 1);

  const budget = await request(`/api/projects/${project.id}/budget`, { token });
  assert.equal(budget.status, 200);
  assert.equal(budget.body.data.over_budget, true);

  for (const approval of analysis.approvals) {
    const decision = await request(`/api/analyses/${analysis.id}/approvals/${approval.id}/decision`, {
      method: 'POST',
      token,
      body: { selected_option: 'approve' },
    });
    assert.equal(decision.status, 200);
  }

  const detail = await request(`/api/analyses/${analysis.id}`, { token });
  assert.equal(detail.body.data.status, 'approved');

  const timeline = await request(`/api/projects/${project.id}/timeline/update`, {
    method: 'POST',
    token,
    body: { progress: 70 },
  });
  assert.equal(timeline.status, 200);
  assert.equal(timeline.body.data.timeline.progress, 70);

  const notifications = await request('/api/notifications', { token });
  assert.ok(notifications.body.data.items.length >= 1);

  const dashboard = await request('/api/dashboard', { token });
  assert.equal(dashboard.status, 200);
  assert.ok(dashboard.body.data.projects >= 1);
  assert.ok(dashboard.body.data.analyses >= 1);
  assert.ok(dashboard.body.data.total_budget >= 200000000);
  assert.ok(dashboard.body.data.avg_progress >= 0);
  assert.ok(dashboard.body.data.latest_project_id);
  assert.equal(typeof dashboard.body.data.unread_notifications, 'number');
});

test('liveness check tersedia untuk Docker healthcheck', async () => {
  const live = await request('/api/live');
  assert.equal(live.status, 200);
  assert.equal(live.body.data.status, 'ok');
});

test('validasi input mengembalikan 422', async () => {
  const token = await loginDemo();
  const result = await request('/api/projects', {
    method: 'POST',
    token,
    body: { name: 'x' }, // terlalu pendek
  });
  assert.equal(result.status, 422);
  assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  assert.ok(Array.isArray(result.body.error.details));
});

// Teks narasi "nakal": berisi angka yang sengaja berbeda dari hasil tools.
const FINALS_NUMBERS = {
  total_estimate: 300000000,
  potential_savings: 10000000,
};

const FINALS = {
  'House Planning Agent': 'Zonasi tersusun; luas bangunan 132 m2 menurut model.',
  'Cost Estimation Agent': `Total estimasi Rp${FINALS_NUMBERS.total_estimate} menurut model.`,
  'Budget Optimization Agent': `Potensi penghematan Rp${FINALS_NUMBERS.potential_savings} menurut model.`,
  'Quality Assurance Agent': 'Status QA PASSED dengan skor 0.9.',
};

test('Fase 4: LLM hanya menarasikan, tidak pernah menjadi sumber angka', async () => {
  const token = await loginDemo();
  const project = await createProject(token);
  const created = createAnalysis(project.id, 'auto');

  // Model "nakal": mengembalikan angka palsu yang tidak ada di fakta tool.
  const fakeLlm = {
    calls: 0,
    lastBody: null,
    async chat({ messages, tools }) {
      this.calls += 1;
      this.lastBody = { messages, tools };
      const system = messages[0]?.content || '';
      const agent = Object.keys(FINALS).find((name) => system.includes(name)) || 'House Planning Agent';
      return {
        message: { role: 'assistant', content: FINALS[agent] },
        toolCalls: [],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
      };
    },
  };

  const detail = await runAnalysis({ analysisId: created.id, mode: 'auto', llm: fakeLlm });

  // 1. LLM dipanggil sekali per agen, TANPA tool: model tidak bisa memicu kalkulasi.
  assert.equal(fakeLlm.calls, 4, 'satu panggilan narasi per agen');
  assert.equal(fakeLlm.lastBody.tools, undefined, 'LLM tidak boleh menerima daftar tool');

  // 2. Angka tetap dari deterministic tools, bukan dari teks model.
  assert.ok(detail.rab_estimate.total_estimate > 0);
  assert.notEqual(
    detail.rab_estimate.total_estimate,
    FINALS_NUMBERS.total_estimate,
    'total_estimate karangan model tidak boleh dipakai'
  );
  assert.notEqual(detail.optimization.potential_savings, FINALS_NUMBERS.potential_savings);
  assert.equal(detail.agents.length, 4);

  // 3. Narasi yang memuat angka asing ditandai, tidak dipercaya.
  const offending = detail.agents.filter((agent) => /tanpa sumber|tidak terverifikasi/i.test(agent.reasoning || ''));
  assert.ok(offending.length > 0, 'narasi berangka palsu harus ditandai');

  // 4. Token tetap dihitung karena narasi memang dijalankan.
  assert.equal(detail.cost_tracking.total_prompt_tokens, 400);
});

test('inference service gagal: hasil deterministik tetap lengkap', async () => {
  const token = await loginDemo();
  const project = await createProject(token);
  const created = createAnalysis(project.id, 'auto');

  const brokenLlm = {
    calls: 0,
    async chat() {
      this.calls += 1;
      throw new Error('inference service mati');
    },
  };

  const detail = await runAnalysis({ analysisId: created.id, mode: 'auto', llm: brokenLlm });

  // 1. Analisis tidak gagal hanya karena LLM mati.
  assert.notEqual(detail.status, 'failed');
  assert.equal(detail.agents.length, 4);
  assert.equal(brokenLlm.calls, 1, 'circuit breaker menghentikan panggilan LLM berikutnya');

  // 2. Angka dari tool tetap utuh.
  assert.ok(detail.rab_estimate.total_estimate > 0);
  assert.ok(detail.qa_report.issues.length >= 0);
  assert.ok(Array.isArray(detail.zonations));

  // 3. Kegagalan dicatat, bukan disembunyikan.
  assert.ok(detail.agents[0].reasoning.includes('inference service mati')
    || String(detail.agents[0].error || '').includes('inference service mati'));
  assert.equal(detail.cost_tracking.llm_disabled_after_error, true);
});


test('foto profil kustom: unggah, sajikan publik, ganti, hapus, dan validasi 5 MB', async () => {
  const token = await loginDemo();
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  const upload = async (buffer, name, type = 'image/png') => {
    const form = new FormData();
    form.append('avatar', new Blob([buffer], { type }), name);
    const response = await fetch(`${base}/api/auth/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    return { status: response.status, body: await response.json() };
  };

  // 1. Format bukan gambar (termasuk SVG yang berisiko script) ditolak.
  const fake = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'x.svg', 'image/svg+xml');
  assert.equal(fake.status, 422);
  assert.equal(fake.body.error.code, 'AVATAR_INVALID_TYPE');

  // 2. File > 5 MB ditolak sebelum ditulis.
  const big = Buffer.concat([pngHeader, Buffer.alloc(5 * 1024 * 1024 + 16)]);
  const tooLarge = await upload(big, 'besar.png');
  assert.equal(tooLarge.status, 413);
  assert.equal(tooLarge.body.error.code, 'AVATAR_TOO_LARGE');

  // 3. PNG valid tersimpan, profil mengembalikan avatar_url, endpoint publik bisa dibaca.
  const png = Buffer.concat([pngHeader, Buffer.from([1, 2, 3, 4])]);
  const ok = await upload(png, 'foto.png');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.data.avatar_url.startsWith('/api/avatar/'), true);
  assert.equal(ok.body.data.password_hash, undefined);
  const served = await fetch(base + ok.body.data.avatar_url);
  assert.equal(served.status, 200);
  assert.equal((await served.arrayBuffer()).byteLength, png.length);
  assert.match(served.headers.get('content-type') || '', /image\/png/);

  // 4. Format lain (JPEG) menggantikan file lama, dan profil /me ikut diperbarui.
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
  const replaced = await upload(jpeg, 'foto.jpg', 'image/jpeg');
  assert.equal(replaced.status, 200);
  assert.notEqual(replaced.body.data.avatar_url, ok.body.data.avatar_url);
  const oldServed = await fetch(base + ok.body.data.avatar_url);
  assert.equal(oldServed.status, 404, 'file avatar lama dibersihkan');
  const me = await fetch(`${base}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  const meJson = await me.json();
  assert.equal(meJson.data.avatar_url, replaced.body.data.avatar_url);

  // 5. Path traversal / nama file tak dikenal ditolak.
  const traversal = await fetch(`${base}/api/avatar/..%2F..%2Fpackage.json`);
  assert.equal(traversal.status, 404);

  // 6. Hapus mengosongkan avatar dan file tidak lagi tersedia.
  const removed = await fetch(`${base}/api/auth/avatar`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  const removedJson = await removed.json();
  assert.equal(removed.status, 200);
  assert.equal(removedJson.data.avatar, null);
  assert.equal(removedJson.data.avatar_url, null);
  const afterDelete = await fetch(base + replaced.body.data.avatar_url);
  assert.equal(afterDelete.status, 404);
});

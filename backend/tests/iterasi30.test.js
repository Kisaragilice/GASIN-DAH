import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-iterasi30-2027';
process.env.UPLOAD_DIR = './tmp-test-uploads-iterasi30';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { parseBudgetNominal } = await import('../src/ai/budget-consult.js');

let server;
let base;
let token;

async function request(pathname, { method = 'GET', body, auth = true } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return { status: response.status, body: await response.json() };
  }
  return { status: response.status, headers: response.headers, buffer: Buffer.from(await response.arrayBuffer()) };
}

async function makeProject(name, extra = {}) {
  const res = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `${name} ${Date.now()}`,
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 2, occupants: 4, bedrooms: 2, bathrooms: 1, rooms: [] },
      ...extra,
    },
  });
  assert.equal(res.status, 201);
  return res.body.data;
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const login = await request('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  token = login.body.data.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

/* ------------------------- nominal anggaran ------------------------- */

test('parseBudgetNominal membaca nominal Rupiah dari kalimat sehari-hari', () => {
  assert.equal(parseBudgetNominal('anggaran 100 juta').amount, 100_000_000);
  assert.equal(parseBudgetNominal('Rp 150 jt').amount, 150_000_000);
  assert.equal(parseBudgetNominal('dana 1,2 miliar').amount, 1_200_000_000);
  assert.equal(parseBudgetNominal('punya Rp 250.000.000').amount, 250_000_000);
  assert.equal(parseBudgetNominal('maksimal 500rb').amount, 500_000);
  assert.equal(parseBudgetNominal('1.5 miliar rupiah').amount, 1_500_000_000);
  // Bukan nominal: jumlah lantai, luas meter, tahun.
  assert.equal(parseBudgetNominal('rumah 2 lantai 10x12 m'), null);
  assert.equal(parseBudgetNominal('tahun 2026'), null);
});

/* ------------------- hasil tab Rekayasa setelah refresh ------------------- */

test('engineering record mengembalikan hasil pipeline untuk dipulihkan setelah refresh', async () => {
  const project = await makeProject('Pulihkan Hasil');
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: {
      design_elements: [{
        element_id: 'SL-PULIH',
        kind: 'rc_sloof',
        inputs: {
          b_m: 0.2, h_m: 0.3, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
          bar_diameter_mm: 12, stirrup_diameter_mm: 8, Mu_kN_m: 25, Vu_kN: 20,
          span_m: 4,
        },
      }],
      include_cost: true,
    },
  });
  assert.equal(pipeline.status, 200);
  const original = pipeline.body.data;
  assert.equal(original.engineering_record.saved, true);
  assert.equal(original.engineering_record.revision, 1);
  assert.ok(original.engineering_record.counts.calculated > 0);

  const recordRes = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(recordRes.status, 200);
  const data = recordRes.body.data;
  assert.equal(data.present, true);
  assert.equal(data.stale, false);
  assert.ok(data.result, 'respons record harus menyertakan result untuk dipulihkan');
  assert.equal(data.result.restored, true);
  assert.equal(data.result.status, original.status);
  assert.deepEqual(data.result.stage_status, original.stage_status);
  assert.equal(data.result.engineering_record.revision, 1);
  assert.equal(data.result.engineering_record.saved, true);
  assert.equal(data.result.engineering_record.counts.calculated, original.engineering_record.counts.calculated);
  assert.equal(data.result.design.members.length, 1);
  assert.equal(data.result.building_model.summary.levels, original.building_model.summary.levels);
  assert.equal(data.result.cost.total, original.cost.total);
  assert.equal(data.result.safety_verified, false);

  // Record lama/manual tanpa snapshot tetap dapat dipulihkan (mode sederhana).
  const manual = await request(`/api/engineering/projects/${project.id}/engineering-record`, {
    method: 'PUT',
    body: { design: { members: [] }, status: 'requires_data' },
  });
  assert.equal(manual.status, 200);
  assert.equal(manual.body.data.revision, 2);
  const legacy = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(legacy.body.data.result.restored_from_legacy_record, true);
  assert.equal(legacy.body.data.result.status, 'requires_data');
  assert.equal(legacy.body.data.result.engineering_record.revision, 2);
});

test('unduhan engineering tetap berasal dari proyek', async () => {
  const project = await makeProject('Unduhan Gambar Proyek');
  const res = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
});

/* ----------------------- konsultasi anggaran AI ----------------------- */

test('orchestrator mengkonsultasikan nominal 100 juta dengan RAB deterministik', async () => {
  const project = await makeProject('Konsultasi Anggaran');
  const res = await request(`/api/orchestrator/${project.id}`, {
    method: 'POST',
    body: {
      message: 'Saya punya anggaran 100 juta. Apakah cukup untuk lahan dan rencana rumah ini? Sarankan penyesuaian ruang atau rumah tumbuh, lalu hitung perkiraan RAB-nya.',
    },
  });
  assert.equal(res.status, 200);
  const data = res.body.data;
  const consult = data.budget_consultation;
  assert.ok(consult, 'respons harus menyertakan konsultasi anggaran');
  assert.equal(consult.engine, 'budget-consultation');
  assert.equal(consult.budget.nominal, 100_000_000);
  assert.equal(consult.status, 'insufficient');
  const cost = data.results.cost_estimation.result;
  const expectedTotal = cost.grand_total ?? cost.total;
  assert.equal(consult.assessment.estimate, expectedTotal);
  assert.equal(consult.assessment.over_budget, true);
  assert.ok(consult.assessment.remaining < 0);
  assert.ok(consult.land.area_m2 === 120);
  assert.ok(consult.land.footprint_m2 > 0);
  assert.ok(Array.isArray(consult.suggestions) && consult.suggestions.length > 0);
  assert.ok(consult.suggestions.some((item) => item.kind === 'rumah_tumbuh'),
    'harus ada saran rumah tumbuh bertahap untuk bangunan >1 lantai');
  assert.ok(consult.suggestions.some((item) => item.kind === 'area_adjustment'),
    'harus ada skenario penyesuaian luas dari calculator RAB');
  assert.ok(consult.suggestions.some((item) => item.kind === 'budget_gap'));
  // RAB tahap cost memakai batas anggaran dari nominal pesan.
  assert.equal(cost.budget.limit, 100_000_000);
  assert.match(data.summary, /belum cukup/i);
});

test('orchestrator menilai anggaran besar sebagai cukup dan mempertahankan nominal percakapan', async () => {
  const project = await makeProject('Anggaran Cukup');
  const res = await request(`/api/orchestrator/${project.id}`, {
    method: 'POST',
    body: { message: 'Kalau anggaran saya 10 miliar, apakah cukup untuk rumah ini?' },
  });
  assert.equal(res.status, 200);
  const consult = res.body.data.budget_consultation;
  assert.ok(consult);
  assert.equal(consult.budget.nominal, 10_000_000_000);
  assert.equal(consult.status, 'sufficient');
  assert.equal(consult.assessment.over_budget, false);
  assert.ok(consult.assessment.remaining > 0);
  assert.ok(consult.suggestions.some((item) => item.kind === 'buffer'));
  assert.match(res.body.data.summary, /cukup/i);

  // Percakapan lanjutan tanpa menyebut nominal lagi memakai anggaran sebelumnya.
  const followUp = await request(`/api/orchestrator/${project.id}`, {
    method: 'POST',
    body: {
      message: 'Apakah anggaran saya cukup setelah ditinjau ulang?',
      conversation_id: res.body.data.conversation_id,
    },
  });
  assert.equal(followUp.status, 200);
  assert.ok(followUp.body.data.budget_consultation);
  assert.equal(followUp.body.data.budget_consultation.budget.nominal, 10_000_000_000);
  assert.equal(followUp.body.data.budget_consultation.status, 'sufficient');
});

test('pertanyaan penghematan tanpa nominal dijawab dengan bahasa pengguna dan angka RAB', async () => {
  const project = await makeProject('Hemat Anggaran');
  const res = await request(`/api/orchestrator/${project.id}`, {
    method: 'POST',
    body: { message: 'anggaran masih bisa dihemat?' },
  });
  assert.equal(res.status, 200);
  const data = res.body.data;
  assert.deepEqual(data.stages_run, ['house_planning', 'cost_estimation', 'budget_optimization']);
  const optimization = data.results.budget_optimization;
  assert.equal(optimization.result.total_savings_computed, null);
  assert.ok(optimization.result.top_contributors.length > 0);
  assert.ok(optimization.result.baseline.total > 0);

  // Respons tidak boleh berupa instruksi teknis mentah atau narasi baseline kosong.
  assert.match(data.summary, /penghematan belum dapat dipastikan/i);
  assert.match(data.summary, /biaya terbesar/i);
  assert.doesNotMatch(data.summary, /Belum ada skenario optimasi|deterministic tools/i);
  assert.ok(data.next_actions.length > 0);
  assert.ok(data.next_actions.every((item) => !/scenarios|wbs_code|reason/i.test(item)));
  assert.doesNotMatch(optimization.summary, /Belum ada skenario/i);
  assert.match(optimization.summary, /biaya terbesar/i);
});

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads-planning';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { promptToForm } = await import('../src/planning/prompt-to-form.js');
const { buildTimeline } = await import('../src/ai/orchestrator.js');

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

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

/* ----------------------------- prompt -> form ----------------------------- */

test('prompt: jenis bangunan tidak dibatasi kategori tetap', () => {
  const rumah = promptToForm('Rumah 2 lantai di Bogor');
  const sekolah = promptToForm('Bangunan sekolah 2 lantai, 6 ruang kelas, 1200 m2');
  const bendungan = promptToForm('Saya butuh bendungan kecil 300 m2');

  assert.notEqual(rumah.building_type, sekolah.building_type);
  // Jenis yang tidak dikenal tetap menghasilkan form, bukan error.
  assert.ok(bendungan.fields.length > 0);
  assert.equal(bendungan.values.building_type.length > 0, true);
});

test('prompt: kebutuhan ruang mengikuti jenis bangunan', () => {
  const rumah = promptToForm('Rumah 2 lantai, 3 kamar tidur, 2 kamar mandi');
  const sekolah = promptToForm('Sekolah dasar 2 lantai, 6 ruang kelas');
  const rumahKeys = rumah.values.rooms.map((room) => room.key);
  const sekolahKeys = sekolah.values.rooms.map((room) => room.key);

  assert.ok(rumahKeys.includes('bedroom'));
  assert.ok(sekolahKeys.includes('classroom'));
  assert.ok(!sekolahKeys.includes('master_bedroom'));
  assert.equal(rumah.values.rooms.find((room) => room.key === 'bedroom').count, 3);
});

test('prompt: dimensi, lantai, lokasi, dan gaya dibaca dari teks', () => {
  const form = promptToForm('Rumah tropis modern 3 lantai 10x12 di Bandung');
  assert.equal(form.values.floors, 3);
  assert.equal(form.values.length, 10);
  assert.equal(form.values.width, 12);
  assert.match(form.values.location, /Bandung/);
  assert.equal(form.values.style, 'Tropis modern');
});

test('prompt: kualitas mendukung kombinasi dan anggaran tidak diminta', () => {
  const form = promptToForm('Rumah premium, dinding hemat, atap standar');
  assert.equal(form.values.quality_mix.dinding, 'hemat');
  assert.equal(form.values.quality_mix.struktur, 'premium');
  assert.equal(form.values.quality_mix.atap, 'standar');

  const keys = form.fields.map((field) => field.key);
  assert.ok(!keys.includes('budget') && !keys.includes('budgetMillions'));
});

test('prompt: prioritas mendukung kombinasi dan timeline opsional', () => {
  const form = promptToForm('Rumah 2 lantai, prioritas biaya awal dan kecepatan pembangunan');
  assert.ok(form.values.priorities.includes('Biaya awal'));
  assert.ok(form.values.priorities.includes('Kecepatan pembangunan'));
  assert.equal(form.values.timeline_enabled, true);
  assert.equal(promptToForm('Rumah 2 lantai tanpa timeline').values.timeline_enabled, false);
});

test('prompt: jumlah lantai kustom di luar 1-3 tetap diterima', () => {
  const form = promptToForm('Ruko 4 lantai');
  assert.equal(form.values.floors, 4);
  const floorsField = form.fields.find((field) => field.key === 'floors');
  assert.ok(floorsField.max >= 4);
});

/* ------------------------------ API planning ----------------------------- */

test('API /api/planning/form butuh autentikasi', async () => {
  const result = await request('/api/planning/form', { method: 'POST', body: { prompt: 'Rumah 2 lantai' } });
  assert.equal(result.status, 401);
});

test('API /api/planning/form mengembalikan skema form dinamis', async () => {
  const token = await loginDemo();
  const result = await request('/api/planning/form', {
    method: 'POST',
    token,
    body: { prompt: 'Kos 2 lantai 8 kamar di Yogyakarta' },
  });
  assert.equal(result.status, 200);
  const data = result.body.data;
  assert.ok(Array.isArray(data.fields) && data.fields.length > 0);
  assert.ok(data.values.rooms.length > 0);
  assert.ok(data.detected.length > 0);
});

/* --------------------------- proyek & timeline --------------------------- */

test('proyek baru: ruang, prioritas, dan timeline opsional tersimpan', async () => {
  const token = await loginDemo();
  const created = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: 'Sekolah Dinamis',
      location: 'Bandar Lampung',
      land_info: { length: 30, width: 20, area: 600 },
      building_requirements: {
        building_type: 'Sekolah',
        floors: 4,
        occupants: 240,
        rooms: [
          { key: 'classroom', count: 6, area: 56 },
          { key: 'office', count: 2 },
        ],
        quality_mix: { struktur: 'premium', dinding: 'hemat' },
        priorities: ['Biaya awal', 'Kecepatan pembangunan'],
        timeline_enabled: false,
      },
    },
  });
  assert.equal(created.status, 201);
  const project = created.body.data;
  assert.equal(project.building_requirements.floors, 4);
  assert.equal(project.building_requirements.rooms.length, 2);
  assert.equal(project.building_requirements.timeline_enabled, false);
  assert.equal(project.budget_limit, null);

  // Timeline dimatikan pengguna: fase tetap ada untuk progres, `enabled` false.
  const timeline = await request(`/api/projects/${project.id}/timeline`, { token });
  assert.equal(timeline.status, 200);
  assert.equal(timeline.body.data.timeline.enabled, false);
});

test('timeline: buildTimeline menandai enabled sesuai pilihan pengguna', () => {
  const base = { name: 'X', progress: 0 };
  const on = buildTimeline({ project: { ...base, building_requirements: {} }, cost: {}, house: {} });
  const off = buildTimeline({
    project: { ...base, building_requirements: { timeline_enabled: false } },
    cost: {},
    house: {},
  });
  assert.equal(on.enabled, true);
  assert.equal(off.enabled, false);
});

test('jenis bangunan tidak dikenal tetap dapat dibuat', async () => {
  const token = await loginDemo();
  const created = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: 'Bendungan mini',
      location: 'Sukabumi',
      building_requirements: { building_type: 'Bendungan irigasi', floors: 1 },
    },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.building_requirements.building_type, 'Bendungan irigasi');
});

test('hapus proyek menghapus baris turunan dan mengembalikan id', async () => {
  const token = await loginDemo();
  const project = (await request('/api/projects', {
    method: 'POST',
    token,
    body: { name: `Hapus ${Date.now()}`, land_info: { length: 10, width: 10 } },
  })).body.data;

  const removed = await request(`/api/projects/${project.id}`, { method: 'DELETE', token });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.data.id, project.id);

  const missing = await request(`/api/projects/${project.id}`, { token });
  assert.equal(missing.status, 404);
});

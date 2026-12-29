import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-engineering-input-2027';
process.env.UPLOAD_DIR = './tmp-test-uploads-engineering-input';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const {
  tensionDevelopmentLengthMm,
  compressionDevelopmentLengthMm,
  tensionLapSpliceMm,
  hookExtensionsMm,
  computeBeamDetailing,
  computeSlabDetailing,
} = await import('../src/engineering/detailing.js');
const { designRcBeam, designRcSlab } = await import('../src/engineering/concrete-design.js');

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

function engineeringPayload() {
  return {
    engineering: {
      materials: [
        { id: 'C25', type: 'concrete', E_kPa: 23500000, fc_kPa: 25000, fy_kPa: 420000, density_kN_m3: 24 },
      ],
      sections: [
        { id: 'SC', type: 'rectangular', material_id: 'C25', width_m: 0.3, depth_m: 0.3 },
        { id: 'SB', type: 'rectangular', material_id: 'C25', width_m: 0.3, depth_m: 0.5 },
        { id: 'SS', type: 'slab', material_id: 'C25', thickness_m: 0.12 },
        { id: 'SF', type: 'spread_footing', material_id: 'C25', width_m: 1.2, depth_m: 1.2 },
      ],
      assignments: { columns: 'SC', beams: 'SB', slabs: 'SS', foundations: 'SF' },
      design_parameters: {
        common: { cover_m: 0.04, bar_diameter_mm: 16 },
        columns: { Pu_kN: 200, Mu_kN_m: 30, Vu_kN: 30, tie_diameter_mm: 10 },
        beams: { Mu_kN_m: 80, Vu_kN: 60, stirrup_diameter_mm: 10, support_width_m: 0.3 },
        slabs: { span_m: 3, dead_load_kN_m2: 2.5, live_load_kN_m2: 2, support_condition: 'one_end_continuous', width_m: 4 },
        foundations: {
          type: 'spread_footing', B_m: 1.5, L_m: 1.5, thickness_m: 0.35,
          service_axial_kN: 400, factored_axial_kN: 600,
          factored_moment_kN_m: 40, factored_shear_kN: 100, soil_bearing_kPa: 150, concrete_density_kN_m3: 24,
        },
      },
    },
    specifications: [{ section: 'Beton', note: 'Uji input tersimpan' }],
  };
}

async function makeProject(name) {
  const res = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `${name} ${Date.now()}`,
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 2, bedrooms: 2, bathrooms: 1, rooms: [] },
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

test('detailing beton: ld, lewatan, kait, dan panjang potong diturunkan dari parameter eksplisit', () => {
  const ld = tensionDevelopmentLengthMm({ fc_kPa: 25000, fy_kPa: 420000, bar_diameter_mm: 16 });
  assert.equal(ld, 512);
  assert.ok(compressionDevelopmentLengthMm({ fc_kPa: 25000, fy_kPa: 420000, bar_diameter_mm: 16 }) > 0);
  const lap = tensionLapSpliceMm({ fc_kPa: 25000, fy_kPa: 420000, bar_diameter_mm: 16 });
  assert.equal(lap.class_a_mm, 512);
  assert.equal(lap.selected_class, 'B');
  assert.equal(lap.selected_mm, 665.6);
  const hooks = hookExtensionsMm({ bar_diameter_mm: 16, stirrup_diameter_mm: 10 });
  assert.equal(hooks.standard_90_mm, 192);
  assert.equal(hooks.tie_135_mm, 75);
  const beam = computeBeamDetailing({
    fc_kPa: 25000, fy_kPa: 420000, bar_diameter_mm: 16, stirrup_diameter_mm: 10,
    cover_m: 0.04, b_m: 0.3, h_m: 0.5, span_m: 4, support_width_m: 0.3,
  });
  assert.equal(beam.status, 'available');
  assert.equal(beam.cut_length.main_bar_straight_m, 4.22);
  assert.equal(beam.cut_length.stirrup_length_mm, 1430);
  // Field yang belum tersedia tidak dikarang.
  const slab = computeSlabDetailing({ fc_kPa: 25000, fy_kPa: 420000, bar_diameter_mm: 12, cover_m: 0.02, span_m: 3 });
  assert.equal(slab.status, 'partial');
  assert.ok(slab.required_data.includes('support_width_m'));
  assert.equal(slab.cut_length.main_bar_m, null);

  const beamResult = designRcBeam({
    b_m: 0.3, h_m: 0.5, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
    bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 80, Vu_kN: 60, span_m: 4, support_width_m: 0.3,
  });
  assert.equal(beamResult.status, 'calculated');
  assert.equal(beamResult.outputs.detailing.development_length_tension_mm, 512);
  assert.ok(beamResult.formulas.some((item) => item.step === 'detailing'));

  const slabResult = designRcSlab({
    span_m: 3, thickness_m: 0.12, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.02,
    bar_diameter_mm: 12, dead_load_kN_m2: 2.5, live_load_kN_m2: 2,
    support_condition: 'one_end_continuous', width_m: 4, support_width_m: 0.3,
  });
  assert.equal(slabResult.status, 'calculated');
  assert.ok(slabResult.outputs.detailing.development_length_tension_mm > 0);
  assert.ok(slabResult.outputs.detailing.cut_length.main_bar_m > 0);
});

test('input engineering proyek: draft hanya geometri, simpan eksplisit, pipeline memakai input tersimpan', async () => {
  const project = await makeProject('Input Tersimpan');
  const emptyRun = await request(`/api/engineering/projects/${project.id}/pipeline`, { method: 'POST', body: {} });
  assert.equal(emptyRun.status, 200);
  assert.equal(emptyRun.body.data.has_calculated_elements, false);
  assert.equal(emptyRun.body.data.status, 'requires_data');
  assert.equal(emptyRun.body.data.engineering_record.status, 'requires_data');
  assert.equal(emptyRun.body.data.engineering_record.counts.calculated, 0);

  const draftRes = await request(`/api/engineering/projects/${project.id}/engineering-input`);
  assert.equal(draftRes.status, 200);
  const draft = draftRes.body.data;
  assert.equal(draft.saved, false);
  assert.ok(draft.geometry.counts.columns > 0);
  assert.ok(draft.geometry.frames.length > 0);
  assert.ok(draft.geometry.frames[0].spans_m.length > 0);
  assert.ok(draft.groups.some((group) => group.id === 'materials' && group.status === 'missing'));
  assert.ok(draft.required_data.some((item) => /materials/.test(item)));

  // Schema menolak input yang salah bentuk.
  const bad = await request(`/api/engineering/projects/${project.id}/engineering-input`, {
    method: 'PUT',
    body: { engineering: { materials: [{ id: 'X', E_kPa: 'bukan angka' }] } },
  });
  assert.equal(bad.status, 422);

  const payload = engineeringPayload();
  payload.frame = null;
  const put = await request(`/api/engineering/projects/${project.id}/engineering-input`, {
    method: 'PUT',
    body: payload,
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.data.saved, true);
  assert.ok(put.body.data.input_signature);
  assert.equal(put.body.data.completeness.required_groups.includes('materials'), false);
  assert.equal(put.body.data.completeness.required_groups.includes('sections'), false);

  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, { method: 'POST', body: {} });
  assert.equal(pipeline.status, 200);
  const result = pipeline.body.data;
  assert.equal(result.input_source, 'saved');
  assert.equal(result.has_calculated_elements, true);
  assert.equal(result.engineering_record.saved, true);
  assert.equal(result.engineering_record.stale, false);
  assert.ok(result.engineering_record.counts.calculated > 0);

  const recordRes = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  const record = recordRes.body.data.record;
  assert.equal(recordRes.body.data.stale, false);
  assert.equal(recordRes.body.data.input_stale, false);
  assert.ok(record.input.design_parameters);
  assert.ok(record.input.engineering.materials.length > 0);
  const beam = record.bridge.elements.beams.find((item) => item.calculated);
  assert.ok(beam);
  assert.ok(beam.detailing);
  assert.ok(beam.detailing.development_length_tension_mm > 0);
  assert.ok(beam.detailing.hooks.standard_90_extension_mm > 0);
  assert.ok(beam.detailing.cut_length.main_bar_straight_m > 0);
});

test('record stale saat parameter input berubah, lalu segar kembali setelah pipeline ulang', async () => {
  const project = await makeProject('Stale Parameter');
  const payload = engineeringPayload();
  payload.frame = null;
  const put = await request(`/api/engineering/projects/${project.id}/engineering-input`, {
    method: 'PUT',
    body: payload,
  });
  assert.equal(put.status, 200);
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, { method: 'POST', body: {} });
  assert.equal(pipeline.status, 200);
  assert.equal(pipeline.body.data.engineering_record.revision, 1);
  assert.equal(pipeline.body.data.engineering_record.stale, false);

  // Ubah parameter tanpa mengubah geometri.
  const changed = engineeringPayload();
  changed.frame = null;
  changed.engineering.design_parameters.slabs.live_load_kN_m2 = 3;
  const put2 = await request(`/api/engineering/projects/${project.id}/engineering-input`, {
    method: 'PUT',
    body: changed,
  });
  assert.equal(put2.status, 200);
  const recordRes = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(recordRes.body.data.stale, true);
  assert.equal(recordRes.body.data.input_stale, true);
  assert.equal(recordRes.body.data.geometry_stale, false);
  assert.ok(recordRes.body.data.stale_reasons.includes('input_changed'));

  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  assert.equal(drawings.body.data.drawing_basis.type, 'schematic');
  assert.equal(drawings.body.data.drawing_basis.stale, true);

  const rerun = await request(`/api/engineering/projects/${project.id}/pipeline`, { method: 'POST', body: {} });
  assert.equal(rerun.status, 200);
  assert.equal(rerun.body.data.engineering_record.revision, 2);
  assert.equal(rerun.body.data.engineering_record.stale, false);
  const fresh = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(fresh.body.data.stale, false);
});

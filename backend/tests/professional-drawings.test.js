import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-professional-drawings-2027';
process.env.UPLOAD_DIR = './tmp-test-uploads-professional-drawings';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { buildDrawingBridge } = await import('../src/engineering/drawing-bridge.js');
const { computeGeometrySignature } = await import('../src/engineering/record.js');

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

function pipelineBody() {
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
      assignments: {
        columns: 'SC',
        beams: 'SB',
        slabs: 'SS',
        foundations: 'SF',
      },
      design_parameters: {
        common: { cover_m: 0.04, bar_diameter_mm: 16 },
        columns: { Pu_kN: 200, Mu_kN_m: 30, Vu_kN: 30, tie_diameter_mm: 10 },
        beams: { Mu_kN_m: 80, Vu_kN: 60, stirrup_diameter_mm: 10 },
        slabs: { span_m: 3, dead_load_kN_m2: 2.5, live_load_kN_m2: 2, support_condition: 'one_end_continuous' },
        foundations: {
          type: 'spread_footing', service_axial_kN: 400, factored_axial_kN: 600,
          factored_moment_kN_m: 40, factored_shear_kN: 100, soil_bearing_kPa: 150, concrete_density_kN_m3: 24,
        },
      },
    },
    specifications: [{ section: 'Beton', note: 'Uji rekayasa' }],
  };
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

test('bridge murni hanya menyalin nilai calculated dan tidak mengarang dimensi', () => {
  const model = {
    grid: { x: [{ id: 'A', coordinate_m: 0 }], y: [{ id: '1', coordinate_m: 0 }] },
    levels: [{ id: 'L1', floor_index: 1, elevation_m: 0, height_m: 3.5 }],
    elements: {
      columns: [
        { id: 'C-1', floor_index: 1, grid_x: 'A', grid_y: '1', length_m: 3.5 },
        { id: 'C-2', floor_index: 1, grid_x: 'A', grid_y: '1', length_m: 3.5 },
      ],
      beams: [], slabs: [], foundations: [],
    },
  };
  const design = {
    members: [
      {
        source_element_id: 'C-1', design_kind: 'rc_column', status: 'calculated',
        inputs: { b_m: 0.3, h_m: 0.4, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04 },
        outputs: {
          Ag_mm2: 120000,
          reinforcement: { bars_count: 8, bar_diameter_mm: 16, tie_diameter_mm: 10, tie_legs: 2, rho: 0.0134 },
          axial_flexure: { utilization: 0.7, phiMn_at_Pu_kN_m: 110, phiPn_max_kN: 1500 },
          shear: { utilization: 0.4, spacing_adopted_mm: 150, phiVn_kN: 200 },
        },
      },
      { source_element_id: 'C-2', design_kind: 'rc_column', status: 'requires_data', required_data: ['inputs.Pu_kN'] },
    ],
  };
  const bridge = buildDrawingBridge({ model, design, revision: 3 });
  assert.equal(bridge.revision, 3);
  assert.equal(bridge.counts.total, 2);
  assert.equal(bridge.counts.calculated, 1);
  assert.equal(bridge.counts.requires_data, 1);
  assert.equal(bridge.status, 'partial');
  const calculated = bridge.elements.columns.find((item) => item.element_id === 'C-1');
  assert.equal(calculated.calculated, true);
  assert.deepEqual(calculated.section_m, { b_m: 0.3, h_m: 0.4, length_m: 3.5 });
  assert.equal(calculated.reinforcement.longitudinal.bar_diameter_mm, 16);
  const missing = bridge.elements.columns.find((item) => item.element_id === 'C-2');
  assert.equal(missing.calculated, false);
  assert.equal(missing.section_m, null);
  assert.equal(missing.reinforcement, null);
  assert.equal(bridge.safety_verified, false);
  assert.equal(bridge.standard_compliance, 'not_certified');
});

test('pipeline menyimpan engineering record, drawing memakai record, dan stale saat denah berubah', async () => {
  const created = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `Proyek Gambar Profesional ${Date.now()}`,
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 2, bedrooms: 3, bathrooms: 2, rooms: [] },
    },
  });
  assert.equal(created.status, 201);
  const project = created.body.data;

  // Belum ada record: gambar tetap skematik seperti perilaku lama.
  const beforeRun = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(beforeRun.status, 200);
  assert.equal(beforeRun.body.data.drawing_basis.type, 'schematic');
  assert.ok(String(beforeRun.body.data.validation.document_status).startsWith('SKEMATIK — BUKAN DED'));
  const emptyRecord = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(emptyRecord.status, 200);
  assert.equal(emptyRecord.body.data.present, false);

  const floorsRes = await request(`/api/projects/${project.id}/floors`);
  assert.equal(floorsRes.status, 200);
  const originalFloors = floorsRes.body.data.floors;

  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: pipelineBody(),
  });
  assert.equal(pipeline.status, 200);
  const result = pipeline.body.data;
  assert.equal(result.engineering_record.saved, true);
  assert.equal(result.engineering_record.revision, 1);
  assert.ok(result.engineering_record.counts.calculated > 0);
  assert.ok(result.engineering_record.counts.requires_data >= 0);
  assert.equal(result.safety_verified, false);
  assert.equal(result.standard_compliance, 'not_certified');

  // Semua elemen model yang tidak dihitung tetap requires_data tanpa angka.
  const recordRes = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(recordRes.status, 200);
  const record = recordRes.body.data.record;
  assert.equal(recordRes.body.data.revision, 1);
  assert.equal(recordRes.body.data.stale, false);
  assert.equal(record.source, 'pipeline');
  assert.equal(record.geometry_signature, computeGeometrySignature(originalFloors));
  assert.equal(record.bridge.counts.calculated, result.engineering_record.counts.calculated);
  assert.ok(record.design.members.length > 0);
  assert.ok(record.model.elements.columns.length > 0);
  const calcColumn = record.bridge.elements.columns.find((item) => item.calculated);
  assert.ok(calcColumn);
  const sourceColumn = record.design.members.find((item) => item.source_element_id === calcColumn.element_id && item.status === 'calculated');
  assert.ok(sourceColumn);
  assert.ok(calcColumn.section_m.b_m != null);
  const uncalc = record.bridge.elements.columns.find((item) => !item.calculated);
  if (uncalc) {
    assert.equal(uncalc.status, 'requires_data');
    assert.equal(uncalc.section_m, null);
    assert.equal(uncalc.reinforcement, null);
  }

  // Gambar memakai record: status berbasis desain dan metadata revision.
  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  const drawingData = drawings.body.data;
  assert.equal(drawingData.drawing_basis.type, 'engineering_record');
  assert.equal(drawingData.drawing_basis.revision, 1);
  assert.equal(drawingData.drawing_basis.stale, false);
  assert.equal(drawingData.meta.engineering_record.revision, 1);
  assert.ok(drawingData.sheets.some((sheet) => sheet.id === 'jadwal-struktur'));
  assert.ok(drawingData.sheets.some((sheet) => sheet.id === 'detail-pembesian'));
  assert.equal(drawingData.validation.document_status, 'BERBASIS DESAIN — PERLU TINJAUAN ENGINEER');
  assert.ok(drawingData.validation.issues.some((issue) => issue.code === 'DESIGN_INCOMPLETE'));

  const pdf = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.buffer.length > 10000);
  const streamText = [];
  const rawPdf = pdf.buffer.toString('latin1');
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRe.exec(rawPdf))) {
    try {
      streamText.push(zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1'));
    } catch {
      // stream tidak terkompresi / bukan teks; abaikan
    }
  }
  const pdfText = streamText.join('\n');
  assert.ok(pdfText.includes('JADWAL ELEMEN STRUKTUR'));
  assert.ok(pdfText.includes('DETAIL PEMBESIAN DARI DESAIN'));
  assert.ok(pdfText.includes('BERBASIS DESAIN'));

  // Ubah geometri denah -> record lama stale dan tidak diterapkan ke gambar.
  const floor = originalFloors[0];
  const room = floor.rooms[0];
  const changed = await request(`/api/projects/${project.id}/floors/${floor.floor_index}`, {
    method: 'PUT',
    body: {
      width_m: floor.width_m,
      depth_m: floor.depth_m,
      ceiling_height_m: floor.ceiling_height_m,
      rooms: floor.rooms.map((item) => ({
        key: item.key,
        label: item.label,
        category: item.category,
        area: item.area,
        area_source: item.area_source,
        x: item.x,
        y: item.y,
        width: item.key === room.key ? Math.max(1, Number(item.width) - 0.5) : item.width,
        depth: item.depth,
      })),
    },
  });
  assert.equal(changed.status, 200);

  const staleRecord = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(staleRecord.body.data.stale, true);
  const staleDrawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(staleDrawings.body.data.engineering_record.stale, true);
  assert.equal(staleDrawings.body.data.engineering_record.applied, false);
  assert.equal(staleDrawings.body.data.drawing_basis.type, 'schematic');
  assert.equal(staleDrawings.body.data.drawing_basis.stale, true);
  assert.equal(staleDrawings.body.data.validation.document_status, 'PERLU PERBAIKAN — BUKAN DED');
  assert.equal(staleDrawings.body.data.meta.architecture.engineering, null);
  assert.ok(staleDrawings.body.data.validation.issues.some((issue) => issue.code === 'ENGINEERING_RECORD_STALE'));

  // Jalankan ulang pipeline -> revisi baru untuk geometri terbaru, bukan overwrite.
  const rerun = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: pipelineBody(),
  });
  assert.equal(rerun.status, 200);
  assert.equal(rerun.body.data.engineering_record.revision, 2);
  const latest = await request(`/api/engineering/projects/${project.id}/engineering-record`);
  assert.equal(latest.body.data.revision, 2);
  assert.equal(latest.body.data.stale, false);
  assert.equal(latest.body.data.history.length, 2);
  const rev1 = await request(`/api/engineering/projects/${project.id}/engineering-record/1`);
  assert.equal(rev1.status, 200);
  assert.equal(rev1.body.data.revision, 1);
  const freshDrawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(freshDrawings.body.data.drawing_basis.type, 'engineering_record');
  assert.equal(freshDrawings.body.data.drawing_basis.revision, 2);

  // PUT manual menambah revision; DELETE membersihkan record.
  const manual = await request(`/api/engineering/projects/${project.id}/engineering-record`, {
    method: 'PUT',
    body: {
      design: { members: [] },
      status: 'requires_data',
    },
  });
  assert.equal(manual.status, 200);
  assert.equal(manual.body.data.revision, 3);
  const removed = await request(`/api/engineering/projects/${project.id}/engineering-record`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal(removed.body.data.deleted, 3);
  const afterDelete = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(afterDelete.body.data.drawing_basis.type, 'schematic');
  assert.equal(afterDelete.body.data.meta.engineering_record, null);
});

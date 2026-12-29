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
  assert.ok(drawingData.sheets.some((sheet) => sheet.id === 'rencana-pondasi'));
  assert.ok(drawingData.sheets.some((sheet) => sheet.id === 'rencana-sloof'));
  assert.ok(drawingData.validation || drawingData.meta);
  assert.ok(drawingData.sheets.some((sheet) => sheet.id === 'detail-pembesian'));
  assert.equal(drawingData.validation.document_status, 'BERBASIS DESAIN — PERLU TINJAUAN ENGINEER');
  assert.ok(drawingData.validation.issues.some((issue) => issue.code === 'DESIGN_INCOMPLETE'));
  assert.ok(!drawingData.validation.issues.some((issue) => issue.code === 'STRUCTURE_NOT_CALCULATED'), 'record calculated tidak boleh dianggap struktur belum dihitung');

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
  assert.ok(pdfText.includes('DETAIL PEMBESIAN'));
  assert.ok(pdfText.includes('DETAIL PEMBESIAN'));
  // Detailing deterministik dari desain (ld/lewatan/kait/panjang potong) tampil di lembar pembesian.
  assert.ok(pdfText.includes('PENYALURAN/KAIT:'));
  assert.ok(pdfText.includes('ld='));
  assert.ok(pdfText.includes('KAIT:'));
  assert.ok(pdfText.includes('POTONG:'));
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

function extractPdfText(buffer) {
  const rawPdf = buffer.toString('latin1');
  const streamText = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRe.exec(rawPdf))) {
    try {
      streamText.push(zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1'));
    } catch {
      // stream tidak terkompresi / bukan teks; abaikan
    }
  }
  return streamText.join('\n');
}

async function makeProject(label) {
  const created = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `Proyek Profesional ${label} ${Date.now()} ${Math.random().toString(36).slice(2, 6)}`,
      location: 'Bandar Lampung',
      land_info: { length: 15, width: 12, area: 180 },
      building_requirements: { floors: 2, bedrooms: 2, bathrooms: 1, rooms: [] },
    },
  });
  assert.equal(created.status, 201);
  return created.body.data;
}

function fullPipelineBody() {
  const body = pipelineBody();
  body.engineering.design_parameters.foundations = {
    ...body.engineering.design_parameters.foundations,
    type: 'spread_footing',
    B_m: 1.8,
    L_m: 1.8,
    thickness_m: 0.4,
  };
  body.design_elements = [{
    kind: 'rc_sloof',
    element_id: 'SL-1',
    inputs: {
      b_m: 0.2,
      h_m: 0.3,
      fc_kPa: 25000,
      fy_kPa: 420000,
      cover_m: 0.04,
      bar_diameter_mm: 12,
      stirrup_diameter_mm: 8,
      Mu_kN_m: 25,
      Vu_kN: 20,
      span_m: 4,
    },
  }];
  return body;
}

test('gambar berbasis desain: denah, detail, jadwal, dan pembesian konsisten dengan record lengkap termasuk sloof', async () => {
  const project = await makeProject('Lengkap');
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: fullPipelineBody(),
  });
  assert.equal(pipeline.status, 200);
  const record = (await request(`/api/engineering/projects/${project.id}/engineering-record`)).body.data.record;
  const bridge = record.bridge;
  assert.equal(bridge.counts.calculated, bridge.counts.total);
  assert.equal(bridge.elements.foundations.length, 20);
  assert.ok(bridge.elements.foundations.every((item) => item.calculated));

  // Sloof eksplisit rc_sloof masuk bridge dan jadwal.
  assert.equal(bridge.elements.sloof.length, 1);
  const sloof = bridge.elements.sloof[0];
  assert.equal(sloof.element_id, 'SL-1');
  assert.equal(sloof.calculated, true);
  assert.deepEqual(sloof.section_m, { b_m: 0.2, h_m: 0.3, length_m: 4 });
  assert.equal(sloof.reinforcement.flexure.bars_count, 3);
  assert.equal(sloof.reinforcement.flexure.bar_diameter_mm, 12);
  assert.equal(sloof.reinforcement.stirrup.diameter_mm, 8);
  assert.equal(sloof.reinforcement.stirrup.spacing_mm, 100);
  assert.equal(bridge.schedules.sloof.length, 1);
  assert.equal(bridge.schedules.sloof[0].count, 1);
  assert.deepEqual(bridge.schedules.sloof[0].tags, ['SL-1']);

  // Jumlah elemen per jenis = total count jadwal, panjang tag = count.
  for (const kind of ['columns', 'beams', 'slabs', 'foundations', 'sloof']) {
    const calculated = bridge.elements[kind].filter((item) => item.calculated);
    const groups = bridge.schedules[kind];
    assert.ok(calculated.length > 0, `calculated ${kind}`);
    assert.equal(groups.reduce((sum, group) => sum + group.count, 0), calculated.length, `jadwal ${kind}`);
    groups.forEach((group) => assert.equal(group.tags.length, group.count));
  }

  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  const meta = drawings.body.data;
  assert.equal(meta.drawing_basis.type, 'engineering_record');
  assert.equal(meta.drawing_basis.revision, 1);
  assert.equal(meta.drawing_basis.applied, true);
  assert.equal(meta.validation.document_status, 'BERBASIS DESAIN — PERLU TINJAUAN ENGINEER');
  const sheetIds = meta.sheets.map((sheet) => sheet.id);
  for (const id of [
    'rencana-pondasi', 'rencana-sloof', 'rencana-kolom-lantai-1', 'rencana-balok-lantai-1',
    'rencana-pelat-lantai-2', 'rencana-rangka-atap', 'detail-konstruksi', 'detail-pembesian',
  ]) assert.ok(sheetIds.includes(id), `sheet ${id}`);
  assert.ok(!sheetIds.includes('cover'));
  assert.ok(!sheetIds.includes('validasi'));
  assert.ok(!sheetIds.includes('catatan'));
  assert.ok(meta.schedules);

  const pdf = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(pdf.status, 200);
  const text = extractPdfText(pdf.buffer);
  for (const phrase of [
    'RENCANA PONDASI',
    'RENCANA SLOOF',
    'RENCANA KOLOM LANTAI',
    'RENCANA BALOK LANTAI',
    'RENCANA PELAT LANTAI',
    'RENCANA RANGKA ATAP',
    'DETAIL KONSTRUKSI',
    'DETAIL PEMBESIAN',
    'K-01',
    'B-01',
    'S-01',
    'F-01',
    'SL-01',
  ]) assert.ok(text.includes(phrase), `PDF memuat ${phrase}`);
});


test('gambar data parsial: bagian belum dihitung ditandai BELUM ADA NILAI dan tidak mengarang sloof/pondasi', async () => {
  const project = await makeProject('Parsial');
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: pipelineBody(),
  });
  assert.equal(pipeline.status, 200);
  const record = (await request(`/api/engineering/projects/${project.id}/engineering-record`)).body.data.record;
  const bridge = record.bridge;
  assert.ok(bridge.counts.calculated > 0);
  assert.ok(bridge.counts.calculated < bridge.counts.total);
  assert.ok(bridge.elements.foundations.length > 0);
  assert.ok(bridge.elements.foundations.every((item) => !item.calculated));
  assert.equal(bridge.elements.sloof.length, 0);
  assert.equal(bridge.schedules.sloof.length, 0);

  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  assert.equal(drawings.body.data.drawing_basis.type, 'engineering_record');
  assert.equal(drawings.body.data.drawing_basis.applied, true);
  assert.ok(drawings.body.data.sheets.some((sheet) => sheet.id === 'rencana-pondasi'));
  const pdf = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(pdf.status, 200);
  const text = extractPdfText(pdf.buffer);
  assert.ok(text.includes('BELUM ADA NILAI') || text.includes('DATA BELUM TERSEDIA'));
});

test('gambar record stale: tidak menggambar dimensi/tulangan lama dan menandai konsistensi gagal', async () => {
  const project = await makeProject('Stale');
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, {
    method: 'POST',
    body: fullPipelineBody(),
  });
  assert.equal(pipeline.status, 200);
  const floors = (await request(`/api/projects/${project.id}/floors`)).body.data.floors;
  const floor = floors[0];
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
        width: item.key === room.key ? Math.max(1, Number(item.width) - 0.4) : item.width,
        depth: item.depth,
      })),
    },
  });
  assert.equal(changed.status, 200);

  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  assert.equal(drawings.body.data.drawing_basis.type, 'schematic');
  assert.equal(drawings.body.data.drawing_basis.stale, true);
  assert.equal(drawings.body.data.drawing_basis.applied, false);
  assert.equal(drawings.body.data.validation.document_status, 'PERLU PERBAIKAN — BUKAN DED');
  assert.ok(drawings.body.data.sheets.some((sheet) => sheet.id === 'rencana-pondasi'));
  const pdf = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(pdf.status, 200);
  const text = extractPdfText(pdf.buffer);
  assert.ok(text.includes('RECORD STALE'));
  assert.equal(text.includes('1800'), false);
  assert.equal(text.includes('F-01'), false);
  assert.equal(text.includes('1800'), false);
});

test('detail tangga: desain rc_stair eksplisit diteruskan bridge ke jadwal dan lembar detail tangga', async () => {
  const project = await makeProject('Tangga');
  const body = fullPipelineBody();
  body.design_elements = [
    {
      element_id: 'ST-1',
      kind: 'rc_stair',
      inputs: {
        floor_height_m: 3, riser_m: 0.15, tread_m: 0.28, waist_thickness_m: 0.25,
        landing_length_m: 1.2, width_m: 1.2, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.02,
        bar_diameter_mm: 12, live_load_kN_m2: 3, finish_load_kN_m2: 1, concrete_density_kN_m3: 24,
      },
    },
  ];
  const pipeline = await request(`/api/engineering/projects/${project.id}/pipeline`, { method: 'POST', body });
  assert.equal(pipeline.status, 200);
  const record = (await request(`/api/engineering/projects/${project.id}/engineering-record`)).body.data.record;
  const stair = record.bridge.elements.stairs.find((item) => item.element_id === 'ST-1');
  assert.ok(stair);
  assert.equal(stair.calculated, true);
  assert.equal(stair.design_kind, 'rc_stair');
  assert.ok(stair.detailing.flight.development_length_tension_mm > 0);
  assert.ok(stair.detailing.landing.development_length_tension_mm > 0);
  // Tanpa support_width_m, panjang potong landing tidak dikarang.
  assert.equal(stair.detailing.landing.cut_length.main_bar_m, null);
  assert.ok(stair.detailing.required_data.includes('landing.support_width_m'));
  assert.equal(record.bridge.schedules.stairs.length, 1);
  assert.equal(record.bridge.schedules.stairs[0].count, 1);

  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  assert.equal(drawings.body.data.drawing_basis.type, 'engineering_record');
  assert.ok(drawings.body.data.sheets.some((sheet) => sheet.id === 'detail-tangga'));
  const pdf = await request(`/api/projects/${project.id}/drawings/export`);
  const text = extractPdfText(pdf.buffer);
  assert.ok(text.includes('DETAIL TANGGA'));
  assert.ok(text.includes('BELUM ADA NILAI') || text.includes('DATA BELUM TERSEDIA') || text.includes('POTONG'));
  assert.ok(text.includes('ST-01'));
  assert.ok(text.includes('DETAIL FLIGHT'));
  assert.ok(text.includes('ld='));
  assert.ok(text.includes('BELUM ADA NILAI') || text.includes('DATA BELUM TERSEDIA') || text.includes('POTONG'));
});

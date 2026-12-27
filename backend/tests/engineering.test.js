import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

const solverStub = http.createServer((req, res) => {
  const respond = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  if (req.method === 'GET' && req.url === '/health') {
    return respond(200, {
      success: true,
      status: 'ok',
      solver: { name: 'openseespy', version: 'stub-test' },
      queue: { workers: 1, running: 0, waiting: 0, max_pending: 4 },
    });
  }
  if (req.method === 'POST' && req.url === '/analyze') {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const payload = JSON.parse(raw);
      const reactions = payload.nodes.map((node, index) => ({
        node_id: node.id,
        Fx_kN: index === 0 ? -20 : 0,
        Fy_kN: index === 0 ? 10 : 0,
        Mz_kN_m: 0,
      }));
      const displacements = payload.nodes.map((node, index) => ({
        node_id: node.id,
        ux_m: index === payload.nodes.length - 1 ? 0.002 : 0,
        uy_m: 0,
        rz_rad: 0,
      }));
      const elementForces = payload.elements.map((element) => ({
        element_id: element.id,
        node_i: element.node_i,
        node_j: element.node_j,
        local_end_forces: [
          { node_id: element.node_i, N_kN: 0, V_kN: 5, M_kN_m: 10 },
          { node_id: element.node_j, N_kN: 0, V_kN: -5, M_kN_m: -10 },
        ],
      }));
      return respond(200, {
        success: true,
        status: 'completed',
        solver: { name: 'openseespy', version: 'stub-test', analysis_type: 'linear_static', model_type: 'planar_frame_2d' },
        input_summary: { nodes: payload.nodes.length, elements: payload.elements.length },
        results: {
          reactions,
          displacements,
          element_forces: elementForces,
          equilibrium: {
            applied_Fx_kN: 20,
            applied_Fy_kN: -10,
            reaction_Fx_kN: -20,
            reaction_Fy_kN: 10,
            residual_Fx_kN: 0,
            residual_Fy_kN: 0,
          },
        },
        warnings: [],
        limitations: ['stub solver untuk test'],
        design_status: 'not_performed',
        safety_verified: false,
        standard_compliance: 'not_evaluated',
      });
    });
    return undefined;
  }
  return respond(404, { success: false, error: { code: 'NOT_FOUND', message: 'not found' } });
});

await new Promise((resolve) => solverStub.listen(0, '127.0.0.1', resolve));
process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.ENGINEERING_SOLVER_URL = `http://127.0.0.1:${solverStub.address().port}`;

const eng = await import('../src/engineering/index.js');
const { createApp } = await import('../src/server.js');
const { buildFloorPlans } = await import('../src/construction/floors.js');
const { buildBuildingModel } = await import('../src/construction/building-model.js');
const { closeDb } = await import('../src/db.js');

let server;
let base;

async function request(pathName, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + pathName, {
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

const exampleFrame = JSON.parse(fs.readFileSync(path.join(repoRoot, 'engineering', 'examples', 'simple_frame.json'), 'utf8'));

function projectFixture() {
  return {
    id: 1,
    name: 'Proyek Model Engineering Uji',
    land_info: { length: 12, width: 10, area: 120, kdb: 0.6 },
    building_requirements: {
      floors: 2,
      building_type: 'Rumah Tinggal',
      rooms: [
        { key: 'tamu', label: 'Ruang Tamu', count: 1, area: 20, floor: 1 },
        { key: 'dapur', label: 'Dapur', count: 1, area: 9, floor: 1 },
        { key: 'kamar_tidur', label: 'Kamar Tidur', count: 2, area: 12, floor: 2 },
        { key: 'kamar_mandi', label: 'Kamar Mandi', count: 1, floor: 2 },
      ],
    },
  };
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
  await new Promise((resolve) => solverStub.close(resolve));
  closeDb();
});

test('Building Model eksplisit: satuan eksplisit, elemen dari grid/level, nilai hilang ditandai required_data', () => {
  const model = eng.buildExplicitEngineeringModel(exampleFrame);
  assert.equal(model.schema, 'gasin-dah.engineering-building-model/1');
  assert.equal(model.units.length, 'm');
  assert.equal(model.units.force, 'kN');
  assert.equal(model.units.stress, 'kPa');
  assert.deepEqual(model.levels.map((level) => level.id), ['L1', 'L2', 'L3']);
  assert.equal(model.elements.columns.length, 2 * 2 * 1, '2 segmen kolom x 2 grid x 1 grid y');
  assert.equal(model.elements.beams.length, 2 * 1 + 0, '2 level balok x 1 bentang searah X');
  assert.equal(model.materials[0].E_kPa, 25000000);
  const section = model.sections.find((item) => item.id === 'K30');
  assert.ok(Math.abs(section.A_m2 - 0.09) < 1e-9);
  assert.ok(Math.abs(section.I_m4 - 0.000675) < 1e-9);
  assert.ok(section.derived.includes('A_m2'));

  // Tanpa input engineering: tidak ada material/penampang/tumpuan/beban yang dikarang.
  const bare = eng.buildExplicitEngineeringModel({
    levels: [{ id: 'L1', elevation_m: 0 }, { id: 'L2', elevation_m: 3 }],
    grid: { x: [{ id: 'A', coordinate_m: 0 }, { id: 'B', coordinate_m: 4 }], y: [{ id: '1', coordinate_m: 0 }] },
  });
  assert.equal(bare.materials.length, 0);
  assert.equal(bare.sections.length, 0);
  assert.equal(bare.elements.columns[0].section_id, null);
  assert.equal(bare.elements.columns[0].status, 'requires_section');
  assert.ok(bare.required_data.some((item) => /materials/.test(item)));
  assert.ok(bare.required_data.some((item) => /sections/.test(item)));
  assert.ok(bare.required_data.some((item) => /supports/.test(item)));
  assert.ok(bare.required_data.some((item) => /loads/.test(item)));
  assert.equal(bare.validation.engineering_validated, false);
});

test('Building Model proyek memakai geometri arsitektur yang sama (level, grid, ruang)', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const architectural = buildBuildingModel({ project, floors });
  const model = eng.buildProjectEngineeringModel({ project, floors });

  assert.equal(model.source.type, 'project_floors');
  assert.deepEqual(model.levels.map((level) => level.id), ['L1', 'L2', 'LR']);
  assert.equal(model.levels[0].elevation_m, 0);
  assert.equal(model.levels[2].is_roof, true);
  assert.equal(model.grid.x.length, architectural.architecture.grid.x.length);
  assert.equal(model.grid.y.length, architectural.architecture.grid.y.length);
  assert.equal(model.rooms.length, floors.reduce((sum, floor) => sum + floor.rooms.length, 0));
  const firstRoom = model.rooms[0];
  assert.equal(firstRoom.x_m, architectural.floors[0].rooms[0].x);
  assert.equal(firstRoom.width_m, architectural.floors[0].rooms[0].width);
  assert.equal(model.elements.columns.length, (model.levels.length - 1) * model.grid.x.length * model.grid.y.length);
  assert.ok(model.required_data.some((item) => /materials/.test(item)));
});

test('pemilihan rangka: butuh tumpuan & data lengkap, tidak mengarang penampang/material', () => {
  const model = eng.buildExplicitEngineeringModel(exampleFrame);
  const selected = eng.selectFrame(model, { frame: exampleFrame.frame });
  assert.equal(selected.frame.axis, 'x');
  assert.equal(selected.frame.level_ids.length, 3);
  assert.equal(selected.nodes.length, 6);
  assert.equal(selected.elements.filter((item) => item.type === 'column').length, 4);
  assert.equal(selected.elements.filter((item) => item.type === 'beam').length, 2);
  assert.equal(selected.supports.length, 2);
  assert.equal(selected.loads.nodes.length, 2);

  const noSupport = eng.buildExplicitEngineeringModel({ ...exampleFrame, supports: [] });
  assert.throws(
    () => eng.selectFrame(noSupport, { frame: exampleFrame.frame }),
    (error) => error.code === 'MISSING_SUPPORTS' && error.status === 422,
  );

  const noSection = eng.buildExplicitEngineeringModel({ ...exampleFrame, assignments: { columns: 'K30' } });
  assert.throws(
    () => eng.selectFrame(noSection, { frame: exampleFrame.frame }),
    (error) => error.code === 'INCOMPLETE_FRAME_DATA'
      && error.details.required_data.some((item) => item.includes('section assignment')),
  );
});

test('analisis rangka memisahkan solver dan desain serta menyertakan input yang dipakai', async () => {
  const model = eng.buildExplicitEngineeringModel(exampleFrame);
  let capturedPayload = null;
  const result = await eng.runFrameAnalysis(model, { frame: exampleFrame.frame }, {
    analyzeFrameWithSolver: async (payload) => {
      capturedPayload = payload;
      return {
        success: true,
        status: 'completed',
        solver: { name: 'openseespy', version: 'stub', analysis_type: 'linear_static', model_type: 'planar_frame_2d' },
        results: {
          reactions: payload.nodes.map((node, index) => ({
            node_id: node.id,
            Fx_kN: index === 0 ? -20 : 0,
            Fy_kN: index === 0 ? 10 : 0,
            Mz_kN_m: 0,
          })),
          displacements: payload.nodes.map((node) => ({ node_id: node.id, ux_m: 0, uy_m: 0, rz_rad: 0 })),
          element_forces: payload.elements.map((element) => ({
            element_id: element.id,
            node_i: element.node_i,
            node_j: element.node_j,
            local_end_forces: [
              { node_id: element.node_i, N_kN: 0, V_kN: 5, M_kN_m: 10 },
              { node_id: element.node_j, N_kN: 0, V_kN: -5, M_kN_m: -10 },
            ],
          })),
          equilibrium: {
            applied_Fx_kN: 20,
            applied_Fy_kN: -10,
            reaction_Fx_kN: -20,
            reaction_Fy_kN: 10,
            residual_Fx_kN: 0,
            residual_Fy_kN: 0,
          },
        },
        warnings: [],
        limitations: ['stub'],
      };
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(capturedPayload.model_type, 'planar_frame_2d');
  assert.equal(capturedPayload.nodes.length, 6);
  assert.equal(capturedPayload.elements.length, 6);
  assert.equal(result.analysis_input.nodes.length, 6);
  assert.equal(result.analysis_input.frame.line, '1');
  assert.equal(result.validation.status, 'passed_with_limitations');
  assert.equal(result.validation.safety_verified, false);
  assert.equal(result.design.status, 'not_performed');
  assert.equal(result.design.separate_from_analysis, true);
  assert.equal(result.safety_verified, false);
  assert.equal(result.standard_compliance, 'not_evaluated');
  assert.ok(result.design_separation_note.includes('SNI'));

  // Solver gagal: status failed dieksekusi tanpa klaim aman.
  const failed = await eng.runFrameAnalysis(model, { frame: exampleFrame.frame }, {
    analyzeFrameWithSolver: async () => ({
      success: false,
      status: 'failed',
      error: { code: 'SOLVER_ERROR', message: 'uji gagal' },
      solver: { name: 'openseespy', version: 'stub' },
      warnings: [],
      limitations: [],
    }),
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.results, null);
  assert.equal(failed.validation.status, 'failed_checks');
  assert.equal(failed.safety_verified, false);
});

test('Design Engine terpisah dari analisis, memakai SNI deterministik, dan menolak mengarang data', () => {
  const caps = eng.getDesignCapabilities();
  assert.equal(caps.separation_of_analysis_and_design, true);
  assert.deepEqual(caps.implemented, [
    'rc_beam', 'rc_column', 'rc_slab', 'rc_stair', 'rc_foundation',
    'steel_beam', 'steel_column', 'steel_tension_member', 'steel_compression_member',
    'steel_connection', 'roof_purlin', 'roof_truss',
  ]);
  assert.ok(caps.modules.some((item) => item.domain === 'beton_bertulang'));
  assert.ok(caps.modules.some((item) => item.domain === 'baja'));
  assert.ok(caps.modules.some((item) => item.domain === 'fondasi'));
  assert.ok(caps.modules.every((item) => item.status === 'implemented'));
  assert.ok(caps.standards.concrete.includes('SNI 2847'));
  assert.ok(caps.standards.steel.includes('SNI 1729'));

  const missing = eng.requestDesign('rc.beam.flexure', {});
  assert.equal(missing.status, 'requires_data');
  assert.ok(missing.required_data.includes('input.b_m'));
  assert.equal(missing.safety_verified, false);
  assert.equal(missing.standard_compliance, 'not_evaluated');

  const valid = eng.requestDesign('rc.beam.flexure', {
    b_m: 0.3, h_m: 0.5, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
    bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 120, Vu_kN: 80,
    span_m: 6, service_load_kN_m: 20,
  });
  assert.equal(valid.status, 'calculated');
  assert.equal(valid.design_kind, 'rc_beam');
  assert.ok(valid.outputs.flexure.phiMn_kN_m > 120);
  assert.equal(valid.safety_verified, false);
  assert.equal(valid.standard_compliance, 'not_certified');

  assert.throws(
    () => eng.requestDesign('tidak_ada'),
    (error) => error.code === 'UNKNOWN_DESIGN_MODULE' && error.status === 404,
  );
  const validationCaps = eng.validationCapabilities();
  assert.equal(validationCaps.safety_claim, false);
});

test('API Engineering Engine: status, model proyek, analisis rangka eksplisit lewat solver terisolasi', async () => {
  const capabilities = await request('/api/engineering/capabilities');
  assert.equal(capabilities.status, 200);
  assert.equal(capabilities.body.data.units.stress, 'kPa');
  assert.equal(capabilities.body.data.design.implemented.length, 12);

  const status = await request('/api/engineering/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.data.solver.available, true);
  assert.equal(status.body.data.modules.structural_engine, 'available_via_openseespy');

  const token = await loginDemo();
  const project = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: 'Proyek Engineering API',
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 1, bedrooms: 2, bathrooms: 1 },
    },
  });
  assert.equal(project.status, 201);
  const projectId = project.body.data.id;

  const modelResponse = await request(`/api/engineering/projects/${projectId}/model`, { token });
  assert.equal(modelResponse.status, 200);
  assert.equal(modelResponse.body.data.source.type, 'project_floors');
  assert.ok(modelResponse.body.data.elements.columns.length > 0);
  assert.ok(modelResponse.body.data.required_data.length > 0);

  const analyze = await request('/api/engineering/frame/analyze', {
    method: 'POST',
    token,
    body: exampleFrame,
  });
  assert.equal(analyze.status, 200);
  assert.equal(analyze.body.data.status, 'completed');
  assert.equal(analyze.body.data.solver.version, 'stub-test');
  assert.equal(analyze.body.data.results.reactions.length, 6);
  assert.equal(analyze.body.data.design.status, 'not_performed');

  const invalid = await request('/api/engineering/frame/analyze', {
    method: 'POST',
    token,
    body: { ...exampleFrame, supports: [] },
  });
  assert.equal(invalid.status, 422);
  assert.equal(invalid.body.error.code, 'MISSING_SUPPORTS');

  const unauth = await request('/api/engineering/frame/analyze', { method: 'POST', body: exampleFrame });
  assert.equal(unauth.status, 401);
});


test('API desain elemen, batch, koordinasi, dan pipeline proyek memakai hasil deterministik', async () => {
  const token = await loginDemo();

  const beam = await request('/api/engineering/design', {
    method: 'POST',
    token,
    body: {
      kind: 'rc_beam',
      input: {
        b_m: 0.3, h_m: 0.5, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
        bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 120, Vu_kN: 80,
      },
    },
  });
  assert.equal(beam.status, 200);
  assert.equal(beam.body.data.status, 'calculated');
  assert.equal(beam.body.data.safety_verified, false);

  const missing = await request('/api/engineering/design', {
    method: 'POST',
    token,
    body: { kind: 'steel_beam', input: {} },
  });
  assert.equal(missing.status, 200);
  assert.equal(missing.body.data.status, 'requires_data');
  assert.ok(missing.body.data.required_data.includes('input.E_kPa'));

  const unknown = await request('/api/engineering/design', {
    method: 'POST',
    token,
    body: { kind: 'unknown_kind', input: {} },
  });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'UNKNOWN_DESIGN_MODULE');

  const batch = await request('/api/engineering/design/batch', {
    method: 'POST',
    token,
    body: {
      elements: [
        { kind: 'rc_slab', inputs: { span_m: 3, thickness_m: 0.12, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.02, bar_diameter_mm: 10, dead_load_kN_m2: 2.5, live_load_kN_m2: 2, support_condition: 'simply_supported' } },
        { element_id: 'B1', kind: 'steel_tension_member', inputs: { E_kPa: 200000000, Fy_kPa: 240000, Fu_kPa: 370000, A_m2: 0.001, Ae_m2: 0.0008, Pu_kN: 100 } },
      ],
    },
  });
  assert.equal(batch.status, 200);
  assert.equal(batch.body.data.count, 2);
  assert.equal(batch.body.data.members.length, 2);
  assert.equal(batch.body.data.members[0].status, 'calculated');
  assert.equal(batch.body.data.members[1].source_element_id, 'B1');

  const project = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: 'Proyek Pipeline Engineering',
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 1, bedrooms: 2, bathrooms: 1 },
    },
  });
  assert.equal(project.status, 201);
  const projectId = project.body.data.id;

  const coord = await request(`/api/engineering/projects/${projectId}/coordination`, {
    method: 'POST',
    token,
    body: {
      mep: {
        electrical_points: [],
        plumbing_fixtures: [],
        shafts: [],
        electrical_load: { connected_load_kVA: 10, supply_capacity_kVA: 20 },
      },
      specifications: [{ category: 'material', item: 'Beton K-250', value: 'fc 25 MPa', source: 'explicit_input' }],
    },
  });
  assert.equal(coord.status, 200);
  assert.equal(coord.body.data.engine, 'coordination-engine');
  assert.equal(coord.body.data.safety_verified, false);
  assert.equal(coord.body.data.mep.summary.electrical_points, 0);
  assert.equal(coord.body.data.specifications.length, 1);

  const pipeline = await request(`/api/engineering/projects/${projectId}/pipeline`, {
    method: 'POST',
    token,
    body: {
      engineering: {
        materials: [{ id: 'C30', type: 'concrete', E_kPa: 25000000 }],
        sections: [{ id: 'B300', type: 'rectangular', material_id: 'C30', width_m: 0.3, depth_m: 0.3 }],
        assignments: { columns: 'B300', beams: 'B300' },
        supports: [{ level_id: 'L1', grid_x: 'A', ux: true, uy: true, rz: true }],
        loads: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -10 }] },
      },
      frame: { axis: 'x', line: '1' },
      design_elements: [{
        kind: 'rc_beam',
        inputs: {
          b_m: 0.25, h_m: 0.4, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
          bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 40, Vu_kN: 30,
        },
      }],
      include_drawings: true,
      narrate: false,
    },
  });
  assert.equal(pipeline.status, 200);
  assert.equal(pipeline.body.data.engine, 'engineering-pipeline');
  assert.equal(pipeline.body.data.safety_verified, false);
  assert.equal(pipeline.body.data.stage_status.design, 'calculated');
  assert.equal(pipeline.body.data.stage_status.drawings, 'synchronized');
  assert.equal(pipeline.body.data.stage_status.analysis, 'completed');
  assert.ok(pipeline.body.data.drawings.sheet_count > 0);
  assert.equal(pipeline.body.data.narration.status, 'not_requested');

  const designOnly = await request(`/api/engineering/projects/${projectId}/design`, {
    method: 'POST',
    token,
    body: {
      engineering: {
        materials: [{ id: 'C30', type: 'concrete', E_kPa: 25000000 }],
        sections: [{ id: 'B300', type: 'rectangular', material_id: 'C30', width_m: 0.3, depth_m: 0.3 }],
        assignments: { columns: 'B300', beams: 'B300' },
        supports: [{ level_id: 'L1', grid_x: 'A', ux: true, uy: true, rz: true }],
        loads: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -10 }] },
      },
      design_elements: [{
        kind: 'steel_beam',
        inputs: {},
      }],
    },
  });
  assert.equal(designOnly.status, 200);
  assert.equal(designOnly.body.data.stage_status.drawings, 'not_run');
  assert.equal(designOnly.body.data.design.members[0].status, 'requires_data');
});

test('API analisis dengan load case eksplisit: kombinasi SNI dan desain anggota dari gaya hasil', async () => {
  const token = await loginDemo();
  const project = await request('/api/projects', {
    method: 'POST',
    token,
    body: {
      name: 'Proyek Kombinasi Beban',
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 2, bedrooms: 2, bathrooms: 1 },
    },
  });
  assert.equal(project.status, 201);
  const projectId = project.body.data.id;
  const model = await request(`/api/engineering/projects/${projectId}/model`, { token });
  const columnId = model.body.data.elements.columns[0].id;

  const analyze = await request(`/api/engineering/projects/${projectId}/analyze`, {
    method: 'POST',
    token,
    body: {
      frame: { axis: 'x', line: '1' },
      materials: [{ id: 'C30', type: 'concrete', E_kPa: 25000000 }],
      sections: [{ id: 'B300', type: 'rectangular', material_id: 'C30', width_m: 0.3, depth_m: 0.3 }],
      assignments: { columns: 'B300', beams: 'B300' },
      supports: [{ level_id: 'L1', grid_x: 'A', ux: true, uy: true, rz: true }],
      load_cases: {
        D: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -10 }] },
        L: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -5 }] },
      },
      members: [{
        element_id: columnId,
        kind: 'rc_column',
        inputs: {
          b_m: 0.35, h_m: 0.35, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
          bar_diameter_mm: 19, tie_diameter_mm: 10, Lu_m: 3.5,
        },
      }],
    },
  });
  assert.equal(analyze.status, 200);
  const data = analyze.body.data;
  assert.equal(data.status, 'completed');
  assert.equal(data.analysis_input.combination_plan.envelope_basis, 'combination_envelope');
  assert.ok(data.analysis_input.combination_plan.load_cases.includes('D'));
  assert.ok(data.analysis_input.combination_plan.load_cases.includes('L'));
  assert.ok(data.analysis_input.combination_plan.combinations_used.includes('1.4D'));
  assert.ok(data.analysis_input.combination_plan.combinations_used.includes('1.2D+1.6L'));
  assert.ok(data.results.combinations['1.4D']);
  assert.ok(data.results.combinations['1.2D+1.6L']);
  assert.equal(data.design.separate_from_analysis, true);
  assert.equal(data.design.members[0].source_element_id, columnId);
  assert.equal(data.design.members[0].demand_source, 'analysis_result.element_forces');
  assert.equal(data.design.members[0].demand_used.Mu_kN_m, 28);
  assert.equal(data.design.members[0].demand_used.Vu_kN, 14);
  assert.equal(data.safety_verified, false);
});

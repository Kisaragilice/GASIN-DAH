import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { buildFloorPlans, generateFloorPlan } from '../src/construction/floors.js';
import {
  buildBuildingModel, facadeOpenings, roofProfile, SEVERITY,
} from '../src/construction/building-model.js';
import { buildDrawingSheets, renderDrawingsPdf } from '../src/construction/drawings.js';

function projectFixture(extra = {}) {
  return {
    id: 1,
    name: 'Proyek Model Uji',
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
    ...extra,
  };
}

function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .map((match) => Buffer.from(match[1], 'latin1'))
    .filter((chunk) => chunk.length > 2);
  let content = '';
  for (const chunk of streams) {
    try { content += zlib.inflateSync(chunk).toString('latin1'); } catch { /* stream bukan zlib */ }
  }
  return content;
}

test('model bangunan: satu geometri untuk denah, tampak, potongan, atap, dan struktur', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const model = buildBuildingModel({ project, floors });

  assert.equal(model.floors.length, 2);
  assert.equal(model.validation.counts.error, 0, JSON.stringify(model.validation.issues));
  assert.equal(model.validation.status, 'schematic_unvalidated');
  assert.equal(model.validation.engineering_validated, false);
  assert.match(model.validation.document_status, /BUKAN DED/);
  assert.equal(model.meta.source, 'project_floors');
  assert.equal(model.meta.schematic, true);

  // Ruang tamu di sisi depan (berbatasan pintu masuk), dapur di belakang.
  const lantai1 = model.floors[0];
  const tamu = lantai1.rooms.find((room) => room.key === 'tamu');
  assert.ok(tamu);
  assert.equal(lantai1.entry_room, 'tamu');
  assert.ok(Math.abs(tamu.y + tamu.depth - lantai1.depth_m) < 0.05);
  assert.ok(lantai1.doors.some((door) => door.role === 'entry' && door.to === 'tamu'));

  // Semua ruang (termasuk koridor/tangga turunan) dapat dijangkau dari pintu
  // masuk di lantai 1 dan dari tangga di lantai atas.
  for (const floor of model.floors) {
    const reachable = new Set(floor.reachable_rooms);
    for (const room of floor.rooms) {
      assert.ok(reachable.has(room.key), `${room.key} lantai ${floor.floor_index} harus terjangkau`);
    }
    assert.ok(floor.doors.length >= floor.rooms.length - 1, 'setiap ruang terhubung lewat pintu');
    assert.ok(floor.windows.length > 0, 'fasad punya jendela');
  }

  // Tangga berada di posisi yang sama antar lantai.
  const stairs = model.floors.map((floor) => floor.rooms.find((room) => /tangga/i.test(room.label)));
  assert.ok(stairs.every(Boolean));
  assert.ok(Math.abs(stairs[0].x - stairs[1].x) < 0.05);
  assert.ok(Math.abs(stairs[0].y - stairs[1].y) < 0.05);

  // Bukaan tidak bertabrakan pada dinding yang sama.
  for (const floor of model.floors) {
    const byWall = new Map();
    for (const opening of [...floor.doors, ...floor.windows]) {
      const key = `${opening.orient}:${opening.coord}`;
      if (!byWall.has(key)) byWall.set(key, []);
      byWall.get(key).push(opening);
    }
    for (const openings of byWall.values()) {
      const sorted = [...openings].sort((a, b) => a.center - b.center);
      for (let i = 1; i < sorted.length; i += 1) {
        assert.ok(sorted[i].a >= sorted[i - 1].b - 0.02, 'bukaan tidak boleh bertabrakan');
      }
    }
  }
  assert.ok(!model.validation.issues.some((issue) => issue.code === 'OPENING_COLLISION'));

  // Elevasi lantai berurutan dari model yang sama.
  const levels = model.architecture.levels;
  assert.deepEqual(levels.map((level) => level.base), [0, 3]);
  assert.equal(model.architecture.total_height, 6);
  assert.equal(model.architecture.footprint.width, lantai1.width_m);
  assert.equal(model.architecture.footprint.depth, lantai1.depth_m);

  // Struktur: grid & elemen skematik, tanpa dimensi/tulangan yang dikarang.
  const structure = model.architecture.structure;
  assert.equal(structure.validated, false);
  assert.equal(structure.basis, 'grid_skematik');
  assert.ok(structure.grid.x.length >= 2 && structure.grid.y.length >= 2);
  assert.equal(structure.columns.length, structure.grid.x.length * structure.grid.y.length);
  assert.ok(structure.footings.every((item) => item.size_m === null && item.status === 'belum_dihitung'));
  assert.ok(structure.beams.every((item) => item.size_m == null));
  assert.ok(structure.sloof.every((item) => item.size_m === null));
  assert.ok(structure.slabs.every((item) => item.thickness_m === null));
  assert.equal(structure.roof.validated, false);
  assert.match(model.validation.issues.find((issue) => issue.code === 'STRUCTURE_NOT_CALCULATED').message, /belum dihitung/i);
});

test('model bangunan: bukaan fasad dan profil atap konsisten dengan geometri', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const model = buildBuildingModel({ project, floors });
  const floor = model.floors[0];
  const width = floor.width_m;
  const depth = floor.depth_m;
  const all = [...floor.doors, ...floor.windows];

  const countFor = (view) => all.filter((opening) => {
    if (view === 'front') return opening.orient === 'h' && Math.abs(opening.coord - depth) < 0.06;
    if (view === 'back') return opening.orient === 'h' && Math.abs(opening.coord) < 0.06;
    if (view === 'left') return opening.orient === 'v' && Math.abs(opening.coord) < 0.06;
    return opening.orient === 'v' && Math.abs(opening.coord - width) < 0.06;
  }).length;

  for (const view of ['front', 'back', 'left', 'right']) {
    const openings = facadeOpenings(floor, view);
    assert.equal(openings.length, countFor(view), `jumlah bukaan tampak ${view}`);
    const span = view === 'front' || view === 'back' ? width : depth;
    for (const opening of openings) {
      assert.ok(opening.pos >= 0 && opening.pos <= span, 'posisi bukaan di dalam fasad');
      assert.ok(opening.width >= 0.6, 'lebar bukaan wajar');
    }
  }
  // Tampak depan memuat pintu masuk.
  assert.ok(facadeOpenings(floor, 'front').some((opening) => opening.kind === 'door' && opening.exterior));

  const roof = model.architecture.roof;
  assert.equal(roof.type, 'gable');
  assert.equal(roof.showcase, 'house');
  assert.equal(roof.ridge.axis, 'x');
  const profileA = roofProfile(model, 'x');
  const profileB = roofProfile(model, 'y');
  assert.equal(profileA.kind, 'trapezoid');
  assert.equal(profileB.kind, 'triangle');
  assert.equal(profileA.height, roof.height_m);
  assert.equal(profileB.height, roof.height_m);
});

test('model bangunan: bentuk atap & gambar kerja mengikuti tipe bangunan (rumah/gedung/hall)', () => {
  const styles = [
    { type: 'Rumah Tinggal', showcase: 'house', roof: 'gable', label: /ATAP MIRING PELANA/i },
    { type: 'Gedung Sekolah', showcase: 'building', roof: 'flat', label: /ATAP COR DATAR/i },
    { type: 'Rumah Sakit Umum', showcase: 'building', roof: 'flat', label: /ATAP COR DATAR/i },
    { type: 'Masjid Agung', showcase: 'hall', roof: 'arch', label: /ATAP LENGKUNG/i },
  ];
  for (const item of styles) {
    const project = projectFixture();
    project.building_requirements = { ...project.building_requirements, building_type: item.type };
    const floors = buildFloorPlans(project, 2);
    const model = buildBuildingModel({ project, floors });
    assert.equal(model.architecture.roof.showcase, item.showcase, `${item.type} showcase`);
    assert.equal(model.architecture.roof.type, item.roof, `${item.type} atap`);
    assert.equal(model.meta.roof_type, item.roof);
    assert.ok(model.architecture.roof.height_m > 0);
    if (item.roof === 'flat') {
      assert.equal(roofProfile(model, 'x').kind, 'flat');
      assert.equal(roofProfile(model, 'y').kind, 'flat');
    } else if (item.roof === 'arch') {
      assert.equal(roofProfile(model, 'x').kind, 'arch-parallel');
      assert.equal(roofProfile(model, 'y').kind, 'arch');
    } else {
      assert.equal(roofProfile(model, 'x').kind, 'trapezoid');
      assert.equal(roofProfile(model, 'y').kind, 'triangle');
    }
    const pdf = renderDrawingsPdf({ project, floors });
    const content = pdfText(pdf);
    assert.match(content, item.label, `${item.type} label atap di PDF`);
    assert.match(content, /RENCANA ATAP/);
    assert.match(content, /RENCANA RANGKA ATAP/);
  }
  // Jenis kosong/tak dikenal → rumah (default 3D Pameran), "rumah sakit" bukan rumah.
  const empty = buildBuildingModel({ project: { building_requirements: { floors: 1 } }, floors: buildFloorPlans({ building_requirements: { floors: 1, rooms: [] } }, 1) });
  assert.equal(empty.architecture.roof.showcase, 'house');
});

test('model bangunan: dimensi & desain bukaan pintu/jendela deterministik per gaya (sumber sama 3D + gambar kerja)', () => {
  const styles = [
    { type: 'Rumah Tinggal', showcase: 'house', door: 'panel-slit', entryWidth: 1.0 },
    { type: 'Gedung Sekolah', showcase: 'building', door: 'glass-double', entryWidth: 1.8 },
    { type: 'Masjid Agung', showcase: 'hall', door: 'glass-portal', entryWidth: 2.2 },
  ];
  for (const item of styles) {
    const project = projectFixture();
    project.building_requirements = { ...project.building_requirements, building_type: item.type };
    const floors = buildFloorPlans(project, 2);
    const model = buildBuildingModel({ project, floors });
    const same = buildBuildingModel({ project, floors });
    const entry = model.floors.flatMap((floor) => floor.openings.doors)
      .find((door) => door.role === 'entry');
    assert.ok(entry, `${item.type} harus punya pintu masuk`);
    assert.equal(entry.design, item.door, `${item.type} desain pintu masuk`);
    assert.equal(entry.width, item.entryWidth, `${item.type} lebar pintu masuk`);
    assert.ok(entry.height_m > 1.8 && entry.height_m <= 2.15, 'tinggi pintu masuk wajar');
    for (const floor of model.floors) {
      const ceiling = floor.ceiling_height_m;
      for (const door of floor.openings.doors) {
        assert.ok(door.height_m > 1.5 && door.height_m <= ceiling * 0.68 + 0.01);
        assert.ok(door.design, 'setiap pintu punya desain eksplisit');
        if (door.exterior) assert.equal(door.design, item.door);
      }
      for (const win of floor.openings.windows) {
        assert.ok(win.height_m > 0.8 && win.sill_m > 0);
        assert.ok(win.sill_m + win.height_m < ceiling, 'jendela di dalam tinggi plafon');
        assert.equal(win.rows, 1);
        assert.equal(win.panes, win.width >= 1.5 ? 3 : win.width >= 0.9 ? 2 : 1);
        assert.ok(win.panes >= 1 && win.panes <= 3);
      }
    }
    // Data bukaan yang sama persis dikirim ke 3D lewat GET /floors (attachOpenings).
    assert.deepEqual(
      model.floors.map((floor) => floor.openings),
      same.floors.map((floor) => floor.openings),
      'bukaan deterministik untuk proyek yang sama',
    );
    // Semua tampak mempertahankan posisi (dicerminkan untuk belakang/kanan)
    // beserta desain dan dimensi fisik yang dipakai 3D Pameran.
    for (const floor of model.floors) {
      const spanX = floor.width_m;
      const spanY = floor.depth_m;
      for (const view of ['front', 'back', 'left', 'right']) {
        const span = view === 'front' || view === 'back' ? spanX : spanY;
        for (const opening of facadeOpenings(floor, view)) {
          const expected = view === 'back' || view === 'right' ? span - opening.center : opening.center;
          assert.ok(Math.abs(opening.pos - Math.round(expected * 100) / 100) < 0.011);
          if (opening.kind === 'door') {
            assert.ok(opening.design);
            assert.ok(opening.height_m > 0);
          } else {
            assert.ok(opening.panes >= 1 && opening.rows >= 0);
            assert.ok(opening.height_m > 0 && opening.sill_m >= 0);
          }
        }
      }
    }
  }
});

test('model bangunan: validasi mendeteksi tumpang tindih, keluar tapak, lantai/tangga, dan RAB tidak sinkron', () => {
  const badFloors = [{
    floor_index: 1,
    width_m: 5,
    depth_m: 4,
    ceiling_height_m: 3,
    rooms: [
      { key: 'a', label: 'Ruang A', x: 0, y: 0, width: 3, depth: 3 },
      { key: 'b', label: 'Ruang B', x: 2, y: 1, width: 3, depth: 2, area: 20 },
      { key: 'c', label: 'Ruang C', x: 6, y: 0, width: 2, depth: 2 },
    ],
  }, {
    floor_index: 2,
    width_m: 5,
    depth_m: 4,
    ceiling_height_m: 3,
    rooms: [],
  }];
  const model = buildBuildingModel({
    project: { building_requirements: { floors: 3 } },
    floors: badFloors,
    analysis: { rab_estimate: { building_area: 999 } },
  });
  const codes = new Set(model.validation.issues.map((issue) => issue.code));
  assert.ok(codes.has('ROOM_OVERLAP'));
  assert.ok(codes.has('ROOM_OUT_OF_BOUNDS'));
  assert.ok(codes.has('ROOM_AREA_MISMATCH'));
  assert.ok(codes.has('NO_CIRCULATION'));
  assert.ok(codes.has('FLOOR_COUNT_MISMATCH'));
  assert.ok(codes.has('STAIR_MISSING'));
  assert.ok(codes.has('RAB_AREA_MISMATCH'));
  assert.ok(model.validation.counts.error >= 2);
  assert.equal(model.validation.status, 'invalid_geometry');
  assert.match(model.validation.document_status, /PERLU PERBAIKAN/);

  // Ruang yang punya pintu tetapi terpisah dari pintu masuk dilaporkan.
  const separated = buildBuildingModel({
    project: { building_requirements: { floors: 1 } },
    floors: [{
      floor_index: 1,
      width_m: 8,
      depth_m: 6,
      rooms: [
        { key: 'depan', label: 'Ruang Depan', x: 0, y: 4, width: 4, depth: 2 },
        { key: 'belakang1', label: 'Ruang Belakang 1', x: 0, y: 0, width: 3, depth: 2 },
        { key: 'belakang2', label: 'Ruang Belakang 2', x: 3, y: 0, width: 3, depth: 2 },
      ],
    }],
  });
  const separatedIssues = separated.validation.issues;
  assert.ok(separatedIssues.some((issue) => issue.code === 'ROOM_UNREACHABLE' || issue.code === 'ROOM_NO_ACCESS'));
});

test('model bangunan: menghormati denah kustom tersimpan dan tidak menggeser ruang', () => {
  const project = projectFixture();
  const customFloors = [{
    floor_index: 1,
    width_m: 9,
    depth_m: 7,
    ceiling_height_m: 3.2,
    rooms: [
      { key: 'tamu_kustom', label: 'Ruang Tamu', x: 0, y: 4, width: 6, depth: 3, area: 18, category: 'living' },
      { key: 'dapur_kustom', label: 'Dapur', x: 0, y: 0, width: 6, depth: 4, area: 24, category: 'kitchen' },
      { key: 'teras', label: 'Teras', x: 6, y: 4, width: 3, depth: 3, area: 9, category: 'circulation' },
    ],
  }];
  const model = buildBuildingModel({ project, floors: customFloors });
  assert.equal(model.floors[0].width_m, 9);
  assert.equal(model.floors[0].depth_m, 7);
  assert.equal(model.floors[0].ceiling_height_m, 3.2);
  const tamu = model.floors[0].rooms.find((room) => room.key === 'tamu_kustom');
  assert.deepEqual([tamu.x, tamu.y, tamu.width, tamu.depth], [0, 4, 6, 3]);
  assert.equal(model.architecture.footprint.width, 9);
  assert.equal(model.validation.counts.error, 0, JSON.stringify(model.validation.issues));
});

test('gambar kerja: lembar struktur skematik & validasi ikut PDF dan tidak mengklaim DED', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const sheets = buildDrawingSheets({ project, floors });
  const ids = sheets.sheets.map((sheet) => sheet.id);
  for (const id of [
    'denah-lantai-1',
    'denah-lantai-2',
    'tampak-depan',
    'tampak-belakang',
    'tampak-kiri',
    'tampak-kanan',
    'potongan-aa',
    'potongan-bb',
    'rencana-atap',
    'rencana-pondasi',
    'rencana-kolom-lantai-1',
    'rencana-balok-lantai-1',
    'rencana-rangka-atap',
    'detail-konstruksi',
  ]) {
    assert.ok(ids.includes(id), `lembar ${id} harus ada`);
  }
  assert.equal(sheets.meta.source, 'project_floors');
  assert.equal(sheets.meta.validation.engineering_validated, false);
  assert.equal(sheets.meta.validation.status, 'schematic_unvalidated');
  assert.equal(sheets.meta.geometry_consistency.total_floor_area_m2, sheets.meta.geometry_area);
  assert.equal(sheets.meta.geometry_consistency.floor_count, 2);
  assert.ok(sheets.meta.geometry_consistency.opening_counts.doors > 0);
  assert.ok(sheets.meta.geometry_consistency.opening_counts.windows > 0);
  assert.ok(sheets.meta.architecture.structure_summary.columns > 0);
  assert.ok(sheets.meta.architecture.structure_summary.footings > 0);

  const pdf = renderDrawingsPdf({ project, floors });
  assert.equal(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  const content = pdfText(pdf);
  assert.match(content, /GAMBAR KERJA/);
  assert.match(content, /DENAH LANTAI 1/);
  assert.match(content, /DENAH LANTAI 2/);
  assert.match(content, /TAMPAK DEPAN/);
  assert.match(content, /POTONGAN A - A/);
  assert.match(content, /POTONGAN B - B/);
  assert.match(content, /RENCANA ATAP/);
  assert.match(content, /RENCANA PONDASI/);
  assert.match(content, /RENCANA SLOOF/);
  assert.match(content, /RENCANA KOLOM LANTAI 1/);
  assert.match(content, /RENCANA RANGKA ATAP/);
  assert.match(content, /DETAIL KONSTRUKSI/);
  assert.doesNotMatch(content, /VALIDASI MODEL & KONSISTENSI/);
  assert.match(content, /BUKAN DED TERVALIDASI/);
  assert.match(content, /BUKAN DED TERVALIDASI/);
  assert.doesNotMatch(content, /PERHITUNGAN VOLUME PEKERJAAN/);
  assert.doesNotMatch(content, /JADWAL VOLUME PEKERJAAN/);
  assert.doesNotMatch(content, /<svg|<!doctype html/i);
});

test('gambar kerja: input model lama tanpa koridor tetap dapat digambar dengan peringatan', () => {
  const project = {
    id: 2,
    name: 'Data Lama',
    land_info: { length: 10, width: 8 },
    building_requirements: { floors: 1, rooms: [] },
  };
  const floor = generateFloorPlan(project, 1, 1);
  // Simulasikan denah lama: dua ruang berbagi dinding tanpa koridor/tangga.
  const legacyFloor = {
    floor_index: 1,
    width_m: 6,
    depth_m: 4,
    ceiling_height_m: 3,
    rooms: [
      { key: 'a', label: 'Ruang A', x: 0, y: 0, width: 3, depth: 4, category: 'living' },
      { key: 'b', label: 'Ruang B', x: 3, y: 0, width: 3, depth: 4, category: 'bedroom' },
    ],
  };
  const model = buildBuildingModel({ project, floors: [legacyFloor] });
  assert.equal(model.validation.counts.error, 0);
  assert.ok(model.validation.issues.some((issue) => issue.code === 'NO_CIRCULATION'));
  assert.ok(model.floors[0].doors.length >= 1);
  const sheets = buildDrawingSheets({ project, floors: [legacyFloor] });
  assert.ok(sheets.sheets.some((sheet) => sheet.id === 'detail-konstruksi'));
  const pdf = renderDrawingsPdf({ project, floors: [legacyFloor] });
  assert.ok(pdf.length > 5000);
  assert.ok(floor.rooms.length > 0);
});

test('model bangunan: urutan severity stabil untuk error/peringatan/info', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const model = buildBuildingModel({ project, floors });
  assert.equal(SEVERITY.ERROR, 'error');
  for (const issue of model.validation.issues) {
    assert.ok([SEVERITY.ERROR, SEVERITY.WARNING, SEVERITY.INFO].includes(issue.severity));
    assert.ok(typeof issue.code === 'string' && issue.code.length > 0);
    assert.ok(typeof issue.message === 'string' && issue.message.length > 0);
  }
});

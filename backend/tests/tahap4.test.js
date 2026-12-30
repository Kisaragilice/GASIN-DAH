import test from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-tahap4-rumah-tumbuh';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { generateFloorPlan, buildFloorPlans, allocateRooms, categoryForRoom } = await import('../src/construction/floors.js');

let server;
let base;

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, body: json };
}

async function register(email, password = 'rahasia123') {
  return request('/api/auth/register', {
    method: 'POST',
    body: { name: 'Pengguna Uji', email, password, level: 'Mahasiswa' },
  });
}

test.before(async () => {
  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => {
  if (server) server.close();
  closeDb();
});

/* ------------------------------------------------------------------ */
/* Ganti kata sandi (Tahap 4)                                         */
/* ------------------------------------------------------------------ */

test('ganti kata sandi: validasi keamanan dan alur sukses', async () => {
  const reg = await register('sandi@tahap4.test');
  assert.equal(reg.status, 201);
  const token = reg.body.data.token;

  // Tanpa login -> 401.
  assert.equal((await request('/api/auth/password', { method: 'POST', body: { current_password: 'a', new_password: 'bbbbbbbb1', confirm_password: 'bbbbbbbb1' } })).status, 401);

  // Kata sandi lama salah -> 422 INVALID_PASSWORD (401 akan menghapus sesi
  // di klien frontend, jadi kegagalan validasi ini sengaja bukan 401).
  const wrong = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'salah123', new_password: 'rahasia99x', confirm_password: 'rahasia99x' },
  });
  assert.equal(wrong.status, 422);
  assert.equal(wrong.body.error.code, 'INVALID_PASSWORD');

  // Terlalu pendek -> 422.
  const short = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'rahasia123', new_password: 'pendek1', confirm_password: 'pendek1' },
  });
  assert.equal(short.status, 422);

  // Tanpa angka/karakter khusus -> 422.
  const noDigit = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'rahasia123', new_password: 'hurungsaja', confirm_password: 'hurungsaja' },
  });
  assert.equal(noDigit.status, 422);

  // Konfirmasi tidak cocok -> 422.
  const mismatch = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'rahasia123', new_password: 'rahasia99x', confirm_password: 'beda99x' },
  });
  assert.equal(mismatch.status, 422);

  // Sama dengan kata sandi lama -> 422 SAME_PASSWORD.
  const same = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'rahasia123', new_password: 'rahasia123', confirm_password: 'rahasia123' },
  });
  assert.equal(same.status, 422);
  assert.equal(same.body.error.code, 'SAME_PASSWORD');

  // Sukses -> login dengan kata sandi baru.
  const ok = await request('/api/auth/password', {
    method: 'POST', token,
    body: { current_password: 'rahasia123', new_password: 'rahasia99x', confirm_password: 'rahasia99x' },
  });
  assert.equal(ok.status, 200);
  const relogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'sandi@tahap4.test', password: 'rahasia99x' },
  });
  assert.equal(relogin.status, 200);
  const oldLogin = await request('/api/auth/login', {
    method: 'POST', body: { email: 'sandi@tahap4.test', password: 'rahasia123' },
  });
  assert.equal(oldLogin.status, 401);
});

/* ------------------------------------------------------------------ */
/* Generator denah (murni)                                            */
/* ------------------------------------------------------------------ */

test('generator denah: kategori ruang dan alokasi luas deterministik', () => {
  assert.equal(categoryForRoom({ key: 'kamar_tidur', label: 'Kamar Tidur' }), 'bedroom');
  assert.equal(categoryForRoom({ key: 'x', label: 'Kamar Mandi' }), 'bathroom');
  assert.equal(categoryForRoom({ key: 'x', label: 'Ruang Tamu' }), 'living');
  assert.equal(categoryForRoom({ key: 'x', label: 'Dapur' }), 'kitchen');
  assert.equal(categoryForRoom({ key: 'x', label: 'Halaman' }), 'circulation');
  assert.equal(categoryForRoom({ key: 'x', label: 'Serbaguna' }), 'other');

  // Ruang tanpa luas dibagi proporsional terhadap target.
  const rooms = allocateRooms([
    { key: 'a', label: 'A', count: 2 },
    { key: 'b', label: 'B', count: 1, area: 20 },
  ], 50);
  assert.equal(rooms.length, 3);
  const total = rooms.reduce((sum, room) => sum + room.area, 0);
  assert.ok(Math.abs(total - 50) < 0.05, `total ${total} harus ~50`);
  assert.equal(rooms.find((room) => room.key === 'b').area_source, 'project_data');
  assert.equal(rooms.find((room) => room.key === 'a_1').area_source, 'derived');
});

test('generator denah: tapak mengikuti KDB, tanpa ruang keluar batas', () => {
  const project = {
    land_info: { length: 12, width: 10, area: 120, kdb: 0.6 },
    building_requirements: {
      floors: 2,
      rooms: [
        { key: 'tamu', label: 'Ruang Tamu', count: 1, area: 20 },
        { key: 'kamar_tidur', label: 'Kamar Tidur', count: 3, area: 12 },
        { key: 'kamar_mandi', label: 'Kamar Mandi', count: 2 },
        { key: 'dapur', label: 'Dapur', count: 1, area: 9 },
      ],
    },
  };
  const floors = buildFloorPlans(project, 2);
  assert.equal(floors.length, 2);
  // Denah menggambarkan tapak (lahan x KDB), bukan seluruh lahan.
  assert.ok(Math.abs(floors[0].width_m * floors[0].depth_m - 120 * 0.6) < 0.5, 'luas tapak = lahan x KDB');
  assert.ok(floors[0].width_m < 12 && floors[0].depth_m < 10);
  assert.ok(floors[0].rooms.length >= 7);

  // Setiap ruang harus berada di dalam tapak — ini bug utama versi lama.
  for (const room of floors[0].rooms) {
    assert.ok(room.x >= 0 && room.y >= 0, `${room.key} origin negatif`);
    assert.ok(room.x + room.width <= floors[0].width_m + 0.05, `${room.key} keluar lebar: ${room.x}+${room.width} > ${floors[0].width_m}`);
    assert.ok(room.y + room.depth <= floors[0].depth_m + 0.05, `${room.key} keluar kedalaman: ${room.y}+${room.depth} > ${floors[0].depth_m}`);
  }
  // Tata letak mengisi tapak, bukan menyisakan separuh kosong.
  const placedArea = floors[0].rooms.reduce((sum, room) => sum + room.width * room.depth, 0);
  const footprint = floors[0].width_m * floors[0].depth_m;
  assert.ok(Math.abs(placedArea - footprint) < footprint * 0.02, `placed ${placedArea} vs tapak ${footprint}`);

  // Lantai atas salinan lantai 1 yang independen (bukan referensi bersama).
  assert.equal(floors[1].floor_index, 2);
  assert.equal(floors[1].derived_from_floor, 1);
  assert.deepEqual(floors[1].rooms, floors[0].rooms);
  floors[1].rooms[0].x += 1;
  assert.notEqual(floors[0].rooms[0].x, floors[1].rooms[0].x, 'lantai tidak boleh berbagi objek ruang');

  // Ruang dengan kunci sama tidak boleh bertabrakan (UI mencari lewat key).
  const duplicateKeys = allocateRooms([
    { key: 'kamar', label: 'Kamar', count: 1 },
    { key: 'kamar', label: 'Kamar', count: 1 },
  ], 40);
  assert.equal(duplicateKeys.length, 2);
  assert.equal(new Set(duplicateKeys.map((room) => room.key)).size, 2);

  // Tanpa data ruang -> fallback ber-of notes, tetap menghasilkan denah.
  const empty = generateFloorPlan({ land_info: { length: 10, width: 8 }, building_requirements: {} }, 1, 1);
  assert.ok(empty.notes.length >= 1);
  assert.ok(empty.rooms.length >= 1);

  // Tanpa dimensi lahan -> lahan default 10x8, denah tetap tapak (KDB 0,6),
  // dan pengguna diberi catatan bahwa denah wajib dikustomisasi.
  const noLand = generateFloorPlan({ land_info: {}, building_requirements: {} }, 1, 1);
  assert.equal(noLand.land.length, 10);
  assert.equal(noLand.land.width, 8);
  assert.ok(Math.abs(noLand.width_m * noLand.depth_m - 80 * 0.6) < 0.5);
  assert.ok(noLand.notes.some((note) => note.includes('kustomisasi')));
});

test('generator denah: ruang per lantai menghasilkan lantai yang berbeda', () => {
  const project = {
    land_info: { length: 12, width: 10, area: 120, kdb: 0.6 },
    building_requirements: {
      floors: 3,
      rooms: [
        { key: 'tamu', label: 'Ruang Tamu', count: 1, area: 20, floor: 1 },
        { key: 'kamar_tidur', label: 'Kamar Tidur', count: 2, area: 12, floor: 2 },
        { key: 'kamar_mandi', label: 'Kamar Mandi', count: 2, floor: 2 },
        { key: 'dapur', label: 'Dapur', count: 1, area: 9, floor: 1 },
        { key: 'ruang_kerja', label: 'Ruang Kerja', count: 1, floor: 3 },
      ],
    },
  };
  const floors = buildFloorPlans(project, 3);
  assert.equal(floors.length, 3);

  const keysOf = (floor) => floor.rooms.map((room) => room.key).sort();
  // Generator menambahkan koridor & tangga turunan agar semua ruang dapat
  // diakses dan tangga sejajar antar-lantai (ditandai area_source derived).
  assert.deepEqual(keysOf(floors[0]), ['dapur', 'koridor', 'tamu', 'tangga']);
  assert.deepEqual(keysOf(floors[1]), ['kamar_mandi_1', 'kamar_mandi_2', 'kamar_tidur_1', 'kamar_tidur_2', 'koridor_l2', 'tangga_l2']);
  // Lantai 3 hanya satu ruang non-sirkulasi -> tanpa koridor, tetap bertangga.
  assert.deepEqual(keysOf(floors[2]), ['ruang_kerja', 'tangga_l3']);
  const generated = floors.flatMap((floor) => floor.rooms.filter((room) => ['Koridor', 'Tangga'].includes(room.label)));
  assert.ok(generated.length > 0);
  assert.ok(generated.every((room) => room.area_source === 'derived'));
  // Tangga tiap lantai menempati posisi yang sama (tersambung vertikal).
  const stairs = floors.map((floor) => floor.rooms.find((room) => /tangga/i.test(room.label)));
  assert.ok(stairs.every(Boolean));
  for (const stair of stairs.slice(1)) {
    assert.ok(Math.abs(stair.x - stairs[0].x) < 0.05);
    assert.ok(Math.abs(stair.y - stairs[0].y) < 0.05);
    assert.ok(Math.abs(stair.width - stairs[0].width) < 0.05);
    assert.ok(Math.abs(stair.depth - stairs[0].depth) < 0.05);
  }

  // Lantai berbeda: penugasan per lantai tidak lagi menghasilkan salinan.
  assert.notDeepEqual(keysOf(floors[0]), keysOf(floors[1]));
  assert.equal(floors[1].derived_from_floor, undefined);

  // Semua ruang tetap di dalam tapak.
  for (const floor of floors) {
    for (const room of floor.rooms) {
      assert.ok(room.x + room.width <= floor.width_m + 0.05, `${room.key} keluar lebar`);
      assert.ok(room.y + room.depth <= floor.depth_m + 0.05, `${room.key} keluar kedalaman`);
    }
  }

  // Kunci unik lintas lantai (server menolak duplikat per lantai; UI mencari
  // lewat key).
  const allKeys = floors.flatMap((floor) => floor.rooms.map((room) => room.key));
  assert.equal(new Set(allKeys).size, allKeys.length);

  // Data lama tanpa penugasan lantai tetap disalin (kompatibilitas).
  const legacy = {
    land_info: { length: 10, width: 8 },
    building_requirements: { floors: 2, rooms: [{ key: 'a', count: 1, area: 10 }] },
  };
  const legacyFloors = buildFloorPlans(legacy, 2);
  assert.equal(legacyFloors[1].derived_from_floor, 1);
  assert.deepEqual(legacyFloors[1].rooms, legacyFloors[0].rooms);
});

/* ------------------------------------------------------------------ */
/* API denah                                                          */
/* ------------------------------------------------------------------ */

test('API denah: generate otomatis, kustomisasi, regenerate, dan otorisasi', async () => {
  const reg = await register('denah@tahap4.test');
  const token = reg.body.data.token;
  const project = await request('/api/projects', {
    method: 'POST', token,
    body: {
      name: 'Proyek Denah Uji',
      location: 'Test',
      land_info: { length: 10, width: 8, area: 80 },
      building_requirements: {
        floors: 2,
        rooms: [{ key: 'tamu', label: 'Ruang Tamu', count: 1, area: 18 }, { key: 'kamar_tidur', label: 'Kamar Tidur', count: 2, area: 12 }],
      },
    },
  });
  assert.equal(project.status, 201);
  const projectId = project.body.data.id;

  // GET pertama kali: generate otomatis dari data proyek.
  const first = await request(`/api/projects/${projectId}/floors`, { token });
  assert.equal(first.status, 200);
  assert.equal(first.body.data.floors.length, 2);
  // Lahan 10x8 dengan KDB default 0,6 -> tapak ~7,75 x 6,20 m.
  assert.ok(first.body.data.floors[0].width_m < 10, 'lebar denah adalah tapak, bukan lahan');
  assert.ok(first.body.data.floors[0].width_m * first.body.data.floors[0].depth_m <= 80 * 0.6 + 0.5);
  assert.equal(first.body.data.floors[0].is_custom, false);
  assert.ok(first.body.data.floors[0].rooms.length >= 3);
  // Tidak ada ruang di luar tapak pada hasil generate.
  for (const room of first.body.data.floors[0].rooms) {
    assert.ok(room.x + room.width <= first.body.data.floors[0].width_m + 0.05);
    assert.ok(room.y + room.depth <= first.body.data.floors[0].depth_m + 0.05);
  }
  // Bukaan (pintu/jendela) dari Building Model ikut agar 3D sama dengan gambar kerja.
  for (const floor of first.body.data.floors) {
    assert.ok(Array.isArray(floor.openings?.doors) && floor.openings.doors.length > 0);
    assert.ok(Array.isArray(floor.openings?.windows));
    for (const opening of [...floor.openings.doors, ...floor.openings.windows]) {
      assert.ok(opening.orient === 'h' || opening.orient === 'v');
      assert.ok(opening.width > 0);
    }
  }
  // Persisten: GET kedua tidak generate ulang.
  const second = await request(`/api/projects/${projectId}/floors`, { token });
  assert.equal(second.body.data.floors[0].id, first.body.data.floors[0].id);

  // PUT kustomisasi (kirim ulang geometry bersih; field turunan server dibuang).
  const room = first.body.data.floors[0].rooms[0];
  const put = await request(`/api/projects/${projectId}/floors/1`, {
    method: 'PUT', token,
    body: {
      width_m: 10,
      depth_m: 8,
      rooms: [{
        key: room.key, label: 'Tamu (diubah)', category: room.category,
        area: room.area, x: room.x, y: room.y, width: room.width, depth: room.depth,
        area_source: room.area_source,
      }],
    },
  });
  assert.equal(put.status, 200);
  assert.equal(put.body.data.is_custom, true);
  assert.equal(put.body.data.rooms[0].label, 'Tamu (diubah)');

  // Regenerate tanpa force ditolak karena ada lantai kustom.
  const blocked = await request(`/api/projects/${projectId}/floors/regenerate`, { method: 'POST', token, body: {} });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'CUSTOM_FLOORS_EXIST');
  const forced = await request(`/api/projects/${projectId}/floors/regenerate`, { method: 'POST', token, body: { force: true } });
  assert.equal(forced.status, 200);
  assert.equal(forced.body.data.every((floor) => !floor.is_custom), true);

  // Validasi geometry.
  const bad = await request(`/api/projects/${projectId}/floors/1`, {
    method: 'PUT', token,
    body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: -5, x: 0, y: 0, width: 2, depth: 2 }] },
  });
  assert.equal(bad.status, 422);

  // Ruang di luar tapak ditolak: server tidak menyimpan geometri mustahil.
  const outside = await request(`/api/projects/${projectId}/floors/1`, {
    method: 'PUT', token,
    body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: 25, x: 9, y: 0, width: 5, depth: 5 }] },
  });
  assert.equal(outside.status, 422);
  assert.equal(outside.body.error.code, 'ROOM_OUT_OF_BOUNDS');

  // Kunci ruang duplikat ditolak (UI memakai key sebagai identitas DOM).
  const dupes = await request(`/api/projects/${projectId}/floors/1`, {
    method: 'PUT', token,
    body: {
      width_m: 10, depth_m: 8,
      rooms: [
        { key: 'a', area: 4, x: 0, y: 0, width: 2, depth: 2 },
        { key: 'a', area: 4, x: 2, y: 0, width: 2, depth: 2 },
      ],
    },
  });
  assert.equal(dupes.status, 422);
  assert.equal(dupes.body.error.code, 'DUPLICATE_ROOM_KEY');

  // Lantai di luar 1..8 dan lantai belum ada.
  assert.equal((await request(`/api/projects/${projectId}/floors/9`, { method: 'PUT', token, body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: 5, x: 0, y: 0, width: 2, depth: 2 }] } })).status, 422);
  assert.equal((await request(`/api/projects/${projectId}/floors/7`, { method: 'PUT', token, body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: 5, x: 0, y: 0, width: 2, depth: 2 }] } })).status, 404);

  // Otorisasi: tanpa token 401, proyek orang lain 404/403.
  assert.equal((await request(`/api/projects/${projectId}/floors`)).status, 401);
  const other = await register('denah2@tahap4.test');
  assert.equal((await request(`/api/projects/${projectId}/floors`, { token: other.body.data.token })).status, 403);
});
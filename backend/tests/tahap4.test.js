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

test('generator denah: plan proyek seed 12x10 KDB default 2 lantai', () => {
  const project = {
    land_info: { length: 12, width: 10, area: 120 },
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
  assert.equal(floors[0].width_m, 12);
  assert.equal(floors[0].depth_m, 10);
  assert.ok(floors[0].rooms.length >= 7);
  // Denah muat dalam lahan: total ruang (78 m2) di bawah luas lahan 120 m2.
  const placedArea = floors[0].rooms.reduce((sum, room) => sum + room.width * room.depth, 0);
  assert.ok(placedArea <= 120 + 1, `placed ${placedArea}`);
  // Lantai atas salinan lantai 1.
  assert.equal(floors[1].floor_index, 2);
  assert.equal(floors[1].derived_from_floor, 1);
  assert.deepEqual(floors[1].rooms, floors[0].rooms);

  // Tanpa data ruang -> fallback ber-of notes, tetap menghasilkan denah.
  const empty = generateFloorPlan({ land_info: { length: 10, width: 8 }, building_requirements: {} }, 1, 1);
  assert.ok(empty.notes.length >= 1);
  assert.ok(empty.rooms.length >= 1);

  // Tanpa dimensi lahan -> default 10x8 + catatan wajib kustomisasi.
  const noLand = generateFloorPlan({ land_info: {}, building_requirements: {} }, 1, 1);
  assert.equal(noLand.width_m, 10);
  assert.equal(noLand.depth_m, 8);
  assert.ok(noLand.notes.some((note) => note.includes('kustomisasi')));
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
  assert.equal(first.body.data.floors[0].width_m, 10);
  assert.equal(first.body.data.floors[0].is_custom, false);
  assert.ok(first.body.data.floors[0].rooms.length >= 3);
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

  // Lantai di luar 1..8 dan lantai belum ada.
  assert.equal((await request(`/api/projects/${projectId}/floors/9`, { method: 'PUT', token, body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: 5, x: 0, y: 0, width: 2, depth: 2 }] } })).status, 422);
  assert.equal((await request(`/api/projects/${projectId}/floors/7`, { method: 'PUT', token, body: { width_m: 10, depth_m: 8, rooms: [{ key: 'a', area: 5, x: 0, y: 0, width: 2, depth: 2 }] } })).status, 404);

  // Otorisasi: tanpa token 401, proyek orang lain 404/403.
  assert.equal((await request(`/api/projects/${projectId}/floors`)).status, 401);
  const other = await register('denah2@tahap4.test');
  assert.equal((await request(`/api/projects/${projectId}/floors`, { token: other.body.data.token })).status, 403);
});
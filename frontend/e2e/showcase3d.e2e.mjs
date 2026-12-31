/**
 * E2E — 3D Pameran (eksterior eksperimental) di tab Denah.
 *
 * Memverifikasi:
 * - Proyek rumah tanpa jenis terisi → gaya `house` (atap miring), jumlah lantai
 *   mengikuti denah proyek.
 * - Jenis bangunan bebas "Sekolah ..." → gaya `building` (atap datar).
 * - Jenis bangunan bebas "Masjid ..." → gaya `hall` (bangunan lain).
 * - Kanvas tampil, bisa di-orbit/zoom, tanpa error console dan tanpa overflow
 *   horizontal di desktop maupun mobile 390 px.
 */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8235';
const EMAIL = process.env.E2E_EMAIL || 'demo@rumahtumbuh.ai';
const PASSWORD = process.env.E2E_PASSWORD || 'demo123';

let browser;
const created = [];

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  for (const id of created) {
    try {
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.fill('input[type=email]', EMAIL);
      await page.fill('input[type=password]', PASSWORD);
      await page.click('button[type=submit]');
      await page.waitForURL('**/dashboard', { timeout: 30000 });
      const token = await page.evaluate(() => localStorage.getItem('rt_token'));
      await page.request.delete(`${BASE}/api/projects/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      await context.close();
    } catch { /* pembersihan best-effort */ }
  }
  await browser?.close();
});

async function signIn(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && !/^Failed to load resource/.test(message.text())) {
      errors.push(message.text().slice(0, 200));
    }
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', EMAIL);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  return { context, page, errors };
}

async function createProject(page, payload) {
  const token = await page.evaluate(() => localStorage.getItem('rt_token'));
  const response = await page.request.post(`${BASE}/api/projects`, {
    headers: { Authorization: `Bearer ${token}` },
    data: payload,
  });
  assert.ok(response.ok(), `proyek uji gagal dibuat: ${response.status()}`);
  const body = await response.json();
  const id = body.data?.id ?? body.data?.project?.id;
  assert.ok(id, 'respons proyek baru harus memuat id');
  created.push(id);
  return id;
}

async function openShowcase(page, projectId) {
  await page.goto(`${BASE}/projects/${projectId}?tab=denah`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.fp-svg', { timeout: 30000 });
  await page.click('#fp-showcase-3d');
  await page.waitForSelector('canvas.fp-3d-canvas', { timeout: 30000 });
  const host = page.locator('#fp-viewer');
  await page.waitForFunction(() => Boolean(document.querySelector('#fp-viewer')?.dataset.showcaseStyle), null, { timeout: 15000 });
  return host;
}

function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('rumah proyek lama: 3D pameran gaya rumah mengikuti jumlah lantai', async () => {
  const { context, page, errors } = await signIn();
  const host = await openShowcase(page, 1);
  assert.equal(await host.getAttribute('data-showcase-style'), 'house');
  assert.equal(await host.getAttribute('data-showcase-floors'), '2');
  // 3D memakai bukaan fasad dari Building Model yang sama dengan gambar kerja.
  assert.equal(await host.getAttribute('data-showcase-openings'), 'model');
  const expectedOpenings = await page.evaluate(async () => {
    const token = localStorage.getItem('rt_token');
    const response = await fetch('/api/projects/1/floors', { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    let count = 0;
    for (const floor of body.data.floors) {
      const all = [...(floor.openings?.doors || []), ...(floor.openings?.windows || [])];
      for (const item of all) {
        if (item.orient === 'h' && (Math.abs(item.coord - floor.depth_m) < 0.06 || Math.abs(item.coord) < 0.06)) count += 1;
        if (item.orient === 'v' && (Math.abs(item.coord - floor.width_m) < 0.06 || Math.abs(item.coord) < 0.06)) count += 1;
      }
    }
    return count;
  });
  assert.ok(expectedOpenings > 0, 'model harus punya bukaan fasad');
  assert.equal(Number(await host.getAttribute('data-showcase-opening-count')), expectedOpenings);
  const help = await page.textContent('.fp-3d-help');
  assert.match(help, /Rumah/i);
  assert.match(help, /Atap miring/i);
  assert.match(help, /eksperimental/i);

  const box = await page.locator('canvas.fp-3d-canvas').boundingBox();
  assert.ok(box && box.width > 100 && box.height > 100);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 110, box.y + box.height / 2 + 30, { steps: 6 });
  await page.mouse.up();
  await page.mouse.wheel(0, -180);
  await page.waitForTimeout(250);

  // Tombol yang sama menutup tampilan.
  await page.click('#fp-showcase-3d');
  await page.waitForFunction(() => document.querySelector('#fp-viewer')?.hidden === true);
  assert.ok((await horizontalOverflow(page)) <= 1);
  assert.deepEqual(errors, []);
  await context.close();
});

test('jenis bangunan bebas: sekolah → gedung, masjid → bangunan lain', async () => {
  const { context, page, errors } = await signIn();
  const schoolId = await createProject(page, {
    name: 'E2E 3D Pameran Sekolah',
    land_info: { length: 18, width: 14 },
    building_requirements: { building_type: 'Sekolah Menengah', floors: 3, bedrooms: 3, bathrooms: 4, rooms: [{ type: 'classroom', count: 6 }] },
  });
  const schoolHost = await openShowcase(page, schoolId);
  assert.equal(await schoolHost.getAttribute('data-showcase-style'), 'building');
  assert.equal(await schoolHost.getAttribute('data-showcase-floors'), '3');
  assert.equal(await schoolHost.getAttribute('data-showcase-openings'), 'model');
  assert.match(await page.textContent('.fp-3d-help'), /Atap cor datar/i);
  assert.ok((await horizontalOverflow(page)) <= 1);

  const hallId = await createProject(page, {
    name: 'E2E 3D Pameran Masjid',
    land_info: { length: 20, width: 16 },
    building_requirements: { building_type: 'Masjid Agung', floors: 1, bedrooms: 1, bathrooms: 2, rooms: [{ type: 'prayer', count: 1 }, { type: 'ablution', count: 1 }] },
  });
  const hallHost = await openShowcase(page, hallId);
  assert.equal(await hallHost.getAttribute('data-showcase-style'), 'hall');
  assert.equal(await hallHost.getAttribute('data-showcase-floors'), '1');
  assert.equal(await hallHost.getAttribute('data-showcase-openings'), 'model');
  assert.match(await page.textContent('.fp-3d-help'), /Hall beratap lengkung/i);

  assert.deepEqual(errors, []);
  await context.close();
});

test('mobile 390px: 3D pameran tampil tanpa overflow', async () => {
  const { context, page, errors } = await signIn({ width: 390, height: 844 });
  const host = await openShowcase(page, 1);
  assert.equal(await host.getAttribute('data-showcase-style'), 'house');
  const box = await page.locator('canvas.fp-3d-canvas').boundingBox();
  assert.ok(box && box.width > 100 && box.width <= 390);
  assert.ok((await horizontalOverflow(page)) <= 1);
  assert.deepEqual(errors, []);
  await context.close();
});

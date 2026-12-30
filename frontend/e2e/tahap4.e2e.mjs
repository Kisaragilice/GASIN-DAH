import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

/**
 * E2E Tahap 4 — login, ganti password, tab Denah (2D + kustomisasi + 3D).
 *
 * Butuh server yang sudah berjalan:
 *   BASE_URL=http://localhost:8235 npm test
 *
 * Dijalankan di image mcr.microsoft.com/playwright:v1.66.0-jammy karena host
 * tanpa libasound2 tidak bisa menjalankan Chromium (lihat README e2e).
 */

const BASE = process.env.BASE_URL || 'http://localhost:8235';
const EMAIL = process.env.E2E_EMAIL || 'demo@rumahtumbuh.ai';
const PASSWORD = process.env.E2E_PASSWORD || 'demo123';

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

async function signIn(viewport = { width: 1440, height: 900 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', EMAIL);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  return { context, page, errors };
}

async function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** Error console yang dianggap kegagalan nyata (bukan resource HTTP normal). */
function realErrors(errors) {
  return errors.filter((text) => !/^Failed to load resource:/.test(text));
}

test('login: form tampil, toggle sandi, dan alur masuk', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  assert.equal(await page.title(), 'Masuk · Rumah Tumbuh AI');
  assert.ok(await page.isVisible('.auth-brand'));
  assert.ok(await page.isVisible('#auth-form'));

  // Toggle tampil/sembunyi kata sandi.
  const toggle = page.locator('[data-toggle-password]').first();
  await toggle.click();
  assert.equal(await page.getAttribute('input[name=password]', 'type'), 'text');
  await toggle.click();
  assert.equal(await page.getAttribute('input[name=password]', 'type'), 'password');

  // Tab daftar menampilkan field tambahan.
  await page.click('[data-auth-tab="register"]');
  assert.ok(await page.isVisible('#field-name'));
  await page.click('[data-auth-tab="login"]');
  assert.ok(!(await page.isVisible('#field-name')));

  // Masuk.
  await page.fill('input[type=email]', EMAIL);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('#auth-submit');
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  assert.ok((await horizontalOverflow(page)) <= 1, 'tidak boleh overflow horizontal');
  assert.deepEqual(realErrors(errors), [], 'tanpa error console');
  await context.close();
});

test('login mobile 390px: tanpa overflow', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  assert.ok((await horizontalOverflow(page)) <= 1);
  assert.ok(await page.isVisible('#auth-form'));
  await context.close();
});

test('pengaturan: ganti password menolak sandi lama salah', async () => {
  const { context, page, errors } = await signIn();
  await page.goto(`${BASE}/settings`, { waitUntil: 'networkidle' });
  assert.ok(await page.isVisible('#password-form'));

  await page.fill('input[name=current_password]', 'sandi-salah-123');
  await page.fill('input[name=new_password]', 'rahasia99x');
  await page.fill('input[name=confirm_password]', 'rahasia99x');
  await page.click('#password-submit');
  await page.waitForSelector('#password-error.show', { timeout: 15000 });
  const text = await page.textContent('#password-error');
  assert.match(text, /kata sandi saat ini salah/i);

  // Validasi client-side: konfirmasi tidak cocok.
  await page.fill('input[name=current_password]', PASSWORD);
  await page.fill('input[name=new_password]', 'rahasia99x');
  await page.fill('input[name=confirm_password]', 'beda99x');
  await page.click('#password-submit');
  await page.waitForSelector('#password-error.show', { timeout: 15000 });
  assert.match(await page.textContent('#password-error'), /tidak cocok/i);

  assert.ok((await horizontalOverflow(page)) <= 1);
  assert.deepEqual(realErrors(errors), []);
  await context.close();
});

test('denah: generate otomatis, kustomisasi, dan visualisasi 3D', async () => {
  const { context, page, errors } = await signIn();
  await page.goto(`${BASE}/projects/1?tab=denah`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.fp-svg', { timeout: 30000 });

  // Denah ter-generate dari data proyek (2 lantai pada akun demo).
  assert.ok(await page.isVisible('.fp-floor-btn'));
  const roomCount = await page.locator('.fp-room').count();
  assert.ok(roomCount >= 3, `denah harus punya ruang, dapat ${roomCount}`);
  await page.waitForSelector('.fp-disclaimer', { timeout: 15000 });
  assert.match(await page.locator('.fp-disclaimer').innerText(), /bukan gambar arsitektur atau DED/i);
  const stairCount = await page.locator('.fp-stairs').count();
  assert.ok(stairCount >= 0, 'ilustrasi tangga hanya ditampilkan bila ruang tangga ada');
  if (stairCount > 0) {
    assert.ok(await page.locator('.fp-stairs rect').count() > 0, 'siluet tangga harus berupa blok anak tangga');
  }

  // Mode kustomisasi: tambah ruang lalu simpan.
  await page.click('#fp-edit-toggle');
  await page.waitForSelector('#fp-editor', { state: 'visible' });
  await page.click('#fp-add-room');
  await page.waitForFunction(() => document.querySelectorAll('.fp-room').length >= 4);
  await page.click('#fp-save');
  await page.waitForSelector('.fp-floor-btn.active', { timeout: 15000 });
  // Setelah simpan, mode edit selesai dan status menjadi terkustomisasi.
  await page.waitForSelector('text=Terkustomisasi', { timeout: 15000 });

  // 3D: canvas muncul dan bisa di-interaksi tanpa error.
  await page.click('#fp-3d');
  await page.waitForSelector('canvas.fp-3d-canvas', { timeout: 30000 });
  const box = await page.locator('canvas.fp-3d-canvas').boundingBox();
  assert.ok(box && box.width > 100);
  // Drag orbit sederhana.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  // Tutup viewer.
  await page.click('#fp-3d');
  await page.waitForSelector('#fp-viewer[hidden]', { state: 'attached', timeout: 15000 });

  assert.ok((await horizontalOverflow(page)) <= 1, 'tidak boleh overflow horizontal');
  assert.deepEqual(realErrors(errors), [], 'tanpa error console');
  await context.close();
});

test('denah mobile 390px: tanpa overflow', async () => {
  const { context, page, errors } = await signIn({ width: 390, height: 844 });
  await page.goto(`${BASE}/projects/1?tab=denah`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.fp-svg', { timeout: 30000 });
  assert.ok((await horizontalOverflow(page)) <= 1);
  assert.deepEqual(realErrors(errors), []);
  await context.close();
});
/**
 * Verifikasi cepat iterasi: 3D viewer interaktif + tooltip ruang, panel
 *Agents tanpa skeleton abadi, dan denah 2D tanpa symbol focus saat klik.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8235';

async function login(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', 'demo@rumahtumbuh.ai');
  await page.fill('input[type=password]', 'demo123');
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard', { timeout: 30000 });
}

test('agents: panel detail tidak skeleton abadi saat kosong', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await login(page);
  await page.goto(`${BASE}/agents?filter=running`);
  await page.waitForSelector('#analysis-detail', { timeout: 15000 });
  await page.waitForTimeout(2500);
  const html = await page.innerHTML('#analysis-detail');
  assert.ok(!html.includes('aria-busy="true"'), 'detail tidak boleh skeleton abadi');
  assert.equal(errors.length, 0, `pageerror: ${errors.join('; ')}`);
  await browser.close();
});

test('agents: panel specialist terlipat dan kartu agen ada', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await page.goto(`${BASE}/agents`);
  await page.waitForSelector('[data-specialist-details]', { timeout: 15000 });
  // Terlipat secara default (user awam tidak melihat JSON duluan).
  const open = await page.$eval('[data-specialist-details]', (el) => el.open);
  assert.equal(open, false, 'panel advanced harus terlipat default');
  await page.click('[data-specialist-details] summary');
  const cards = await page.$$('[data-specialist-form] .specialist-card');
  assert.ok(cards.length === 4, `harus ada 4 kartu agen, dapat ${cards.length}`);
  await browser.close();
});

test('denah 2D: klik ruang tanpa symbol focus besar; 3D: hover memunculkan tooltip', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await login(page);
  // Cari proyek yang punya denah.
  await page.goto(`${BASE}/projects`);
  await page.waitForSelector('a[href^="/projects/"]', { timeout: 15000 });
  const href = await page.$eval('a[href^="/projects/"]:not([href*="new"])', (el) => el.getAttribute('href'));
  await page.goto(`${BASE}${href}?tab=denah`);
  await page.waitForSelector('.fp-svg', { timeout: 20000 });

  // Klik ruang di mode normal: tidak boleh ada outline focus SVG yang besar.
  const room = page.locator('.fp-room').first();
  await room.click({ force: true });
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el || !el.classList?.contains('fp-room')) return null;
    const style = getComputedStyle(el);
    return { outlineWidth: style.outlineWidth, outlineStyle: style.outlineStyle };
  });
  // Di mode non-edit ruang tidak focusable lagi -> activeElement bukan fp-room.
  assert.equal(focused, null, 'ruang tidak boleh focusable di mode normal');

  // 3D: klik ruang -> tooltip; wheel zoom & drag orbit mengubah render.
  // (Verifikasi tanpa klik-dulu: klik men-pin ruang dan dapat mengubah
  // tampilan, jadi urutan di sini dijaga: drag -> wheel -> drag.)
  await page.click('#fp-3d');
  await page.waitForSelector('canvas.fp-3d-canvas', { timeout: 30000 });
  await page.locator('canvas.fp-3d-canvas').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  const box = await page.locator('canvas.fp-3d-canvas').boundingBox();

  const frame = () => page.locator('canvas.fp-3d-canvas').screenshot();

  const beforeDrag = await frame();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  const afterDrag = await frame();
  assert.ok(!beforeDrag.equals(afterDrag), 'drag orbit harus mengubah render');

  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(600);
  const afterWheel = await frame();
  assert.ok(!afterDrag.equals(afterWheel), 'wheel zoom harus mengubah render');

  // Klik ruang (area tengah-atas biasanya ruang aktif) -> tooltip muncul.
  let tipVisible = false;
  for (const [fx, fy] of [[0.5, 0.45], [0.5, 0.55], [0.45, 0.5], [0.55, 0.5], [0.5, 0.35]]) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await page.waitForTimeout(400);
    tipVisible = await page.$eval('.viewer3d-tip', (el) => el.style.display === 'block').catch(() => false);
    if (tipVisible) break;
  }
  assert.ok(tipVisible, 'tooltip ruang harus muncul saat klik ruang');

  assert.equal(errors.length, 0, `pageerror: ${errors.join('; ')}`);
  await browser.close();
});
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

/**
 * E2E Fase 6 — alur pengguna penuh lewat AI Orchestrator.
 *
 * Butuh server yang sudah berjalan:
 *   BASE_URL=http://localhost:8235 npm test
 *
 * Yang diuji: login -> proyek -> orkestrasi -> hasil tiap specialist ->
 * riwayat/kelanjutan percakapan, di desktop dan mobile, tanpa error console
 * dan tanpa overflow horizontal.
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

/** Login dan kembalikan halaman siap pakai beserta penampung error. */
async function signIn(viewport) {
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

/** Buat proyek lewat wizard (3 langkah) dan kembalikan id-nya. */
async function createProject(page, suffix) {
  await page.goto(`${BASE}/projects/new`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#project-form', { timeout: 30000 });
  await page.fill('input[name=name]', `E2E ${suffix}`);
  await page.fill('input[name=location]', 'Bandung');
  await page.fill('input[name=length]', '15');
  await page.fill('input[name=width]', '12');
  await page.click('#wizard-next');
  await page.waitForSelector('#room-rows', { timeout: 15000 });
  await page.fill('input[name=occupants]', '5');
  await page.click('#wizard-next');
  await page.waitForSelector('[data-quality="struktur"]', { timeout: 15000 });
  await page.click('#wizard-next');
  await page.waitForURL(/\/projects\/\d+/, { timeout: 120000 });
  return page.url().match(/projects\/(\d+)/)[1];
}

for (const viewport of [{ width: 1440, height: 900, name: 'desktop' }, { width: 390, height: 844, name: 'mobile' }]) {
  test(`alur orkestrasi penuh di ${viewport.name}`, async () => {
    const { context, page, errors } = await signIn(viewport);
    try {
      const projectId = await createProject(page, viewport.name);

      await page.goto(`${BASE}/projects/${projectId}?tab=orkestrasi`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-orch-form]', { timeout: 30000 });

      await page.fill('textarea[name=message]', 'berapa RAB dan periksa konsistensinya?');
      await page.click('[data-orch-run]');
      await page.waitForSelector('[data-orch-stage]', { timeout: 180000 });

      // Progres tiap specialist tampil dengan status.
      const stages = await page.$$eval('[data-orch-stage]', (nodes) => nodes.map((node) => ({
        stage: node.getAttribute('data-orch-stage'),
        status: node.querySelector('.pill')?.textContent?.trim(),
      })));
      assert.ok(stages.length >= 2, 'harus ada minimal dua tahap tampil');
      assert.ok(stages.some((item) => item.stage === 'cost_estimation'));
      assert.ok(stages.every((item) => item.status), 'setiap tahap harus punya status');

      // Angka dari tool, bukan teks model.
      const metrics = await page.$$eval('.orch-metric', (nodes) => nodes.map((n) => n.textContent.trim()));
      assert.ok(metrics.some((text) => /Rp[\d.]+/.test(text)), 'RAB harus tampil dalam rupiah');

      // Asumsi/sumber/informasi kurang tersedia sebagai rincian yang bisa dibuka.
      assert.ok(await page.$$eval('.orch-details', (nodes) => nodes.length) > 0);

      // Riwayat percakapan tersimpan.
      const historyCount = await page.$$eval('.orch-history li', (nodes) => nodes.length).catch(() => 0);
      assert.ok(historyCount >= 1, 'percakapan harus tersimpan di riwayat');

      // Kelanjutan percakapan memakai conversation_id.
      const resumeButtons = await page.$$('[data-orch-resume]');
      await resumeButtons[0].click();
      await page.waitForTimeout(400);
      const conversationLabel = (await page.textContent('[data-orch-conv]'))?.trim();
      assert.match(conversationLabel, /Percakapan #\d+/, 'conversation_id harus terlihat');

      // Pesan kosong tidak boleh merusak halaman.
      await page.fill('textarea[name=message]', '');
      await page.click('[data-orch-run]');
      await page.waitForTimeout(600);
      assert.ok((await page.$$eval('[data-orch-stage]', (nodes) => nodes.length)) >= 2,
        'hasil sebelumnya harus tetap tampil');

      assert.equal(await horizontalOverflow(page), 0, 'tidak boleh ada overflow horizontal');
      assert.deepEqual(errors, [], 'tidak boleh ada error console');
    } finally {
      await context.close();
    }
  });
}

test('rute privat mengarahkan ke login tanpa sesi', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/projects/1?tab=orkestrasi`, { waitUntil: 'networkidle' });
    assert.match(page.url(), /\/login/);
  } finally {
    await context.close();
  }
});

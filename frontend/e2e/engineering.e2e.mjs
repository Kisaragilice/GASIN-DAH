/**
 * E2E tab Rekayasa: membuat proyek lewat API, membuka tab Rekayasa, menjalankan
 * pipeline Engineering Engine dengan desain balok eksplisit, lalu memeriksa
 * hasil tampil tanpa error console/overflow.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8235';
const EMAIL = process.env.E2E_EMAIL || 'demo@rumahtumbuh.ai';
const PASSWORD = process.env.E2E_PASSWORD || 'demo123';

async function api(path, { method = 'GET', token, body } = {}) {
  const response = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json();
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status}: ${JSON.stringify(json)}`);
  return json.data;
}

test('tab Rekayasa menjalankan pipeline dan menampilkan hasil deterministik', async () => {
  const login = await api('/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD } });
  const token = login.token;
  const project = await api('/projects', {
    method: 'POST',
    token,
    body: {
      name: `E2E Rekayasa ${Date.now()}`,
      location: 'Bandar Lampung',
      land_info: { length: 12, width: 10, area: 120 },
      building_requirements: { floors: 1, bedrooms: 2, bathrooms: 1 },
    },
  });
  const browser = await chromium.launch();
  try {
    for (const viewport of [{ width: 1440, height: 900, name: 'desktop' }, { width: 390, height: 844, name: 'mobile' }]) {
      const context = await browser.newContext({ viewport, acceptDownloads: true });
      const page = await context.newPage();
      const errors = [];
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 200)); });
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));

      await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
      await page.fill('input[type=email]', EMAIL);
      await page.fill('input[type=password]', PASSWORD);
      await page.click('button[type=submit]');
      await page.waitForURL('**/dashboard', { timeout: 30000 });

      await page.goto(`${BASE}/projects/${project.id}?tab=rekayasa`, { waitUntil: 'networkidle' });
      await page.waitForSelector('[data-eng-run]', { timeout: 20000 });
      await page.click('summary:has-text("Ringkasan data bangunan")');
      await page.waitForSelector('[data-eng-model] .detail-facts', { timeout: 20000 });

      // Form utama: isi nilai struktur yang ramah pengguna.
      await page.fill('input[name="mat_fc_mpa"]', '25');
      await page.fill('input[name="mat_fy_mpa"]', '420');
      await page.fill('input[name="mat_E_mpa"]', '23500');
      await page.fill('input[name="mat_density"]', '24');
      await page.fill('input[name="col_width_cm"]', '30');
      await page.fill('input[name="col_depth_cm"]', '30');
      await page.fill('input[name="beam_width_cm"]', '30');
      await page.fill('input[name="beam_depth_cm"]', '50');
      await page.fill('input[name="slab_thickness_cm"]', '12');
      await page.fill('input[name="cover_cm"]', '4');
      await page.fill('input[name="bar_mm"]', '16');
      await page.fill('input[name="stirrup_mm"]', '10');

      await page.click('.eng-advanced summary');
      await page.fill('textarea[name="engineering_json"]', JSON.stringify({
        design_elements: [{
          element_id: 'SL-E2E',
          kind: 'rc_sloof',
          inputs: {
            b_m: 0.2, h_m: 0.3, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
            bar_diameter_mm: 12, stirrup_diameter_mm: 8, Mu_kN_m: 25, Vu_kN: 20,
            span_m: 4,
          },
        }],
      }));
      await page.click('[data-eng-run]');
      await page.waitForSelector('[data-eng-result] .detail-facts', { timeout: 90000 });

      const resultText = await page.textContent('[data-eng-result]');
      assert.match(resultText, /Hasil perhitungan/);
      assert.match(resultText, /Hitung kekuatan/);
      assert.match(resultText, /terhitung/);
      assert.match(resultText, /Gambar kerja:/);
      assert.match(resultText, /SL-E2E/);
      assert.match(resultText, /bukan pernyataan aman/i);
      assert.doesNotMatch(resultText, /requires_data|calculated/);

      // Hasil tersimpan harus tetap tampil setelah refresh (dipulihkan dari record).
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('[data-eng-result] .detail-facts', { timeout: 30000 });
      const restoredText = await page.textContent('[data-eng-result]');
      assert.match(restoredText, /SL-E2E/);
      assert.match(restoredText, /Hasil perhitungan/);
      assert.equal(await page.isDisabled('[data-eng-download-example]'), false);

      // Tombol contoh uji harus benar-benar mengunduh PDF berlabel CONTOH UJI.
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30000 }),
        page.click('[data-eng-download-example]'),
      ]);
      assert.equal(download.suggestedFilename(), 'CONTOH-UJI-Gambar-Kerja.pdf');
      const downloadPath = await download.path();
      const pdfHead = (await readFile(downloadPath)).subarray(0, 5).toString('latin1');
      assert.equal(pdfHead, '%PDF-');

      const saved = await api(`/engineering/projects/${project.id}/engineering-input`, { token });
      const savedEngineering = saved.input.engineering;
      assert.equal(savedEngineering.materials[0].fc_kPa, 25000);
      assert.equal(savedEngineering.sections.find((item) => item.id === 'kolom-utama').width_m, 0.3);
      assert.equal(savedEngineering.design_parameters.common.cover_m, 0.04);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 1, `overflow horizontal ${viewport.name}: ${overflow}px`);
      assert.equal(errors.length, 0, `error console ${viewport.name}: ${errors.join('; ')}`);
      await context.close();
    }
  } finally {
    await browser.close();
    await api(`/projects/${project.id}`, { method: 'DELETE', token }).catch(() => {});
  }
});

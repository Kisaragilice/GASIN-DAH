/**
 * E2E tab Rekayasa: membuat proyek lewat API, membuka tab Rekayasa, menjalankan
 * pipeline Engineering Engine dengan desain balok eksplisit, lalu memeriksa
 * hasil tampil tanpa error console/overflow.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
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
      const context = await browser.newContext({ viewport });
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
      await page.waitForSelector('[data-eng-model] .detail-facts', { timeout: 20000 });

      await page.click('.eng-advanced summary');
      await page.fill('textarea[name="engineering_json"]', JSON.stringify({
        design_elements: [{
          element_id: 'B-E2E',
          kind: 'rc_beam',
          inputs: {
            b_m: 0.3, h_m: 0.5, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
            bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 120, Vu_kN: 80,
            span_m: 6, service_load_kN_m: 20,
          },
        }],
        include_drawings: true,
      }));
      await page.click('[data-eng-run]');
      await page.waitForSelector('[data-eng-result] .detail-facts', { timeout: 90000 });

      const resultText = await page.textContent('[data-eng-result]');
      assert.match(resultText, /Hasil pipeline rekayasa/);
      assert.match(resultText, /Desain elemen/);
      assert.match(resultText, /calculated/);
      assert.match(resultText, /sinkron|synchronized/i);
      assert.match(resultText, /B-E2E/);
      assert.match(resultText, /bukan pernyataan aman/i);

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

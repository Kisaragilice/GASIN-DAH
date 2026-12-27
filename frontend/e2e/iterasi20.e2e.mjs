import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

/**
 * E2E Iterasi 20 Des 2026 — verifikasi UI:
 * - kolom prompt tidak melebar ke samping & tinggi terkendali;
 * - tab detail proyek di mobile memakai tombol dropdown/hamburger;
 * - dashboard admin menampilkan antrean per pengguna + aksi hapus akun.
 *
 * Butuh server hidup dan (khusus tes admin) E2E_ADMIN_TOKEN milik akun admin.
 */

const BASE = process.env.BASE_URL || 'http://localhost:8235';
const EMAIL = process.env.E2E_EMAIL || 'demo@rumahtumbuh.ai';
const PASSWORD = process.env.E2E_PASSWORD || 'demo123';
const ADMIN_TOKEN = process.env.E2E_ADMIN_TOKEN || '';

let browser;

before(async () => {
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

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
  return { context, page, errors, token: await page.evaluate(() => localStorage.getItem('rt_token')) };
}

function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const viewport of [
  { width: 1440, height: 900, name: 'desktop' },
  { width: 768, height: 1024, name: 'tablet' },
  { width: 390, height: 844, name: 'mobile' },
]) {
  test(`prompt & tab detail proyek (${viewport.name})`, async () => {
    const { context, page, errors, token } = await signIn(viewport);
    try {
      // Prompt dashboard tidak boleh membuat halaman melebar.
      const overDashboard = await horizontalOverflow(page);
      assert.ok(overDashboard <= 0, `dashboard overflow ${overDashboard}px`);

      // Halaman proyek baru: textarea prompt tidak bisa di-resize horizontal,
      // tinggi dibatasi, dan teks panjang tetap di dalam kartu.
      const longPrompt = 'Rumah tiga lantai di Bandar Lampung dengan '.repeat(12);
      await page.evaluate((value) => {
        localStorage.setItem('rt_long_prompt', value);
      }, longPrompt);
      await page.goto(`${BASE}/projects/new?prefill=${encodeURIComponent(longPrompt)}`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#prompt-text', { timeout: 20000 });
      const promptMetrics = await page.evaluate(() => {
        const el = document.querySelector('#prompt-text');
        const card = document.querySelector('.prompt-card');
        if (!el || !card) return null;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        return {
          resize: style.resize,
          overflowY: style.overflowY,
          height: rect.height,
          maxHeight: parseFloat(style.maxHeight) || 0,
          clippedRight: rect.right > cardRect.right + 1,
          docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      assert.ok(promptMetrics, 'elemen prompt harus ada');
      assert.equal(promptMetrics.resize, 'none', 'textarea tidak boleh bisa ditarik horizontal');
      assert.equal(promptMetrics.overflowY, 'auto');
      assert.ok(promptMetrics.height <= promptMetrics.maxHeight + 1, 'tinggi textarea harus dibatasi');
      assert.equal(promptMetrics.clippedRight, false, 'prompt tidak boleh terpotong ke kanan');
      assert.ok(promptMetrics.docOverflow <= 0, `projects/new overflow ${promptMetrics.docOverflow}px`);

      if (viewport.name === 'mobile') {
        // Tombol submit penuh dan berada di bawah textarea (tidak terpotong).
        const layout = await page.evaluate(() => {
          const form = document.querySelector('.prompt-form');
          const input = form?.querySelector('.prompt-input');
          const button = form?.querySelector('button[type=submit]');
          if (!input || !button) return null;
          const ir = input.getBoundingClientRect();
          const br = button.getBoundingClientRect();
          return { inputBottom: ir.bottom, buttonTop: br.top, inputWidth: ir.width, buttonWidth: br.width };
        });
        assert.ok(layout && layout.buttonTop >= layout.inputBottom - 1, 'tombol berada di bawah prompt di mobile');
        assert.ok(Math.abs(layout.inputWidth - layout.buttonWidth) <= 2, 'prompt dan tombol selebar kartu');
      }

      // Ambil proyek pertama untuk menguji tab detail.
      const projects = await page.evaluate(async (tok) => {
        const res = await fetch('/api/projects?limit=1', { headers: { Authorization: `Bearer ${tok}` } });
        const json = await res.json();
        return json?.data?.items ?? [];
      }, token);
      assert.ok(projects.length > 0, 'butuh minimal satu proyek milik akun demo');
      const projectId = projects[0].id;
      await page.goto(`${BASE}/projects/${projectId}?tab=ringkasan`, { waitUntil: 'networkidle' });
      await page.waitForSelector('#tab-panel', { timeout: 20000 });

      const tabCount = await page.locator('#detail-tabs-nav a.tab').count();
      assert.equal(tabCount, 9, 'sembilan tab detail proyek tersedia');

      if (viewport.name === 'mobile') {
        assert.equal(await page.locator('#tabs-toggle').isVisible(), true, 'tombol dropdown mobile terlihat');
        assert.equal(await page.locator('#detail-tabs-nav').isVisible(), false, 'daftar tab tersembunyi sebelum dibuka');
        await page.click('#tabs-toggle');
        assert.equal(await page.locator('#detail-tabs.is-open').count(), 1);
        assert.equal(await page.locator('#tabs-toggle').getAttribute('aria-expanded'), 'true');
        assert.equal(await page.locator('#detail-tabs-nav').isVisible(), true);
        // Semua label tab terbaca tanpa overflow halaman.
        const labels = await page.locator('#detail-tabs-nav a.tab').allTextContents();
        for (const expected of ['Ringkasan', 'Perencanaan', 'Denah', 'RAB', 'Timeline', 'Analisis Agen', 'Asisten AI', 'Dokumen', 'Rekayasa']) {
          assert.ok(labels.some((label) => label.includes(expected)), `tab ${expected} ada`);
        }
        assert.ok((await horizontalOverflow(page)) <= 0, 'overflow horizontal saat menu tab terbuka');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#detail-tabs.is-open').count(), 0, 'Escape menutup menu tab');
        assert.equal(await page.locator('#tabs-toggle').getAttribute('aria-expanded'), 'false');
        await page.click('#tabs-toggle');
        await page.click('#detail-tabs-nav a.tab:has-text("Denah")');
        await page.waitForURL('**tab=denah**', { timeout: 15000 });
      } else {
        assert.equal(await page.locator('#tabs-toggle').isVisible(), false, 'tombol dropdown tersembunyi di desktop');
        assert.equal(await page.locator('#detail-tabs-nav').isVisible(), true, 'tab horizontal tampil di desktop');
        assert.ok((await horizontalOverflow(page)) <= 0, 'overflow horizontal detail proyek');
      }

      assert.deepEqual(errors, [], `tidak boleh ada error console: ${errors.join(' | ')}`);
    } finally {
      await context.close();
    }
  });
}

test('admin: antrean per pengguna tampil & hapus akun lewat dialog konfirmasi', async (t) => {
  if (!ADMIN_TOKEN) {
    t.skip('E2E_ADMIN_TOKEN tidak diset');
    return;
  }
  const email = `e2e-hapus-${Date.now()}@iterasi20.test`;
  const password = 'rahasia123';
  const reg = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Akun E2E Hapus', email, password }),
  });
  assert.equal(reg.status, 201, 'registrasi akun uji harus berhasil');
  const target = (await reg.json()).data.user;

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));

  try {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((tok) => localStorage.setItem('rt_token', tok), ADMIN_TOKEN);
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Monitoring Admin', { timeout: 20000 });
    await page.waitForSelector('text=Ringkasan antrean per pengguna', { timeout: 20000 });
    await page.waitForSelector('text=Menunggu di antrean', { timeout: 20000 });
    await page.waitForSelector(`text=${email}`, { timeout: 20000 });
    assert.equal(await page.locator('text=Penggunaan AI per pengguna').first().isVisible(), true);

    const row = page.locator(`tr:has-text("${email}")`);
    await row.locator('[data-admin-delete-user]').click();
    await page.waitForSelector('#confirm-delete-user', { timeout: 10000 });
    const confirm = page.locator('#confirm-delete-user');
    assert.equal(await confirm.isDisabled(), true, 'tombol hapus nonaktif sebelum email diketik');
    await page.fill('#delete-user-confirm-input', 'salah@iterasi20.test');
    assert.equal(await confirm.isDisabled(), true);
    await page.fill('#delete-user-confirm-input', email);
    assert.equal(await confirm.isDisabled(), false);
    await confirm.click();
    await page.waitForFunction(
      (targetEmail) => !Array.from(document.querySelectorAll('#admin-body td')).some((td) => td.textContent?.includes(targetEmail)),
      email,
      { timeout: 20000 },
    );

    const deletedCheck = await fetch(`${BASE}/api/admin/users`, {
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    });
    const users = (await deletedCheck.json()).data;
    assert.equal(users.some((u) => u.email === email), false, 'akun terhapus dari API');
    assert.equal(users.some((u) => u.id === target.id), false);
    assert.deepEqual(errors, [], `tidak boleh ada error console: ${errors.join(' | ')}`);
  } finally {
    // Bersihkan bila tes gagal sebelum sempat menghapus lewat UI.
    await fetch(`${BASE}/api/admin/users/${target.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${ADMIN_TOKEN}` },
    }).catch(() => {});
    await context.close();
  }
});

test('admin: dashboard tetap rapi di mobile (390px)', async (t) => {
  if (!ADMIN_TOKEN) {
    t.skip('E2E_ADMIN_TOKEN tidak diset');
    return;
  }
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message.slice(0, 200)}`));
  try {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await page.evaluate((tok) => localStorage.setItem('rt_token', tok), ADMIN_TOKEN);
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForSelector('text=Ringkasan antrean per pengguna', { timeout: 20000 });
    assert.ok((await horizontalOverflow(page)) <= 0, 'overflow horizontal admin mobile');
    assert.deepEqual(errors, [], `tidak boleh ada error console: ${errors.join(' | ')}`);
  } finally {
    await context.close();
  }
});

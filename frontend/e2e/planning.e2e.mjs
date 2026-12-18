import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

/**
 * E2E Tahap 1 — alur perencanaan dinamis.
 *
 * Butuh server yang sudah berjalan:
 *   BASE_URL=http://localhost:8235 npm test
 *
 * Yang diuji: kolom prompt di dashboard -> form dinamis (jenis bangunan bebas,
 * ruang dinamis, kualitas kombinasi, prioritas ganda, timeline opsional, tanpa
 * input anggaran) -> proyek terbentuk -> hapus proyek dengan konfirmasi.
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

function horizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

for (const viewport of [
  { width: 1440, height: 900, name: 'desktop' },
  { width: 768, height: 1024, name: 'tablet' },
  { width: 390, height: 844, name: 'mobile' },
]) {
  test(`prompt -> form dinamis -> proyek -> hapus (${viewport.name})`, async () => {
    const { context, page, errors } = await signIn(viewport);
    try {
      // 1. Prompt tetap ada di dashboard dan membawa teks ke halaman proyek baru.
      const prompt = 'Sekolah dasar 2 lantai di Bandar Lampung, 6 ruang kelas, struktur premium';
      await page.fill('#hero-prompt', prompt);
      await page.click('#hero-form button[type=submit]');
      await page.waitForURL('**/projects/new**', { timeout: 30000 });
      await page.waitForSelector('#project-form', { timeout: 30000 });

      // 2. Form mengikuti prompt: jenis bangunan dari teks, bukan daftar tetap.
      const buildingType = await page.inputValue('input[name=building_type]');
      assert.match(buildingType, /Sekolah/i, 'jenis bangunan harus terbaca dari prompt');
      assert.equal(await page.inputValue('input[name=floors]'), '2');

      // Ruang mengikuti jenis bangunan: ada ruang kelas, bukan kamar utama.
      const roomLabels = await page.$$eval('.room-row input[name=room_label]', (nodes) => nodes.map((n) => n.value));
      assert.ok(roomLabels.some((label) => /kelas/i.test(label)), 'ruang kelas harus tersedia');

      // 3. Tidak ada input anggaran sama sekali.
      const budgetInputs = await page.$$('[name*=budget]');
      assert.equal(budgetInputs.length, 0, 'input anggaran harus hilang');

      // 4. Jenis bangunan bebas diisi: nilai di luar katalog tetap diterima.
      await page.fill('input[name=building_type]', 'Pesantren tahfidz');
      await page.fill('input[name=name]', `E2E Dinamis ${viewport.name}`);
      await page.fill('input[name=location]', 'Bandar Lampung');
      await page.fill('input[name=length]', '30');
      await page.fill('input[name=width]', '20');
      await page.fill('input[name=floors]', '4');
      await page.click('#wizard-next');

      // 5. Ruang dinamis: tambah dan hapus.
      await page.waitForSelector('#room-rows', { timeout: 15000 });
      const before = await page.$$eval('.room-row', (nodes) => nodes.length);
      await page.selectOption('#room-add-key', '__custom');
      await page.fill('#room-add-label', 'Ruang tahfidz');
      await page.click('#room-add');
      const after = await page.$$eval('.room-row', (nodes) => nodes.length);
      assert.equal(after, before + 1, 'ruang kustom harus bertambah');

      await page.click('.room-row [data-room-remove]');
      assert.equal(await page.$$eval('.room-row', (nodes) => nodes.length), before, 'ruang harus bisa dihapus');

      // 6. Kualitas kombinasi per kelompok.
      await page.click('#wizard-next');
      await page.waitForSelector('[data-quality="struktur"]', { timeout: 15000 });
      await page.click('[data-quality="struktur"][data-level="premium"]');
      await page.click('[data-quality="dinding"][data-level="hemat"]');

      // 7. Prioritas ganda + timeline opsional.
      // Checkbox sengaja disembunyikan secara visual; label-nya yang diklik.
      await page.click('label.chip-check:has(input[value="Biaya awal"]) span');
      await page.click('label.chip-check:has(input[value="Kecepatan pembangunan"]) span');
      await page.click('label.switch-field span');

      // Ringkasan mencerminkan pilihan, bukan angka karangan.
      const summary = await page.textContent('#wizard-summary');
      assert.match(summary, /Struktur Premium/);
      assert.match(summary, /Dinding Hemat/);
      assert.match(summary, /Tidak disertakan/);

      await page.click('#wizard-next');
      await page.waitForURL(/\/projects\/\d+/, { timeout: 120000 });
      const projectUrl = page.url();
      const projectId = projectUrl.match(/projects\/(\d+)/)?.[1];
      assert.ok(projectId);

      // 8. Data proyek tersimpan sesuai form (jenis bebas, timeline mati).
      await page.goto(`${BASE}/projects/${projectId}?tab=ringkasan`, { waitUntil: 'networkidle' });
      const facts = await page.textContent('.fact-list');
      assert.match(facts, /Pesantren tahfidz/);
      assert.match(facts, /Tidak disertakan/);

      // 9. Hapus proyek dengan dialog konfirmasi: tombol terkunci sampai nama diketik.
      await page.click('#btn-delete-project');
      await page.waitForSelector('#confirm-delete-project', { timeout: 15000 });
      assert.ok(await page.isDisabled('#confirm-delete-project'), 'tombol hapus harus terkunci');
      await page.fill('#delete-confirm-input', 'nama yang salah');
      assert.ok(await page.isDisabled('#confirm-delete-project'));
      await page.fill('#delete-confirm-input', `E2E Dinamis ${viewport.name}`);
      await page.click('#confirm-delete-project');
      await page.waitForURL('**/projects', { timeout: 30000 });
      // Toast memuat nama proyek, jadi periksa tautan proyeknya, bukan teks bebas.
      await page.waitForSelector('.project-card, .project-row, [data-project-id]', { timeout: 15000 }).catch(() => null);
      // Dibatasi ke daftar proyek: bilah progres analisis global juga berupa
      // <a href="/projects/..."> dan memuat nama proyek, jadi selektor lebar
      // akan cocok dengannya.
      const linkCount = await page.$$eval(
        '#view a[href*="/projects/"]',
        (nodes) => nodes.filter((node) => (node.textContent ?? '').includes('E2E Dinamis')).length,
      );
      assert.equal(linkCount, 0, 'proyek harus hilang dari daftar');

      assert.equal(await horizontalOverflow(page), 0, 'tidak boleh ada overflow horizontal');
      assert.deepEqual(errors, [], 'tidak boleh ada error console');
    } finally {
      await context.close();
    }
  });
}

test('sesi tetap hidup setelah kembali dari tab lain', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.fill('input[type=email]', EMAIL);
    await page.fill('input[type=password]', PASSWORD);
    await page.click('button[type=submit]');
    await page.waitForURL('**/dashboard', { timeout: 30000 });

    // Simulasikan pengguna pindah tab lalu kembali.
    const second = await context.newPage();
    await second.goto('about:blank');
    await second.bringToFront();
    await page.bringToFront();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

    // Tunggu render ulang rute; URL harus tetap di dashboard (bukan login).
    await page.waitForTimeout(1500);
    assert.match(page.url(), /\/dashboard/, 'kembali dari tab lain tidak boleh mengusir ke login');
  } finally {
    await context.close();
  }
});

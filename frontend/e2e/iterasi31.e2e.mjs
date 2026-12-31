/**
 * Iterasi 31: landing 3D mobile tanpa pin fixed (sticky native + rAF) dan
 * proyek aktif lintas halaman Perencanaan / Budget & RAB / Timeline.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://localhost:8235';
const EMAIL = process.env.E2E_EMAIL || 'demo@rumahtumbuh.ai';
const PASSWORD = process.env.E2E_PASSWORD || 'demo123';

async function signIn(browser, viewport) {
  const context = await browser.newContext({
    viewport,
    ...(viewport.width <= 760 ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.fill('input[type=email]', EMAIL);
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard', { timeout: 30000 });
  return { context, page };
}

function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/^Failed to load resource:/.test(msg.text())) errors.push(msg.text());
  });
  return errors;
}

test('landing mobile: scene 3D memakai sticky native dan tahap mengikuti scroll', async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const errors = watchErrors(page);
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas.land3d-canvas', { timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('.land-scene-section')?.classList.contains('is-sticky-scene'));
  assert.equal(await page.locator('.pin-spacer').count(), 0, 'mobile tidak boleh membuat pin fixed ScrollTrigger');

  const headerBlur = await page.$eval('.land-header', (el) => getComputedStyle(el).backdropFilter || getComputedStyle(el).webkitBackdropFilter);
  assert.ok(headerBlur === 'none' || !headerBlur, `header mobile tidak boleh blur di atas kanvas: ${headerBlur}`);

  const layout = await page.evaluate(() => {
    const section = document.querySelector('.land-scene-section');
    const rect = section.getBoundingClientRect();
    return { top: rect.top + scrollY, height: rect.height, viewport: innerHeight };
  });
  assert.ok(layout.height > layout.viewport * 2, 'section scene harus punya ruang scroll');

  const scrollToProgress = async (p) => {
    await page.evaluate(({ y }) => window.scrollTo(0, y), {
      y: layout.top + (layout.height - layout.viewport) * p,
    });
    await page.waitForTimeout(300);
  };

  await scrollToProgress(0.05);
  const first = await page.$eval('[data-active]', (el) => el.dataset.sceneStage);
  assert.equal(first, '0');
  const stickyTop = await page.$eval('.land-scene-sticky', (el) => el.getBoundingClientRect().top);
  assert.ok(Math.abs(stickyTop) <= 2, `sticky harus menempel di atas, dapat ${stickyTop}`);

  await scrollToProgress(0.6);
  const later = await page.$eval('[data-active]', (el) => el.dataset.sceneStage);
  assert.notEqual(later, '0', 'tahap scene harus maju saat scroll');
  const canvasVisible = await page.$eval('canvas.land3d-canvas', (el) => {
    const rect = el.getBoundingClientRect();
    return rect.width > 100 && rect.height > 100 && el.width > 100 && el.height > 100;
  });
  assert.ok(canvasVisible, 'kanvas harus tetap berukuran dan terlihat');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'tanpa overflow horizontal');
  assert.deepEqual(errors, [], `error console: ${errors.join('; ')}`);
  await context.close();
  await browser.close();
});

test('proyek aktif mobile: pilihan terbawa lintas Perencanaan, Budget & RAB, Timeline', async () => {
  const browser = await chromium.launch();
  const { context, page } = await signIn(browser, { width: 390, height: 844 });
  const errors = watchErrors(page);

  await page.goto(`${BASE}/planning`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#project-picker', { timeout: 15000 });
  const nested = await page.$eval('.project-switcher', (el) => Boolean(el.closest('.card')));
  assert.equal(nested, false, 'pemilih proyek tidak boleh bersarang di dalam kartu lain');

  const options = await page.$$eval('#project-picker option', (nodes) => nodes.map((node) => node.value));
  assert.ok(options.length > 1, 'butuh minimal dua proyek untuk uji pindah');
  const target = options[1];
  await page.evaluate(() => window.scrollTo(0, 320));
  const scrollBefore = await page.evaluate(() => scrollY);
  const historyBefore = await page.evaluate(() => history.length);
  await page.selectOption('#project-picker', target);
  await page.waitForFunction((id) => location.search.includes(`project=${id}`), target, { timeout: 15000 });
  await page.waitForFunction((id) => document.querySelector('.project-switcher .btn')?.getAttribute('href') === `/projects/${id}`, target, { timeout: 15000 });
  assert.equal(await page.inputValue('#project-picker'), target);
  assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'ganti proyek tidak boleh melompat ke atas');
  assert.equal(await page.evaluate(() => history.length), historyBefore, 'ganti proyek tidak menambah riwayat');
  assert.match(await page.getAttribute('.project-switcher .btn', 'href'), new RegExp(`/projects/${target}$`));

  const switching = await page.evaluate(() => {
    document.querySelector('a[data-nav="budget"]')?.click();
    return true;
  });
  assert.ok(switching);
  await page.waitForURL(`**/budget?project=${target}`, { timeout: 20000 });
  await page.waitForSelector('#project-picker', { timeout: 15000 });
  assert.equal(await page.inputValue('#project-picker'), target, 'Budget harus memakai proyek aktif yang sama');
  assert.equal(await page.$eval('.project-switcher', (el) => Boolean(el.closest('.card'))), false);

  await page.evaluate(() => { document.querySelector('a[data-nav="timeline"]')?.click(); });
  await page.waitForURL(`**/timeline?project=${target}`, { timeout: 20000 });
  await page.waitForSelector('#project-picker', { timeout: 15000 });
  assert.equal(await page.inputValue('#project-picker'), target, 'Timeline harus memakai proyek aktif yang sama');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'tanpa overflow horizontal');
  assert.deepEqual(errors, [], `error console: ${errors.join('; ')}`);
  await context.close();
  await browser.close();
});

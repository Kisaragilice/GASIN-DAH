import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const tmpDb = path.join(process.cwd(), 'tmp-test-knowledge.db');
process.env.KNOWLEDGE_DB_PATH = tmpDb;
process.env.EMBEDDING_PROVIDER = 'hash';

const { buildKnowledgeIndex } = await import('../src/knowledge/build.js');
const { parseNumber } = await import('../src/knowledge/xlsx.js');
const { projectsToDocuments } = await import('../src/knowledge/dataset.js');
const { assessAnswerable, dataCurrencyFor } = await import('../src/knowledge/retrieve.js');
const { KnowledgeEngine, resetKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');

let server;
let base;
let engine;

async function request(pathname, { method = 'GET', token, body } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

async function loginDemo() {
  const result = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  assert.equal(result.status, 200);
  return result.body.data.token;
}

before(async () => {
  fs.rmSync(tmpDb, { force: true });
  const summary = await buildKnowledgeIndex({
    dbPath: tmpDb,
    provider: 'hash',
    includePrices: true,
    includeProjects: false,
    includeProjectData: true,
    batchSize: 16,
  });
  assert.ok(summary.stats.categories.project_volume > 0, 'data proyek wajib terindeks');
  assert.ok(summary.stats.items > 0, 'butir terstruktur wajib tersimpan');
  assert.equal(summary.provider, 'hash');
  assert.ok(summary.documents > 100);

  engine = await KnowledgeEngine.open({ dbPath: tmpDb, embedderOptions: { provider: 'hash' } });
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  resetKnowledgeEngine();
  engine?.close();
  closeDb();
  fs.rmSync(tmpDb, { force: true });
});

test('status melaporkan kategori, dimensi, dan sumber', async () => {
  const status = engine.status();
  assert.equal(status.ready, true);
  assert.equal(status.embedding.provider, 'hash');
  assert.equal(status.embedding.dim, 512);
  assert.ok(status.stats.documents > 100);
  assert.ok(status.stats.categories.ahsp_coefficient > 0);
  assert.ok(status.stats.categories.regulation > 0);
  assert.ok(status.stats.categories.price > 0);
  // Harga seed tidak punya tanggal berlaku: tahun build tidak boleh dipakai.
  // Tahun yang sah hanya dari sumber (2023 Permen PUPR, 2025/2026 SE DJBK).
  assert.ok(status.stats.years.includes(2023));
  assert.ok(!status.stats.years.includes(new Date().getFullYear()) || new Date().getFullYear() === 2026);
  assert.ok(status.stats.locations.includes('nasional'));
});

test('lookup kode pekerjaan mengembalikan koefisien terstruktur', async () => {
  const result = engine.lookupWorkCode('1.1.1.1');
  assert.equal(result.found, true);
  assert.equal(result.work_code, '1.1.1.1');
  assert.match(result.work_title, /Pagar Sementara/i);
  assert.equal(result.source.page, 158);
  assert.equal(result.source.year, 2026);
  assert.equal(result.source.regulation_number, '47/SE/Dk/2026');
  assert.ok(result.components.tenaga_kerja.length >= 5);
  assert.ok(result.components.bahan.length >= 5);
  const pekerja = result.components.tenaga_kerja.find((row) => /Pekerja/i.test(row.uraian));
  assert.ok(pekerja);
  assert.equal(pekerja.koefisien, 0.6);
  assert.equal(pekerja.satuan, 'OH');
  assert.equal(result.source.category, 'ahsp_coefficient');
  assert.equal(result.matches.length, 1);

  // Kode proyek yang sama muncul di varian dasar dan +10%; keduanya harus
  // terlihat, dan komponen bahan tanpa kolom kode tidak boleh hilang.
  const proyek = engine.lookupWorkCode('A.8.4.6.3');
  assert.equal(proyek.found, true);
  assert.ok(proyek.matches.length >= 2);
  assert.ok(proyek.matches.some((match) => match.variant === 'base'));
  assert.equal(proyek.source.category, 'project_ahsp');
  assert.ok(proyek.components.bahan.some((row) => /Tee Doos/i.test(row.uraian)));
  assert.ok(proyek.components.bahan.some((row) => /Fischer/i.test(row.uraian)));
});

test('pencarian semantik/leksikal menemukan AHSP dan menyertakan sitasi', async () => {
  const result = await engine.search('pagar sementara dari kayu tinggi 2 meter', {
    intent: 'ahsp',
    limit: 10,
  });
  assert.equal(result.intent, 'ahsp');
  assert.ok(result.results.length > 0);
  const top = result.results[0];
  assert.equal(top.work_code, '1.1.1.1');
  assert.match(top.citation, /hlm\. 158/);
  assert.ok(top.score > 0);
  assert.ok(top.metadata);
});

test('filter kategori memisahkan harga dari regulasi dan AHSP', async () => {
  const prices = await engine.search('semen portland', { category: 'price', limit: 5 });
  assert.ok(prices.results.length > 0);
  for (const hit of prices.results) {
    assert.equal(hit.category, 'price');
    assert.ok(['nasional', 'Bogor'].includes(hit.location));
    assert.ok(hit.metadata.unit_price > 0);
  }

  const ahsp = await engine.search('semen portland', { category: 'ahsp_coefficient', limit: 5 });
  assert.ok(ahsp.results.length > 0);
  for (const hit of ahsp.results) assert.equal(hit.category, 'ahsp_coefficient');
});

test('filter tahun dan dokumen bekerja', async () => {
  const result = await engine.search('perkiraan biaya pekerjaan konstruksi', {
    docId: 'permen_pupr_8_2023',
    year: 2023,
    limit: 5,
  });
  assert.ok(result.results.length > 0);
  for (const hit of result.results) {
    assert.equal(hit.doc_id, 'permen_pupr_8_2023');
    assert.equal(hit.year, 2023);
  }
});

test('data proyek dapat dipisahkan sebagai kategori project (opt-in)', async () => {
  const docs = projectsToDocuments([{
    id: 7,
    name: 'Rumah Uji',
    location: 'Bogor, Jawa Barat',
    status: 'in_progress',
    progress: 40,
    budget_limit: 450000000,
    land_info: JSON.stringify({ area: 120 }),
    building_requirements: JSON.stringify({ floors: 2, bedrooms: 3 }),
    created_at: '2026-12-14 10:00:00',
  }]);
  assert.equal(docs.length, 1);
  assert.equal(docs[0].category, 'project');
  assert.equal(docs[0].location, 'Bogor, Jawa Barat');
  assert.equal(docs[0].year, 2026);
  assert.equal(docs[0].metadata.project_id, 7);
  assert.match(docs[0].text, /Luas lahan: 120 m2/);
});

test('API status publik dan pencarian memerlukan autentikasi', async () => {
  const status = await request('/api/knowledge/status');
  assert.equal(status.status, 200);
  assert.equal(status.body.data.ready, true);

  const anonymous = await request('/api/knowledge/search?q=pagar');
  assert.equal(anonymous.status, 401);

  const token = await loginDemo();
  const search = await request('/api/knowledge/search?q=pagar%20sementara%20kayu&intent=ahsp&limit=3', { token });
  assert.equal(search.status, 200);
  assert.ok(search.body.data.results.length > 0);
  assert.equal(search.body.data.results[0].work_code, '1.1.1.1');

  const detail = await request('/api/knowledge/works/1.1.1.1', { token });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.found, true);
  assert.ok(detail.body.data.components.bahan.length > 0);
});

/* ------------------------------------------------------------------ */
/* Parser angka snapshot                                               */
/* ------------------------------------------------------------------ */

test('parser angka: titik tunggal dibaca desimal, format ribuan Indonesia tetap didukung', () => {
  // Nilai sel numerik Excel `2.468` berarti 2,468 — bukan 2.468 ribuan.
  assert.equal(parseNumber('2.468'), 2.468);
  assert.equal(parseNumber('13.632'), 13.632);
  assert.equal(parseNumber('1.100.000'), 1100000);
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('24,68'), 24.68);
  assert.equal(parseNumber('abc'), null);
});

test('snapshot data proyek menyimpan volume 1.2.5 & 1.3.5 sebesar 2,468 m3', () => {
  const rows = engine.db.prepare(
    "SELECT work_code, value FROM knowledge_items WHERE category = 'volume' AND work_code IN ('1.2.5', '1.3.5') ORDER BY work_code",
  ).all();
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.value), [2.468, 2.468]);
});

/* ------------------------------------------------------------------ */
/* Data proyek: RAB sekolah Bandar Lampung                             */
/* ------------------------------------------------------------------ */

test('data proyek terindeks pada kategori terpisah dengan sitasi sheet+baris', () => {
  const stats = engine.status().stats;
  assert.ok(stats.categories.project_volume > 0);
  assert.ok(stats.categories.project_price > 0);
  assert.ok(stats.categories.project_rab > 0);
  assert.ok(stats.categories.project_parameter > 0);
  assert.ok(stats.items > 0);

  // Harga proyek tidak boleh bercampur ke kategori harga nasional.
  assert.ok(stats.documents_by_source.proyek_sekolah_bandar_lampung > 0);
});

test('pencarian data proyek mengembalikan angka dan kode harga yang benar', async () => {
  const result = await engine.search('Keramik 60/60 Warna Polished harga dasar proyek', {
    categories: ['project_price'],
    limit: 5,
  });
  assert.ok(result.results.length > 0);
  const top = result.results[0];
  assert.equal(top.category, 'project_price');
  assert.equal(top.metadata.price_code, 'B-130');
  assert.equal(top.metadata.unit_price, 222500);
  assert.equal(top.metadata.sheet, 'Basic price');
  assert.equal(top.location, 'Kota Bandar Lampung');
  // Nomor baris asli XLSX, bukan hasil ekstraksi teks.
  assert.equal(top.metadata.row, 155);
  assert.match(top.citation, /tabel 155/);
});

test('volume proyek menjawab dengan angka WBS dan satuan', async () => {
  const result = await engine.search('volume Pemancangan Tiang Pancang Beton 15 x 15 cm', {
    categories: ['project_volume'],
    limit: 5,
  });
  const hit = result.results.find((row) => row.work_code === '1.3.1');
  assert.ok(hit, 'WBS 1.3.1 harus ditemukan');
  assert.equal(hit.metadata.volume, 1800);
  assert.equal(hit.work_unit, 'm');
  assert.match(hit.text, /Volume: 1800 m/);
});

test('harga proyek dan katalog ditandai belum pasti usianya', async () => {
  const project = await engine.search('Keramik 60/60 Warna Polished', {
    categories: ['project_price'], limit: 1,
  });
  const projectCurrency = project.results[0].data_currency;
  assert.equal(projectCurrency.kind, 'project_price_reference');
  assert.equal(projectCurrency.price_status, 'unknown');
  assert.equal(projectCurrency.year, null);
  assert.match(projectCurrency.note, /tidak tercatat/);

  const catalog = await engine.search('semen portland', { category: 'price', limit: 1 });
  const catalogCurrency = catalog.results[0].data_currency;
  assert.equal(catalogCurrency.kind, 'catalog_price');
  assert.equal(catalogCurrency.price_status, 'unknown');
  assert.equal(catalogCurrency.year, null);
});

test('pertanyaan di luar domain konstruksi tidak ditandai dapat dijawab', async () => {
  // Skor BM25 dinormalisasi di dalam kumpulan hasil, jadi tanpa cakupan kata
  // pertanyaan seperti ini tetap mendapat skor leksikal 1.
  const result = await engine.search('resep nasi goreng spesial untuk sarapan', { limit: 5 });
  assert.equal(result.answerable.answerable, false);
  assert.equal(result.answerable.confidence, 'none');
  assert.equal(result.answerable.signals.coverage, 0);
  assert.match(result.answerable.reason, /tidak/i);
});

test('pertanyaan yang sumbernya ada ditandai dapat dijawab', async () => {
  const result = await engine.search('harga tiket pesawat umrah keberangkatan bulan depan', { limit: 5 });
  assert.equal(result.answerable.answerable, false);
  assert.ok(result.answerable.signals.coverage < 0.6);

  const covered = await engine.search('Pembersihan lapangan dan perataan', {
    categories: ['project_ahsp', 'ahsp_coefficient'],
    limit: 5,
  });
  assert.equal(covered.answerable.answerable, true);
  assert.equal(covered.answerable.signals.coverage, 1);
});

test('assessAnswerable memakai kode persis sebagai bukti kuat', () => {
  const strong = assessAnswerable([{
    score: 0.01,
    score_breakdown: { dense: 0, lexical: 4, exact_work_code: true },
  }]);
  assert.equal(strong.answerable, true);
  assert.equal(strong.confidence, 'high');

  const empty = assessAnswerable([]);
  assert.equal(empty.answerable, false);
  assert.equal(empty.confidence, 'none');
});

test('dataCurrencyFor membedakan referensi non-harga dari harga', () => {
  const currency = dataCurrencyFor({ category: 'regulation', year: 2023, metadata: {} });
  assert.equal(currency.kind, 'reference');
  assert.equal(currency.year, 2023);
});

test('API butir terstruktur mengembalikan angka siap pakai', async () => {
  const token = await loginDemo();
  const byPrice = await request('/api/knowledge/items?price_code=B-130', { token });
  assert.equal(byPrice.status, 200);
  // Kode yang sama ada di sheet harga dasar dan sheet +10%.
  assert.equal(byPrice.body.data.count, 2);
  const item = byPrice.body.data.items.find((row) => row.attributes.variant === 'base');
  assert.equal(item.value, 222500);
  assert.equal(item.sheet, 'Basic price');
  assert.equal(item.sheet_row, 155);
  assert.equal(item.unit, 'm2');

  const byWork = await request('/api/knowledge/items?category=volume&work_code=1.3.1', { token });
  assert.equal(byWork.status, 200);
  assert.equal(byWork.body.data.items[0].value, 1800);

  const noFilter = await request('/api/knowledge/items', { token });
  assert.equal(noFilter.status, 422);
});

test('pertanyaan harga "saat ini" tidak dianggap terjawab tanpa tahun berlaku', async () => {
  const result = await engine.search('Berapa harga semen di Bandar Lampung saat ini?', { limit: 5 });
  assert.equal(result.answerable.answerable, false);
  assert.equal(result.answerable.confidence, 'low');
  assert.equal(result.answerable.signals.temporal_ok, false);
  assert.equal(result.answerable.signals.price_status, 'unknown');
  assert.match(result.answerable.reason, /terkini/i);
  // Dokumen tetap dikembalikan sebagai referensi, dengan status yang jujur.
  assert.ok(result.results.some((hit) => hit.data_currency?.price_status === 'unknown'));

  // Tanpa kata "saat ini", harga referensi tetap dapat dianggap terjawab.
  const reference = await engine.search('harga semen portland di katalog', { limit: 3 });
  assert.equal(reference.answerable.signals.temporal_ok, undefined);
});

test('status publik tidak membocorkan path filesystem', async () => {
  const response = await request('/api/knowledge/status');
  assert.equal(response.status, 200);
  assert.equal(response.body.data.ready, true);
  assert.equal(response.body.data.db_path, undefined);
  assert.equal(response.body.data.dataset, undefined);
  assert.ok(response.body.data.documents > 0);
  assert.equal(typeof response.body.data.vector_index.compatible, 'boolean');
});

test('dimensi vektor tidak cocok menonaktifkan dense dan dilaporkan', () => {
  const probe = new KnowledgeEngine({
    dbPath: tmpDb,
    embedder: { provider: 'local', model: 'uji', dim: 384 },
  });
  probe.indexedDim = 512;
  assert.equal(probe.dimsCompatible(), false);
  assert.equal(probe.vectorsSupported(), false);
  assert.deepEqual(probe.publicStatus().vector_index, {
    indexed_dim: 512, query_dim: 384, compatible: false,
  });
});

test('blok AHSP tanpa kode mempertahankan komponen pertama dan judulnya', async () => {
  const result = await engine.search('Pemasangan Kabel Listrik 3x2,5 mm2', {
    categories: ['project_ahsp'], limit: 5,
  });
  const hit = result.results.find((row) => /Pemasangan Kabel Listrik 3x2,5/.test(row.text));
  assert.ok(hit, 'blok tanpa kode harus terindeks');
  assert.doesNotMatch(hit.text, /undefined/);
  assert.match(hit.text, /Analisis harga satuan pekerjaan \(Pemasangan Kabel Listrik/);
  const tenaga = hit.metadata.components.tenaga_kerja.map((row) => row.uraian);
  assert.ok(tenaga.includes('Pekerja'), 'komponen Pekerja pada baris header bagian tidak boleh hilang');
  assert.ok(tenaga.includes('Tukang listrik'));
  assert.ok(hit.metadata.components.bahan.some((row) => /Kabel NYM/.test(row.uraian)));
});


import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import AdmZip from 'adm-zip';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-iterasi22-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads-iterasi22';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { promptToForm } = await import('../src/planning/prompt-to-form.js');
const {
  extractAhspCodes, extractAhspCode, listWorkCatalog,
} = await import('../src/ai/specialists/knowledge.js');
const { describeIssue, formatEvidence, summarizeIssueCodes } = await import('../src/construction/issue-guide.js');
const { getKnowledgeEngine } = await import('../src/knowledge/retrieve.js');

let server;
let base;
let token;

async function request(pathname, { method = 'GET', body, auth = true } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return { status: response.status, body: await response.json() };
  }
  return { status: response.status, headers: response.headers, buffer: Buffer.from(await response.arrayBuffer()), text: '' };
}

function readXlsx(buf) {
  const zip = new AdmZip(buf);
  const text = (name) => {
    const entry = zip.getEntry(name);
    return entry ? entry.getData().toString('utf8') : '';
  };
  const workbook = text('xl/workbook.xml');
  const shared = text('xl/sharedStrings.xml');
  const sheetXml = zip.getEntries()
    .filter((entry) => /^xl\/worksheets\/sheet\d+\.xml$/.test(entry.entryName))
    .map((entry) => entry.getData().toString('utf8'))
    .join('\n');
  const decode = (value) => value
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  const strings = [...`${shared}\n${sheetXml}`.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
    .map((m) => decode(m[1]));
  const sheets = [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
  return { sheets, strings, raw: `${workbook}\n${shared}` };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const login = await request('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  token = login.body.data.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
});

/* ------------------------------ poin 5 ------------------------------ */

test('kode AHSP numerik diekstrak dan dipilih yang ada di katalog', async () => {
  assert.deepEqual(
    extractAhspCodes('AHSP: 2.2.1.4.1 Beton Mutu Rendah'),
    ['2.2.1.4.1'],
  );
  assert.equal(extractAhspCode('AHSP: A.2.2.1.9 Pembersihan'), 'A.2.2.1.9');
  assert.equal(extractAhspCodes('AHSP: 3.9.8.6 / 3.9.8.14 lantai')[0], '3.9.8.6');

  const engine = await getKnowledgeEngine();
  const catalog = listWorkCatalog(engine.db);
  const numeric = catalog.filter((row) => row.ahsp_code && /^\d/.test(row.ahsp_code));
  assert.ok(numeric.length > 0, 'katalog harus memakai kode AHSP numerik bila tersedia');
  // Kode yang dipilih dari catatan sumber harus benar-benar ada di katalog AHSP.
  const ahspCodes = new Set(
    engine.db.prepare("SELECT work_code FROM knowledge_items WHERE category = 'ahsp'").all().map((row) => row.work_code),
  );
  for (const row of catalog) {
    if (row.ahsp_note && /AHSP:/i.test(row.ahsp_note)) {
      if (!row.ahsp_code) {
        // Catatan tanpa kode AHSP (mis. hanya nama pekerjaan) tidak boleh dikarang kodenya.
        assert.doesNotMatch(row.ahsp_note, /\d+\.\d+\.\d+/);
        continue;
      }
      if (ahspCodes.has(row.ahsp_code)) continue;
      // Kode cadangan hanya boleh berasal dari catatan sumber (bukan dikarang).
      assert.ok(row.ahsp_note.includes(row.ahsp_code), `kode ${row.ahsp_code} harus ada di catatan sumber`);
    }
  }
});

test('panduan temuan menerjemahkan kode dan merapikan bukti', () => {
  const guide = describeIssue('WORK_CODE_NOT_FOUND');
  assert.equal(guide.label, 'Acuan AHSP belum ditemukan');
  assert.ok(guide.solution.length > 10);
  assert.match(formatEvidence({ volume: 12, total: 1000, nested: { a: 1 } }), /volume: 12; total: 1000; nested: a: 1/);
  assert.doesNotMatch(formatEvidence({ a: 1 }), /[{}]/);
  const summary = summarizeIssueCodes([{ issues: ['A', 'B'] }, { issues: ['A'] }]);
  assert.equal(summary[0].code, 'A');
  assert.equal(summary[0].count, 2);
});

/* ------------------------------ poin 4 ------------------------------ */

test('form proyek menerima luas lahan eksplisit', () => {
  const explicit = promptToForm('Rumah 2 lantai di lahan 15x20 m, luas lahan 350 m2');
  assert.ok(explicit.fields.some((field) => field.key === 'land_area'));
  assert.equal(explicit.values.land_area, 350);
  assert.ok(explicit.detected.includes('luas lahan'));

  const dims = promptToForm('Rumah 1 lantai, lahan 10 x 12 m');
  assert.equal(dims.values.length, 10);
  assert.equal(dims.values.width, 12);
  assert.equal(dims.values.land_area, 120);

  const parsed = promptToForm('Rumah 2 lantai di Bandung');
  assert.ok(parsed.values.land_area > 0, 'ada nilai awal yang bisa diubah');
});

/* ------------------------- poin 1, 2, 3, 7 ------------------------- */

test('analisis, approval kontekstual, export Excel lengkap, dan gambar kerja terpisah', async () => {
  const created = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `Proyek Iterasi 22 ${Date.now()}`,
      location: 'Bandar Lampung',
      budget_limit: 50000000,
      land_info: { length: 12, width: 10, area: 150 },
      building_requirements: { floors: 2, bedrooms: 3, bathrooms: 2, rooms: [] },
    },
  });
  assert.equal(created.status, 201);
  const project = created.body.data;

  const analyzed = await request(`/api/projects/${project.id}/analyze?wait=1`, {
    method: 'POST',
    body: { mode: 'deterministic', wait: true },
  });
  assert.equal(analyzed.status, 200);
  const analysis = analyzed.body.data;
  assert.equal(analysis.status, 'waiting_approval');

  // Poin 3: judul & deskripsi approval berbeda konteks, bukan template sama.
  const rabApproval = analysis.approvals.find((approval) => approval.decision_type === 'rab_validation');
  assert.ok(rabApproval);
  assert.equal(rabApproval.title, 'Validasi akhir RAB');
  assert.match(rabApproval.description, /Kondisi RAB:/);
  const titles = analysis.approvals.map((approval) => approval.title);
  assert.equal(new Set(titles).size, titles.length, 'judul approval tidak boleh kembar');
  const descriptions = analysis.approvals.map((approval) => approval.description);
  assert.equal(new Set(descriptions).size, descriptions.length, 'deskripsi approval tidak boleh template yang sama');

  // Poin 5: baris unavailable membawa arti kode + solusi.
  const rab = analysis.rab_estimate;
  assert.ok(Array.isArray(rab.issue_summary));
  const linesWithIssues = rab.lines.filter((line) => line.issues?.length);
  assert.ok(linesWithIssues.length > 0);
  assert.ok(linesWithIssues.every((line) => Array.isArray(line.issue_details) && line.issue_details[0].solution));

  // Poin 1 & 7: sheet Excel bertambah Timeline & Denah, bukti terbaca (bukan JSON).
  const exported = await request(`/api/projects/${project.id}/rab/export`);
  assert.equal(exported.status, 200);
  const xlsx = readXlsx(exported.buffer);
  for (const sheet of ['Ringkasan', 'RAB', 'Rekap Harga Dasar', 'Temuan', 'Validasi & Riwayat', 'Timeline', 'Denah', 'Glosarium']) {
    assert.ok(xlsx.sheets.includes(sheet), `sheet ${sheet} harus ada`);
  }
  assert.ok(xlsx.strings.some((s) => s.includes('DENAH 2D')), 'sheet Denah memuat judul denah');
  assert.ok(xlsx.strings.some((s) => s.includes('TIMELINE KONSTRUKSI')), 'sheet Timeline memuat jadwal');
  assert.ok(xlsx.strings.some((s) => s.includes('Glosarium singkatan')), 'Ringkasan memuat glosarium');
  assert.ok(xlsx.strings.some((s) => s.includes('Work Breakdown Structure')), 'glosarium menjelaskan WBS');
  assert.ok(xlsx.strings.some((s) => s.includes('Mekanikal, Elektrikal, dan Plumbing')), 'glosarium menjelaskan MEP');
  assert.ok(xlsx.strings.some((s) => s.includes('Temuan RAB & solusi')), 'Temuan memakai arti yang mudah dibaca');
  assert.ok(xlsx.strings.some((s) => s.includes('Tahun harga belum dicantumkan')), 'temuan QA memakai label manusia');
  assert.ok(!xlsx.strings.includes('PRICE_YEAR_UNKNOWN'), 'kode temuan mesin tidak tampil mentah');
  const findingRows = xlsx.strings.filter((s) => s.includes('volume ') && s.includes('harga satuan'));
  assert.ok(findingRows.length > 0);
  assert.ok(findingRows.every((s) => !s.trim().startsWith('{')), 'bukti temuan bukan JSON mentah');

  // Poin 2: gambar kerja terpisah (metadata JSON + PDF vektor langsung).
  const drawings = await request(`/api/projects/${project.id}/drawings`);
  assert.equal(drawings.status, 200);
  const ids = drawings.body.data.sheets.map((sheet) => sheet.id);
  assert.ok(!ids.includes('cover'));
  assert.ok(ids.includes('denah-lantai-1'));
  assert.ok(ids.includes('tampak-depan'));
  assert.ok(ids.includes('tampak-belakang'));
  assert.ok(ids.includes('potongan-aa'));
  assert.ok(ids.includes('potongan-bb'));
  assert.ok(ids.includes('rencana-atap'));
  assert.ok(ids.includes('rencana-pondasi'));
  assert.ok(ids.includes('rencana-kolom-lantai-1'));
  assert.ok(ids.includes('rencana-rangka-atap'));
  assert.ok(ids.includes('detail-konstruksi'));
  assert.ok(!ids.includes('validasi'));
  assert.ok(!ids.includes('catatan'));
  // Tabel volume/jadwal volume milik RAB, bukan gambar kerja.
  assert.ok(!ids.includes('perhitungan-volume'));
  assert.ok(!ids.includes('jadwal-volume'));
  assert.equal(drawings.body.data.meta.schematic, true);
  assert.equal(drawings.body.data.meta.validation.engineering_validated, false);
  assert.equal(drawings.body.data.meta.validation.status, 'schematic_unvalidated');
  assert.equal(drawings.body.data.meta.source, 'project_floors');
  assert.ok(drawings.body.data.sheets.every((sheet) => !('svg' in sheet)));

  const drawingPdf = await request(`/api/projects/${project.id}/drawings/export`);
  assert.equal(drawingPdf.status, 200);
  assert.match(drawingPdf.headers.get('content-type') || '', /application\/pdf/);
  assert.match(drawingPdf.headers.get('content-disposition') || '', /\.pdf"/);
  assert.equal(drawingPdf.buffer.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(drawingPdf.buffer.length > 8000, 'PDF gambar kerja harus berisi beberapa lembar');
  // Baca isi content stream (terkompresi zlib) untuk memastikan gambar kerja
  // benar-benar digambar sebagai vektor PDF, bukan HTML.
  const raw = drawingPdf.buffer.toString('latin1');
  const streams = [...raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
    .map((match) => Buffer.from(match[1], 'latin1'))
    .filter((chunk) => chunk.length > 2);
  let content = '';
  for (const chunk of streams) {
    try { content += zlib.inflateSync(chunk).toString('latin1'); } catch { /* bukan stream zlib */ }
  }
  assert.match(content, /GAMBAR KERJA/);
  assert.match(content, /DENAH LANTAI 1/);
  assert.match(content, /TAMPAK DEPAN/);
  assert.match(content, /POTONGAN A/);
  assert.match(content, /POTONGAN B/);
  assert.match(content, /RENCANA ATAP/);
  assert.match(content, /RENCANA PONDASI/);
  assert.match(content, /RENCANA SLOOF/);
  assert.match(content, /RENCANA KOLOM LANTAI 1/);
  assert.match(content, /RENCANA RANGKA ATAP/);
  assert.match(content, /DETAIL KONSTRUKSI/);
  assert.match(content, /BUKAN DED TERVALIDASI/);
  assert.doesNotMatch(content, /PERHITUNGAN VOLUME PEKERJAAN/);
  assert.doesNotMatch(content, /JADWAL VOLUME PEKERJAAN/);
  assert.doesNotMatch(content, /RUMUS VOLUME/);
  assert.doesNotMatch(content, /<svg|<!doctype html/i);
});


test('mode runtime inference (CPU/GPU) dibaca dari status layanan', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { config } = await import('../src/config.js');
  const { readInferenceRuntime } = await import('../src/ai/llm.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inference-status-'));
  const file = path.join(dir, 'runtime.json');
  const previous = config.ai.runtimeStatusPath;
  try {
    config.ai.runtimeStatusPath = file;
    const missing = readInferenceRuntime();
    assert.equal(missing.mode, 'unknown');
    fs.writeFileSync(file, JSON.stringify({ mode: 'gpu', device: '/dev/dri/renderD128', gpu_layers: 99, threads: 24, updated_at: '2026-12-26T01:00:00Z' }));
    const gpu = readInferenceRuntime();
    assert.equal(gpu.mode, 'gpu');
    assert.equal(gpu.gpu_layers, 99);
    assert.match(gpu.label, /GPU \(Vulkan\)/);
    assert.match(gpu.label, /renderD128/);
    fs.writeFileSync(file, JSON.stringify({ mode: 'cpu', gpu_layers: 0, threads: 24 }));
    const cpu = readInferenceRuntime();
    assert.equal(cpu.mode, 'cpu');
    assert.match(cpu.label, /CPU-only/);
    assert.match(cpu.label, /24 thread/);
  } finally {
    config.ai.runtimeStatusPath = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import AdmZip from 'adm-zip';

process.env.NODE_ENV = 'test';
process.env.DATABASE_PATH = ':memory:';
process.env.AGENT_MODE = 'deterministic';
process.env.JWT_SECRET = 'test-secret-rumah-tumbuh';
process.env.UPLOAD_DIR = './tmp-test-uploads-tahap2';
process.env.AI_BASE_URL = 'http://127.0.0.1:1/v1';
process.env.AI_API_KEY = 'test';

const { createApp } = await import('../src/server.js');
const { closeDb } = await import('../src/db.js');
const { getKnowledgeEngine } = await import('../src/knowledge/retrieve.js');
const { runCostEstimation, runQualityAssurance } = await import('../src/ai/specialists/index.js');
const { RAB_ISSUES } = await import('../src/construction/rab.js');

const uploadDir = path.resolve(process.cwd(), './tmp-test-uploads-tahap2');
let server;
let base;
let token;
let engineDb;

async function request(pathname, { method = 'GET', body, auth = true } = {}) {
  const response = await fetch(base + pathname, {
    method,
    headers: {
      ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body instanceof FormData ? body : (body ? JSON.stringify(body) : undefined),
  });
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return { status: response.status, body: await response.json() };
  }
  return { status: response.status, headers: response.headers, buffer: Buffer.from(await response.arrayBuffer()) };
}

async function loginDemo() {
  const result = await request('/api/auth/login', {
    method: 'POST',
    auth: false,
    body: { email: 'demo@rumahtumbuh.ai', password: 'demo123' },
  });
  assert.equal(result.status, 200);
  return result.body.data.token;
}

async function uploadFile(projectId, filename, mime, content) {
  const form = new FormData();
  form.append('file', new Blob([content], { type: mime }), filename);
  return request(`/api/projects/${projectId}/files`, { method: 'POST', body: form });
}

async function createProject(payload = {}) {
  const result = await request('/api/projects', {
    method: 'POST',
    body: {
      name: `Proyek Tahap 2 ${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      location: 'Bogor, Jawa Barat',
      budget_limit: 100000000,
      land_info: { length: 12, width: 10, location: 'Bogor, Jawa Barat' },
      building_requirements: { floors: 2, bedrooms: 3, bathrooms: 2, rooms: [] },
      ...payload,
    },
  });
  assert.equal(result.status, 201);
  return result.body.data;
}

async function runAnalysis(projectId) {
  const response = await request(`/api/projects/${projectId}/analyze?wait=1`, {
    method: 'POST',
    body: { mode: 'deterministic', wait: true },
  });
  assert.equal(response.status, 200);
  return response.body.data;
}

function makeDocx(text) {
  const zip = new AdmZip();
  zip.addFile('word/document.xml', Buffer.from(
    `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`,
    'utf8',
  ));
  return zip.toBuffer();
}

function makeXlsx(text) {
  const zip = new AdmZip();
  zip.addFile('xl/workbook.xml', Buffer.from(
    '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Biaya" sheetId="1"/></sheets></workbook>',
    'utf8',
  ));
  zip.addFile('xl/worksheets/sheet1.xml', Buffer.from(
    `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${text}</t></is></c><c r="B1"><v>125000</v></c></row></sheetData></worksheet>`,
    'utf8',
  ));
  return zip.toBuffer();
}

function makePdf(text) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const compressed = zlib.deflateSync(Buffer.from(stream, 'latin1'));
  const head = Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`,
    'latin1',
  );
  const tail = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'latin1');
  return Buffer.concat([head, compressed, tail]);
}

const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000280000001e0020000000', // signature + IHDR chunk length/type + width 640, height 480
  'hex',
);
const pngBuffer = (() => {
  const buf = Buffer.alloc(32);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(640, 16);
  buf.writeUInt32BE(480, 20);
  return buf;
})();

before(async () => {
  fs.rmSync(uploadDir, { recursive: true, force: true });
  fs.mkdirSync(uploadDir, { recursive: true });
  const engine = await getKnowledgeEngine();
  engineDb = engine.db;
  assert.ok(engineDb, 'knowledge.db harus tersedia untuk test Tahap 2');
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => { base = `http://127.0.0.1:${server.address().port}`; resolve(); });
  });
  token = await loginDemo();
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDb();
  fs.rmSync(uploadDir, { recursive: true, force: true });
});

test('upload dokumen mengekstrak teks TXT, DOCX, XLSX, PDF dan metadata gambar', async () => {
  const project = await createProject();
  const txt = await uploadFile(project.id, 'catatan.txt', 'text/plain', 'Catatan survei lahan: datar dekat jalan raya.');
  assert.equal(txt.status, 201);
  assert.equal(txt.body.data.extraction_status, 'extracted');
  assert.match(txt.body.data.extraction_excerpt, /survei lahan/i);

  const docx = await uploadFile(project.id, 'rencana.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', makeDocx('Dokumen rencana atap 30 derajat'));
  assert.equal(docx.status, 201);
  assert.equal(docx.body.data.extraction_status, 'extracted');
  assert.match(docx.body.data.extraction_excerpt, /atap 30 derajat/i);

  const xlsx = await uploadFile(project.id, 'harga.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', makeXlsx('Semen Portland 50 kg'));
  assert.equal(xlsx.status, 201);
  assert.equal(xlsx.body.data.extraction_status, 'extracted');
  assert.match(xlsx.body.data.extraction_excerpt, /Semen Portland/i);

  const pdf = await uploadFile(project.id, 'kontrak.pdf', 'application/pdf', makePdf('Kontrak kerja konstruksi rumah tinggal'));
  assert.equal(pdf.status, 201);
  assert.equal(pdf.body.data.extraction_status, 'extracted');
  assert.match(pdf.body.data.extraction_excerpt, /Kontrak kerja konstruksi/i);

  const png = await uploadFile(project.id, 'denah.png', 'image/png', pngBuffer);
  assert.equal(png.status, 201);
  assert.equal(png.body.data.extraction_status, 'metadata_only');
  assert.match(png.body.data.extraction_excerpt, /width=640/);

  const list = await request(`/api/projects/${project.id}/files`);
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 5);
  assert.ok(list.body.data.every((file) => !('extracted_text' in file)), 'teks penuh tidak dikirim di daftar file');
});

test('dokumen unggahan dipakai sebagai konteks analisis AI tanpa mengubah angka RAB', async () => {
  const project = await createProject();
  const uploaded = await uploadFile(project.id, 'brief.txt', 'text/plain', 'Brief klien: rumah 2 lantai dengan teras depan dan dapur terbuka.');
  assert.equal(uploaded.status, 201);

  const analysis = await runAnalysis(project.id);
  assert.ok(Array.isArray(analysis.documents_used) && analysis.documents_used.length >= 1);
  assert.equal(analysis.documents_used[0].file_name, 'brief.txt');
  assert.equal(analysis.documents_used[0].extraction_status, 'extracted');
  assert.ok(analysis.summary.includes('dokumen proyek'));
  assert.ok(Array.isArray(analysis.rab_estimate.documents) && analysis.rab_estimate.documents.length >= 1);
  assert.equal(analysis.rab_estimate.documents[0].file_name, 'brief.txt');
  assert.ok(analysis.rab_estimate.sources.some((source) => source.kind === 'project_document' && source.label === 'brief.txt'));
  assert.ok(analysis.qa_report.issues.some((issue) => issue.code === 'PROJECT_DOCUMENTS_CONTEXT'));
  assert.ok(analysis.qa_report.issues.every((issue) => issue.risk && issue.recommendation && issue.user_action), 'setiap temuan punya penjelasan lanjutan');
  // Klaim RAB proyek diverifikasi aritmetikanya, bukan dibandingkan volume katalog referensi.
  assert.ok(analysis.qa_report.claims.length > 0);
  assert.ok(analysis.qa_report.claims.every((claim) => claim.verdict !== 'mismatch'));
  assert.ok(analysis.qa_report.claims.some((claim) => /Aritmetika/i.test(claim.note)));
});

test('baris parsial: PRICE_UNAVAILABLE dipisah dari INCOMPLETE_ANALYSIS dan komponen kurang disebut', async () => {
  const result = await runCostEstimation({
    input: { project: { building_area: 120, floors: 2 } },
    narrate: false,
    db: engineDb,
  });
  const partial = result.result.lines.filter((line) => line.status === 'partial');
  const unavailable = result.result.lines.filter((line) => line.status === 'unavailable');
  assert.ok(partial.length > 0, 'dataset nyata punya baris parsial');
  assert.ok(unavailable.length > 0);
  for (const line of partial) {
    assert.ok(line.issues.includes(RAB_ISSUES.PRICE_UNAVAILABLE), 'harga komponen kurang ditandai PRICE_UNAVAILABLE');
    assert.ok(!line.issues.includes(RAB_ISSUES.INCOMPLETE_ANALYSIS), 'harga tidak tersedia tidak boleh dilabeli ganda INCOMPLETE_ANALYSIS');
    assert.ok(line.total !== null && line.unit_price !== null, 'baris parsial tetap punya subtotal komponen berharga');
    assert.ok(line.missing_price_count > 0);
    assert.equal(line.missing_components.length, line.missing_price_count);
    assert.ok(line.missing_components.every((component) => component.uraian && component.reason === 'HARGA_BELUM_TERSEDIA'));
    assert.equal(line.partial_reason, 'missing_component_prices');
  }
  for (const line of unavailable) {
    assert.equal(line.total, null);
  }
  assert.ok(result.warnings.some((warning) => /komponen belum berharga/i.test(warning)));
  assert.ok(result.warnings.some((warning) => /dihitung sebagian/i.test(warning)));
  assert.ok(result.warnings.every((warning) => !/PRICE_UNAVAILABLE|INCOMPLETE_ANALYSIS|\.issues\b/.test(warning)),
    'peringatan memakai bahasa manusia, bukan kode internal');
});

test('Human-in-the-loop: rejection mengubah status RAB/proyek dan tercatat di audit trail', async () => {
  const project = await createProject({ budget_limit: 50000000 });
  const analysis = await runAnalysis(project.id);
  const totalBefore = analysis.rab_estimate.total_estimate;
  assert.equal(analysis.status, 'waiting_approval');
  assert.equal(analysis.rab_status, 'pending_review');
  assert.equal(project.status, 'draft');
  assert.ok(analysis.approvals.length >= 1);
  const validationApproval = analysis.approvals.find((approval) => approval.decision_type === 'rab_validation');
  assert.ok(validationApproval, 'approval validasi RAB harus dibuat');
  for (const option of validationApproval.options) {
    assert.ok(option.impact && option.effect, 'setiap opsi approval punya dampak nyata');
  }

  let lastDecision = null;
  for (const approval of analysis.approvals) {
    const rejectThis = approval.id === validationApproval.id;
    const decision = await request(`/api/analyses/${analysis.id}/approvals/${approval.id}/decision`, {
      method: 'POST',
      body: {
        selected_option: rejectThis ? 'reject' : 'approve',
        ...(rejectThis ? { rejection_reason: 'Harga belum diverifikasi pemilik.' } : {}),
      },
    });
    assert.equal(decision.status, 200);
    assert.ok(decision.body.data.rab_status);
    assert.ok(decision.body.data.audit_event);
    lastDecision = decision.body.data;
  }
  assert.equal(lastDecision.pending_approvals, 0);
  assert.equal(lastDecision.analysis_status, 'changes_requested');
  assert.equal(lastDecision.rab_status, 'rejected');
  assert.equal(lastDecision.project_status, 'waiting_approval');

  const detail = await request(`/api/analyses/${analysis.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.status, 'changes_requested');
  assert.equal(detail.body.data.rab_status, 'rejected');
  assert.equal(detail.body.data.rab_estimate.validation.status, 'rejected');
  assert.equal(detail.body.data.rab_estimate.validation.accepted, false);
  assert.equal(detail.body.data.rab_estimate.total_estimate, totalBefore, 'angka RAB tidak diubah oleh keputusan');
  assert.ok(detail.body.data.audit_trail.length >= analysis.approvals.length + 1);
  const rejectedEvent = detail.body.data.audit_trail.find((event) => event.selected_option === 'reject');
  assert.equal(rejectedEvent.reason, 'Harga belum diverifikasi pemilik.');
  assert.equal(rejectedEvent.payload.option_effect.rab_status, 'rejected');

  const projectDetail = await request(`/api/projects/${project.id}`);
  assert.equal(projectDetail.body.data.status, 'waiting_approval');

  const audit = await request(`/api/analyses/${analysis.id}/audit`);
  assert.equal(audit.status, 200);
  assert.ok(audit.body.data.length >= detail.body.data.audit_trail.length);
});

test('Human-in-the-loop: approval penuh memvalidasi RAB, angka tetap, dan export Excel terbaca kembali', async () => {
  const project = await createProject({ budget_limit: 50000000 });
  await uploadFile(project.id, 'catatan-proyek.txt', 'text/plain', 'Catatan proyek untuk export RAB aktual.');
  const analysis = await runAnalysis(project.id);
  const totalBefore = analysis.rab_estimate.total_estimate;
  const linesBefore = analysis.rab_estimate.lines.length;

  for (const approval of analysis.approvals) {
    const decision = await request(`/api/analyses/${analysis.id}/approvals/${approval.id}/decision`, {
      method: 'POST',
      body: { selected_option: 'approve' },
    });
    assert.equal(decision.status, 200);
  }
  const detail = await request(`/api/analyses/${analysis.id}`);
  assert.equal(detail.body.data.status, 'approved');
  assert.equal(detail.body.data.rab_status, 'approved');
  assert.equal(detail.body.data.rab_estimate.validation.accepted, true);
  assert.equal(detail.body.data.rab_estimate.total_estimate, totalBefore);
  const projectDetail = await request(`/api/projects/${project.id}`);
  assert.equal(projectDetail.body.data.status, 'in_progress');

  const exported = await request(`/api/projects/${project.id}/rab/export`);
  assert.equal(exported.status, 200);
  assert.match(exported.headers.get('content-type'), /spreadsheetml\.sheet/);
  assert.match(exported.headers.get('content-disposition'), /\.xlsx/);
  assert.ok(exported.buffer.length > 1000);

  const zip = new AdmZip(exported.buffer);
  const names = zip.getEntries().map((entry) => entry.entryName);
  assert.ok(names.includes('xl/workbook.xml'));
  const workbook = zip.readAsText('xl/workbook.xml');
  for (const sheet of ['Ringkasan', 'RAB', 'Rekap Bagian', 'Rekap Harga Dasar', 'Temuan', 'Validasi &amp; Riwayat']) {
    assert.ok(workbook.includes(sheet), `sheet ${sheet} ada di workbook`);
  }
  const summary = zip.readAsText('xl/worksheets/sheet1.xml');
  assert.ok(summary.includes(project.name));
  assert.ok(summary.includes('approved'));
  assert.ok(summary.includes(String(totalBefore)), 'total aktual ada di ringkasan');
  assert.ok(summary.includes('catatan-proyek.txt'), 'dokumen konteks tercatat di sumber ringkasan');
  const rabSheet = zip.readAsText('xl/worksheets/sheet2.xml');
  const firstLine = detail.body.data.rab_estimate.lines[0];
  assert.ok(rabSheet.includes(firstLine.wbs_code));
  assert.ok(rabSheet.includes('TOTAL RAB'));
  // Sheet "Rekap Harga Dasar" memuat harga satuan komponen AHSP yang dipakai
  // baris RAB (bahan/upah/alat), termasuk penanda harga yang belum tersedia.
  const hargaDasar = zip.readAsText('xl/worksheets/sheet4.xml');
  assert.ok(hargaDasar.includes('Harga Satuan'));
  const basic = detail.body.data.rab_estimate.basic_prices;
  assert.ok(basic && Array.isArray(basic.items) && basic.items.length > 0, 'rekap harga dasar tersedia');
  const pricedItem = basic.items.find((item) => item.price_available);
  assert.ok(pricedItem && hargaDasar.includes(String(Math.round(pricedItem.harga_satuan))));
  const temuan = zip.readAsText('xl/worksheets/sheet5.xml');
  assert.ok(temuan.includes('Tahun harga belum dicantumkan') || temuan.includes('Total masih sebagian'));
  const riwayat = zip.readAsText('xl/worksheets/sheet6.xml');
  assert.ok(riwayat.includes('decided'));
  assert.ok(riwayat.includes('approved'));

  const byAnalysis = await request(`/api/analyses/${analysis.id}/rab/export`);
  assert.equal(byAnalysis.status, 200);
  assert.ok(byAnalysis.buffer.length > 1000);
  assert.equal(detail.body.data.rab_estimate.lines.length, linesBefore);

  // Proyek tanpa analisis tidak bisa diekspor.
  const emptyProject = await createProject();
  const missing = await request(`/api/projects/${emptyProject.id}/rab/export`);
  assert.equal(missing.status, 404);
  const unauthorized = await request(`/api/projects/${project.id}/rab/export`, { auth: false });
  assert.equal(unauthorized.status, 401);
});

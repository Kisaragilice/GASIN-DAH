#!/usr/bin/env node
/**
 * Evaluasi retrieval untuk DATA PROYEK (RAB gedung sekolah).
 *
 * Berbeda dari `knowledge-eval.mjs` yang menilai kode AHSP nasional, skrip ini
 * menilai apakah angka proyek yang benar benar-benar ditemukan:
 *
 * - value_hit@k   : angka jawaban referensi muncul pada teks hasil retrieval
 * - code_hit@k    : kode harga (B-130) / kode WBS (1.3.5) referensi ditemukan
 * - sheet_hit@k   : sheet sumber (Basic price / volumee / RAB / Parameter) cocok
 * - citation@k    : dokumen yang menyebut nomor baris sumber ikut terambil
 * - rank1_share   : proporsi pertanyaan yang jawabannya di peringkat 1
 *
 * Catatan: nomor baris pada jawaban referensi berasal dari ekstraksi teks sheet
 * sebelumnya dan TIDAK identik dengan nomor baris XLSX asli (sel kosong tidak
 * dihitung). Karena itu baris tidak dipakai sebagai kriteria lulus; skrip hanya
 * mencatat selisihnya sebagai temuan kualitas data.
 *
 * Contoh:
 *   node scripts/knowledge-eval-project.mjs
 *   node scripts/knowledge-eval-project.mjs --dataset ~/qwen-training/dataset/project_knowledge_validation.jsonl
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../src/config.js';
import { createEmbedder } from '../src/knowledge/embedder.js';
import { KnowledgeEngine } from '../src/knowledge/retrieve.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) args[key] = true;
    else { args[key] = next; i += 1; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const datasetPath = path.resolve(
  args.dataset || path.join(os.homedir(), 'qwen-training', 'dataset', 'project_knowledge_validation.jsonl'),
);
const dbPath = args.db ? path.resolve(args.db) : config.knowledge.dbPath;
const outPath = path.resolve(
  args.out || path.join(import.meta.dirname, '..', 'knowledge', 'eval-report-project.json'),
);
const k = Math.min(Math.max(Number(args.k) || 10, 1), 50);

if (!fs.existsSync(datasetPath)) {
  console.error(`[eval-project] dataset tidak ditemukan: ${datasetPath}`);
  process.exit(1);
}

const rows = fs.readFileSync(datasetPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

/** Angka uang Indonesia: "2.114.606,9897" -> 2114606.9897 */
function parseIdNumber(value) {
  // Buang titik akhir kalimat yang ikut tertangkap: "606,9897." -> "606,9897".
  const normalized = String(value).replace(/\s/g, '').replace(/[.,]+$/, (match) =>
    // Pertahankan pemisah desimal yang sah (koma + digit), buang titik kalimat.
    match === ',' ? ',' : '');
  if (/^-?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(normalized)) {
    return Number(normalized.replace(/\./g, '').replace(',', '.'));
  }
  return Number(normalized.replace(',', '.'));
}

/** Kumpulkan nilai yang harus muncul di teks hasil retrieval. */
function expectedFacts(answer) {
  const text = String(answer || '');
  const facts = {
    values: [],
    price_code: (/(?:Kode harga)[:\s]+([A-Z]-\d{3})/.exec(text) || [])[1] || null,
    wbs_code: (/(?:kode WBS)[:\s]+([\d.]+)/i.exec(text) || [])[1] || null,
    sheet: (/sheet\s+(Basic price|volumee|Parameter|Durasi|AHSP)/i.exec(text) || [])[1] || null,
    cited_row: null,
    row_mismatch: null,
    // Jawaban "istilah" berbentuk "<glossary>. Konteks: <pekerjaan>. Sumber: ...".
    glossary: (/^(.+?)\s+Konteks:/i.exec(text) || [])[1]?.trim() || null,
  };
  const rowMatch = /(?:sheet\s+\w+[,\s]+|RAB\s+)(?:baris|kode WBS [\d.]+,\s*baris)\s+(\d+)/i.exec(text);
  if (rowMatch) facts.cited_row = Number(rowMatch[1]);

  // Nilai uang: "Rp2.114.606,9897"; nilai lain: "adalah 2,468 m³", "adalah 26 hari/bulan".
  const money = [...text.matchAll(/Rp\s?([\d][\d.,]*)/g)].map((match) => parseIdNumber(match[1]));
  // "adalah 0,3 OH", "adalah 2,468 m³", "adalah Rp2.114.606,9897"
  const scalar = [...text.matchAll(/adalah\s+(-?\d[\d.,]*)/g)].map((match) => parseIdNumber(match[1]));
  facts.values = [...new Set([...money, ...scalar])].filter((value) => Number.isFinite(value) && value !== 0);
  return facts;
}

function normalizeProse(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Teks glossary referensi benar-benar ada di salah satu hasil? */
function textHasGlossary(results, glossary) {
  if (!glossary) return null;
  const needle = normalizeProse(glossary);
  if (needle.length < 8) return null;
  return results.some((hit) => normalizeProse(hit.text).includes(needle));
}

/** Apakah nilai numerik hadir di teks (toleransi pembulatan 4 desimal). */
function textHasValue(text, target) {
  const candidates = new Set([
    String(target),
    String(Number(target.toFixed(2))),
    String(Number(target.toFixed(4))),
  ]);
  const compact = text.replace(/\.(?=\d{3}\b)/g, '').replace(/,/g, '.');
  for (const candidate of candidates) {
    if (!candidate) continue;
    // Batasi dengan digit agar 397 tidak cocok dengan 3975.
    const pattern = new RegExp(`(?<![\\d.])${candidate.replace('.', '\\.')}(?![\\d])`);
    if (pattern.test(compact)) return true;
  }
  return false;
}

const embedder = await createEmbedder({
  provider: args.provider,
  modelId: args.model,
  modelDir: args['model-dir'],
});
const engine = await KnowledgeEngine.open({ dbPath, embedder });

if (!engine.stats.documents_by_source?.['proyek_sekolah_bandar_lampung']) {
  console.error('[eval-project] indeks tidak memuat data proyek; jalankan knowledge:build tanpa --no-project-data');
  process.exit(1);
}

console.log(`[eval-project] ${rows.length} pertanyaan, k=${k}, provider=${embedder.provider}/${embedder.model}`);

const started = Date.now();
const projectFilters = {
  categories: [
    'project_volume', 'project_price', 'project_ahsp',
    'project_rab', 'project_parameter', 'project_document',
  ],
};

let valueHit = 0;
let valueAt1 = 0;
let codeHit = 0;
let codeScored = 0;
let sheetHit = 0;
let sheetScored = 0;
let glossaryHit = 0;
let glossaryScored = 0;
let citationHit = 0;
let outOfScopeHit = 0;
let unfilteredLeak = 0;
let unfilteredScored = 0;
let scored = 0;
let passed = 0;
// Rincian per jenis pertanyaan: satu angka gabungan menyembunyikan jenis yang
// benar-benar bermasalah.
const byType = new Map();

function classify(question) {
  const q = String(question || '');
  if (/^Berapa harga/i.test(q)) return 'harga';
  if (/^Berapa volume/i.test(q)) return 'volume';
  if (/^Berapa jumlah harga/i.test(q)) return 'rab_jumlah_harga';
  if (/^Berapa jumlah biaya/i.test(q)) return 'rab_komponen';
  if (/^Apa referensi/i.test(q)) return 'referensi_ahsp';
  if (/^Apa koefisien/i.test(q)) return 'koefisien_ahsp';
  if (/^Apa penjelasan istilah/i.test(q)) return 'istilah';
  if (/^Berapa nilai parameter/i.test(q)) return 'parameter';
  if (/^Berapa nilai/i.test(q)) return 'nilai_input';
  return 'lain';
}

function bump(type, pass) {
  if (!byType.has(type)) byType.set(type, { total: 0, pass: 0 });
  const bucket = byType.get(type);
  bucket.total += 1;
  if (pass) bucket.pass += 1;
}
const failures = [];
const rowDiscrepancies = [];

for (const row of rows) {
  const question = row.prompt?.[1]?.content || row.question;
  const answer = row.completion?.[0]?.content || row.answer;
  const facts = expectedFacts(answer);
  const response = await engine.search(question, { limit: k, categories: projectFilters.categories });
  const results = response.results;
  const combined = results.map((hit) => hit.text).join('\n');
  scored += 1;

  const valueFound = facts.values.length
    ? facts.values.some((value) => textHasValue(combined, value))
    : null;
  const valueFoundTop1 = facts.values.length && results[0]
    ? facts.values.some((value) => textHasValue(results[0].text, value))
    : null;
  if (valueFound) valueHit += 1;
  if (valueFoundTop1) valueAt1 += 1;

  const codeFound = facts.price_code
    ? results.some((hit) => hit.metadata?.price_code === facts.price_code)
    : null;
  if (facts.price_code) {
    codeScored += 1;
    if (codeFound) codeHit += 1;
  }

  // Pertanyaan "referensi AHSP"/"istilah" tidak selalu punya angka; nilai
  // rujukannya adalah kode AHSP atau nama pekerjaan yang tepat.
  // Rujukan AHSP pada jawaban RAB tersimpan di metadata.ahsp_note/teks, bukan
  // di work_code (yang berisi kode WBS), jadi periksa keduanya.
  const ahspCode = (/(?:AHSP:|[A-Z]?\d[\d.]+\s*-?)\s*([A-Z]\.?\d[\d.]*)\s/.exec(answer) || [])[1] || null;
  const ahspFound = ahspCode
    ? results.some((hit) => {
      const stripped = ahspCode.replace(/\.$/, '');
      if (String(hit.work_code || '').replace(/\.$/, '') === stripped) return true;
      return String(hit.text || '').includes(stripped);
    })
    : null;

  // WBS code ikut dihitung sebagai "kode ditemukan" untuk pertanyaan volume/RAB.
  const wbsFound = facts.wbs_code
    ? results.some((hit) => hit.work_code === facts.wbs_code)
    : null;

  const sheetFound = facts.sheet
    ? results.some((hit) => String(hit.metadata?.sheet || '').toLowerCase() === facts.sheet.toLowerCase())
    : null;
  if (facts.sheet) {
    sheetScored += 1;
    if (sheetFound) sheetHit += 1;
  }

  const glossaryFound = textHasGlossary(results, facts.glossary);
  if (glossaryFound !== null) {
    glossaryScored += 1;
    if (glossaryFound) glossaryHit += 1;
  }

  const citationFound = results.some((hit) => hit.metadata?.sheet && hit.metadata?.row);
  if (citationFound) citationHit += 1;

  // Pertanyaan proyek TIDAK boleh dijawab dari sumber regulasi/AHSP nasional.
  if (results.some((hit) => !hit.category.startsWith('project_'))) outOfScopeHit += 1;

  // Probe tanpa filter kategori: apakah klien yang lupa memfilter akan mendapat
  // dokumen lintas sumber? Ini mengukur risiko nyata, bukan sekadar filter yang
  // dipasang oleh harness (yang selalu 0 secara struktural).
  const unfiltered = await engine.search(question, { limit: k });
  unfilteredScored += 1;
  if (unfiltered.results.some((hit) => !hit.category.startsWith('project_'))) unfilteredLeak += 1;

  if (facts.cited_row) {
    const match = results.find((hit) => hit.metadata?.row && (
      (facts.price_code && hit.metadata.price_code === facts.price_code)
      || (facts.wbs_code && hit.work_code === facts.wbs_code)
    ));
    if (match && match.metadata.row !== facts.cited_row) {
      rowDiscrepancies.push({
        question,
        expected_row: facts.cited_row,
        actual_row: match.metadata.row,
        delta: match.metadata.row - facts.cited_row,
      });
    }
  }

  const pass = Boolean(valueFound || codeFound || wbsFound || ahspFound || glossaryFound);
  if (pass) passed += 1;
  bump(classify(question), pass);
  if (!pass && failures.length < 25) {
    failures.push({
      question,
      expected_values: facts.values.slice(0, 3),
      expected_price_code: facts.price_code,
      expected_wbs_code: facts.wbs_code,
      top1: results[0] ? {
        id: results[0].id,
        citation: results[0].citation,
        score: results[0].score,
        answerable: response.answerable?.confidence,
      } : null,
    });
  }
}

function round(value) {
  return Math.round(value * 10000) / 10000;
}

const report = {
  generated_at: new Date().toISOString(),
  dataset: { path: datasetPath, rows: rows.length },
  engine: {
    provider: embedder.provider,
    model: embedder.model,
    dim: embedder.dim,
    db_path: dbPath,
    k,
  },
  metrics: {
    value_hit_at_k: round(valueHit / scored),
    value_hit_at_1: round(valueAt1 / scored),
    price_code_hit_at_k: codeScored ? round(codeHit / codeScored) : null,
    sheet_hit_at_k: sheetScored ? round(sheetHit / sheetScored) : null,
    glossary_hit_at_k: glossaryScored ? round(glossaryHit / glossaryScored) : null,
    row_citation_at_k: round(citationHit / scored),
    cross_source_leak: round(outOfScopeHit / scored),
    // Dengan filter kategori terpasang, kebocoran 0 bersifat struktural. Angka
    // kedua mengukur apa yang terjadi bila klien lupa memfilter.
    cross_source_leak_unfiltered: round(unfilteredLeak / (unfilteredScored || 1)),
    // Lulus = angka/kode rujukan ditemukan (definisi yang sama dengan
    // rincian per jenis pertanyaan).
    pass_at_k: round(passed / scored),
    passed,
    evaluated: scored,
  },
  by_question_type: Object.fromEntries(
    [...byType.entries()]
      .sort((a, b) => b[1].total - a[1].total)
      .map(([type, bucket]) => [type, {
        total: bucket.total,
        pass: bucket.pass,
        rate: round(bucket.pass / bucket.total),
      }]),
  ),
  row_reference_discrepancies: {
    note: 'Nomor baris pada jawaban referensi berasal dari ekstraksi teks sheet, bukan baris XLSX asli. Tidak dipakai sebagai kriteria lulus.',
    count: rowDiscrepancies.length,
    sample: rowDiscrepancies.slice(0, 5),
  },
  failures_sample: failures,
  duration_ms: Date.now() - started,
};

engine.close();
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report.metrics, null, 2));
console.log(`[eval-project] laporan ditulis ke ${outPath}`);

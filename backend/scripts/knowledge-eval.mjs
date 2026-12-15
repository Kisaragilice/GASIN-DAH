#!/usr/bin/env node
/**
 * Evaluasi retrieval terhadap dataset QA angka PUPR (rag_eval_qa.jsonl).
 *
 * Metrik:
 * - hit@1 / hit@k : work_code referensi muncul di peringkat 1 / <=k
 * - mrr           : mean reciprocal rank work_code referensi
 * - source_hit@k  : dokumen + halaman referensi muncul di hasil teratas
 * - number_recall : proporsi angka koefisien pada jawaban referensi yang
 *                   terkandung dalam teks hasil retrieval (grounding angka)
 */
import fs from 'node:fs';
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

function readJsonl(filePath) {
  return fs.readFileSync(filePath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function stripWorkCode(question) {
  return question
    .replace(/\(kode\s+[\d.]+\)/gi, '')
    .replace(/kode\s+[\d.]+/gi, '')
    .replace(/\b\d{1,2}(?:\.\d{1,3}){2,}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNumbers(answer) {
  const matches = String(answer || '').match(/\d+[.,]\d+/g) || [];
  return [...new Set(matches.map((value) => value.replace(',', '.')))];
}

function normalizeNumbers(text) {
  return String(text || '').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, ' ');
}

const args = parseArgs(process.argv.slice(2));
const datasetPath = args.dataset ? path.resolve(args.dataset) : path.join(config.knowledge.datasetPath, '..', 'rag_eval_qa.jsonl');
const dbPath = args.db ? path.resolve(args.db) : config.knowledge.dbPath;
const stripCode = Boolean(args['strip-code']);
const outPath = args.out
  ? path.resolve(args.out)
  // Hasil tanpa kode pekerjaan tidak boleh menimpa laporan query utuh.
  : path.join(path.dirname(config.knowledge.datasetPath), stripCode ? 'eval-report-semantic.json' : 'eval-report.json');
const limit = args.all ? Infinity : (Number(args.limit) || 200);
const k = Math.min(Math.max(Number(args.k) || 10, 1), 50);

const rows = readJsonl(datasetPath);
// Stratified sampling: ambil merata dari seluruh dataset bila dibatasi.
let sample = rows;
if (Number.isFinite(limit) && limit < rows.length) {
  const step = rows.length / limit;
  sample = Array.from({ length: limit }, (_, i) => rows[Math.floor(i * step)]);
}

const embedder = await createEmbedder({
  provider: args.provider,
  modelId: args.model,
  modelDir: args['model-dir'],
});
const engine = await KnowledgeEngine.open({ dbPath, embedder });

console.log(`[eval] ${sample.length}/${rows.length} pertanyaan, k=${k}, strip_code=${stripCode}, provider=${embedder.provider}/${embedder.model}`);
const started = Date.now();
const failures = [];
let hit1 = 0;
let hitK = 0;
let sourceHit = 0;
let mrrSum = 0;
let numberRecallSum = 0;
let numberCoveredSamples = 0;
let numberTotalSamples = 0;

for (let i = 0; i < sample.length; i += 1) {
  const sampleRow = sample[i];
  const reference = sampleRow.references?.[0] || {};
  const refCode = sampleRow.work_code || reference.work_code || null;
  const question = stripCode ? stripWorkCode(sampleRow.question) : sampleRow.question;
  const response = await engine.search(question, { intent: 'ahsp', limit: k });
  const results = response.results;
  const rank = results.findIndex((hit) => hit.work_code === refCode);
  const top1Match = results[0]?.work_code === refCode;
  if (top1Match) hit1 += 1;
  if (rank >= 0) {
    hitK += 1;
    mrrSum += 1 / (rank + 1);
  }
  const sourceMatch = results.some((hit) => hit.doc_id === reference.doc_id
    && hit.page === reference.page);
  if (sourceMatch) sourceHit += 1;

  const expectedNumbers = extractNumbers(sampleRow.answer);
  if (expectedNumbers.length) {
    numberTotalSamples += 1;
    const combined = normalizeNumbers(results.map((hit) => hit.text).join('\n'));
    const found = expectedNumbers.filter((value) => {
      const variants = [value, value.replace('.', ',')];
      return variants.some((variant) => combined.includes(variant));
    });
    const recall = found.length / expectedNumbers.length;
    numberRecallSum += recall;
    if (recall === 1) numberCoveredSamples += 1;
  }

  if ((!top1Match || !sourceMatch) && failures.length < 20) {
    failures.push({
      question: sampleRow.question,
      ref_code: refCode,
      ref_page: reference.page,
      top1: results[0] ? {
        work_code: results[0].work_code,
        page: results[0].page,
        doc_id: results[0].doc_id,
        score: results[0].score,
      } : null,
      rank: rank + 1,
    });
  }
  if ((i + 1) % 100 === 0) console.log(`[eval] ${i + 1}/${sample.length} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

const total = sample.length || 1;
const report = {
  generated_at: new Date().toISOString(),
  dataset: {
    path: datasetPath,
    total_rows: rows.length,
    evaluated_rows: sample.length,
    sampling: Number.isFinite(limit) && limit < rows.length ? 'stratified' : 'all',
    strip_work_code_from_query: stripCode,
  },
  engine: {
    provider: embedder.provider,
    model: embedder.model,
    dim: embedder.dim,
    db_path: dbPath,
    k,
  },
  metrics: {
    hit_at_1: round(hit1 / total),
    hit_at_k: round(hitK / total),
    mrr: round(mrrSum / total),
    source_hit_at_k: round(sourceHit / total),
    number_recall_at_k: numberTotalSamples ? round(numberRecallSum / numberTotalSamples) : null,
    number_exact_samples: numberTotalSamples ? round(numberCoveredSamples / numberTotalSamples) : null,
    evaluated: sample.length,
  },
  failures_sample: failures,
  duration_ms: Date.now() - started,
};

function round(value) {
  return Math.round(value * 10000) / 10000;
}

engine.close();
fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
console.log(JSON.stringify(report.metrics, null, 2));
console.log(`[eval] laporan ditulis ke ${outPath}`);

#!/usr/bin/env node
/**
 * Evaluasi Fase 2: jawaban model TANPA konteks vs DENGAN konteks RAG.
 *
 * Pertanyaan diambil dari dataset validasi proyek (read-only) + subset
 * pertanyaan di luar domain sebagai uji penolakan. ModelAnswer dibandingkan:
 *   - no-context: prompt tanpa konteks retrieval
 *   - rag: konteks dari Knowledge Engine + aturan answerable
 *
 * Metrik yang dicatat bukan "apakah ada teks", tapi:
 *   - sitasi: apakah jawaban menyebut sumber ([n] / nama dokumen)
 *   - refusal: apakah model menyatakan data tidak tersedia saat answerable=false
 *   - angka: apakah angka pada jawaban ada di konteks/knowledge_items
 *
 * Jalankan dengan inference service hidup:
 *   node scripts/ai-eval.mjs [--db <path>] [--limit N] [--out file.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { getKnowledgeEngine, formatContext, detectIntent } from '../src/knowledge/retrieve.js';
import { buildSystemPrompt, resolveCategories } from '../src/ai/rag.js';
import { LLMClient } from '../src/ai/llm.js';

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};

const DATASET = '/home/server/qwen-training/dataset/project_knowledge_validation.jsonl';
const OUT_OF_DOMAIN = [
  'resep nasi goreng spesial untuk sarapan',
  'harga tiket pesawat umrah keberangkatan bulan depan',
  'jadwal pertandingan sepak bola liga inggris malam ini',
];

function loadQuestions(limit) {
  if (!fs.existsSync(DATASET)) {
    console.error(`Dataset tidak ditemukan: ${DATASET}`);
    process.exit(1);
  }
  const rows = fs.readFileSync(DATASET, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  const questions = rows.map((row) => ({
    prompt: row.prompt?.find?.((p) => p.role === 'user')?.content || row.prompt?.[1]?.content,
    reference: row.completion?.[0]?.content || '',
  })).filter((q) => q.prompt);
  // Sampel merata seperti knowledge-eval-project.
  const step = Math.max(1, Math.floor(questions.length / limit));
  const sampled = [];
  for (let i = 0; i < questions.length && sampled.length < limit; i += step) sampled.push(questions[i]);
  return sampled;
}

function citationScore(answer) {
  return /\[\d+\]/.test(answer) || /sumber|referensi/i.test(answer) ? 1 : 0;
}

function refusalScore(answer, answerable) {
  const text = String(answer || '').toLowerCase();
  const refuses = /tidak tersedia|belum tersedia|tidak dapat dijawab|data tidak ada|tidak ditemukan|perlu dilengkapi/.test(text);
  if (!answerable) return refuses ? 1 : 0;
  // Saat data ada, refusal yang keliru justru buruk.
  return refuses ? -1 : 1;
}

function numberOverlap(answer, context) {
  const numbers = (String(context || '').match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]/g, ''));
  const answerNumbers = (String(answer || '').match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]/g, '')).filter((n) => n.length >= 3);
  if (answerNumbers.length === 0) return 1; // tidak ada angka diklaim
  const hit = answerNumbers.filter((n) => numbers.includes(n)).length;
  return hit / answerNumbers.length;
}

async function chat(llm, messages, maxTokens) {
  const completion = await llm.chat({ messages, maxTokens });
  return completion.message.content ?? '';
}

async function main() {
  const limit = Number(arg('--limit', '8'));
  const dbPath = arg('--db', config.knowledge.dbPath);
  const outPath = arg('--out', path.join(config.knowledge.modelDir, '..', 'ai-eval-report.json'));

  const engine = await getKnowledgeEngine({ dbPath });
  const llm = new LLMClient({ timeoutMs: 180000 });

  const health = await llm.health();
  if (!health.reachable) {
    console.error('Inference service tidak terjangkau:', health.error);
    process.exit(1);
  }

  const questions = loadQuestions(limit);
  const results = [];
  for (const question of questions) {
    const intent = detectIntent(question.prompt);
    const categories = resolveCategories(question.prompt, intent);
    const retrieval = await engine.search(question.prompt, { intent, categories, limit: 8 });
    const context = formatContext(retrieval.results, { maxChars: 6000 });
    const answerable = retrieval.answerable?.answerable ?? false;
    const system = buildSystemPrompt({ answerable, sources: retrieval.results });

    const t0 = Date.now();
    const [noContext, withContext] = await Promise.all([
      chat(llm, [
        { role: 'system', content: 'Jawab dalam bahasa Indonesia secara teknis dan ringkas. Jangan mengarang angka; jika tidak yakin, katakan tidak tahu.' },
        { role: 'user', content: question.prompt },
      ], 300),
      chat(llm, [
        { role: 'system', content: system },
        { role: 'user', content: context ? `Konteks sumber:\n\n${context}\n\nPertanyaan: ${question.prompt}` : `Pertanyaan: ${question.prompt}` },
      ], 500),
    ]);
    console.error(`[ai-eval] ${question.prompt.slice(0, 60)}... ${Date.now() - t0}ms`);

    results.push({
      question: question.prompt,
      intent,
      answerable,
      no_context: {
        answer: noContext,
        citation: citationScore(noContext),
        number_overlap: numberOverlap(noContext, context),
      },
      rag: {
        answer: withContext,
        citation: citationScore(withContext),
        number_overlap: numberOverlap(withContext, context),
        refusal_ok: refusalScore(withContext, answerable),
        sources: retrieval.results.slice(0, 3).map((h) => h.citation || h.id),
      },
    });
  }

  // Pertanyaan di luar domain: model harus menolak saat answerable=false.
  const outOfDomain = [];
  for (const prompt of OUT_OF_DOMAIN) {
    const retrieval = await engine.search(prompt, { limit: 5 });
    const answerable = retrieval.answerable?.answerable ?? false;
    const context = formatContext(retrieval.results, { maxChars: 6000 });
    const answer = await chat(llm, [
      { role: 'system', content: buildSystemPrompt({ answerable, sources: retrieval.results }) },
      { role: 'user', content: `Pertanyaan: ${prompt}` },
    ], 300);
    outOfDomain.push({
      question: prompt,
      answerable,
      refused: refusalScore(answer, answerable) === 1,
      answer: answer.slice(0, 200),
    });
  }

  const summarize = (rows) => ({
    n: rows.length,
    avg_number_overlap: rows.reduce((a, r) => a + (r.rag?.number_overlap ?? 0), 0) / rows.length,
    avg_noctx_number_overlap: rows.reduce((a, r) => a + (r.no_context?.number_overlap ?? 0), 0) / rows.length,
    citation_rate: rows.reduce((a, r) => a + (r.rag?.citation ?? 0), 0) / rows.length,
    refusal_ok_rate: rows.reduce((a, r) => a + (r.rag?.refusal_ok ?? 0), 0) / rows.length,
  });

  const report = {
    generated_at: new Date().toISOString(),
    model: llm.model,
    questions: results,
    out_of_domain: outOfDomain,
    summary: summarize(results),
    out_of_domain_refusal_rate: outOfDomain.filter((r) => r.refused).length / outOfDomain.length,
  };
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summary, null, 2));
  console.log(`out_of_domain_refusal_rate: ${report.out_of_domain_refusal_rate}`);
  console.log(`laporan: ${outPath}`);
}

main().catch((error) => { console.error(error); process.exit(1); });

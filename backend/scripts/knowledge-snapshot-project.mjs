#!/usr/bin/env node
/**
 * Buat snapshot dataset proyek (RAB gedung sekolah) menjadi JSONL yang ikut
 * di-commit, sehingga build indeks/Docker tidak perlu folder training di host.
 *
 * Sumber (read-only, tidak diubah):
 *   ~/qwen-training/dataset/raw/RAB.xlsx
 *   ~/qwen-training/dataset/preprocessed_docs_v2.jsonl  (teks PDF + OCR)
 *
 * Contoh:
 *   node scripts/knowledge-snapshot-project.mjs
 *   node scripts/knowledge-snapshot-project.mjs --source-dir /path/dataset --out knowledge/project_knowledge.jsonl
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readWorkbook, readWorkbookProperties } from '../src/knowledge/xlsx.js';
import { parseProjectWorkbook, PROJECT_SOURCE } from '../src/knowledge/project.js';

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
const sourceDir = path.resolve(
  args['source-dir'] || path.join(os.homedir(), 'qwen-training', 'dataset'),
);
const outPath = path.resolve(
  args.out || path.join(import.meta.dirname, '..', 'knowledge', 'project_knowledge.jsonl'),
);

const xlsxPath = path.join(sourceDir, 'raw', 'RAB.xlsx');
const preprocessedPath = path.join(sourceDir, 'preprocessed_docs_v2.jsonl');

if (!fs.existsSync(xlsxPath)) {
  console.error(`[project] RAB.xlsx tidak ditemukan: ${xlsxPath}`);
  process.exit(1);
}

console.log(`[project] membaca ${xlsxPath}`);
const sheets = readWorkbook(xlsxPath);
const properties = readWorkbookProperties(xlsxPath);
console.log(`[project] sheet: ${[...sheets.keys()].map((name) => `${name}(${sheets.get(name).length})`).join(', ')}`);

// PDF DED dan OCR WBS diambil dari hasil preprocessing yang sudah ada.
let pdfText = null;
let ocrText = null;
if (fs.existsSync(preprocessedPath)) {
  const rows = fs.readFileSync(preprocessedPath, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
  pdfText = rows.find((row) => row.kind === 'pdf')?.text || null;
  ocrText = rows.find((row) => row.kind === 'image')?.text || null;
  console.log(`[project] PDF DED: ${pdfText ? 'ya' : 'tidak'}, OCR WBS: ${ocrText ? 'ya' : 'tidak'}`);
} else {
  console.warn(`[project] ${preprocessedPath} tidak ada; halaman PDF/OCR dilewati`);
}

const result = parseProjectWorkbook(sheets, {
  pdfText,
  ocrText,
  sourceFiles: { pdf: 'Detail-Engeering-Desain.pdf', ocr: 'Work-Breakdown-Structure.jpeg' },
});

const manifest = {
  source: xlsxPath,
  workbook_properties: properties,
  source_meta: PROJECT_SOURCE,
  counts: result.counts,
  totals: result.totals,
  documents: result.documents.length,
  items: result.items.length,
};

// Baris pertama adalah manifest, sisanya dokumen. Satu file agar snapshot
// tidak bisa terpisah dari asalnya saat di-commit.
const lines = [JSON.stringify({ kind: 'manifest', ...manifest })];
for (const doc of result.documents) lines.push(JSON.stringify({ kind: 'document', ...doc }));
for (const item of result.items) lines.push(JSON.stringify({ kind: 'item', ...item }));
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');

console.log(JSON.stringify({
  out: outPath, ...result.counts, documents: result.documents.length, items: result.items.length,
}, null, 2));
console.log(JSON.stringify(result.totals, null, 2));
console.log(`[project] properti workbook: ${JSON.stringify(properties)}`);

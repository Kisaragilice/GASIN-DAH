import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const repoRoot = path.resolve(backendRoot, '..');

// .env backend diutamakan, lalu .env di root repo.
dotenv.config({ path: path.join(backendRoot, '.env') });
dotenv.config({ path: path.join(repoRoot, '.env') });

const num = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const env = process.env.NODE_ENV || 'development';
const jwtSecret = process.env.JWT_SECRET || 'dev-secret-ganti-di-produksi';

// Jangan pernah diam-diam memakai secret pengembangan di produksi.
if (env === 'production' && (!process.env.JWT_SECRET || jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET wajib diisi minimal 32 karakter saat NODE_ENV=production');
}

export const config = {
  env,
  isProduction: env === 'production',
  port: num(process.env.PORT, 4000),
  appOrigin: process.env.APP_ORIGIN || '*',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  databasePath: process.env.DATABASE_PATH || path.join(backendRoot, 'data', 'rumah-tumbuh.db'),
  uploadDir: process.env.UPLOAD_DIR || path.join(backendRoot, 'uploads'),
  uploadMaxBytes: num(process.env.UPLOAD_MAX_BYTES, 10 * 1024 * 1024),

  knowledge: {
    // Vector + FTS index SQLite terpisah dari database aplikasi agar bisa
    // dibangun ulang tanpa menyentuh data proyek.
    dbPath: process.env.KNOWLEDGE_DB_PATH || path.join(backendRoot, 'data', 'knowledge.db'),
    datasetPath: process.env.KNOWLEDGE_DATASET || path.join(backendRoot, 'knowledge', 'rag_knowledge.jsonl'),
    // Snapshot data proyek (RAB sekolah) — di-commit, dibaca langsung saat build.
    projectDatasetPath: process.env.KNOWLEDGE_PROJECT_DATASET ?? path.join(backendRoot, 'knowledge', 'project_knowledge.jsonl'),
    manifestPath: process.env.KNOWLEDGE_MANIFEST || path.join(backendRoot, 'knowledge', 'source-manifest.json'),
    modelId: process.env.EMBEDDING_MODEL || 'Xenova/multilingual-e5-small',
    modelDir: process.env.KNOWLEDGE_MODEL_DIR || path.join(backendRoot, 'models'),
    provider: process.env.EMBEDDING_PROVIDER || 'auto', // auto | local | hash
    batchSize: num(process.env.EMBEDDING_BATCH_SIZE, 8),
    defaultTopK: num(process.env.KNOWLEDGE_TOP_K, 8),
    maxTopK: 50,
  },

  ai: {
    baseUrl: (process.env.AI_BASE_URL || 'http://192.168.100.67:1234/v1').replace(/\/+$/, ''),
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'qwen3.5-4b',
    temperature: num(process.env.AI_TEMPERATURE, 0.2),
    maxTokens: num(process.env.AI_MAX_TOKENS, 1200),
    // GPU 8 GB (RX 6600 XT, gfx1032) menghasilkan ±10 token/detik. Default
    // lama 60 s memutus narasi yang wajar; 180 s memberi ruang untuk ±1.700
    // token termasuk prompt.
    timeoutMs: num(process.env.AI_TIMEOUT_MS, 180000),
    // Narasi dibatasi 6 kalimat: 220 token cukup dan memotong waktu generasi
    // dari ±2 menit menjadi ±20 s.
    narrationMaxTokens: num(process.env.AI_NARRATION_MAX_TOKENS, 220),
    narrationTimeoutMs: num(process.env.AI_NARRATION_TIMEOUT_MS, 180000),
    maxSteps: num(process.env.AI_MAX_STEPS, 3),
    // Batas total analisis harus menampung 4 narasi berurutan (±25-40 s
    // masing-masing) ditambah perhitungan deterministik.
    analysisBudgetMs: num(process.env.ANALYSIS_BUDGET_MS, 300000),
    mode: process.env.AGENT_MODE || 'auto', // auto | deterministic
    costInputPer1M: num(process.env.AI_COST_INPUT_PER_1M, 0),
    costOutputPer1M: num(process.env.AI_COST_OUTPUT_PER_1M, 0),
  },
};

export const paths = { backendRoot, repoRoot };

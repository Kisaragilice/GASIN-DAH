import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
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
let jwtSecret = process.env.JWT_SECRET || '';

// Produksi wajib punya secret ≥32 karakter. Bila pengguna menjalankan
// `docker compose up -d` tanpa menyalin .env, buat sekali secara acak dan
// simpan di direktori database (volume) agar sesi login tetap stabil antar
// restart. Nilai lama/terlalu pendek diperlakukan sama.
if (env === 'production' && jwtSecret.length < 32) {
  const dataDir = path.dirname(path.resolve(process.env.DATABASE_PATH || path.join(backendRoot, 'data', 'rumah-tumbuh.db')));
  const secretFile = path.join(dataDir, '.jwt-secret');
  try {
    if (fs.existsSync(secretFile)) {
      jwtSecret = fs.readFileSync(secretFile, 'utf8').trim();
    }
    if (jwtSecret.length < 32) {
      jwtSecret = randomBytes(32).toString('hex');
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(secretFile, jwtSecret, { mode: 0o600 });
    }
    console.warn(`[config] JWT_SECRET tidak diisi; memakai secret tersimpan di ${secretFile}. Isi JWT_SECRET di backend/.env untuk produksi.`);
  } catch (error) {
    throw new Error('JWT_SECRET wajib diisi minimal 32 karakter saat NODE_ENV=production');
  }
} else if (!jwtSecret) {
  jwtSecret = 'dev-secret-ganti-di-produksi';
}

export const config = {
  env,
  isProduction: env === 'production',
  port: num(process.env.PORT, 4000),
  appOrigin: process.env.APP_ORIGIN || '*',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // Email admin bootstrap (dipisah koma). Akun yang mendaftar/masuk dengan
  // email ini dipromosikan menjadi admin; tidak pernah terekspos ke publik.
  adminEmails: (process.env.ADMIN_EMAILS || '')
    .split(',').map((value) => value.trim().toLowerCase()).filter(Boolean),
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
    // Status mode runtime inference (ditulis start-inference.sh ke volume
    // bersama): CPU-only atau GPU (Vulkan).
    runtimeStatusPath: process.env.INFERENCE_STATUS_PATH || path.join(backendRoot, 'data', 'inference-runtime.json'),

    // Tahap 3 — antrean & kuota AI per pengguna.
    // Satu GPU 8 GB hanya sanggup satu generasi sekaligus, jadi antrean
    // default menjalankan 1 permintaan dan menahan sisanya.
    queueConcurrency: Math.max(1, num(process.env.AI_QUEUE_CONCURRENCY, 1)),
    queueMaxPending: Math.max(0, num(process.env.AI_QUEUE_MAX_PENDING, 20)),
    queueTimeoutMs: num(process.env.AI_QUEUE_TIMEOUT_MS, 420000),
    // Batas permintaan AI per pengguna per hari (waktu UTC). 0 = tanpa batas.
    dailyLimitUser: Math.max(0, num(process.env.AI_DAILY_LIMIT_USER, 30)),
    // Akun demo selalu tanpa batas (lihat quotaLimitForRole).
    dailyLimitDemo: 0,
    dailyLimitAdmin: Math.max(0, num(process.env.AI_DAILY_LIMIT_ADMIN, 0)),
  },

  engineering: {
    // Solver OpenSeesPy berjalan di service Docker Compose terpisah (CPU).
    solverUrl: (process.env.ENGINEERING_SOLVER_URL || 'http://127.0.0.1:7000').replace(/\/+$/, ''),
    solverTimeoutMs: num(process.env.ENGINEERING_SOLVER_TIMEOUT_MS, 180000),
    healthTimeoutMs: num(process.env.ENGINEERING_SOLVER_HEALTH_TIMEOUT_MS, 5000),
  },
};

export const paths = { backendRoot, repoRoot };

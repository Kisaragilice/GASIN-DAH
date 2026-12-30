import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

let db;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  student_id TEXT,
  institution TEXT,
  level TEXT,
  is_verified INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'user',
  avatar TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  progress INTEGER NOT NULL DEFAULT 0,
  budget_limit INTEGER,
  land_info TEXT NOT NULL DEFAULT '{}',
  building_requirements TEXT NOT NULL DEFAULT '{}',
  latest_analysis_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS project_steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL CHECK (step_number BETWEEN 1 AND 4),
  data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, step_number)
);

CREATE TABLE IF NOT EXISTS analysis_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  mode TEXT NOT NULL DEFAULT 'auto',
  progress INTEGER NOT NULL DEFAULT 0,
  confidence_score REAL,
  summary TEXT,
  zonations TEXT,
  rab_estimate TEXT,
  timeline TEXT,
  optimization TEXT,
  qa_report TEXT,
  feasibility TEXT,
  cost_tracking TEXT,
  error TEXT,
  -- Status validasi manusia atas RAB (Tahap 2). Angka RAB tidak diubah oleh
  -- keputusan manusia; kolom ini hanya menyatakan apakah RAB boleh dipakai.
  rab_status TEXT NOT NULL DEFAULT 'unvalidated',
  rab_validated_at TEXT,
  rab_validated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  documents_context TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS agent_executions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  analysis_id INTEGER NOT NULL REFERENCES analysis_results(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent_name TEXT NOT NULL,
  agent_label TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  progress INTEGER NOT NULL DEFAULT 0,
  mode TEXT,
  reasoning TEXT,
  output TEXT,
  tokens_input INTEGER NOT NULL DEFAULT 0,
  tokens_output INTEGER NOT NULL DEFAULT 0,
  cost REAL NOT NULL DEFAULT 0,
  error TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  executed_at TEXT
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  analysis_id INTEGER REFERENCES analysis_results(id) ON DELETE CASCADE,
  execution_id INTEGER REFERENCES agent_executions(id) ON DELETE CASCADE,
  agent_name TEXT,
  tool_name TEXT NOT NULL,
  arguments TEXT NOT NULL DEFAULT '{}',
  result TEXT,
  status TEXT NOT NULL DEFAULT 'ok',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  analysis_id INTEGER NOT NULL REFERENCES analysis_results(id) ON DELETE CASCADE,
  execution_id INTEGER REFERENCES agent_executions(id) ON DELETE SET NULL,
  decision_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  options TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'pending',
  selected_option TEXT,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS project_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_type TEXT,
  file_size INTEGER,
  uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
  extraction_status TEXT NOT NULL DEFAULT 'pending',
  extraction_error TEXT,
  extracted_text TEXT,
  extracted_chars INTEGER NOT NULL DEFAULT 0,
  extracted_at TEXT
);

-- Jejak audit keputusan manusia (approval, penolakan, revisi). Tidak pernah
-- dihapus saat approval diubah; setiap aksi menambah baris baru.
CREATE TABLE IF NOT EXISTS approval_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  analysis_id INTEGER REFERENCES analysis_results(id) ON DELETE CASCADE,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  approval_id INTEGER REFERENCES approvals(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  decision_type TEXT,
  from_status TEXT,
  to_status TEXT,
  selected_option TEXT,
  reason TEXT,
  payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS materials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT 'nasional'
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  material_name TEXT NOT NULL,
  supplier_name TEXT NOT NULL,
  unit_price INTEGER NOT NULL,
  location TEXT NOT NULL DEFAULT 'nasional',
  lead_days INTEGER NOT NULL DEFAULT 3
);

-- Tahap 3: jejak setiap permintaan AI (kuota harian, antrean, monitoring).
CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  label TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  project_id INTEGER,
  queued_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT,
  wait_ms INTEGER,
  duration_ms INTEGER,
  tokens_input INTEGER NOT NULL DEFAULT 0,
  tokens_output INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  meta TEXT NOT NULL DEFAULT '{}'
);

-- Tahap 3: log aktivitas & error sistem untuk dashboard admin.
CREATE TABLE IF NOT EXISTS system_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL DEFAULT 'info',
  category TEXT NOT NULL DEFAULT 'system',
  message TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  request_id TEXT,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Tahap 4: denah per lantai. Data geometri ruang disimpan sebagai JSON
-- (satu dokumen per lantai) agar mudah divalidasi Zod dan dipakai bersama
-- oleh visualisasi SVG (denah 2D) maupun 3D.
CREATE TABLE IF NOT EXISTS project_floors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floor_index INTEGER NOT NULL CHECK (floor_index >= 1),
  width_m REAL,
  depth_m REAL,
  rooms TEXT NOT NULL DEFAULT '[]',
  is_custom INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (project_id, floor_index)
);

-- Record Engineering Engine (persisted, versioned). Satu baris per revision
-- hasil pipeline/desain; record lama tetap tersedia sebagai riwayat. Signature
-- geometri dipakai untuk mendeteksi record stale saat denah berubah.
CREATE TABLE IF NOT EXISTS project_engineering_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'requires_data',
  geometry_signature TEXT NOT NULL,
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  source TEXT NOT NULL DEFAULT 'pipeline',
  input TEXT NOT NULL DEFAULT '{}',
  specifications TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL DEFAULT '{}',
  analysis TEXT,
  design TEXT NOT NULL DEFAULT '{}',
  bridge TEXT NOT NULL DEFAULT '{}',
  metadata TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (project_id, revision)
);

CREATE INDEX IF NOT EXISTS idx_engineering_records_project ON project_engineering_records(project_id, revision DESC);

-- Input engineering proyek yang disimpan pengguna (bahan, penampang,
-- tumpuan, beban, parameter desain). Satu baris per proyek; dipakai pipeline
-- sebagai input eksplisit dan untuk mendeteksi record stale saat parameter
-- berubah. Tidak ada nilai default yang dikarang saat kolom masih kosong.
CREATE TABLE IF NOT EXISTS project_engineering_inputs (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  input TEXT NOT NULL DEFAULT '{}',
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, queued_at);
CREATE INDEX IF NOT EXISTS idx_ai_usage_status ON ai_usage(status, id);
CREATE INDEX IF NOT EXISTS idx_system_logs_time ON system_logs(id DESC);
CREATE INDEX IF NOT EXISTS idx_system_logs_level ON system_logs(level, id DESC);
CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
CREATE INDEX IF NOT EXISTS idx_analysis_project ON analysis_results(project_id);
CREATE INDEX IF NOT EXISTS idx_analysis_status ON analysis_results(status);
CREATE INDEX IF NOT EXISTS idx_agent_analysis ON agent_executions(analysis_id);
CREATE INDEX IF NOT EXISTS idx_tool_analysis ON tool_calls(analysis_id);
CREATE INDEX IF NOT EXISTS idx_tool_execution ON tool_calls(execution_id);
CREATE INDEX IF NOT EXISTS idx_approval_analysis ON approvals(analysis_id);
CREATE INDEX IF NOT EXISTS idx_approval_status ON approvals(status);
CREATE INDEX IF NOT EXISTS idx_files_project ON project_files(project_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_approval_events_analysis ON approval_events(analysis_id, id);
CREATE INDEX IF NOT EXISTS idx_approval_events_project ON approval_events(project_id, id);
`;

/**
 * Migrasi kolom untuk database yang dibuat sebelum Tahap 2/4. `CREATE TABLE IF
 * NOT EXISTS` tidak menambah kolom pada tabel lama, jadi kolom baru diperiksa
 * lewat PRAGMA table_info lalu ditambahkan dengan ALTER TABLE.
 */
const COLUMN_MIGRATIONS = [
  ['analysis_results', 'rab_status', "TEXT NOT NULL DEFAULT 'unvalidated'"],
  ['analysis_results', 'rab_validated_at', 'TEXT'],
  ['analysis_results', 'rab_validated_by', 'INTEGER'],
  ['analysis_results', 'documents_context', 'TEXT'],
  ['project_files', 'extraction_status', "TEXT NOT NULL DEFAULT 'pending'"],
  ['project_files', 'extraction_error', 'TEXT'],
  ['project_files', 'extracted_text', 'TEXT'],
  ['project_files', 'extracted_chars', 'INTEGER NOT NULL DEFAULT 0'],
  ['project_files', 'extracted_at', 'TEXT'],
  // Foto profil kustom (maks 5 MB, beberapa format gambar).
  ['users', 'avatar', 'TEXT'],
  // Tahap 4: DB dev sempat dibuat dengan skema project_floors awal.
  ['project_floors', 'ceiling_height_m', 'REAL'],
  // Deteksi stale record engineering saat parameter input berubah.
  ['project_engineering_records', 'input_signature', 'TEXT'],
];

function migrateColumns(database) {
  for (const [table, column, ddl] of COLUMN_MIGRATIONS) {
    const columns = database.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((entry) => entry.name === column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }
}

const MATERIALS = [
  ['Semen Portland 50 kg', 'sak', 65000, 'struktur'],
  ['Pasir Beton', 'm3', 250000, 'struktur'],
  ['Batu Split', 'm3', 300000, 'struktur'],
  ['Besi Beton 10 mm', 'batang', 95000, 'struktur'],
  ['Beton Ready Mix K-250', 'm3', 950000, 'struktur'],
  ['Beton Ready Mix K-300', 'm3', 1050000, 'struktur'],
  ['Bata Merah', 'buah', 1200, 'finishing'],
  ['Keramik 60x60', 'm2', 85000, 'finishing'],
  ['Cat Tembok', 'pail', 350000, 'finishing'],
  ['Gypsum Board', 'lembar', 75000, 'finishing'],
  ['Kusen Aluminium', 'm2', 450000, 'finishing'],
  ['Atap Metal', 'm2', 120000, 'atap'],
  ['Baja Ringan', 'm2', 45000, 'atap'],
  ['Kayu Kaso', 'batang', 18000, 'struktur'],
];

const SUPPLIERS = [
  ['Semen Portland 50 kg', 'Toko Bangunan Jaya', 63500, 'Bogor', 2],
  ['Semen Portland 50 kg', 'Mitra Material', 65000, 'Bogor', 1],
  ['Semen Portland 50 kg', 'Sumber Rejeki', 62000, 'Bogor', 4],
  ['Besi Beton 10 mm', 'Baja Nusantara', 92000, 'Bogor', 3],
  ['Besi Beton 10 mm', 'Toko Bangunan Jaya', 95000, 'Bogor', 2],
  ['Besi Beton 10 mm', 'Mitra Material', 97500, 'Bogor', 1],
  ['Bata Merah', 'Bata Cikarang', 1150, 'Bogor', 5],
  ['Bata Merah', 'Mitra Material', 1200, 'Bogor', 2],
  ['Bata Merah', 'Sumber Rejeki', 1220, 'Bogor', 3],
  ['Beton Ready Mix K-250', 'Adhimix', 940000, 'Bogor', 2],
  ['Beton Ready Mix K-250', 'Holcim', 965000, 'Bogor', 2],
  ['Beton Ready Mix K-300', 'Adhimix', 1040000, 'Bogor', 2],
  ['Beton Ready Mix K-300', 'Holcim', 1075000, 'Bogor', 2],
];

export function getDb() {
  if (!db) initDb();
  return db;
}

export function initDb() {
  if (db) return db;

  if (config.databasePath !== ':memory:') {
    fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
  }
  db = new DatabaseSync(config.databasePath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  // Menyeimbangkan durability dan throughput untuk beban demo satu server.
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrateColumns(db);
  seed(db);
  recoverStaleAnalyses(db);
  return db;
}

/**
 * Tandai analisis yang tertinggal `running`/`queued` sebagai gagal.
 *
 * Antrean AI berjalan in-process: bila server restart (deploy, crash, OOM)
 * saat analisis berjalan, baris `analysis_results` tetap `running` selamanya
 * sehingga bilah progres di UI berputar tanpa akhir. Di sini semua baris
 * non-final dinilai yatim, karena baru dipanggil saat proses start dan belum
 * ada worker yang memegangnya. Keputusan ini transparan (`error` diisi), bukan
 * dihapus, agar riwayat pengguna tetap utuh.
 */
function recoverStaleAnalyses(database) {
  database.prepare(
    `UPDATE analysis_results
     SET status = 'failed',
         progress = 100,
         error = COALESCE(NULLIF(error, ''), 'Analisis terhenti karena server dimulai ulang. Jalankan ulang analisis.'),
         completed_at = COALESCE(completed_at, datetime('now'))
     WHERE status IN ('queued', 'running')`
  ).run();
}

function seed(database) {
  const materialCount = database.prepare('SELECT COUNT(*) AS n FROM materials').get().n;
  if (materialCount === 0) {
    const insert = database.prepare(
      'INSERT INTO materials (name, unit, unit_price, category, location) VALUES (?, ?, ?, ?, ?)'
    );
    for (const [name, unit, price, category] of MATERIALS) {
      insert.run(name, unit, price, category, 'nasional');
    }
  }

  const supplierCount = database.prepare('SELECT COUNT(*) AS n FROM suppliers').get().n;
  if (supplierCount === 0) {
    const insert = database.prepare(
      'INSERT INTO suppliers (material_name, supplier_name, unit_price, location, lead_days) VALUES (?, ?, ?, ?, ?)'
    );
    for (const row of SUPPLIERS) insert.run(...row);
  }

  const userCount = database.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (userCount === 0) {
    const hash = bcrypt.hashSync('demo123', 10);
    const result = database.prepare(
      `INSERT INTO users (name, email, password_hash, student_id, institution, level, is_verified, role)
       VALUES (?, ?, ?, ?, ?, ?, 1, 'demo')`
    ).run('Ari Ramadhan', 'demo@rumahtumbuh.ai', hash, 'G6401201001', 'IPB University', 'Mahasiswa');

    const project = database.prepare(
      `INSERT INTO projects (user_id, name, location, status, progress, budget_limit, land_info, building_requirements)
       VALUES (?, ?, ?, 'in_progress', 55, 450000000, ?, ?)`
    ).run(
      result.lastInsertRowid,
      'Rumah Minimalis 2 Lantai',
      'Bogor, Jawa Barat',
      JSON.stringify({ length: 12, width: 10, area: 120, location: 'Bogor, Jawa Barat' }),
      JSON.stringify({ floors: 2, bedrooms: 3, bathrooms: 2, style: 'Minimalis', quality: 'standar', extra_rooms: ['Musholla'] })
    );

    database.prepare(
      `INSERT INTO project_steps (project_id, step_number, data) VALUES (?, 1, ?)`
    ).run(project.lastInsertRowid, JSON.stringify({ length: 12, width: 10, location: 'Bogor, Jawa Barat', floors: 2 }));
  }

  // Migrasi akun demo lama (dibuat sebelum Tahap 3 dengan role 'user').
  database.prepare(
    `UPDATE users SET role = 'demo' WHERE lower(email) = 'demo@rumahtumbuh.ai' AND role = 'user'`
  ).run();

  // Promosikan email admin yang dikonfigurasi lewat ADMIN_EMAILS.
  if (config.adminEmails.length > 0) {
    const promote = database.prepare(`UPDATE users SET role = 'admin' WHERE lower(email) = ? AND role != 'admin'`);
    for (const email of config.adminEmails) promote.run(email);
  }
}

export function closeDb() {
  if (db) {
    db.close();
    db = undefined;
  }
}

/**
 * Menjalankan sekumpulan penulisan dalam satu transaksi. Jika callback
 * melempar error, seluruh perubahan di-rollback sehingga status turunan
 * (approval, proyek, notifikasi) tidak pernah setengah jadi.
 */
export function transaction(fn) {
  const database = getDb();
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    try { database.exec('ROLLBACK'); } catch { /* transaksi mungkin sudah berakhir */ }
    throw error;
  }
}

export function resetDbForTests() {
  closeDb();
  initDb();
}

// Dipakai Knowledge Engine untuk mengindeks katalog harga bawaan tanpa
// bergantung pada database aplikasi yang sudah berjalan.
export { MATERIALS as SEED_MATERIALS, SUPPLIERS as SEED_SUPPLIERS };

// Jalankan langsung: node src/db.js --seed
if (process.argv[1] && process.argv[1].endsWith('db.js')) {
  initDb();
  const count = (table) => getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  console.log(`Database siap: ${config.databasePath}`);
  console.log(`users=${count('users')} projects=${count('projects')} materials=${count('materials')}`);
}

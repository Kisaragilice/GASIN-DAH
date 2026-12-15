/**
 * Penyimpanan Knowledge Engine di SQLite (node:sqlite):
 * - knowledge_documents : metadata + teks sumber
 * - knowledge_fts       : indeks FTS5 (BM25) untuk pencarian leksikal
 * - knowledge_vectors   : vektor dense (Float32 BLOB) untuk cosine similarity
 * - knowledge_meta      : versi skema, provider/model embedding, statistik
 *
 * Satu file SQLite menjadi "vector database" lokal yang portabel; tidak
 * memerlukan layanan eksternal dan cocok dengan arsitektur backend saat ini.
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeText } from './embedder.js';

const SCHEMA_VERSION = 1;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS knowledge_documents (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  category TEXT NOT NULL,
  doc_id TEXT,
  doc_title TEXT,
  regulation_number TEXT,
  year INTEGER,
  page INTEGER,
  table_index INTEGER,
  work_code TEXT,
  work_title TEXT,
  work_unit TEXT,
  location TEXT,
  source TEXT,
  source_url TEXT,
  text TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}',
  content_hash TEXT,
  embedded_with TEXT,
  dim INTEGER
);

CREATE INDEX IF NOT EXISTS idx_kdoc_category ON knowledge_documents(category);
CREATE INDEX IF NOT EXISTS idx_kdoc_type ON knowledge_documents(type);
CREATE INDEX IF NOT EXISTS idx_kdoc_doc ON knowledge_documents(doc_id);
CREATE INDEX IF NOT EXISTS idx_kdoc_work_code ON knowledge_documents(work_code);
CREATE INDEX IF NOT EXISTS idx_kdoc_year ON knowledge_documents(year);
CREATE INDEX IF NOT EXISTS idx_kdoc_location ON knowledge_documents(location);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  id UNINDEXED,
  work_code,
  work_title,
  text,
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS knowledge_vectors (
  doc_id TEXT PRIMARY KEY REFERENCES knowledge_documents(id) ON DELETE CASCADE,
  dim INTEGER NOT NULL,
  vector BLOB NOT NULL,
  norm REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Butir terstruktur: angka yang sudah dipisah dari teks dokumen sehingga tool
-- deterministik tidak perlu mem-parsing teks bebas.
CREATE TABLE IF NOT EXISTS knowledge_items (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  source_doc_id TEXT NOT NULL,
  sheet TEXT,
  sheet_row INTEGER,
  work_code TEXT,
  price_code TEXT,
  name TEXT NOT NULL,
  unit TEXT,
  value REAL,
  attributes TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_kitem_category ON knowledge_items(category);
CREATE INDEX IF NOT EXISTS idx_kitem_sheet ON knowledge_items(sheet);
CREATE INDEX IF NOT EXISTS idx_kitem_work_code ON knowledge_items(work_code);
CREATE INDEX IF NOT EXISTS idx_kitem_price_code ON knowledge_items(price_code);
CREATE INDEX IF NOT EXISTS idx_kitem_name ON knowledge_items(name);
`;

export function ensureDirForFile(filePath) {
  if (filePath === ':memory:') return;
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
}

export function removeStoreFiles(dbPath) {
  if (dbPath === ':memory:') return;
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    fs.rmSync(dbPath + suffix, { force: true });
  }
}

export function openStore(dbPath, { readOnly = false } = {}) {
  ensureDirForFile(dbPath);
  const db = new DatabaseSync(dbPath);
  if (readOnly) {
    db.exec('PRAGMA query_only = ON;');
  } else {
    db.exec('PRAGMA journal_mode = DELETE;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA foreign_keys = ON;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  return db;
}

export function initSchema(db) {
  db.exec(SCHEMA);
  const version = db.prepare("SELECT value FROM knowledge_meta WHERE key = 'schema_version'").get();
  if (!version) {
    db.prepare("INSERT INTO knowledge_meta (key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
  }
}

/**
 * Tulis seluruh indeks ke file baru. Dokumen, FTS, dan vektor ditulis dalam
 * satu transaksi agar indeks tidak pernah setengah jadi.
 */
export function writeIndex(dbPath, { documents, vectors, items = [], meta = {} }) {
  removeStoreFiles(dbPath);
  const db = openStore(dbPath);
  try {
    db.exec('PRAGMA synchronous = OFF;');
    initSchema(db);
    const insertDoc = db.prepare(`
      INSERT INTO knowledge_documents (
        id, type, category, doc_id, doc_title, regulation_number, year, page,
        table_index, work_code, work_title, work_unit, location, source,
        source_url, text, metadata, content_hash, embedded_with, dim
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFts = db.prepare(
      'INSERT INTO knowledge_fts (id, work_code, work_title, text) VALUES (?, ?, ?, ?)'
    );
    const insertVector = db.prepare(
      'INSERT INTO knowledge_vectors (doc_id, dim, vector, norm) VALUES (?, ?, ?, ?)'
    );

    db.exec('BEGIN');
    for (let i = 0; i < documents.length; i += 1) {
      const doc = documents[i];
      const vector = vectors[i];
      if (!vector) throw new Error(`Vektor untuk dokumen ${doc.id} tidak ada`);
      const dim = vector.length;
      insertDoc.run(
        doc.id, doc.type, doc.category, doc.doc_id, doc.doc_title,
        doc.regulation_number, doc.year, doc.page, doc.table_index,
        doc.work_code, doc.work_title, doc.work_unit, doc.location,
        doc.source, doc.source_url, doc.text,
        JSON.stringify(doc.metadata || {}), doc.content_hash || null,
        meta.embedding_model || null, dim
      );
      insertFts.run(doc.id, doc.work_code || '', doc.work_title || '', doc.text || '');
      insertVector.run(doc.id, dim, Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength), 1);
    }
    const insertItem = db.prepare(`
      INSERT INTO knowledge_items (
        id, category, source_doc_id, sheet, sheet_row,
        work_code, price_code, name, unit, value, attributes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of items) {
      insertItem.run(
        item.id, item.category, item.source_doc_id, item.sheet ?? null,
        item.sheet_row ?? null, item.work_code ?? null, item.price_code ?? null,
        item.name, item.unit ?? null, item.value ?? null,
        JSON.stringify(item.attributes || {}),
      );
    }
    const insertMeta = db.prepare(
      'INSERT INTO knowledge_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
    );
    for (const [key, value] of Object.entries(meta)) {
      insertMeta.run(key, typeof value === 'string' ? value : JSON.stringify(value));
    }
    insertMeta.run('indexed_at', new Date().toISOString());
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw error;
  } finally {
    db.close();
  }
}

export function readMeta(db) {
  const rows = db.prepare('SELECT key, value FROM knowledge_meta').all();
  const meta = {};
  for (const row of rows) {
    try { meta[row.key] = JSON.parse(row.value); } catch { meta[row.key] = row.value; }
  }
  return meta;
}

export function getStats(db) {
  const total = db.prepare('SELECT COUNT(*) AS n FROM knowledge_documents').get().n;
  const byCategory = db.prepare(
    'SELECT category, COUNT(*) AS n FROM knowledge_documents GROUP BY category ORDER BY category'
  ).all();
  const byDoc = db.prepare(
    'SELECT doc_id, COUNT(*) AS n FROM knowledge_documents GROUP BY doc_id ORDER BY n DESC'
  ).all();
  const byType = db.prepare(
    'SELECT type, COUNT(*) AS n FROM knowledge_documents GROUP BY type ORDER BY n DESC'
  ).all();
  const years = db.prepare(
    'SELECT DISTINCT year FROM knowledge_documents WHERE year IS NOT NULL ORDER BY year'
  ).all().map((row) => row.year);
  const items = db.prepare('SELECT COUNT(*) AS n FROM knowledge_items').get().n;
  const itemsByCategory = db.prepare(
    'SELECT category, COUNT(*) AS n FROM knowledge_items GROUP BY category ORDER BY category'
  ).all();
  const locations = db.prepare(
    'SELECT DISTINCT location FROM knowledge_documents WHERE location IS NOT NULL ORDER BY location'
  ).all().map((row) => row.location);
  return {
    documents: total,
    categories: Object.fromEntries(byCategory.map((row) => [row.category, row.n])),
    documents_by_source: Object.fromEntries(byDoc.map((row) => [row.doc_id, row.n])),
    types: Object.fromEntries(byType.map((row) => [row.type, row.n])),
    years,
    locations,
    items,
    items_by_category: Object.fromEntries(itemsByCategory.map((row) => [row.category, row.n])),
  };
}

export function getDocument(db, id) {
  const row = db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id);
  return row ? hydrateDocument(row) : null;
}

export function hydrateDocument(row) {
  if (!row) return null;
  let metadata = {};
  try { metadata = JSON.parse(row.metadata || '{}'); } catch { metadata = {}; }
  return {
    id: row.id,
    type: row.type,
    category: row.category,
    doc_id: row.doc_id,
    doc_title: row.doc_title,
    regulation_number: row.regulation_number,
    year: row.year,
    page: row.page,
    table_index: row.table_index,
    work_code: row.work_code,
    work_title: row.work_title,
    work_unit: row.work_unit,
    location: row.location,
    source: row.source,
    source_url: row.source_url,
    text: row.text,
    metadata,
    content_hash: row.content_hash,
    embedded_with: row.embedded_with,
    dim: row.dim,
  };
}

export function loadAllVectors(db) {
  const rows = db.prepare('SELECT doc_id, dim, vector, norm FROM knowledge_vectors').all();
  const vectors = new Map();
  for (const row of rows) {
    const buf = Buffer.from(row.vector);
    const dim = row.dim;
    if (buf.byteLength < dim * 4) continue;
    const vector = new Float32Array(dim);
    for (let i = 0; i < dim; i += 1) vector[i] = buf.readFloatLE(i * 4);
    vectors.set(row.doc_id, { vector, dim, norm: row.norm });
  }
  return vectors;
}

/* ------------------------------------------------------------------ */
/* Filter + FTS                                                        */
/* ------------------------------------------------------------------ */

function normalizeFilterValue(value) {
  if (value === undefined || value === null || value === '') return null;
  return String(value).trim();
}

export function buildFilterClause(filters = {}, alias = 'd') {
  const clauses = [];
  const params = [];
  const add = (sql, value) => { clauses.push(sql); params.push(value); };

  const category = normalizeFilterValue(filters.category);
  if (category) add(`${alias}.category = ?`, category);
  const type = normalizeFilterValue(filters.type);
  if (type) add(`${alias}.type = ?`, type);
  const docId = normalizeFilterValue(filters.docId ?? filters.doc_id);
  if (docId) add(`${alias}.doc_id = ?`, docId);
  const workCode = normalizeFilterValue(filters.workCode ?? filters.work_code);
  if (workCode) add(`${alias}.work_code = ?`, workCode);
  const year = normalizeFilterValue(filters.year);
  if (year) add(`${alias}.year = ?`, Number(year));
  const location = normalizeFilterValue(filters.location);
  if (location) add(`lower(${alias}.location) = lower(?)`, location);

  if (filters.categories?.length) {
    clauses.push(`${alias}.category IN (${filters.categories.map(() => '?').join(',')})`);
    params.push(...filters.categories);
  }
  return { sql: clauses.length ? `AND ${clauses.join(' AND ')}` : '', params };
}

export function buildFtsQuery(query) {
  const tokens = normalizeText(query).split(' ')
    .filter((token) => token.length > 1 && !/^\d+$/.test(token))
    .slice(0, 24);
  const unique = [...new Set(tokens)];
  if (!unique.length) return null;
  return unique.map((token) => {
    const safe = token.replace(/"/g, '');
    return safe.length >= 4 ? `"${safe}"*` : `"${safe}"`;
  }).join(' OR ');
}

export function searchLexical(db, query, { filters = {}, limit = 50 } = {}) {
  const ftsQuery = buildFtsQuery(query);
  if (!ftsQuery) return [];
  const where = buildFilterClause(filters, 'd');
  const sql = `
    SELECT d.*, bm25(knowledge_fts) AS bm25_score
    FROM knowledge_fts
    JOIN knowledge_documents d ON d.id = knowledge_fts.id
    WHERE knowledge_fts MATCH ? ${where.sql}
    ORDER BY bm25_score ASC
    LIMIT ?
  `;
  try {
    return db.prepare(sql).all(ftsQuery, ...where.params, limit);
  } catch {
    return [];
  }
}

/**
 * Lookup kode pekerjaan persis. Mencakup AHSP nasional DAN AHSP proyek:
 * membatasi ke 'ahsp_coefficient' membuat kode berawalan huruf ("A.4.6.1.6")
 * atau berformat item ("A.5.1.1 14") tidak pernah bisa ditemukan.
 */
const AHSP_CATEGORIES = ['ahsp_coefficient', 'project_ahsp'];

export function findExactWorkCode(db, code, { limit = 5 } = {}) {
  return db.prepare(`
    SELECT * FROM knowledge_documents
    WHERE category IN (${AHSP_CATEGORIES.map(() => '?').join(', ')})
      AND lower(work_code) = lower(?)
    -- Urutan deterministik: dokumen AHSP nasional dulu, lalu varian dasar
    -- sebelum +10%, agar "dokumen pertama" tidak bergantung urutan rowid.
    ORDER BY category ASC, COALESCE(json_extract(metadata, '$.variant'), '') ASC, id ASC
    LIMIT ?
  `).all(...AHSP_CATEGORIES, String(code || '').trim(), limit);
}

export function findWorkCodePrefix(db, prefix, { limit = 20 } = {}) {
  return db.prepare(`
    SELECT * FROM knowledge_documents
    WHERE category IN (${AHSP_CATEGORIES.map(() => '?').join(', ')})
      AND work_code LIKE ? || '%'
    ORDER BY work_code ASC
    LIMIT ?
  `).all(...AHSP_CATEGORIES, String(prefix || '').trim(), limit);
}

export function listCategories(db) {
  return db.prepare('SELECT category, COUNT(*) AS n FROM knowledge_documents GROUP BY category').all();
}

/* ------------------------------------------------------------------ */
/* Butir terstruktur                                                   */
/* ------------------------------------------------------------------ */

/**
 * Butir terstruktur = angka yang sudah dipisah dari teks (volume, harga,
 * koefisien, durasi, parameter). Agen dan tool deterministik harus membaca
 * angka dari sini, bukan dengan mem-parsing teks bebas: hanya angka di tabel
 * ini yang boleh masuk perhitungan RAB.
 *
 * Pencarian tetap memakai `knowledge_documents`; tabel ini hanya menyimpan
 * nilai yang siap dipakai ulang.
 */
export function searchItems(db, {
  category, sheet, workCode, priceCode, name, limit = 20, offset = 0,
} = {}) {
  const clauses = [];
  const params = [];
  if (category) { clauses.push('category = ?'); params.push(category); }
  if (sheet) { clauses.push('sheet = ?'); params.push(sheet); }
  if (workCode) { clauses.push('work_code = ?'); params.push(workCode); }
  if (priceCode) { clauses.push('price_code = ?'); params.push(priceCode); }
  if (name) { clauses.push('lower(name) LIKE ?'); params.push(`%${String(name).toLowerCase()}%`); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    SELECT * FROM knowledge_items ${where}
    ORDER BY sheet, sheet_row
    LIMIT ? OFFSET ?
  `).all(...params, Math.min(Math.max(Number(limit) || 20, 1), 500), Math.max(Number(offset) || 0, 0));
  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    sheet: row.sheet,
    sheet_row: row.sheet_row,
    work_code: row.work_code,
    price_code: row.price_code,
    name: row.name,
    unit: row.unit,
    value: row.value,
    attributes: safeParseJson(row.attributes),
    source_doc_id: row.source_doc_id,
  }));
}

function safeParseJson(value) {
  try { return JSON.parse(value || '{}'); } catch { return {}; }
}

/**
 * Retrieval hybrid: dense cosine (embedding) + FTS5 BM25, filter metadata,
 * intent-aware ranking, dan lookup kode pekerjaan AHSP.
 */
import fs from 'node:fs';
import { config } from '../config.js';
import { createEmbedder, normalizeText } from './embedder.js';
import {
  buildFilterClause, findExactWorkCode, findWorkCodePrefix, getDocument, getStats,
  hydrateDocument, loadAllVectors, openStore, readMeta, searchLexical,
} from './store.js';

export class KnowledgeNotReadyError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'KnowledgeNotReadyError';
    this.code = 'KNOWLEDGE_NOT_READY';
    this.status = 503;
    this.details = details;
  }
}

export const INTENTS = ['general', 'planning', 'ahsp', 'cost', 'technical', 'project'];

const CATEGORY_PRIOR = {
  general: {},
  planning: { regulation: 1.08, project: 1.05, reference_table: 1.02 },
  // Intent AHSP harus memprioritaskan item koefisien, bukan halaman daftar isi
  // AHSP yang teksnya juga memuat banyak nama pekerjaan.
  ahsp: { ahsp_coefficient: 1.15, reference_table: 1.03, regulation: 0.98, price: 0.97, project_ahsp: 1.06 },
  cost: { price: 1.1, project_price: 1.08, project_rab: 1.06, ahsp_coefficient: 1.08, regulation: 1.01, project: 1.0 },
  technical: { regulation: 1.09, reference_table: 1.04, ocr_reference: 1.01 },
};

/**
 * Kode pekerjaan pada dataset ada tiga bentuk:
 *   1.1.1.1            (AHSP nasional)
 *   A.2.2.1.9          (AHSP dengan awalan huruf)
 *   A.5.1.1 14         (penomoran per item di sheet proyek)
 * Ketiganya harus dikenali untuk lookup kode persis; tanpa itu pertanyaan
 * "koefisien X untuk pekerjaan A.4.6.1.6" jatuh ke pencarian teks bebas.
 */
const WORK_CODE_RE = /\b(?:[A-Za-z]\.)?\d{1,2}(?:\.\d{1,3}){2,}(?:\s\d{1,3})?\b/;

export function detectIntent(query, requested) {
  if (requested && INTENTS.includes(requested)) return requested;
  const text = normalizeText(query);
  // Kata kunci yang hanya masuk akal untuk data proyek (WBS, sheet, RAB proyek).
  if (/(wbs|volume|basic price|rab proyek|sheet|baris ke|kode harga|durasi bagian)/.test(text)) return 'project';
  if (WORK_CODE_RE.test(String(query || ''))) return 'ahsp';
  if (/(harga|biaya|rab|anggaran|upah|material|inflasi|supplier|hemat)/.test(text)) return 'cost';
  if (/(syarat|standar|persyaratan|mutu|keselamatan|k3|sni|pemeriksaan|pengujian|komplain)/.test(text)) return 'technical';
  if (/(tata ruang|zonasi|kdb|klb|kdh|denah|ruang|luas|lantai|tapak)/.test(text)) return 'planning';
  if (/(ahsp|koefisien|tenaga kerja|bahan|peralatan|kode pekerjaan)/.test(text)) return 'ahsp';
  return 'general';
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function citationFor(doc) {
  const parts = [];
  if (doc.doc_title) parts.push(doc.doc_title);
  else if (doc.source) parts.push(doc.source);
  if (doc.page) parts.push(`hlm. ${doc.page}`);
  if (doc.table_index !== null && doc.table_index !== undefined) parts.push(`tabel ${doc.table_index + 1}`);
  if (doc.work_code) parts.push(`kode ${doc.work_code}`);
  return parts.join(', ');
}

function snippet(text, query, size = 260) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= size) return normalized;
  const tokens = normalizeText(query).split(' ').filter((token) => token.length > 3);
  const lower = normalized.toLowerCase();
  let index = -1;
  for (const token of tokens) {
    index = lower.indexOf(token);
    if (index >= 0) break;
  }
  if (index < 0) return normalized.slice(0, size) + '…';
  const start = Math.max(0, index - Math.floor(size / 3));
  const end = Math.min(normalized.length, start + size);
  return `${start > 0 ? '…' : ''}${normalized.slice(start, end)}${end < normalized.length ? '…' : ''}`;
}

const PROJECT_CATEGORIES = new Set([
  'project_volume', 'project_price', 'project_ahsp', 'project_rab',
  'project_parameter', 'project_document',
]);

/**
 * Keterangan kesegaran data harga. Tanpa ini, harga seed dan harga proyek
 * tampil setara padahal tahun berlakunya tidak diketahui.
 */
export function dataCurrencyFor(doc) {
  const metadata = doc.metadata || {};
  const isProject = PROJECT_CATEGORIES.has(doc.category);
  const isPrice = ['price', 'project_price', 'project_rab', 'project_ahsp'].includes(doc.category);
  if (!isPrice) {
    return {
      kind: 'reference',
      price_status: null,
      year: doc.year ?? null,
      note: isProject ? 'data proyek referensi' : null,
    };
  }
  const status = metadata.price_status || (doc.year ? 'declared' : 'unknown');
  return {
    kind: isProject ? 'project_price_reference' : 'catalog_price',
    price_status: status,
    year: doc.year ?? null,
    location: doc.location ?? null,
    currency: metadata.currency || 'IDR',
    note: status === 'unknown'
      ? 'tahun harga tidak tercatat; jangan dianggap harga terkini'
      : null,
  };
}

function hydrateHit(row, { query, dense, lexical, fused, categoryPrior, exact }) {
  const doc = hydrateDocument(row);
  if (!doc) return null;
  return {
    id: doc.id,
    category: doc.category,
    type: doc.type,
    doc_id: doc.doc_id,
    doc_title: doc.doc_title,
    regulation_number: doc.regulation_number,
    year: doc.year,
    page: doc.page,
    table_index: doc.table_index,
    work_code: doc.work_code,
    work_title: doc.work_title,
    work_unit: doc.work_unit,
    location: doc.location,
    source: doc.source,
    source_url: doc.source_url,
    citation: citationFor(doc),
    snippet: snippet(doc.text, query),
    text: doc.text,
    metadata: doc.metadata,
    data_currency: dataCurrencyFor(doc),
    score: Math.round(fused * 10000) / 10000,
    score_breakdown: {
      dense: dense === null || dense === undefined ? null : Math.round(dense * 10000) / 10000,
      lexical: lexical === null || lexical === undefined ? null : Math.round(lexical * 10000) / 10000,
      category_prior: categoryPrior,
      exact_work_code: Boolean(exact),
    },
  };
}

export class KnowledgeEngine {
  constructor({ dbPath, embedder }) {
    this.dbPath = dbPath;
    this.embedder = embedder;
    this.db = null;
    this.meta = {};
    this.stats = null;
    this.vectors = null;
    this.openedAt = null;
    this.indexedDim = null;
  }

  static async open(options = {}) {
    const dbPath = options.dbPath ?? config.knowledge.dbPath;
    if (!fs.existsSync(dbPath)) {
      throw new KnowledgeNotReadyError(
        'Indeks pengetahuan belum dibangun',
        { db_path: dbPath, hint: 'jalankan: npm run knowledge:build' }
      );
    }
    const embedder = options.embedder || await createEmbedder(options.embedderOptions || {});
    const engine = new KnowledgeEngine({ dbPath, embedder });
    engine.db = openStore(dbPath, { readOnly: true });
    engine.meta = readMeta(engine.db);
    engine.stats = getStats(engine.db);
    engine.indexedDim = Number(engine.meta.embedding_dim) || null;
    engine.openedAt = new Date().toISOString();
    return engine;
  }

  get provider() { return this.embedder.provider; }
  get model() { return this.embedder.model; }
  get dim() { return this.embedder.dim; }

  /**
   * Indeks dibangun dengan embedding 384 dim, tetapi runtime bisa jatuh ke
   * provider hash (512 dim) bila model lokal hilang. Memaksa cosine antar
   * dimensi berbeda menghasilkan skor palsu, jadi dense dimatikan dan hanya
   * pencarian leksikal yang dipakai. Status harus melaporkan ketidakcocokan ini.
   */
  dimsCompatible() {
    return !this.indexedDim || !this.dim || this.indexedDim === this.dim;
  }

  ensureVectors() {
    if (!this.vectors) this.vectors = loadAllVectors(this.db);
    return this.vectors;
  }

  publicStatus() {
    return {
      ready: true,
      documents: this.stats?.documents ?? 0,
      items: this.stats?.items ?? 0,
      categories: this.stats?.categories || {},
      embedding: { provider: this.provider, model: this.model, dim: this.dim },
      indexed_at: this.meta.indexed_at || null,
      vector_index: {
        indexed_dim: this.indexedDim,
        query_dim: this.dim,
        compatible: this.dimsCompatible(),
      },
    };
  }

  status() {
    return {
      ready: true,
      db_path: this.dbPath,
      embedding: { provider: this.provider, model: this.model, dim: this.dim },
      indexed_at: this.meta.indexed_at || null,
      dataset: this.meta.dataset || null,
      stats: this.stats,
      categories: Object.keys(this.stats?.categories || {}),
      vector_index: {
        indexed_dim: this.indexedDim,
        query_dim: this.dim,
        compatible: this.dimsCompatible(),
      },
    };
  }

  async search(query, options = {}) {
    const text = String(query || '').trim();
    const intent = detectIntent(text, options.intent);
    const limit = clamp(Number(options.limit) || config.knowledge.defaultTopK, 1, config.knowledge.maxTopK);
    const filters = {
      category: options.category,
      type: options.type,
      docId: options.docId ?? options.doc_id,
      year: options.year,
      location: options.location,
      categories: options.categories,
    };
    const workCode = String(options.workCode ?? options.work_code ?? '').trim();
    if (workCode) filters.workCode = workCode;

    const candidateLimit = Math.max(limit * 6, 60);
    const lexicalRows = text ? searchLexical(this.db, text, { filters, limit: candidateLimit }) : [];
    const codeFromQuery = workCode || (String(text).match(WORK_CODE_RE)?.[0] || null);
    const exactRows = codeFromQuery ? findExactWorkCode(this.db, codeFromQuery, { limit: candidateLimit }) : [];
    const prefixRows = (codeFromQuery && !exactRows.length)
      ? findWorkCodePrefix(this.db, codeFromQuery, { limit: 5 })
      : [];

    const denseScores = new Map();
    if (text && this.vectorsSupported()) {
      const [queryVector] = await this.embedder.embed([text], { type: 'query' });
      const vectors = this.ensureVectors();
      const allowed = this.allowedIds(filters);
      for (const [id, entry] of vectors) {
        if (allowed && !allowed.has(id)) continue;
        if (entry.dim !== queryVector.length) continue;
        let score = 0;
        for (let i = 0; i < entry.dim; i += 1) score += queryVector[i] * entry.vector[i];
        denseScores.set(id, score);
      }
    }
    const denseTop = [...denseScores.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, candidateLimit);

    const bm25Values = lexicalRows.map((row) => row.bm25_score);
    const minBm25 = bm25Values.length ? Math.min(...bm25Values) : 0;
    const maxBm25 = bm25Values.length ? Math.max(...bm25Values) : 0;
    const lexicalScores = new Map();
    lexicalRows.forEach((row) => {
      const normalized = maxBm25 === minBm25 ? 1 : 1 - ((row.bm25_score - minBm25) / (maxBm25 - minBm25));
      lexicalScores.set(row.id, normalized);
    });

    // Kandidat = gabungan dense, lexical, exact code, prefix code.
    const rowsById = new Map();
    for (const row of [...lexicalRows, ...exactRows, ...prefixRows]) rowsById.set(row.id, row);

    const missingIds = [
      ...denseTop.map(([id]) => id),
      ...exactRows.map((row) => row.id),
      ...prefixRows.map((row) => row.id),
    ].filter((id) => !rowsById.has(id));
    for (const id of new Set(missingIds)) {
      const row = this.db.prepare('SELECT * FROM knowledge_documents WHERE id = ?').get(id);
      if (row) rowsById.set(id, row);
    }

    const denseRank = new Map(denseTop.map(([id], index) => [id, index + 1]));
    const lexicalRank = new Map(lexicalRows.map((row, index) => [row.id, index + 1]));
    const exactIds = new Set(exactRows.map((row) => row.id));
    const prior = CATEGORY_PRIOR[intent] || {};
    const denseWeight = 0.6;
    const lexicalWeight = 0.4;

    const hits = [];
    for (const [id, row] of rowsById) {
      const dense = denseScores.has(id) ? clamp(denseScores.get(id), 0, 1) : null;
      const lexical = lexicalScores.has(id) ? lexicalScores.get(id) : null;
      const hasDenseRank = denseRank.has(id);
      const hasLexicalRank = lexicalRank.has(id);
      let fused = 0;
      let densePart = 0;
      let lexicalPart = 0;
      if (hasDenseRank) {
        densePart = denseWeight * (1 / (10 + denseRank.get(id)));
        fused += densePart;
      }
      if (hasLexicalRank) {
        lexicalPart = lexicalWeight * (1 / (10 + lexicalRank.get(id)));
        fused += lexicalPart;
      }
      // Skor dasar RRF kecil; tambahkan komponen dense/lexical ternormalisasi
      // agar urutan tetap informatif dan skor mudah dibaca.
      fused += (dense ?? 0) * 0.25 + (lexical ?? 0) * 0.15;
      if (exactIds.has(id)) fused += 0.35;
      const categoryPrior = prior[row.category] || 1;
      fused *= categoryPrior;
      hits.push(hydrateHit(row, {
        query: text,
        dense,
        lexical,
        fused,
        categoryPrior,
        exact: exactIds.has(id),
      }));
    }

    let results = hits.filter(Boolean).sort((a, b) => b.score - a.score);
    // Deduplikasi kategori+tema yang identik (mis. halaman dan tabel yang sama).
    const seen = new Set();
    results = results.filter((hit) => {
      const key = `${hit.category}:${hit.doc_id}:${hit.page}:${hit.table_index}:${hit.work_code || ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const final = results.slice(0, limit);
    return {
      query: text,
      intent,
      filters: cleanFilters({ ...filters, workCode }),
      count: final.length,
      results: final,
      answerable: assessAnswerable(final, {
        denseAvailable: this.vectorsSupported(),
        query: text,
      }),
      engine: { provider: this.provider, model: this.model, dim: this.dim },
    };
  }

  vectorsSupported() {
    return Boolean(this.embedder)
      && !this.embedder.disabled
      && this.dimsCompatible();
  }

  allowedIds(filters = {}) {
    // Filter SQL sudah diterapkan pada lexical; untuk dense kita perlu set id.
    const { sql, params } = buildFilterClause(filters);
    if (!sql) return null;
    const rows = this.db.prepare(`SELECT id FROM knowledge_documents d WHERE 1 = 1 ${sql}`).all(...params);
    return new Set(rows.map((row) => row.id));
  }

  getDocument(id) {
    return getDocument(this.db, id);
  }

  lookupWorkCode(code, { includeDocuments = true } = {}) {
    const exact = findExactWorkCode(this.db, code, { limit: 10 });
    if (!exact.length) {
      const prefix = findWorkCodePrefix(this.db, code, { limit: 10 });
      if (!prefix.length) return { work_code: code, found: false, matches: [] };
      return {
        work_code: code,
        found: false,
        prefix_matches: prefix.map((row) => ({
          id: row.id,
          work_code: row.work_code,
          work_title: row.work_title,
          doc_title: row.doc_title,
          page: row.page,
        })),
        matches: [],
      };
    }
    const documents = exact.map(hydrateDocument);
    const primary = documents[0];
    // Dokumen proyek sudah membawa komponen terstruktur di metadata (hasil
    // parser XLSX). Teksnya memakai pemisah " | " tanpa awalan pipa, sehingga
    // parser markdown tidak akan menemukan komponen; metadata adalah sumbernya.
    const components = primary.metadata?.components
      ? primary.metadata.components
      : parseAhspText(primary.text);
    return {
      work_code: primary.work_code,
      work_title: primary.work_title,
      work_unit: primary.work_unit || null,
      found: true,
      source: {
        id: primary.id,
        category: primary.category,
        doc_id: primary.doc_id,
        doc_title: primary.doc_title,
        regulation_number: primary.regulation_number,
        year: primary.year,
        page: primary.page,
        table_index: primary.table_index,
        location: primary.location,
        variant: primary.metadata?.variant || null,
        price_status: primary.metadata?.price_status || null,
        source_url: primary.source_url,
        citation: citationFor(primary),
      },
      // Kode yang sama bisa muncul di AHSP nasional dan AHSP proyek, serta pada
      // varian harga dasar dan +10%. Daftar ini membuat ambiguitas terlihat,
      // bukan tersembunyi di balik pemilihan "dokumen pertama".
      matches: exact.map((row) => {
        const doc = hydrateDocument(row);
        return {
          id: doc.id,
          category: doc.category,
          variant: doc.metadata?.variant || null,
          doc_title: doc.doc_title,
          page: doc.page,
          table_index: doc.table_index,
          location: doc.location,
        };
      }),
      components,
      documents: includeDocuments ? documents.map((doc) => ({
        id: doc.id,
        page: doc.page,
        doc_title: doc.doc_title,
        variant: doc.metadata?.variant || null,
        text: doc.text,
      })) : undefined,
    };
  }

  close() {
    try { this.db?.close(); } catch { /* ignore */ }
    this.db = null;
    this.vectors = null;
  }
}

/** Token pencarian yang bermakna (tanpa stopword umum). */
const ANSWER_STOPWORDS = new Set([
  'dan', 'atau', 'yang', 'untuk', 'dengan', 'dari', 'pada', 'dalam', 'adalah', 'ini', 'itu',
  'sebagai', 'oleh', 'akan', 'tidak', 'juga', 'serta', 'ke', 'di', 'per', 'the', 'of', 'to',
  'berapa', 'apa', 'apakah', 'nilai', 'jumlah',
]);

function answerTokens(query) {
  return normalizeText(query).split(' ')
    .filter((token) => token.length > 2 && !ANSWER_STOPWORDS.has(token));
}

/**
 * Proporsi kata bermakna dari pertanyaan yang benar-benar muncul di teks hasil.
 *
 * Skor leksikal BM25 di `search()` dinormalisasi min-maks di dalam kumpulan
 * hasil, sehingga hasil yang sama sekali tidak relevan tetap mendapat nilai 1.
 * Ukuran ini absolut: pertanyaan "resep nasi goreng" tidak memuat kata apa pun
 * dari indeks konstruksi, jadi cakupannya ~0.
 */
export function queryCoverage(query, results = []) {
  const tokens = answerTokens(query);
  if (!tokens.length) return { ratio: null, matched: 0, total: 0 };
  const haystack = normalizeText(results.map((hit) => `${hit.work_title || ''} ${hit.text || ''}`).join(' '));
  const present = new Set(haystack.split(' '));
  const matched = tokens.filter((token) => present.has(token)).length;
  return { ratio: matched / tokens.length, matched, total: tokens.length };
}

/**
 * Ambang di bawah ini menandai bahwa hasil teratas belum tentu menjawab
 * pertanyaan. Tanpa sinyal ini, retrieval selalu tampak berhasil dan model di
 * atasnya akan mengarang jawaban dari sumber yang tidak relevan.
 */
// e5-small memampatkan cosine ke rentang sempit: dokumen yang tidak relevan
// pun > 0.75. Ambang "high" harus di atas ekor itu, bukan di tengahnya.
const ANSWERABLE_DENSE_MIN = 0.87;
const ANSWERABLE_LEXICAL_MIN = 0.35;
const ANSWERABLE_SCORE_MIN = 0.12;
const ANSWERABLE_COVERAGE_MIN = 0.6;

/**
 * Pertanyaan yang menuntut harga "saat ini" tidak boleh dijawab dengan harga
 * yang tahun berlakunya tidak tercatat. Ini pembeda antara kategori
 * "data ditemukan" dan "data ditemukan tetapi sudah kedaluwarsa/tidak pasti".
 */
const CURRENT_PRICE_RE = /\b(saat ini|sekarang|terkini|terbaru|tahun ini|bulan ini|minggu ini|hari ini|current|latest)\b/;

function hasCurrentPriceIntent(query) {
  return CURRENT_PRICE_RE.test(normalizeText(query));
}

function isPriceResult(hit) {
  return ['price', 'project_price', 'project_rab', 'project_ahsp'].includes(hit?.category);
}

function hasDeclaredPriceYear(hit) {
  const status = hit?.data_currency?.price_status ?? hit?.metadata?.price_status;
  const year = hit?.data_currency?.year ?? hit?.year ?? hit?.metadata?.year;
  return status === 'declared' && Number.isFinite(Number(year));
}

/**
 * @returns {{answerable: boolean, confidence: 'high'|'medium'|'low'|'none', reason: string,
 *            top_score: number|null, signals: object}}
 */
export function assessAnswerable(results, { denseAvailable = true, query = '' } = {}) {
  if (!results.length) {
    return {
      answerable: false,
      confidence: 'none',
      reason: 'Tidak ada dokumen yang cocok dengan pertanyaan pada indeks pengetahuan.',
      top_score: null,
      signals: { dense: null, lexical: null, coverage: null },
    };
  }
  const top = results[0];
  const dense = top.score_breakdown?.dense ?? null;
  const lexical = top.score_breakdown?.lexical ?? null;
  const exactCode = Boolean(top.score_breakdown?.exact_work_code);
  const coverage = queryCoverage(query, results);
  const signals = {
    dense,
    lexical,
    exact_work_code: exactCode,
    coverage: coverage.ratio,
    top_score: top.score,
  };

  // Harga "saat ini" hanya boleh dianggap terjawab bila ada harga dengan tahun
  // berlaku yang dinyatakan. Katalog seed dan harga proyek menyimpan
  // price_status='unknown', sehingga tidak boleh tampil sebagai harga terkini.
  const priceHits = results.filter(isPriceResult);
  if (priceHits.length && hasCurrentPriceIntent(query) && !priceHits.some(hasDeclaredPriceYear)) {
    const topIsPrice = isPriceResult(top);
    return {
      answerable: false,
      confidence: 'low',
      reason: topIsPrice
        ? 'Pertanyaan meminta harga terkini, tetapi sumber harga tidak mencantumkan tahun berlaku; gunakan sebagai harga referensi, bukan harga saat ini.'
        : 'Hanya harga referensi tanpa tahun berlaku yang tersedia; tidak dapat dipastikan sebagai harga terkini.',
      top_score: top.score,
      signals: { ...signals, price_status: 'unknown', temporal_ok: false },
    };
  }

  // Cakupan kata hampir nol = pertanyaan di luar domain indeks, apa pun
  // skor kemiripannya. Ini pengaman utama terhadap halusinasi.
  if (coverage.ratio !== null && coverage.ratio < 0.2) {
    return {
      answerable: false,
      confidence: 'none',
      reason: 'Pertanyaan tidak memuat istilah yang ada di indeks; data kemungkinan tidak tersedia.',
      top_score: top.score,
      signals,
    };
  }

  const strongDense = dense !== null && dense >= ANSWERABLE_DENSE_MIN;
  const strongLexical = lexical !== null && lexical >= ANSWERABLE_LEXICAL_MIN;
  const covered = coverage.ratio === null || coverage.ratio >= ANSWERABLE_COVERAGE_MIN;

  // Kemiripan kosinus tinggi atau kode pekerjaan persis adalah bukti kuat.
  if ((exactCode || strongDense) && covered) {
    return {
      answerable: true,
      confidence: 'high',
      reason: exactCode ? 'Kode pekerjaan ditemukan persis.' : 'Kemiripan semantik tinggi dengan sumber.',
      top_score: top.score,
      signals,
    };
  }
  if (top.score >= ANSWERABLE_SCORE_MIN && covered) {
    return {
      answerable: true,
      confidence: strongLexical && strongDense ? 'high' : 'medium',
      reason: strongLexical
        ? 'Kecocokan leksikal dan semantik cukup; periksa sitasi sebelum memakai angkanya.'
        : 'Hanya kemiripan gabungan sedang; verifikasi sitasi.',
      top_score: top.score,
      signals,
    };
  }
  return {
    answerable: false,
    confidence: 'low',
    reason: denseAvailable
      ? 'Hanya sebagian istilah pertanyaan yang cocok; data yang diminta kemungkinan tidak ada di indeks.'
      : 'Embedding tidak aktif dan tidak ada kecocokan leksikal yang memadai.',
    top_score: top.score,
    signals,
  };
}

export function cleanFilters(filters) {
  return Object.fromEntries(Object.entries(filters).filter(([, value]) => {
    if (value === undefined || value === null || value === '') return false;
    if (Array.isArray(value) && !value.length) return false;
    return true;
  }));
}

const NUMBER_ID = /^-?\d+(?:[.,]\d+)?$/;

export function parseAhspText(text) {
  const result = { tenaga_kerja: [], bahan: [], peralatan: [] };
  const sectionMap = {
    'tenaga kerja': 'tenaga_kerja',
    bahan: 'bahan',
    peralatan: 'peralatan',
  };
  let current = null;
  for (const rawLine of String(text || '').split('\n')) {
    const line = rawLine.trim();
    const heading = line.match(/^#{1,4}\s*(.+)$/);
    if (heading) {
      const key = heading[1].trim().toLowerCase().replace(/^[a-z]\.\s*/, '');
      current = sectionMap[key] || null;
      continue;
    }
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 4) continue;
    if (/^-+$/.test(cells[0].replace(/:/g, ''))) continue;
    if (/uraian/i.test(cells[0])) continue;
    const [uraian, kode, satuan, koefisien] = cells;
    if (!current || !NUMBER_ID.test(koefisien.replace(/\s/g, ''))) continue;
    result[current].push({
      uraian,
      kode: kode || null,
      satuan,
      koefisien: Number(koefisien.replace(',', '.')),
    });
  }
  return result;
}

export function formatContext(hits, { maxChars = 4000 } = {}) {
  const blocks = [];
  let used = 0;
  for (let i = 0; i < hits.length; i += 1) {
    const hit = hits[i];
    const header = `[${i + 1}] ${hit.citation || hit.doc_title || hit.id}`;
    const body = hit.text || hit.snippet || '';
    const block = `${header}\n${body}`;
    if (used + block.length > maxChars && blocks.length) break;
    blocks.push(block);
    used += block.length;
  }
  return blocks.join('\n\n---\n\n');
}

let enginePromise = null;

export async function getKnowledgeEngine(options = {}) {
  if (!options.fresh && enginePromise) return enginePromise;
  const promise = KnowledgeEngine.open(options);
  if (!options.fresh) enginePromise = promise;
  try {
    return await promise;
  } catch (error) {
    if (!options.fresh) enginePromise = null;
    throw error;
  }
}

export function resetKnowledgeEngine() {
  if (enginePromise) {
    enginePromise.then((engine) => engine.close()).catch(() => {});
  }
  enginePromise = null;
}

export { hydrateDocument, getDocument };

/**
 * Membangun indeks Knowledge Engine dari snapshot dataset PUPR + katalog
 * harga GASIN-DAH. Dijalankan sebagai CLI (npm run knowledge:build) atau
 * dipanggil dari test.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config, paths } from '../config.js';
import { SEED_MATERIALS, SEED_SUPPLIERS } from '../db.js';
import { createEmbedder } from './embedder.js';
import {
  contentHash, embeddingTextFor, loadPuprDocuments, materialsToDocuments,
  projectsToDocuments, suppliersToDocuments,
} from './dataset.js';
import { loadProjectDataset } from './project.js';
import { openStore, readMeta, writeIndex, getStats } from './store.js';

const { backendRoot } = paths;

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function readJsonlFile(filePath) {
  return fs.readFileSync(filePath, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`JSONL tidak valid di ${filePath} baris ${index + 1}: ${error.message}`);
      }
    });
}

function readAppPrices(appDbPath) {
  if (!appDbPath || !fs.existsSync(appDbPath)) return null;
  let db;
  try {
    db = new DatabaseSync(appDbPath, { readOnly: true });
    return {
      materials: db.prepare('SELECT * FROM materials').all(),
      suppliers: db.prepare('SELECT * FROM suppliers').all(),
      projects: db.prepare(`
        SELECT id, name, location, status, progress, budget_limit,
               land_info, building_requirements, created_at
        FROM projects ORDER BY id
      `).all(),
    };
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

export async function buildKnowledgeIndex(options = {}) {
  const datasetPath = options.datasetPath ?? config.knowledge.datasetPath;
  const manifestPath = options.manifestPath ?? config.knowledge.manifestPath;
  const dbPath = options.dbPath ?? config.knowledge.dbPath;
  const includePrices = options.includePrices !== false;
  const includeProjects = Boolean(options.includeProjects);
  const projectDatasetPath = options.projectDatasetPath === null
    ? null
    : (options.projectDatasetPath ?? config.knowledge.projectDatasetPath);
  const includeProjectData = projectDatasetPath !== null && fs.existsSync(projectDatasetPath) && options.includeProjectData !== false;
  const limit = Number(options.limit) > 0 ? Number(options.limit) : null;
  // Tidak ada default "tahun sekarang" untuk harga: sumber seed tidak punya
  // tanggal berlaku, dan menebaknya membuat harga lama tampak terkini.
  const year = Number(options.priceYear) || null;
  const log = options.log || (() => {});
  const started = Date.now();

  if (!fs.existsSync(datasetPath)) {
    throw new Error(`Dataset tidak ditemukan: ${datasetPath}`);
  }

  const { docs: puprDocs, manifest } = loadPuprDocuments(datasetPath, manifestPath);
  const documents = limit ? puprDocs.slice(0, limit) : [...puprDocs];

  // Data proyek referensi (RAB sekolah): kategori terpisah, tahun harga null.
  const projectData = includeProjectData
    ? loadProjectDataset(projectDatasetPath, { readJsonl: readJsonlFile })
    : { documents: [], items: [] };
  const projectDocs = projectData.documents;
  documents.push(...projectDocs);

  const appData = includePrices ? readAppPrices(options.appDbPath) : null;
  if (includePrices) {
    const materials = appData?.materials?.length
      ? appData.materials
      : SEED_MATERIALS.map(([name, unit, unit_price, category], index) => ({
        id: index + 1, name, unit, unit_price, category, location: 'nasional',
      }));
    const suppliers = appData?.suppliers?.length
      ? appData.suppliers
      : SEED_SUPPLIERS.map(([material_name, supplier_name, unit_price, location, lead_days], index) => ({
        id: index + 1, material_name, supplier_name, unit_price, location, lead_days,
      }));
    documents.push(...materialsToDocuments(materials, {
      year,
      status: year ? 'declared' : 'unknown',
    }));
    documents.push(...suppliersToDocuments(suppliers, {
      year,
      status: year ? 'declared' : 'unknown',
    }));
  }
  if (includeProjects) {
    const projects = appData?.projects || readAppPrices(options.appDbPath)?.projects || [];
    documents.push(...projectsToDocuments(projects));
  }

  const seen = new Set();
  const unique = documents.filter((doc) => {
    if (seen.has(doc.id)) return false;
    seen.add(doc.id);
    return true;
  });

  log(`Dokumen: ${unique.length} (PUPR ${puprDocs.length}, data proyek ${projectDocs.length}, harga ${includePrices ? 'ya' : 'tidak'}, proyek ${includeProjects ? 'ya' : 'tidak'})`);
  log(`Embedding: provider=${options.provider ?? config.knowledge.provider} model=${options.modelId ?? config.knowledge.modelId}`);

  const embedder = options.embedder || await createEmbedder({
    provider: options.provider,
    modelId: options.modelId,
    modelDir: options.modelDir,
    batchSize: options.batchSize,
  });

  const vectors = [];
  const batchSize = Math.max(1, Number(options.batchSize) || config.knowledge.batchSize);
  for (let start = 0; start < unique.length; start += batchSize) {
    const batch = unique.slice(start, start + batchSize);
    const embedded = await embedder.embed(batch.map(embeddingTextFor), { type: 'passage' });
    vectors.push(...embedded);
    if ((start / batchSize) % 10 === 0 || start + batchSize >= unique.length) {
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      log(`  ${Math.min(start + batchSize, unique.length)}/${unique.length} dokumen (${elapsed}s)`);
    }
  }

  for (const doc of unique) {
    doc.content_hash = contentHash(embeddingTextFor(doc));
  }

  const meta = {
    schema_version: '1',
    embedding_provider: embedder.provider,
    embedding_model: embedder.model,
    embedding_dim: String(embedder.dim),
    dataset: {
      path: path.relative(path.resolve(path.dirname(dbPath), '..'), datasetPath),
      sha256: sha256File(datasetPath),
      rows: puprDocs.length,
      indexed: unique.length,
      manifest_generated_at: manifest.generated_at || null,
      documents: (manifest.documents || []).map((doc) => ({
        id: doc.id, title: doc.title, year: doc.year, pages: doc.pages,
        regulation_number: doc.regulation_number, sha256: doc.sha256,
        source_page: doc.source_page,
      })),
    },
    prices: {
      included: includePrices,
      // null = tanggal berlaku harga tidak tercatat. Jangan diisi tahun build.
      year,
      status: year ? 'declared' : 'unknown',
      source: appData ? 'database aplikasi' : 'seed katalog',
    },
    projects: { included: includeProjects },
    project_data: {
      included: includeProjectData,
      dataset_path: includeProjectData ? path.relative(backendRoot, projectDatasetPath) : null,
      sha256: includeProjectData ? sha256File(projectDatasetPath) : null,
      documents: projectDocs.length,
      items: projectData.items.length,
    },
  };

  const tmpPath = dbPath === ':memory:' ? dbPath : `${dbPath}.building`;
  if (dbPath === ':memory:') {
    throw new Error('knowledge:build memerlukan path file SQLite, bukan :memory:');
  }
  fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  // Butir terstruktur hanya milik dataset proyek; dokumen PUPR tetap teks.
  writeIndex(tmpPath, { documents: unique, vectors, items: projectData.items, meta });
  fs.renameSync(tmpPath, dbPath);

  const db = openStore(dbPath, { readOnly: true });
  const stats = getStats(db);
  const writtenMeta = readMeta(db);
  db.close();

  return {
    db_path: dbPath,
    documents: unique.length,
    vectors: vectors.length,
    dim: embedder.dim,
    provider: embedder.provider,
    model: embedder.model,
    stats,
    meta: writtenMeta,
    duration_ms: Date.now() - started,
  };
}

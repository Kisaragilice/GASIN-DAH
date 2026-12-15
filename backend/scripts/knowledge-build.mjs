#!/usr/bin/env node
/**
 * CLI: bangun indeks Construction Knowledge Engine.
 *
 * Contoh:
 *   npm run knowledge:model                     # unduh model embedding (sekali)
 *   npm run knowledge:build                     # PUPR + harga seed, embedding lokal
 *   npm run knowledge:build -- --provider hash  # cepat, untuk test/offline
 *   npm run knowledge:build -- --include-projects --app-db data/rumah-tumbuh.db
 *   npm run knowledge:build -- --no-project-data      # tanpa data proyek referensi
 */
import path from 'node:path';
import { config, paths } from '../src/config.js';
import { buildKnowledgeIndex } from '../src/knowledge/build.js';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = true;
    } else {
      args[key] = next;
      i += 1;
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const options = {
  datasetPath: args.dataset ? path.resolve(args.dataset) : config.knowledge.datasetPath,
  manifestPath: args.manifest ? path.resolve(args.manifest) : config.knowledge.manifestPath,
  dbPath: args.db ? path.resolve(args.db) : config.knowledge.dbPath,
  modelDir: args['model-dir'] ? path.resolve(args['model-dir']) : config.knowledge.modelDir,
  modelId: args.model || config.knowledge.modelId,
  provider: args.provider || config.knowledge.provider,
  batchSize: Number(args['batch-size']) || config.knowledge.batchSize,
  includePrices: !args['no-prices'],
  includeProjectData: !args['no-project-data'],
  projectDatasetPath: args['project-dataset']
    ? path.resolve(args['project-dataset'])
    : config.knowledge.projectDatasetPath,
  includeProjects: Boolean(args['include-projects']),
  appDbPath: args['app-db'] ? path.resolve(args['app-db']) : config.databasePath,
  limit: args.limit ? Number(args.limit) : null,
};

console.log(`[knowledge] root=${paths.backendRoot}`);
try {
  const result = await buildKnowledgeIndex({
    ...options,
    log: (line) => console.log(`[knowledge] ${line}`),
  });
  console.log('[knowledge] selesai');
  console.log(JSON.stringify({
    db_path: result.db_path,
    documents: result.documents,
    vectors: result.vectors,
    dim: result.dim,
    provider: result.provider,
    model: result.model,
    categories: result.stats.categories,
    documents_by_source: result.stats.documents_by_source,
    years: result.stats.years,
    locations: result.stats.locations,
    duration_ms: result.duration_ms,
  }, null, 2));
} catch (error) {
  console.error('[knowledge] gagal:', error.message);
  if (error.stack && process.env.DEBUG) console.error(error.stack);
  process.exitCode = 1;
}

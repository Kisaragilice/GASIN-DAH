#!/usr/bin/env node
/**
 * Unduh model embedding (ONNX) sekali ke KNOWLEDGE_MODEL_DIR.
 * Runtime mencari model di folder lokal dan tidak mengunduh saat melayani
 * permintaan, sehingga deployment tetap dapat berjalan offline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';
import { isLocalModelAvailable, localModelPath } from '../src/knowledge/embedder.js';

const modelId = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : config.knowledge.modelId;
const dirArgIndex = process.argv.indexOf('--dir');
const modelDir = dirArgIndex > 0 ? path.resolve(process.argv[dirArgIndex + 1]) : config.knowledge.modelDir;

console.log(`[knowledge] mengunduh ${modelId} -> ${modelDir}`);
const transformers = await import('@huggingface/transformers');
const { env } = transformers;
env.cacheDir = path.resolve(modelDir) + path.sep;
env.allowRemoteModels = true;
env.allowLocalModels = true;

const pipeline = await transformers.pipeline('feature-extraction', modelId, { dtype: 'q8' });
const probe = await pipeline(['query: uji'], { pooling: 'mean', normalize: true });
console.log(`[knowledge] model siap, dim=${probe.dims[probe.dims.length - 1]}`);

if (!isLocalModelAvailable({ modelDir, modelId })) {
  console.error('[knowledge] file model tidak lengkap di', localModelPath(modelDir, modelId));
  process.exitCode = 1;
} else {
  let bytes = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else bytes += fs.statSync(full).size;
    }
  };
  walk(localModelPath(modelDir, modelId));
  console.log(`[knowledge] ukuran model ${(bytes / 1024 / 1024).toFixed(1)} MB`);
}

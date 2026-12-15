/**
 * Penyedia embedding untuk Construction Knowledge Engine.
 *
 * Dua provider:
 * - `local`  : Transformers.js + ONNX multilingual-e5-small (CPU). Default
 *              bila model sudah tersedia di KNOWLEDGE_MODEL_DIR.
 * - `hash`   : hashing vectorizer deterministik (kata + bigram + char n-gram).
 *              Dipakai untuk test/offline tanpa model. Bukan pengganti
 *              embedding neural, hanya fallback yang selalu tersedia.
 *
 * Semua vektor dinormalisasi L2 sehingga cosine = dot product.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const HASH_DIM = 512;
const MODEL_FILES = ['onnx/model_quantized.onnx', 'tokenizer.json', 'config.json'];

export function localModelPath(modelDir, modelId) {
  return path.join(modelDir, ...modelId.split('/'));
}

export function isLocalModelAvailable({ modelDir, modelId } = {}) {
  const dir = localModelPath(modelDir ?? config.knowledge.modelDir, modelId ?? config.knowledge.modelId);
  return MODEL_FILES.every((file) => fs.existsSync(path.join(dir, file)));
}

/* ------------------------------------------------------------------ */
/* Hash embedder (deterministik, tanpa dependensi native)              */
/* ------------------------------------------------------------------ */

const STOPWORDS = new Set([
  'dan', 'atau', 'yang', 'untuk', 'dengan', 'dari', 'pada', 'dalam', 'adalah', 'ini', 'itu',
  'sebagai', 'oleh', 'akan', 'tidak', 'juga', 'serta', 'ke', 'di', 'per', 'the', 'of', 'to',
]);

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenize(value) {
  return normalizeText(value).split(' ').filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

function fnv1a(value) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function addFeature(vector, feature, weight) {
  const hash = fnv1a(feature);
  const index = hash % HASH_DIM;
  const sign = (hash >>> 16) & 1 ? 1 : -1;
  vector[index] += sign * weight;
}

function features(text) {
  const tokens = tokenize(text);
  const result = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    result.push([`w:${token}`, 1]);
    if (i + 1 < tokens.length) result.push([`b:${token}_${tokens[i + 1]}`, 0.55]);
    if (token.length >= 5) {
      for (let j = 0; j + 4 <= token.length; j += 1) {
        result.push([`c:${token.slice(j, j + 4)}`, 0.22]);
      }
    }
  }
  return result;
}

export class HashEmbedder {
  constructor({ dim = HASH_DIM } = {}) {
    this.provider = 'hash';
    this.model = 'hashed-char-ngram-v1';
    this.dim = dim;
  }

  async init() { return this; }

  async embed(texts) {
    return texts.map((text) => {
      const vector = new Float32Array(this.dim);
      for (const [feature, weight] of features(text)) addFeature(vector, feature, weight);
      return l2Normalize(vector);
    });
  }
}

/* ------------------------------------------------------------------ */
/* Local neural embedder (Transformers.js + ONNX)                      */
/* ------------------------------------------------------------------ */

export class LocalEmbedder {
  constructor({ modelId = config.knowledge.modelId, modelDir = config.knowledge.modelDir, batchSize = 8 } = {}) {
    this.provider = 'local';
    this.model = modelId;
    this.modelDir = modelDir;
    this.batchSize = batchSize;
    this.dim = null;
    this.pipeline = null;
  }

  async init() {
    if (!isLocalModelAvailable({ modelDir: this.modelDir, modelId: this.model })) {
      throw new Error(
        `Model embedding ${this.model} tidak ditemukan di ${localModelPath(this.modelDir, this.model)}. `
        + 'Jalankan: npm run knowledge:model'
      );
    }

    const transformers = await import('@huggingface/transformers');
    const { env } = transformers;
    env.cacheDir = path.resolve(this.modelDir) + path.sep;
    env.allowRemoteModels = false;
    env.allowLocalModels = true;

    this.pipeline = await transformers.pipeline('feature-extraction', this.model, { dtype: 'q8' });
    const probe = await this.pipeline(['query: uji dimensi'], { pooling: 'mean', normalize: true });
    this.dim = probe.dims[probe.dims.length - 1];
    return this;
  }

  async embed(texts, { type = 'passage' } = {}) {
    if (!this.pipeline) await this.init();
    const prefix = type === 'query' ? 'query: ' : 'passage: ';
    const inputs = texts.map((text) => prefix + String(text ?? ''));
    const output = await this.pipeline(inputs, {
      pooling: 'mean',
      normalize: true,
      batch_size: this.batchSize,
    });
    const [rows, dim] = output.dims;
    const vectors = [];
    for (let row = 0; row < rows; row += 1) {
      const vector = new Float32Array(dim);
      vector.set(output.data.subarray(row * dim, (row + 1) * dim));
      vectors.push(l2Normalize(vector));
    }
    this.dim = dim;
    return vectors;
  }
}

/* ------------------------------------------------------------------ */
/* Factory                                                             */
/* ------------------------------------------------------------------ */

export async function createEmbedder(options = {}) {
  const provider = options.provider ?? config.knowledge.provider;
  const modelId = options.modelId ?? config.knowledge.modelId;
  const modelDir = options.modelDir ?? config.knowledge.modelDir;
  const batchSize = options.batchSize ?? config.knowledge.batchSize;

  if (provider === 'hash') return new HashEmbedder().init();
  if (provider === 'local') return new LocalEmbedder({ modelId, modelDir, batchSize }).init();

  // auto: pakai model lokal bila tersedia, selain itu fallback deterministik.
  if (isLocalModelAvailable({ modelDir, modelId })) {
    return new LocalEmbedder({ modelId, modelDir, batchSize }).init();
  }
  return new HashEmbedder().init();
}

export function l2Normalize(vector) {
  let sum = 0;
  for (let i = 0; i < vector.length; i += 1) sum += vector[i] * vector[i];
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < vector.length; i += 1) vector[i] /= norm;
  return vector;
}

export function toBlob(vector) {
  return Buffer.from(vector.buffer, vector.byteOffset, vector.byteLength);
}

export function fromBlob(blob, dim) {
  const copy = Buffer.isBuffer(blob) ? blob : Buffer.from(blob);
  const float = new Float32Array(dim);
  for (let i = 0; i < dim; i += 1) float[i] = copy.readFloatLE(i * 4);
  return float;
}

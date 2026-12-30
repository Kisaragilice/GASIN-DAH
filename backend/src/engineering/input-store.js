/**
 * Penyimpanan input engineering eksplisit per proyek + signature input.
 *
 * Input yang disimpan pengguna menjadi sumber input eksplisit pipeline
 * (bahan, penampang, assignment, tumpuan, beban, parameter desain, rangka).
 * Signature input dipakai untuk mendeteksi Engineering Record stale ketika
 * parameter berubah, bukan hanya ketika geometri denah berubah.
 */
import { getDb } from '../db.js';

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

/** Serialisasi deterministik (key diurutkan) untuk signature. */
export function stableStringify(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) return 'null';
  return JSON.stringify(value);
}

/**
 * Bagian input yang memengaruhi hasil desain/gambar. Field turunan panggilan
 * (mis. metadata) tidak dimasukkan.
 */
export function canonicalEngineeringInput(input = {}) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    engineering: source.engineering && typeof source.engineering === 'object' ? source.engineering : {},
    design_parameters: source.design_parameters ?? source.engineering?.design_parameters ?? null,
    frame: source.frame ?? null,
    members: Array.isArray(source.members) ? source.members : [],
    design_elements: Array.isArray(source.design_elements) ? source.design_elements : [],
    mep: source.mep && typeof source.mep === 'object' ? source.mep : {},
    specifications: Array.isArray(source.specifications) ? source.specifications : [],
  };
}

export function computeInputSignature(input = {}) {
  const canonical = canonicalEngineeringInput(input);
  const str = stableStringify(canonical);
  // Hash sederhana FNV-1a 64-bit (hex) cukup untuk deteksi perubahan lokal.
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= BigInt(str.charCodeAt(i));
    hash = (hash * prime) & mask;
  }
  return hash.toString(16).padStart(16, '0');
}

export function getSavedEngineeringInput(projectId) {
  const row = getDb().prepare(
    'SELECT project_id, input, updated_by, updated_at FROM project_engineering_inputs WHERE project_id = ?'
  ).get(projectId);
  if (!row) return null;
  return {
    project_id: row.project_id,
    input: parseJson(row.input, {}),
    updated_by: row.updated_by ?? null,
    updated_at: row.updated_at || null,
  };
}

export function getSavedEngineeringInputSignature(projectId) {
  const saved = getSavedEngineeringInput(projectId);
  if (!saved) return null;
  return computeInputSignature(saved.input);
}

export function saveEngineeringInput(projectId, input, userId = null) {
  if (!projectId) throw new Error('projectId wajib untuk menyimpan input engineering');
  const db = getDb();
  const payload = JSON.stringify(canonicalEngineeringInput(input));
  db.prepare(
    `INSERT INTO project_engineering_inputs (project_id, input, updated_by, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(project_id) DO UPDATE SET
       input = excluded.input,
       updated_by = excluded.updated_by,
       updated_at = datetime('now')`
  ).run(projectId, payload, userId);
  return getSavedEngineeringInput(projectId);
}

export function deleteEngineeringInput(projectId) {
  const result = getDb().prepare('DELETE FROM project_engineering_inputs WHERE project_id = ?').run(projectId);
  return Number(result.changes || 0);
}

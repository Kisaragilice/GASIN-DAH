/**
 * Persistensi Project Engineering Record (versioned di SQLite).
 *
 * Setiap pipeline/desain proyek membuat revision baru; revision lama tidak
 * ditimpa. Signature geometri (SHA-256 dari denah relevan) dipakai untuk
 * mendeteksi record `stale` saat denah berubah. Record stale tidak dihapus
 * dan tidak dianggap desain terbaru untuk geometri yang sudah berbeda.
 */
import crypto from 'node:crypto';
import { getDb, transaction } from '../db.js';
import { computeInputSignature, getSavedEngineeringInputSignature } from './input-store.js';

function round2(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  return Math.round(num * 100) / 100;
}

function canonicalFloor(floor) {
  const rooms = (Array.isArray(floor?.rooms) ? floor.rooms : [])
    .map((room, index) => ({
      key: String(room?.key ?? `room_${index}`),
      label: room?.label ?? null,
      category: room?.category ?? null,
      floor: room?.floor ?? null,
      x: round2(room?.x),
      y: round2(room?.y),
      width: round2(room?.width),
      depth: round2(room?.depth),
      area: round2(room?.area),
    }))
    .sort((a, b) => a.key.localeCompare(b.key));
  return {
    floor_index: Number(floor?.floor_index) || null,
    width_m: round2(floor?.width_m),
    depth_m: round2(floor?.depth_m),
    ceiling_height_m: round2(floor?.ceiling_height_m ?? 3),
    rooms,
  };
}

/** Signature geometri denah yang relevan untuk gambar/desain. */
export function computeGeometrySignature(floors = []) {
  const normalized = (Array.isArray(floors) ? floors : [])
    .map(canonicalFloor)
    .sort((a, b) => (a.floor_index ?? 0) - (b.floor_index ?? 0));
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function computeStaleState(row, floors) {
  const geometryStale = floors ? computeGeometrySignature(floors) !== row.geometry_signature : null;
  let inputStale = null;
  if (row.input_signature) {
    const savedSignature = getSavedEngineeringInputSignature(row.project_id);
    inputStale = savedSignature !== null && savedSignature !== row.input_signature;
  }
  const known = geometryStale !== null || inputStale !== null;
  const stale = known ? Boolean(geometryStale || inputStale) : null;
  return {
    stale,
    geometry_stale: geometryStale,
    input_stale: inputStale,
    stale_reasons: [
      ...(geometryStale ? ['geometry_changed'] : []),
      ...(inputStale ? ['input_changed'] : []),
    ],
  };
}

function serializeRow(row, { floors = null } = {}) {
  if (!row) return null;
  const state = computeStaleState(row, floors);
  const stale = state.stale;
  const bridge = parseJson(row.bridge, {});
  if (bridge && typeof bridge === 'object' && stale !== null) {
    bridge.stale = stale;
  }
  return {
    id: row.id,
    project_id: row.project_id,
    revision: row.revision,
    status: row.status,
    geometry_signature: row.geometry_signature,
    input_signature: row.input_signature ?? null,
    generated_at: row.generated_at,
    source: row.source,
    created_by: row.created_by ?? null,
    stale,
    geometry_stale: state.geometry_stale,
    input_stale: state.input_stale,
    stale_reasons: state.stale_reasons,
    input: parseJson(row.input, {}),
    specifications: parseJson(row.specifications, []),
    model: parseJson(row.model, {}),
    analysis: parseJson(row.analysis, null),
    design: parseJson(row.design, {}),
    bridge,
    metadata: parseJson(row.metadata, {}),
  };
}

/** Ringkasan pendek record untuk metadata respons/UI. */
export function summarizeRecord(record) {
  if (!record) {
    return {
      present: false,
      revision: null,
      status: 'not_saved',
      stale: null,
      generated_at: null,
      counts: null,
      drawing_basis: 'schematic',
    };
  }
  const bridge = record.bridge || {};
  const counts = bridge.counts || null;
  const calculated = Number(counts?.calculated) || 0;
  const drawingBasis = record.stale ? 'stale_record_not_applied' : (calculated > 0 ? 'engineering_record' : 'engineering_record_no_calculated_elements');
  return {
    present: true,
    revision: record.revision ?? null,
    status: record.status || null,
    stale: record.stale ?? null,
    geometry_stale: record.geometry_stale ?? null,
    input_stale: record.input_stale ?? null,
    stale_reasons: record.stale_reasons || [],
    generated_at: record.generated_at || null,
    source: record.source || null,
    geometry_signature: record.geometry_signature || null,
    input_signature: record.input_signature ?? null,
    drawing_basis: drawingBasis,
    bridge_status: bridge.status || null,
    counts,
  };
}

/**
 * Simpan record baru (revision otomatis bertambah). Mengembalikan record
 * ter-serialisasi dengan `stale: false` (baru dibuat untuk geometri saat ini).
 */
export function saveEngineeringRecord({
  projectId,
  floors = [],
  source = 'pipeline',
  input = {},
  specifications = [],
  model = {},
  analysis = null,
  design = {},
  bridge = {},
  metadata = {},
  status = 'requires_data',
  inputSignature = null,
  createdBy = null,
  generatedAt = new Date().toISOString(),
} = {}) {
  if (!projectId) throw new Error('projectId wajib untuk menyimpan engineering record');
  const signature = computeGeometrySignature(floors);
  const resolvedInputSignature = inputSignature || computeInputSignature(input || {});
  let revision;
  const row = transaction((db) => {
    const maxRow = db.prepare(
      'SELECT COALESCE(MAX(revision), 0) AS max_revision FROM project_engineering_records WHERE project_id = ?'
    ).get(projectId);
    revision = Number(maxRow?.max_revision || 0) + 1;
    const bridgeWithRevision = { ...(bridge || {}), revision, stale: false, generated_at: bridge?.generated_at || generatedAt };
    db.prepare(
      `INSERT INTO project_engineering_records
        (project_id, revision, status, geometry_signature, input_signature, generated_at, source, input, specifications, model, analysis, design, bridge, metadata, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      projectId,
      revision,
      status,
      signature,
      resolvedInputSignature,
      generatedAt,
      source,
      JSON.stringify(input || {}),
      JSON.stringify(specifications || []),
      JSON.stringify(model || {}),
      analysis === null || analysis === undefined ? null : JSON.stringify(analysis),
      JSON.stringify(design || {}),
      JSON.stringify(bridgeWithRevision),
      JSON.stringify(metadata || {}),
      createdBy,
    );
    return db.prepare(
      'SELECT * FROM project_engineering_records WHERE project_id = ? AND revision = ?'
    ).get(projectId, revision);
  });
  return serializeRow(row, { floors });
}

/**
 * Perbarui metadata record tanpa menimpa revision/geometry. Dipakai pipeline
 * untuk menyimpan snapshot hasil lengkap setelah semua tahap (termasuk narasi)
 * selesai, sehingga UI dapat memulihkan hasil setelah refresh.
 */
export function updateEngineeringRecordMetadata(projectId, revision, patch = {}) {
  if (!projectId || !revision) return null;
  const row = getDb().prepare(
    'SELECT metadata FROM project_engineering_records WHERE project_id = ? AND revision = ?'
  ).get(projectId, revision);
  if (!row) return null;
  const current = parseJson(row.metadata, {});
  const base = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
  const next = { ...base, ...(patch && typeof patch === 'object' ? patch : {}) };
  getDb().prepare(
    'UPDATE project_engineering_records SET metadata = ? WHERE project_id = ? AND revision = ?'
  ).run(JSON.stringify(next), projectId, revision);
  return next;
}

export function getLatestEngineeringRecord(projectId, { floors = null, summaryOnly = false } = {}) {
  const row = getDb().prepare(
    'SELECT * FROM project_engineering_records WHERE project_id = ? ORDER BY revision DESC LIMIT 1'
  ).get(projectId);
  const record = serializeRow(row, { floors });
  if (!record) return null;
  return summaryOnly ? { ...summarizeRecord(record), id: record.id } : record;
}

export function getEngineeringRecordByRevision(projectId, revision, { floors = null } = {}) {
  const row = getDb().prepare(
    'SELECT * FROM project_engineering_records WHERE project_id = ? AND revision = ?'
  ).get(projectId, revision);
  return serializeRow(row, { floors });
}

export function listEngineeringRecords(projectId, { floors = null, limit = 20 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 20, 1), 100);
  return getDb().prepare(
    'SELECT * FROM project_engineering_records WHERE project_id = ? ORDER BY revision DESC LIMIT ?'
  ).all(projectId, safeLimit)
    .map((row) => summarizeRecord(serializeRow(row, { floors })));
}

export function deleteEngineeringRecords(projectId, { revision = null } = {}) {
  if (revision !== null && revision !== undefined) {
    const result = getDb().prepare(
      'DELETE FROM project_engineering_records WHERE project_id = ? AND revision = ?'
    ).run(projectId, Number(revision));
    return Number(result.changes || 0);
  }
  const result = getDb().prepare(
    'DELETE FROM project_engineering_records WHERE project_id = ?'
  ).run(projectId);
  return Number(result.changes || 0);
}

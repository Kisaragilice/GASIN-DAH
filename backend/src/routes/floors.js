import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import { ApiError, ok, safeJson, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { parseProject } from '../ai/orchestrator.js';
import { buildFloorPlans, ROOM_CATEGORIES } from '../construction/floors.js';

/**
 * Denah bangunan per lantai (Tahap 4).
 *
 * - GET  /api/projects/:id/floors         -> daftar denah semua lantai.
 *   Bila tabel masih kosong, denah awal digenerate deterministik dari data
 *   proyek (land_info + building_requirements) lalu disimpan.
 * - PUT  /api/projects/:id/floors/:index  -> simpan kustomisasi satu lantai.
 * - POST /api/projects/:id/floors/regenerate -> generate ulang semua lantai
 *   dari data proyek terbaru (menimpa kustomisasi; dikonfirmasi di UI).
 */

const router = Router();
router.use(authRequired);

const roomSchema = z.object({
  key: z.string().min(1).max(60),
  label: z.string().max(120).optional(),
  category: z.enum(ROOM_CATEGORIES).optional(),
  area: z.number().positive().max(10000),
  x: z.number().min(0).max(200),
  y: z.number().min(0).max(200),
  width: z.number().positive().max(200),
  depth: z.number().positive().max(200),
}).strict();

const floorSchema = z.object({
  width_m: z.number().positive().max(200),
  depth_m: z.number().positive().max(200),
  ceiling_height_m: z.number().positive().max(10).optional(),
  rooms: z.array(roomSchema).min(1).max(40),
});

function getOwnedProject(req) {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
  if (row.user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke proyek ini');
  }
  return parseProject(row);
}

function serializeFloor(row) {
  return {
    id: row.id,
    project_id: row.project_id,
    floor_index: row.floor_index,
    width_m: row.width_m,
    depth_m: row.depth_m,
    ceiling_height_m: row.ceiling_height_m ?? 3,
    rooms: JSON.parse(row.rooms || '[]'),
    is_custom: Boolean(row.is_custom),
    updated_at: row.updated_at,
  };
}

function loadFloors(projectId) {
  return getDb().prepare('SELECT * FROM project_floors WHERE project_id = ? ORDER BY floor_index').all(projectId)
    .map(serializeFloor);
}

function upsertFloor(projectId, floor) {
  getDb().prepare(
    `INSERT INTO project_floors (project_id, floor_index, width_m, depth_m, ceiling_height_m, rooms, is_custom)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id, floor_index) DO UPDATE SET
       width_m = excluded.width_m,
       depth_m = excluded.depth_m,
       ceiling_height_m = excluded.ceiling_height_m,
       rooms = excluded.rooms,
       is_custom = excluded.is_custom,
       updated_at = datetime('now')`
  ).run(
    projectId,
    floor.floor_index,
    floor.width_m ?? null,
    floor.depth_m ?? null,
    floor.ceiling_height_m ?? null,
    safeJson(floor.rooms || []),
    floor.is_custom ? 1 : 0,
  );
}

router.get('/:id/floors', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  let floors = loadFloors(project.id);

  // Denah pertama kali dibuka: generate deterministik dari data proyek.
  if (!floors.length) {
    const generated = buildFloorPlans(project, project.building_requirements?.floors);
    transaction((db) => {
      for (const floor of generated) upsertFloor(project.id, floor);
    });
    floors = loadFloors(project.id);
  }

  return ok(res, {
    project_id: project.id,
    building_type: project.building_requirements?.building_type || null,
    land: {
      length: project.land_info?.length ?? null,
      width: project.land_info?.width ?? null,
      area: project.land_info?.area ?? null,
    },
    floors,
  }, 'Denah proyek');
}));

router.put('/:id/floors/:index', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 1 || index > 8) {
    throw new ApiError(422, 'INVALID_FLOOR', 'Lantai harus 1 sampai 8');
  }
  const input = validate(floorSchema, req.body);
  const existing = getDb().prepare(
    'SELECT * FROM project_floors WHERE project_id = ? AND floor_index = ?'
  ).get(project.id, index);
  if (!existing) throw new ApiError(404, 'FLOOR_NOT_FOUND', `Denah lantai ${index} belum ada`);

  // Setelah pengguna menggambar, geometri (width × depth) adalah sumber
  // kebenaran: luas diselaraskan agar angka di UI tidak bertentangan dengan
  // gambar. Hindari menyimpan `area` hasil alokasi yang berbeda dari kotaknya.
  const rooms = input.rooms.map((room) => ({
    ...room,
    area: Math.round(room.width * room.depth * 100) / 100,
  }));

  transaction((db) => {
    upsertFloor(project.id, { ...input, rooms, floor_index: index, is_custom: true });
  });
  const floor = serializeFloor(getDb().prepare(
    'SELECT * FROM project_floors WHERE project_id = ? AND floor_index = ?'
  ).get(project.id, index));
  return ok(res, floor, `Denah lantai ${index} disimpan`);
}));

router.post('/:id/floors/regenerate', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  const input = validate(z.object({ force: z.boolean().optional() }), req.body || {});
  const existing = loadFloors(project.id);
  if (existing.some((floor) => floor.is_custom) && !input.force) {
    throw new ApiError(409, 'CUSTOM_FLOORS_EXIST', 'Ada lantai yang sudah dikustomisasi; kirim force=true untuk menimpa');
  }

  const generated = buildFloorPlans(project, project.building_requirements?.floors);
  transaction((db) => {
    db.prepare('DELETE FROM project_floors WHERE project_id = ?').run(project.id);
    for (const floor of generated) upsertFloor(project.id, floor);
  });
  return ok(res, loadFloors(project.id), 'Denah digenerate ulang dari data proyek');
}));

export default router;
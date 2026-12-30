import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import { ApiError, ok, safeJson, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getLatestAnalysis, parseProject } from '../ai/orchestrator.js';
import { buildFloorPlans, ROOM_CATEGORIES } from '../construction/floors.js';
import { buildBuildingModel } from '../construction/building-model.js';
import { getLatestEngineeringRecord } from '../engineering/record.js';
import {
  buildDrawingSheets, drawingsExportFilename, renderDrawingsPdf,
} from '../construction/drawings.js';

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
  // `area_source` dibawa agar penanda "luas turunan" tidak hilang setiap kali
  // denah disimpan (sebelumnya Zod `.strict()` menolaknya dan flag tereset).
  area_source: z.enum(['project_data', 'derived']).optional(),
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

/**
 * Lengkapi denah dengan bukaan (pintu/jendela) hasil Building Model
 * deterministik agar 3D memakai geometri yang sama dengan gambar kerja.
 * Bukaan tidak disimpan di `project_floors` (tetap diturunkan dari ruang).
 */
function attachOpenings(project, floors) {
  if (!floors.length) return floors;
  const model = buildBuildingModel({ project, floors });
  const derived = new Map(model.floors.map((floor) => [floor.floor_index, floor]));
  return floors.map((floor) => {
    const source = derived.get(floor.floor_index);
    if (!source) return floor;
    return {
      ...floor,
      openings: source.openings ?? { doors: [], windows: [] },
      entry_room: source.entry_room ?? null,
    };
  });
}

/**
 * Tarik ruang yang keluar batas denah ke dalam tapak.
 *
 * Denah lama (sebelum generator berbasis tapak dan validasi batas) bisa memuat
 * ruang dengan `x + width > width_m`, sehingga ruang tampak menembus dinding di
 * 2D dan melayang di luar pelat 3D. Geometri dinormalkan saat dibaca agar
 * pengguna tidak melihat denah rusak lebih dulu. Kembalian `true` berarti ada
 * perubahan dan perlu dipersist.
 */
function clampRoomsToBounds(floor) {
  const maxX = Number(floor.width_m) || 0;
  const maxY = Number(floor.depth_m) || 0;
  let changed = false;
  for (const room of floor.rooms) {
    if (!Number.isFinite(room.x) || !Number.isFinite(room.width)) continue;
    const width = Math.min(Math.max(Number(room.width) || 0, 0.5), maxX);
    const depth = Math.min(Math.max(Number(room.depth) || 0, 0.5), maxY);
    const x = Math.min(Math.max(Number(room.x) || 0, 0), Math.max(0, maxX - width));
    const y = Math.min(Math.max(Number(room.y) || 0, 0), Math.max(0, maxY - depth));
    if (width !== room.width || depth !== room.depth || x !== room.x || y !== room.y) {
      room.width = round2(width);
      room.depth = round2(depth);
      room.x = round2(x);
      room.y = round2(y);
      room.area = round2(room.width * room.depth);
      changed = true;
    }
  }
  return changed;
}

function round2(value) {
  return Math.round(value * 100) / 100;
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
  } else {
    // Normalisasi denah lama yang ruangnya keluar batas (lihat clampRoomsToBounds).
    transaction((db) => {
      for (const floor of floors) {
        if (clampRoomsToBounds(floor)) upsertFloor(project.id, floor);
      }
    });
  }

  return ok(res, {
    project_id: project.id,
    building_type: project.building_requirements?.building_type || null,
    land: {
      length: project.land_info?.length ?? null,
      width: project.land_info?.width ?? null,
      area: project.land_info?.area ?? null,
      kdb: Number.isFinite(Number(project.land_info?.kdb)) ? Number(project.land_info.kdb) : null,
    },
    floors: attachOpenings(project, floors),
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
  // gambar. Ruang yang keluar dari batas denah DITOLAK (bukan disimpan
  // diam-diam) karena akan tampil menembus dinding di 2D maupun 3D.
  const overflow = input.rooms.find((room) => (
    room.x + room.width > input.width_m + 0.01 || room.y + room.depth > input.depth_m + 0.01
  ));
  if (overflow) {
    throw new ApiError(
      422,
      'ROOM_OUT_OF_BOUNDS',
      `Ruang "${overflow.label || overflow.key}" keluar dari batas denah ${input.width_m} × ${input.depth_m} m`,
    );
  }
  const keys = new Set();
  for (const room of input.rooms) {
    if (keys.has(room.key)) {
      throw new ApiError(422, 'DUPLICATE_ROOM_KEY', `Kunci ruang "${room.key}" dipakai lebih dari sekali`);
    }
    keys.add(room.key);
  }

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
  return ok(res, attachOpenings(project, [floor])[0], `Denah lantai ${index} disimpan`);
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
  return ok(res, attachOpenings(project, loadFloors(project.id)), 'Denah digenerate ulang dari data proyek');
}));

/**
 * Gambar kerja skematik (poin 2): denah tiap lantai, tampak, potongan,
 * jadwal volume dari RAB aktual, dan catatan batas penggunaan.
 * Sumber: project_floors (atau generate dari data proyek bila belum ada) +
 * analisis terbaru. Terpisah dari export RAB Excel.
 */
function resolveDrawings(project) {
  let floors = loadFloors(project.id);
  if (!floors.length) {
    floors = buildFloorPlans(project, project.building_requirements?.floors);
  }
  const analysis = getLatestAnalysis(project.id);
  const engineeringRecord = getLatestEngineeringRecord(project.id, { floors });
  return buildDrawingSheets({ project, analysis, floors, engineeringRecord });
}

router.get('/:id/drawings', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  return ok(res, resolveDrawings(project), 'Gambar kerja proyek');
}));

router.get('/:id/drawings/export', wrap(async (req, res) => {
  const project = getOwnedProject(req);
  let floors = loadFloors(project.id);
  if (!floors.length) floors = buildFloorPlans(project, project.building_requirements?.floors);
  const analysis = getLatestAnalysis(project.id);
  const engineeringRecord = getLatestEngineeringRecord(project.id, { floors });
  const pdf = renderDrawingsPdf({ project, analysis, floors, engineeringRecord });
  const filename = drawingsExportFilename({ project });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Length', String(pdf.length));
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  return res.end(pdf);
}));

export default router;
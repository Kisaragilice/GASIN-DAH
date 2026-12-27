/**
 * Koordinasi arsitektur–struktur–MEP dari Building Model yang sama.
 *
 * Memeriksa konflik geometris (ruang keluar tapak/tumpang tindih, bukaan,
 * tangga, kolom vs bukaan/MEP, shaft) dan mengumpulkan spesifikasi hanya dari
 * data eksplisit. MEP tidak dikarang: bila titik/shaft/data MEP belum
 * diberikan, status `requires_data` dilaporkan apa adanya.
 */
import { buildBuildingModel } from '../construction/building-model.js';

function round(value, digits = 3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function makeConflict({ category, severity = 'warning', code, message, element = null, floor = null, details = null }) {
  return {
    id: `${category}:${code}:${element || floor || 'general'}`,
    category,
    severity,
    code,
    message,
    element,
    floor_index: floor,
    details,
  };
}

function roomsOverlap(a, b, eps = 0.03) {
  const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
  return ox > eps && oy > eps ? { width: ox, depth: oy, area: ox * oy } : null;
}

function checkArchitecture(model) {
  const conflicts = [];
  for (const floor of model.floors) {
    const W = floor.width_m;
    const D = floor.depth_m;
    for (const room of floor.rooms) {
      if (room.x < -0.01 || room.y < -0.01 || room.x + room.width > W + 0.01 || room.y + room.depth > D + 0.01) {
        conflicts.push(makeConflict({
          category: 'architecture',
          severity: 'error',
          code: 'ROOM_OUT_OF_BOUNDS',
          message: `Ruang '${room.label}' keluar dari tapak lantai ${floor.floor_index}.`,
          element: room.key,
          floor: floor.floor_index,
          details: { room: { x: room.x, y: room.y, width: room.width, depth: room.depth }, floor: { width_m: W, depth_m: D } },
        }));
      }
    }
    for (let i = 0; i < floor.rooms.length; i += 1) {
      for (let j = i + 1; j < floor.rooms.length; j += 1) {
        const overlap = roomsOverlap(floor.rooms[i], floor.rooms[j]);
        if (overlap) {
          conflicts.push(makeConflict({
            category: 'architecture',
            severity: 'error',
            code: 'ROOM_OVERLAP',
            message: `Ruang '${floor.rooms[i].label}' dan '${floor.rooms[j].label}' tumpang tindih ${round(overlap.area, 2)} m² di lantai ${floor.floor_index}.`,
            element: `${floor.rooms[i].key}|${floor.rooms[j].key}`,
            floor: floor.floor_index,
            details: overlap,
          }));
        }
      }
    }
    for (const opening of [...(floor.doors || []), ...(floor.windows || [])]) {
      const half = (opening.width || 0) / 2;
      const within = opening.orient === 'h'
        ? (opening.coord >= -0.01 && opening.coord <= D + 0.01 && opening.center - half >= -0.01 && opening.center + half <= W + 0.01)
        : (opening.coord >= -0.01 && opening.coord <= W + 0.01 && opening.center - half >= -0.01 && opening.center + half <= D + 0.01);
      if (!within) {
        conflicts.push(makeConflict({
          category: 'architecture',
          severity: 'error',
          code: 'OPENING_OUT_OF_BOUNDS',
          message: `Bukaan ${opening.kind || 'pintu/jendela'} keluar dari batas lantai ${floor.floor_index}.`,
          element: opening.id || `${opening.orient}:${opening.coord}:${opening.center}`,
          floor: floor.floor_index,
          details: opening,
        }));
      }
    }
  }
  // Masukkan temuan validasi model arsitektur yang belum tercakup (hindari duplikat kode+elemen).
  const seen = new Set(conflicts.map((c) => `${c.code}:${c.element || ''}:${c.floor_index ?? ''}`));
  for (const issue of model.validation?.issues || []) {
    if (issue.severity === 'info') continue;
    const key = `${issue.code}:${issue.room || ''}:${issue.floor ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    conflicts.push(makeConflict({
      category: 'architecture',
      severity: issue.severity === 'error' ? 'error' : 'warning',
      code: issue.code,
      message: issue.message,
      element: issue.room || issue.element || null,
      floor: issue.floor ?? null,
      details: issue,
    }));
  }
  return conflicts;
}

function checkStructureAgainstArchitecture(engModel, archModel) {
  const conflicts = [];
  if (!engModel) return conflicts;
  const columns = engModel.elements?.columns || [];
  const gridX = new Map((engModel.grid?.x || []).map((g) => [g.id, g.coordinate_m]));
  const gridY = new Map((engModel.grid?.y || []).map((g) => [g.id, g.coordinate_m]));
  const columnPositions = [];
  for (const column of columns) {
    const x = gridX.get(column.grid_x);
    const y = gridY.get(column.grid_y);
    if (x === undefined || y === undefined) continue;
    // Hindari duplikasi posisi kolom per level (cek unik x,y).
    const key = `${round(x, 3)}:${round(y, 3)}`;
    if (!columnPositions.some((item) => item.key === key)) columnPositions.push({ key, x, y, column_id: column.id });
  }
  for (const floor of archModel.floors) {
    const doorWindows = [...(floor.doors || []), ...(floor.windows || [])];
    for (const pos of columnPositions) {
      for (const opening of doorWindows) {
        const half = (opening.width || 0) / 2;
        const near = opening.orient === 'h'
          ? Math.abs(pos.y - opening.coord) < 0.12 && Math.abs(pos.x - opening.center) <= half
          : Math.abs(pos.x - opening.coord) < 0.12 && Math.abs(pos.y - opening.center) <= half;
        if (near) {
          conflicts.push(makeConflict({
            category: 'structure_architecture',
            severity: 'error',
            code: 'COLUMN_OPENING_CONFLICT',
            message: `Kolom grid (${round(pos.x, 2)}, ${round(pos.y, 2)}) bertabrakan dengan bukaan di lantai ${floor.floor_index}.`,
            element: pos.column_id,
            floor: floor.floor_index,
            details: { column_grid_position_m: { x: pos.x, y: pos.y }, opening },
          }));
        }
      }
    }
    // Ruang tangga: catat bila tidak ada ruang tangga pada bangunan > 1 lantai.
    const hasStair = floor.rooms.some((room) => /tangga|stair/i.test(`${room.label} ${room.key}`));
    if (archModel.floors.length > 1 && !hasStair) {
      conflicts.push(makeConflict({
        category: 'architecture_structure',
        severity: 'warning',
        code: 'STAIR_NOT_IDENTIFIED',
        message: `Tidak ada ruang tangga teridentifikasi pada lantai ${floor.floor_index} bangunan ${archModel.floors.length} lantai.`,
        floor: floor.floor_index,
      }));
    }
  }
  return conflicts;
}

function insideRoom(room, x, y) {
  return x >= room.x - 0.02 && x <= room.x + room.width + 0.02 && y >= room.y - 0.02 && y <= room.y + room.depth + 0.02;
}

function checkMep(archModel, engModel, mep) {
  const conflicts = [];
  const required = [];
  const summary = { electrical_points: 0, plumbing_fixtures: 0, shafts: 0 };
  const floorsByIndex = new Map(archModel.floors.map((f) => [f.floor_index, f]));
  const engColumns = new Map();
  if (engModel) {
    const gx = new Map((engModel.grid?.x || []).map((g) => [g.id, g.coordinate_m]));
    const gy = new Map((engModel.grid?.y || []).map((g) => [g.id, g.coordinate_m]));
    for (const column of engModel.elements?.columns || []) {
      const x = gx.get(column.grid_x);
      const y = gy.get(column.grid_y);
      if (x !== undefined && y !== undefined) engColumns.set(`${round(x, 2)}:${round(y, 2)}`, column.id);
    }
  }
  const electricalPoints = Array.isArray(mep?.electrical_points) ? mep.electrical_points : null;
  if (!electricalPoints) required.push('mep.electrical_points (daftar titik eksplisit)');
  else {
    summary.electrical_points = electricalPoints.length;
    for (const point of electricalPoints) {
      const floor = floorsByIndex.get(Number(point.floor_index));
      if (!floor) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_FLOOR_UNKNOWN', message: `Titik listrik ${point.id || '?'} merujuk lantai tak dikenal.`, element: point.id || null, details: point }));
        continue;
      }
      const room = (point.room_key && floor.rooms.find((r) => r.key === point.room_key)) || floor.rooms.find((r) => insideRoom(r, Number(point.x_m), Number(point.y_m)));
      if (!room) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_POINT_OUTSIDE_ROOM', message: `Titik listrik ${point.id || '?'} tidak berada di ruang mana pun lantai ${floor.floor_index}.`, element: point.id || null, floor: floor.floor_index, details: point }));
      }
      const mounting = Number(point.mounting_height_m);
      if (Number.isFinite(mounting) && mounting > floor.ceiling_height_m) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_ABOVE_CEILING', message: `Titik listrik ${point.id || '?'} pada ketinggian ${mounting} m melebihi tinggi plafon ${floor.ceiling_height_m} m.`, element: point.id || null, floor: floor.floor_index, details: point }));
      }
      const gridKey = `${round(point.x_m, 2)}:${round(point.y_m, 2)}`;
      if (!point.room_key && engColumns.has(gridKey)) {
        // Titik tepat di grid kolom tanpa penugasan ruang: catat konflik.
        conflicts.push(makeConflict({ category: 'mep_structure', severity: 'warning', code: 'MEP_POINT_AT_COLUMN_GRID', message: `Titik listrik ${point.id || '?'} berada di posisi grid kolom.`, element: point.id || null, floor: floor.floor_index, details: { column_id: engColumns.get(gridKey) } }));
      }
      if (point.room_key && !room) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_ROOM_UNKNOWN', message: `Titik listrik ${point.id || '?'} merujuk ruang '${point.room_key}' yang tidak ada di lantai ${floor.floor_index}.`, element: point.id || null, floor: floor.floor_index }));
      }
    }
  }
  const plumbingFixtures = Array.isArray(mep?.plumbing_fixtures) ? mep.plumbing_fixtures : null;
  if (!plumbingFixtures) required.push('mep.plumbing_fixtures (daftar fixture eksplisit)');
  else {
    summary.plumbing_fixtures = plumbingFixtures.length;
    for (const fixture of plumbingFixtures) {
      const floor = floorsByIndex.get(Number(fixture.floor_index));
      if (!floor) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_FLOOR_UNKNOWN', message: `Fixture sanitasi ${fixture.id || '?'} merujuk lantai tak dikenal.`, element: fixture.id || null, details: fixture }));
        continue;
      }
      const room = floor.rooms.find((r) => r.key === fixture.room_key || (fixture.x_m !== undefined && insideRoom(r, Number(fixture.x_m), Number(fixture.y_m))));
      const wet = /bathroom|kitchen/.test(room?.category || '');
      if (!room) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_FIXTURE_OUTSIDE_ROOM', message: `Fixture sanitasi ${fixture.id || '?'} tidak berada di ruang lantai ${floor.floor_index}.`, element: fixture.id || null, floor: floor.floor_index, details: fixture }));
      } else if (/wastafel|toilet|kran|shower|sink|closet|floor_drain/i.test(`${fixture.type || ''} ${fixture.label || ''}`) && !wet) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'warning', code: 'WET_FIXTURE_OUTSIDE_WET_ROOM', message: `Fixture basah ${fixture.id || '?'} ditempatkan di ruang non-basah (${room.label}).`, element: fixture.id || null, floor: floor.floor_index, details: { room_key: room.key, type: fixture.type } }));
      }
      if (fixture.room_key && !room) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_ROOM_UNKNOWN', message: `Fixture ${fixture.id || '?'} merujuk ruang '${fixture.room_key}' yang tidak ada di lantai ${floor.floor_index}.`, element: fixture.id || null, floor: floor.floor_index }));
      }
    }
  }
  const shafts = Array.isArray(mep?.shafts) ? mep.shafts : null;
  if (!shafts) required.push('mep.shafts (daftar shaft/riser eksplisit)');
  else {
    summary.shafts = shafts.length;
    for (const shaft of shafts) {
      const floor = floorsByIndex.get(Number(shaft.floor_index));
      if (!floor) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'MEP_FLOOR_UNKNOWN', message: `Shaft ${shaft.id || '?'} merujuk lantai tak dikenal.`, element: shaft.id || null, details: shaft }));
        continue;
      }
      const x = Number(shaft.x_m);
      const y = Number(shaft.y_m);
      const w = Number(shaft.width_m);
      const d = Number(shaft.depth_m);
      if (![x, y, w, d].every(Number.isFinite) || !(w > 0) || !(d > 0)) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'SHAFT_GEOMETRY_INVALID', message: `Shaft ${shaft.id || '?'} kekurangan geometri valid (x/y/width/depth).`, element: shaft.id || null, floor: floor.floor_index, details: shaft }));
        continue;
      }
      if (x < 0 || y < 0 || x + w > floor.width_m + 0.01 || y + d > floor.depth_m + 0.01) {
        conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'SHAFT_OUT_OF_BOUNDS', message: `Shaft ${shaft.id || '?'} keluar dari tapak lantai ${floor.floor_index}.`, element: shaft.id || null, floor: floor.floor_index, details: { x, y, width: w, depth: d } }));
      }
      for (const room of floor.rooms) {
        const overlap = roomsOverlap({ x, y, width: w, depth: d }, room);
        if (overlap && overlap.area > 0.05) {
          conflicts.push(makeConflict({ category: 'mep_architecture', severity: 'warning', code: 'SHAFT_OVERLAPS_ROOM', message: `Shaft ${shaft.id || '?'} memotong ruang '${room.label}' ${round(overlap.area, 2)} m² di lantai ${floor.floor_index}.`, element: shaft.id || null, floor: floor.floor_index, details: { room_key: room.key, overlap } }));
        }
      }
      // Shaft tidak boleh menutup posisi kolom grid.
      for (const [key, columnId] of engColumns) {
        const [cx, cy] = key.split(':').map(Number);
        if (cx >= x - 0.05 && cx <= x + w + 0.05 && cy >= y - 0.05 && cy <= y + d + 0.05) {
          conflicts.push(makeConflict({ category: 'mep_structure', severity: 'error', code: 'SHAFT_COLUMN_CONFLICT', message: `Shaft ${shaft.id || '?'} menutupi posisi kolom ${columnId} di lantai ${floor.floor_index}.`, element: shaft.id || null, floor: floor.floor_index, details: { column_id: columnId, grid_position_m: { x: cx, y: cy } } }));
        }
      }
    }
  }
  const loads = mep?.electrical_load;
  let electricalLoad = null;
  if (loads) {
    const connected = Number(loads.connected_load_kVA);
    const supply = Number(loads.supply_capacity_kVA);
    if (Number.isFinite(connected) && Number.isFinite(supply)) {
      electricalLoad = {
        connected_load_kVA: connected,
        supply_capacity_kVA: supply,
        utilization: round(connected / supply, 4),
        ok: connected <= supply,
        note: 'Perbandingan langsung beban terpasang terhadap kapasitas suplai; faktor kebutuhan/diversitas tidak diasumsikan.',
      };
      if (connected > supply) conflicts.push(makeConflict({ category: 'mep', severity: 'error', code: 'ELECTRICAL_CAPACITY_EXCEEDED', message: `Beban listrik terpasang ${connected} kVA melebihi kapasitas suplai ${supply} kVA.` }));
    }
  } else {
    required.push('mep.electrical_load (connected_load_kVA & supply_capacity_kVA, bila ingin diperiksa)');
  }
  return { conflicts, required_data: required, summary, electricalLoad };
}

function collectSpecifications({ architectural, engineering, explicit }) {
  const required = [];
  const list = [];
  if (Array.isArray(explicit)) {
    for (const item of explicit) {
      if (!item || typeof item !== 'object') continue;
      if (!item.item || item.value === undefined) continue;
      list.push({ category: item.category || 'explicit', item: String(item.item), value: item.value, unit: item.unit || null, source: item.source || 'explicit_input' });
    }
  }
  if (engineering?.materials?.length || engineering?.sections?.length) {
    for (const material of engineering.materials || []) {
      list.push({ category: 'material', item: material.id, value: { type: material.type, E_kPa: material.E_kPa, fc_kPa: material.fc_kPa, fy_kPa: material.fy_kPa, density_kN_m3: material.density_kN_m3 }, source: 'engineering_model.materials' });
    }
    for (const section of engineering.sections || []) {
      list.push({ category: 'section', item: section.id, value: { type: section.type, material_id: section.material_id, A_m2: section.A_m2, I_m4: section.I_m4, width_m: section.width_m, depth_m: section.depth_m, thickness_m: section.thickness_m }, source: 'engineering_model.sections' });
    }
  } else {
    required.push('materials/sections eksplisit (engineering model) untuk daftar spesifikasi');
  }
  if (!list.length) required.push('spesifikasi material/komponen eksplisit (tidak ada nilai yang dikarang)');
  return { specifications: list, required_data: required };
}

export function analyzeCoordination({ project = null, floors = [], engineeringModel = null, mep = {}, specifications = null, architecturalModel = null } = {}) {
  const archModel = architecturalModel || buildBuildingModel({ project, floors });
  const architectureConflicts = checkArchitecture(archModel);
  const structureConflicts = checkStructureAgainstArchitecture(engineeringModel, archModel);
  const mepResult = checkMep(archModel, engineeringModel, mep || {});
  const specs = collectSpecifications({ architectural: archModel, engineering: engineeringModel, explicit: specifications });
  const conflicts = [...architectureConflicts, ...structureConflicts, ...mepResult.conflicts];
  const missingData = [...new Set([...mepResult.required_data, ...specs.required_data])];
  const counts = {
    total: conflicts.length,
    error: conflicts.filter((c) => c.severity === 'error').length,
    warning: conflicts.filter((c) => c.severity === 'warning').length,
    by_category: conflicts.reduce((acc, c) => { acc[c.category] = (acc[c.category] || 0) + 1; return acc; }, {}),
  };
  return {
    engine: 'coordination-engine',
    generated_at: new Date().toISOString(),
    project_id: project?.id ?? archModel?.project?.id ?? null,
    model_source: archModel.meta?.source || null,
    status: counts.error ? 'conflicts_found' : (missingData.length ? 'requires_data' : 'coordinated'),
    counts,
    conflicts,
    mep: {
      summary: mepResult.summary,
      electrical_load: mepResult.electricalLoad,
      required_data: mepResult.required_data,
    },
    specifications: specs.specifications,
    construction_details_available: {
      drawing_sheets: ['denah per lantai', 'tampak', 'potongan', 'rencana atap', 'rencana pondasi & sloof', 'rencana struktur tiap lantai', 'rencana rangka atap', 'detail konstruksi skematik', 'perhitungan volume'],
      note: 'Detail gambar berasal dari Drawing Engine yang sama; dimensi/tulangan hanya terisi bila hasil desain eksplisit diberikan.',
    },
    required_data: missingData,
    safety_verified: false,
    standard_compliance: 'not_evaluated',
    note: 'Koordinasi memeriksa konsistensi geometris/administratif; tidak menyatakan desain aman atau memenuhi SNI.',
  };
}

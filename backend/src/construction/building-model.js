/**
 * Model bangunan deterministik — SATU sumber geometri & logika arsitektur
 * untuk denah, tampak, potongan, rencana atap, rencana struktur, dan validasi
 * gambar kerja.
 *
 * Prinsip:
 * - Geometri ruang berasal dari `project_floors` (termasuk kustomisasi
 *   pengguna). Modul ini tidak menggeser/menghapus ruang yang sah; bila ada
 *   pelanggaran (keluar batas, tumpang tindih) pelanggaran dilaporkan sebagai
 *   isu validasi, bukan diperbaiki diam-diam.
 * - Pintu, jendela, akses ruang, tangga, grid struktur, dan level diturunkan
 *   secara deterministik dari geometri yang sama sehingga semua lembar gambar
 *   saling konsisten.
 * - Tidak ada dimensi penampang/tulangan struktur yang dikarang. Grid dan
 *   elemen struktur digambar skematik dan ditandai `validated: false` sampai
 *   ada perhitungan engineer.
 */
import {
  classifyBuildingShowcase, projectBuildingType, roofSpecForShowcase,
} from './building-type.js';

const EPS = 0.035;
const DEFAULT_CEILING = 3;

export const SEVERITY = { ERROR: 'error', WARNING: 'warning', INFO: 'info' };

const EXTERIOR_CIRCULATION = /teras|carport|garasi|halaman|parkir|balkon|terrace|beranda|selasar luar/i;
const STAIR_LABEL = /tangga|stair/i;
const CORRIDOR_LABEL = /koridor|lorong|selasar|hall|hallway/i;

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function roomCategory(room) {
  if (room?.category) return String(room.category);
  const label = ` ${String(room?.label || room?.key || '').toLowerCase()} `;
  if (/kamar mandi|toilet|\bwc\b|bathroom|mandi/.test(label)) return 'bathroom';
  if (/dapur|kitchen|pantry|servis|laundry|jemur/.test(label)) return 'kitchen';
  if (/tamu|keluarga|ruang utama|lobi|resepsionis|class|kelas|meeting|rapat|auditorium/.test(label)) return 'living';
  if (/kamar tidur|tidur|bedroom|\bkamar\b/.test(label)) return 'bedroom';
  if (/kantor|studio|workshop|bengkel|gudang|klinik|toko|ruang kerja/.test(label)) return 'work';
  if (/koridor|lorong|tangga|teras|carport|garasi|selasar|halaman|parkir/.test(label)) return 'circulation';
  return 'other';
}

function isInternalCirculation(room) {
  if (room.category !== 'circulation') return false;
  const text = `${room.label || ''} ${room.key || ''}`;
  return !EXTERIOR_CIRCULATION.test(text);
}

function isStair(room) {
  return STAIR_LABEL.test(`${room.label || ''} ${room.key || ''}`);
}

function isCorridor(room) {
  return CORRIDOR_LABEL.test(`${room.label || ''} ${room.key || ''}`) || (isInternalCirculation(room) && !isStair(room));
}

function normalizeFloor(floor, project, index) {
  const width = round2(Number(floor?.width_m) || Number(project?.land_info?.length) * Math.sqrt(Number(project?.land_info?.kdb) || 0.6) || 10);
  const depth = round2(Number(floor?.depth_m) || Number(project?.land_info?.width) * Math.sqrt(Number(project?.land_info?.kdb) || 0.6) || 8);
  const ceiling = round2(Number(floor?.ceiling_height_m || project?.building_requirements?.ceiling_height_m) || DEFAULT_CEILING);
  const roomInputs = Array.isArray(floor?.rooms) ? floor.rooms : [];
  const seen = new Set();
  const rooms = [];
  roomInputs.forEach((raw, roomIndex) => {
    if (!raw || typeof raw !== 'object') return;
    const x = Number(raw.x);
    const y = Number(raw.y);
    const w = Number(raw.width);
    const d = Number(raw.depth);
    if (![x, y, w, d].every(Number.isFinite) || w <= 0 || d <= 0) return;
    let key = String(raw.key || `room_${roomIndex + 1}`);
    while (seen.has(key)) key = `${key}_${roomIndex + 1}`;
    seen.add(key);
    const category = roomCategory(raw);
    const label = String(raw.label || raw.key || 'Ruang');
    rooms.push({
      ...raw,
      key,
      label,
      category,
      x: round2(x),
      y: round2(y),
      width: round2(w),
      depth: round2(d),
      area: round2(w * d),
      area_declared: Number.isFinite(Number(raw.area)) ? round2(Number(raw.area)) : null,
      area_source: raw.area_source || (Number.isFinite(Number(raw.area)) ? 'project_data' : 'derived'),
      _index: roomIndex,
    });
  });
  return {
    ...floor,
    floor_index: Number(floor?.floor_index) || index + 1,
    width_m: width,
    depth_m: depth,
    ceiling_height_m: ceiling,
    rooms,
    is_custom: Boolean(floor?.is_custom),
    notes: Array.isArray(floor?.notes) ? floor.notes : [],
  };
}

/* --------------------------- Dinding & bukaan ---------------------------- */

export function collectWallSegments(rooms, width, depth) {
  const intervals = new Map();
  const add = (orient, coord, a, b) => {
    if (b - a < 0.05) return;
    const c = round2(coord);
    const key = `${orient}:${c}`;
    if (!intervals.has(key)) intervals.set(key, { orient, coord: c, list: [] });
    intervals.get(key).list.push([round2(Math.min(a, b)), round2(Math.max(a, b))]);
  };
  for (const room of rooms) {
    add('h', room.y, room.x, room.x + room.width);
    add('h', room.y + room.depth, room.x, room.x + room.width);
    add('v', room.x, room.y, room.y + room.depth);
    add('v', room.x + room.width, room.y, room.y + room.depth);
  }
  const segments = [];
  for (const group of intervals.values()) {
    group.list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let current = null;
    for (const pair of group.list) {
      if (!current) current = [...pair];
      else if (pair[0] <= current[1] + 0.03) current[1] = Math.max(current[1], pair[1]);
      else {
        segments.push({ orient: group.orient, coord: group.coord, a: current[0], b: current[1] });
        current = [...pair];
      }
    }
    if (current) segments.push({ orient: group.orient, coord: group.coord, a: current[0], b: current[1] });
  }
  return segments.map((segment) => {
    const exterior = segment.orient === 'h'
      ? (Math.abs(segment.coord) < EPS || Math.abs(segment.coord - depth) < EPS)
      : (Math.abs(segment.coord) < EPS || Math.abs(segment.coord - width) < EPS);
    return { ...segment, exterior };
  });
}

function roomsOnWall(rooms, orient, coord) {
  return rooms.filter((room) => {
    if (orient === 'h') {
      return (Math.abs(room.y - coord) < EPS || Math.abs(room.y + room.depth - coord) < EPS);
    }
    return (Math.abs(room.x - coord) < EPS || Math.abs(room.x + room.width - coord) < EPS);
  });
}

function overlapLength(room, orient, coord, a, b) {
  let lo;
  let hi;
  if (orient === 'h') {
    if (Math.abs(room.y - coord) > EPS && Math.abs(room.y + room.depth - coord) > EPS) return 0;
    lo = Math.max(room.x, a);
    hi = Math.min(room.x + room.width, b);
  } else {
    if (Math.abs(room.x - coord) > EPS && Math.abs(room.x + room.width - coord) > EPS) return 0;
    lo = Math.max(room.y, a);
    hi = Math.min(room.y + room.depth, b);
  }
  return Math.max(0, hi - lo);
}

/**
 * Turunkan pintu, jendela, akses ruang, dan bukaan fasad dari geometri.
 * Semua bukaan memakai satuan meter pada koordinat denah yang sama.
 */
function deriveOpenings(floor, width, depth, grid = null, options = {}) {
  const rooms = floor.rooms;
  const walls = collectWallSegments(rooms, width, depth);
  const doors = [];
  const windows = [];
  const issues = [];
  const occupied = new Map(); // `${orient}:${coord}` -> [{a,b,kind}]
  const wallKey = (orient, coord) => `${orient}:${round2(coord)}`;

  const blocked = (orient, coord, a, b) => {
    const list = occupied.get(wallKey(orient, coord)) || [];
    return list.some((item) => Math.min(b, item.b) - Math.max(a, item.a) > 0.02);
  };
  const reserve = (orient, coord, a, b, kind) => {
    const key = wallKey(orient, coord);
    if (!occupied.has(key)) occupied.set(key, []);
    occupied.get(key).push({ a: round2(a), b: round2(b), kind });
  };

  /** Cari celah bebas pada segmen [segA, segB] dinding. */
  const findSlot = (orient, coord, segA, segB, desiredWidth, { margin = 0.28, prefer = 0.5 } = {}) => {
    const list = (occupied.get(wallKey(orient, coord)) || [])
      .map((item) => ({ a: Math.max(segA, item.a - 0.18), b: Math.min(segB, item.b + 0.18) }))
      .filter((item) => item.b > item.a)
      .sort((x, y) => x.a - y.a);
    const gaps = [];
    let cursor = segA + margin;
    for (const item of list) {
      if (item.a > cursor + 0.1) gaps.push([cursor, item.a]);
      cursor = Math.max(cursor, item.b);
    }
    if (cursor < segB - margin) gaps.push([cursor, segB - margin]);
    // Hindari garis kolom grid struktur: bukaan tidak boleh menabrak kolom.
    const lines = grid ? (orient === 'h' ? grid.xs : grid.ys) || [] : [];
    const clearGaps = [];
    for (const [a, b] of gaps) {
      let start = a;
      for (const line of [...lines].sort((x, y) => x - y)) {
        const lo = line - 0.14;
        const hi = line + 0.14;
        if (hi <= start || lo >= b) continue;
        if (lo > start + 0.01) clearGaps.push([start, Math.min(lo, b)]);
        start = Math.max(start, hi);
      }
      if (b > start + 0.01) clearGaps.push([start, b]);
    }
    const viable = clearGaps
      .map(([a, b]) => ({ a, b, len: b - a }))
      .filter((gap) => gap.len >= 0.7);
    if (!viable.length) return null;
    const target = segA + (segB - segA) * prefer;
    viable.sort((x, y) => Math.abs((x.a + x.b) / 2 - target) - Math.abs((y.a + y.b) / 2 - target));
    const gap = viable[0];
    const w = Math.min(desiredWidth, gap.len);
    const center = clamp(target, gap.a + w / 2, gap.b - w / 2);
    return { center, width: round2(w), a: round2(center - w / 2), b: round2(center + w / 2) };
  };

  const addDoor = ({ orient, coord, segA, segB, width: desired = 0.9, exterior = false, from = null, to = null, prefer = 0.5, role = 'internal' }) => {
    // Pintu tidak boleh menempel sudut/dinding tegak lurus.
    const safeA = segA + 0.12;
    const safeB = segB - 0.12;
    if (safeB - safeA < 0.66) return null;
    const slot = findSlot(orient, coord, safeA, safeB, Math.min(desired, safeB - safeA), { margin: 0, prefer });
    if (!slot || slot.width < 0.66) return null;
    const door = {
      kind: 'door',
      role,
      orient,
      coord: round2(coord),
      center: slot.center,
      width: slot.width,
      a: slot.a,
      b: slot.b,
      exterior,
      from,
      to,
      swing: orient === 'h' ? (coord > depth / 2 ? 1 : -1) : (coord > width / 2 ? 1 : -1),
    };
    doors.push(door);
    reserve(orient, coord, slot.a, slot.b, 'door');
    return door;
  };

  const addWindow = ({ orient, coord, segA, segB, width: desired = 1.4, room = null, prefer = 0.5 }) => {
    const safeA = segA + 0.35;
    const safeB = segB - 0.35;
    if (safeB - safeA < 0.9) return null;
    const slot = findSlot(orient, coord, safeA, safeB, Math.min(desired, safeB - safeA), { margin: 0, prefer });
    if (!slot || slot.width < 0.7) return null;
    const win = {
      kind: 'window',
      orient,
      coord: round2(coord),
      center: slot.center,
      width: slot.width,
      a: slot.a,
      b: slot.b,
      exterior: true,
      room,
    };
    windows.push(win);
    reserve(orient, coord, slot.a, slot.b, 'window');
    return win;
  };

  // Pasangan ruang yang berbagi dinding (kandidat pintu internal).
  const adjacencies = [];
  walls.forEach((wall) => {
    const touching = roomsOnWall(rooms, wall.orient, wall.coord)
      .map((room) => ({ room, length: overlapLength(room, wall.orient, wall.coord, wall.a, wall.b) }))
      .filter((item) => item.length > 0.5);
    for (let i = 0; i < touching.length; i += 1) {
      for (let j = i + 1; j < touching.length; j += 1) {
        const a = touching[i];
        const b = touching[j];
        const lo = wall.orient === 'h'
          ? Math.max(a.room.x, b.room.x)
          : Math.max(a.room.y, b.room.y);
        const hi = wall.orient === 'h'
          ? Math.min(a.room.x + a.room.width, b.room.x + b.room.width)
          : Math.min(a.room.y + a.room.depth, b.room.y + b.room.depth);
        if (hi - lo < 0.8) continue;
        adjacencies.push({
          orient: wall.orient,
          coord: wall.coord,
          a: round2(lo),
          b: round2(hi),
          roomA: a.room,
          roomB: b.room,
          exterior: wall.exterior,
        });
      }
    }
  });

  // 1. Pintu masuk utama di sisi depan (y = depth) bila memungkinkan.
  const frontRooms = rooms
    .filter((room) => Math.abs(room.y + room.depth - depth) < EPS && !isStair(room))
    .sort((a, b) => {
      const score = (room) => {
        if (EXTERIOR_CIRCULATION.test(`${room.label || ''} ${room.key || ''}`)) return 0;
        if (isCorridor(room)) return 1;
        if (room.category === 'living') return 2;
        if (room.category === 'kitchen') return 3;
        return 4;
      };
      return score(a) - score(b) || Math.abs(a.x + a.width / 2 - width / 2) - Math.abs(b.x + b.width / 2 - width / 2);
    });
  let entryRoom = null;
  const upperFloor = Number(floor.floor_index) > 1;
  if (!upperFloor) {
    for (const room of frontRooms) {
      const door = addDoor({
        orient: 'h', coord: depth, segA: room.x, segB: room.x + room.width,
        width: Number(options.entryDoorWidth) || 1.0, exterior: true, from: null, to: room.key, prefer: 0.5, role: 'entry',
      });
      if (door) { entryRoom = room; break; }
    }
    if (!entryRoom) {
      issues.push({ severity: SEVERITY.WARNING, code: 'ENTRY_NOT_FOUND', message: 'Tidak ada ruang di sisi depan yang cukup lebar untuk pintu masuk utama.' });
    }
  } else {
    // Lantai atas diakses dari tangga (bukan pintu luar baru). Titik awal
    // keterjangkauan adalah tangga, lalu pintu ke koridor/ruang.
    entryRoom = rooms.find(isStair) || rooms.find(isCorridor) || rooms.find((room) => room.category === 'circulation') || null;
  }

  // 2. Pintu internal: utamakan sirkulasi <-> ruang, lalu antar-ruang bila
  // tidak ada sirkulasi. Setiap ruang non-sirkulasi minimal satu pintu.
  const internalLinks = new Set();
  const linkKey = (a, b) => [a, b].sort().join('|');
  const linkDoor = (pair, prefer = 0.5) => {
    if (pair.exterior) return null;
    const key = linkKey(pair.roomA.key, pair.roomB.key);
    if (internalLinks.has(key)) return null;
    const width = pair.roomA.category === 'bathroom' || pair.roomB.category === 'bathroom' ? 0.78 : 0.88;
    const door = addDoor({
      orient: pair.orient, coord: pair.coord, segA: pair.a, segB: pair.b,
      width, exterior: false, from: pair.roomA.key, to: pair.roomB.key, prefer, role: 'internal',
    });
    if (door) internalLinks.add(key);
    return door;
  };

  const internalRooms = rooms.filter((room) => isInternalCirculation(room) || room.category !== 'circulation');
  const circulationPairs = adjacencies
    .filter((pair) => {
      const stairA = isStair(pair.roomA);
      const stairB = isStair(pair.roomB);
      // Tangga tidak dijadikan pintu tembus tiap ruang: cukup satu akses dari
      // koridor/sirkulasi. Ruang yang bersebelahan dengan tangga tetap punya
      // pintu ke koridor bila ada.
      if (stairA || stairB) {
        const other = stairA ? pair.roomB : pair.roomA;
        return isCorridor(other);
      }
      return (isInternalCirculation(pair.roomA) || isInternalCirculation(pair.roomB))
        && (pair.roomA.category !== 'circulation' || pair.roomB.category !== 'circulation');
    })
    .sort((a, b) => (b.b - b.a) - (a.b - a.a));
  for (const pair of circulationPairs) {
    linkDoor(pair, 0.5);
  }
  // Hubungkan koridor <-> tangga / koridor lain.
  adjacencies
    .filter((pair) => pair.roomA.category === 'circulation' && pair.roomB.category === 'circulation' && !pair.exterior)
    .forEach((pair) => linkDoor(pair, 0.5));

  // Ruang yang belum punya pintu: cari tetangga (utamakan sudah terhubung).
  const hasDoor = (room) => entryRoom?.key === room.key || doors.some((door) => door.from === room.key || door.to === room.key);
  for (const room of rooms) {
    if (hasDoor(room)) continue;
    if (isStair(room)) {
      // Tangga harus terhubung ke sirkulasi terdekat.
    }
    const neighbors = adjacencies
      .filter((pair) => !pair.exterior && (pair.roomA.key === room.key || pair.roomB.key === room.key))
      .sort((a, b) => {
        const otherA = a.roomA.key === room.key ? a.roomB : a.roomA;
        const otherB = b.roomA.key === room.key ? b.roomB : b.roomA;
        const score = (other) => (isInternalCirculation(other) ? 0 : hasDoor(other) ? 1 : other.category === 'circulation' ? 2 : 3);
        return score(otherA) - score(otherB) || (b.b - b.a) - (a.b - a.a);
      });
    for (const pair of neighbors) {
      const normalized = pair.roomA.key === room.key
        ? pair
        : { ...pair, roomA: pair.roomB, roomB: pair.roomA, a: pair.a, b: pair.b };
      if (linkDoor(normalized, 0.5)) break;
    }
    if (!hasDoor(room)) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'ROOM_NO_ACCESS',
        message: `Ruang "${room.label}" (${room.key}) tidak memiliki pintu/akses dari ruang lain.`,
        room: room.key,
      });
    }
  }

  // 3. Jendela pada dinding luar untuk setiap ruang (maks 2 per ruang).
  const exteriorWalls = walls.filter((wall) => wall.exterior);
  for (const room of rooms) {
    const roomWalls = exteriorWalls
      .map((wall) => {
        const length = overlapLength(room, wall.orient, wall.coord, wall.a, wall.b);
        return { wall, length };
      })
      .filter((item) => item.length >= 1.0)
      .sort((a, b) => b.length - a.length);
    if (!roomWalls.length) continue;
    // Sirkulasi eksterior (teras/carport) tidak wajib jendela; tangga boleh 1.
    const maxWindows = isStair(room) ? 1 : (room.category === 'circulation' ? 1 : 2);
    let placedCount = 0;
    for (const { wall, length } of roomWalls) {
      if (placedCount >= maxWindows) break;
      // Hindari jendela tepat pada sisi yang sudah ada pintu masuk.
      const lo = wall.orient === 'h' ? room.x : room.y;
      const hi = lo + (wall.orient === 'h' ? room.width : room.depth);
      const desired = room.category === 'bathroom' ? 0.75 : Math.min(1.55, Math.max(0.95, length * 0.45));
      const win = addWindow({
        orient: wall.orient, coord: wall.coord, segA: lo, segB: hi,
        width: desired, room: room.key, prefer: 0.5,
      });
      if (win) placedCount += 1;
    }
  }

  // 4. Validasi tabrakan bukaan & lebar bukaan.
  const byWall = new Map();
  [...doors, ...windows].forEach((opening) => {
    const key = wallKey(opening.orient, opening.coord);
    if (!byWall.has(key)) byWall.set(key, []);
    byWall.get(key).push(opening);
  });
  for (const [key, list] of byWall.entries()) {
    const sorted = [...list].sort((a, b) => a.center - b.center);
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = sorted[i - 1];
      const curr = sorted[i];
      if (curr.a - prev.b < -0.01) {
        issues.push({
          severity: SEVERITY.ERROR,
          code: 'OPENING_COLLISION',
          message: `Bukaan bertabrakan pada dinding ${key}: ${prev.kind} (${prev.width} m) dan ${curr.kind} (${curr.width} m).`,
        });
      }
    }
  }

  // 5. Graf akses dari pintu masuk (lintas pintu).
  const graph = new Map();
  rooms.forEach((room) => graph.set(room.key, new Set()));
  doors.forEach((door) => {
    if (door.from && door.to) {
      if (!graph.has(door.from)) graph.set(door.from, new Set());
      if (!graph.has(door.to)) graph.set(door.to, new Set());
      graph.get(door.from).add(door.to);
      graph.get(door.to).add(door.from);
    } else if (door.to) {
      if (!graph.has(door.to)) graph.set(door.to, new Set());
      graph.get(door.to).add('__outside__');
    }
  });
  const reachable = new Set();
  if (entryRoom) {
    const queue = [entryRoom.key];
    reachable.add(entryRoom.key);
    while (queue.length) {
      const current = queue.shift();
      for (const next of graph.get(current) || []) {
        if (next === '__outside__' || reachable.has(next)) continue;
        reachable.add(next);
        queue.push(next);
      }
    }
  }
  for (const room of rooms) {
    if (!reachable.has(room.key) && hasDoor(room)) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'ROOM_UNREACHABLE',
        message: `Ruang "${room.label}" punya pintu tetapi tidak terhubung ke pintu masuk utama.`,
        room: room.key,
      });
    }
  }

  return {
    walls,
    doors,
    windows,
    entry_room: entryRoom?.key || null,
    reachable_rooms: [...reachable],
    issues,
  };
}

/* ------------------------------ Struktur --------------------------------- */

function structuralAxis(edges, span, maxSpan = 4.2) {
  const sorted = [...new Set(edges.map((value) => round2(clamp(value, 0, span))))].sort((a, b) => a - b);
  const kept = [0];
  sorted.forEach((value) => {
    if (value <= 0.35 || value >= span - 0.35) return;
    if (value - kept[kept.length - 1] < 0.9) return;
    if (span - value < 0.9) return;
    kept.push(value);
  });
  if (kept[kept.length - 1] < span - 0.05) kept.push(span);
  // Subdivisi bay yang terlalu panjang (skematik, bukan hasil hitung struktur).
  const out = [kept[0]];
  for (let i = 1; i < kept.length; i += 1) {
    const a = kept[i - 1];
    const b = kept[i];
    const pieces = Math.max(1, Math.ceil((b - a) / maxSpan));
    for (let p = 1; p <= pieces; p += 1) out.push(round2(a + ((b - a) * p) / pieces));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

function axisLabels(count) {
  const out = [];
  let n = count;
  let prefix = '';
  // A..Z lalu AA..
  let index = 0;
  while (out.length < count) {
    let value = index;
    let label = '';
    do {
      label = String.fromCharCode(65 + (value % 26)) + label;
      value = Math.floor(value / 26) - 1;
    } while (value >= 0);
    out.push(label);
    index += 1;
  }
  void n;
  void prefix;
  return out;
}

function buildStructure(floors, issues) {
  const base = floors[0];
  const width = base?.width_m || 0;
  const depth = base?.depth_m || 0;
  const xEdges = [];
  const yEdges = [];
  floors.forEach((floor) => {
    floor.rooms.forEach((room) => {
      xEdges.push(room.x, room.x + room.width);
      yEdges.push(room.y, room.y + room.depth);
    });
  });
  xEdges.push(0, width);
  yEdges.push(0, depth);
  const xs = structuralAxis(xEdges, width);
  const ys = structuralAxis(yEdges, depth);
  const grid = {
    x: xs.map((coord, index) => ({ coord, label: axisLabels(xs.length)[index] })),
    y: ys.map((coord, index) => ({ coord, label: String(index + 1) })),
    xs,
    ys,
  };
  const memberNote = 'Ukuran penampang, tulangan, dan kapasitas elemen struktur belum dihitung (perlu engineer).';
  const columns = [];
  ys.forEach((y) => xs.forEach((x) => columns.push({ x, y, tag: 'K1' })));
  const beams = [];
  ys.forEach((y) => {
    for (let i = 1; i < xs.length; i += 1) beams.push({ orient: 'h', coord: y, a: xs[i - 1], b: xs[i], tag: 'B1' });
  });
  xs.forEach((x) => {
    for (let i = 1; i < ys.length; i += 1) beams.push({ orient: 'v', coord: x, a: ys[i - 1], b: ys[i], tag: 'B1' });
  });
  const lateralArea = floors.map((floor) => round2(2 * (floor.width_m + floor.depth_m) * floor.ceiling_height_m));
  const slabArea = floors.reduce((sum, floor) => sum + floor.width_m * floor.depth_m, 0);
  const structure = {
    validated: false,
    basis: 'grid_skematik',
    note: memberNote,
    grid,
    columns,
    beams,
    slabs: floors.map((floor) => ({
      floor_index: floor.floor_index,
      area_m2: round2(floor.width_m * floor.depth_m),
      thickness_m: null,
      status: 'belum_dihitung',
    })),
    footings: columns.map((col) => ({ x: col.x, y: col.y, tag: 'F1', size_m: null, status: 'belum_dihitung' })),
    sloof: beams.map((beam) => ({ ...beam, tag: 'S1', size_m: null, status: 'belum_dihitung' })),
    roof: {
      system: 'rangka_atap_skematik',
      validated: false,
      truss_spacing_m: null,
      member_sizes: null,
      note: 'Jenis rangka, jarak kuda-kuda, dan dimensi profil atap belum dihitung.',
    },
    summary: {
      columns: columns.length,
      beams: beams.length,
      footings: columns.length,
      slab_area_m2: round2(slabArea),
      lateral_wall_area_m2: round2(lateralArea.reduce((a, b) => a + b, 0)),
      note: memberNote,
    },
  };
  issues.push({
    severity: SEVERITY.INFO,
    code: 'STRUCTURE_NOT_CALCULATED',
    message: memberNote,
  });
  return structure;
}

/* ------------------------------- Validasi -------------------------------- */

function rectOverlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const d = Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y);
  return (w > EPS && d > EPS) ? { area: round2(w * d), w: round2(w), d: round2(d) } : null;
}

function validateFloor(floor, issues) {
  const width = floor.width_m;
  const depth = floor.depth_m;
  if (!(width > 0) || !(depth > 0)) {
    issues.push({ severity: SEVERITY.ERROR, code: 'FLOOR_DIMENSIONS_MISSING', message: `Dimensi tapak lantai ${floor.floor_index} belum diisi.` });
  }
  for (const room of floor.rooms) {
    if (room.x < -EPS || room.y < -EPS || room.x + room.width > width + 0.05 || room.y + room.depth > depth + 0.05) {
      issues.push({
        severity: SEVERITY.ERROR,
        code: 'ROOM_OUT_OF_BOUNDS',
        message: `Ruang "${room.label}" di lantai ${floor.floor_index} keluar dari tapak ${width} × ${depth} m.`,
        floor: floor.floor_index,
        room: room.key,
      });
    }
    if (room.area_declared !== null && Math.abs(room.area_declared - room.area) > Math.max(0.15, room.area * 0.03)) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'ROOM_AREA_MISMATCH',
        message: `Luas tercatat ruang "${room.label}" (${room.area_declared} m²) berbeda dari geometri ${room.width} × ${room.depth} m = ${room.area} m².`,
        floor: floor.floor_index,
        room: room.key,
      });
    }
  }
  for (let i = 0; i < floor.rooms.length; i += 1) {
    for (let j = i + 1; j < floor.rooms.length; j += 1) {
      const overlap = rectOverlap(floor.rooms[i], floor.rooms[j]);
      if (overlap) {
        issues.push({
          severity: SEVERITY.ERROR,
          code: 'ROOM_OVERLAP',
          message: `Ruang "${floor.rooms[i].label}" dan "${floor.rooms[j].label}" di lantai ${floor.floor_index} tumpang tindih ${overlap.w} × ${overlap.d} m.`,
          floor: floor.floor_index,
          rooms: [floor.rooms[i].key, floor.rooms[j].key],
        });
      }
    }
  }
  if (floor.rooms.length && floor.rooms.length > 1 && !floor.rooms.some(isInternalCirculation)) {
    issues.push({
      severity: SEVERITY.WARNING,
      code: 'NO_CIRCULATION',
      message: `Lantai ${floor.floor_index} tidak memiliki koridor/sirkulasi internal; akses ruang hanya lewat pintu antar-ruang.`,
      floor: floor.floor_index,
    });
  }
}

function validateConsistency(model, issues) {
  const { floors, meta, project, analysis } = model;
  if (!floors.length) {
    issues.push({ severity: SEVERITY.ERROR, code: 'NO_FLOORS', message: 'Belum ada denah lantai untuk dijadikan sumber gambar.' });
    return;
  }
  const base = floors[0];
  floors.forEach((floor) => {
    if (Math.abs(floor.width_m - base.width_m) > 0.15 || Math.abs(floor.depth_m - base.depth_m) > 0.15) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'FLOOR_FOOTPRINT_MISMATCH',
        message: `Tapak lantai ${floor.floor_index} (${floor.width_m} × ${floor.depth_m} m) berbeda dari lantai 1 (${base.width_m} × ${base.depth_m} m); gambar tampak/potongan memakai tapak lantai 1.`,
        floor: floor.floor_index,
      });
    }
  });
  const expectedFloors = Number(project?.building_requirements?.floors);
  if (Number.isInteger(expectedFloors) && expectedFloors > 0 && expectedFloors !== floors.length) {
    issues.push({
      severity: SEVERITY.WARNING,
      code: 'FLOOR_COUNT_MISMATCH',
      message: `Data proyek menyebut ${expectedFloors} lantai, sedangkan denah tersimpan berisi ${floors.length} lantai.`,
    });
  }
  // Tangga: wajib untuk >1 lantai dan harus sejajar antar lantai.
  if (floors.length > 1) {
    const stairsByFloor = floors.map((floor) => floor.rooms.filter(isStair));
    const missing = floors.filter((floor, idx) => !stairsByFloor[idx].length).map((floor) => floor.floor_index);
    if (missing.length) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'STAIR_MISSING',
        message: `Bangunan ${floors.length} lantai belum memiliki ruang tangga di lantai ${missing.join(', ')}; hubungan vertikal belum terdefinisi.`,
      });
    } else {
      const refs = stairsByFloor.map((stairs) => stairs[0]);
      const ref = refs[0];
      const refCenter = { x: ref.x + ref.width / 2, y: ref.y + ref.depth / 2 };
      const shifted = refs.findIndex((stair) => {
        const cx = stair.x + stair.width / 2;
        const cy = stair.y + stair.depth / 2;
        return Math.hypot(cx - refCenter.x, cy - refCenter.y) > 0.75;
      });
      if (shifted > 0) {
        issues.push({
          severity: SEVERITY.WARNING,
          code: 'STAIR_MISALIGNED',
          message: `Posisi tangga lantai ${shifted + 1} tidak sejajar dengan tangga lantai 1; tangga antar-lantai tidak tersambung lurus.`,
          floor: shifted + 1,
        });
      }
    }
  }
  // Konsistensi dengan luas RAB (bila analisis tersedia).
  const rabArea = Number(analysis?.rab_estimate?.building_area);
  if (Number.isFinite(rabArea) && rabArea > 0) {
    const geometryArea = floorTotalArea(floors, meta);
    const diff = Math.abs(rabArea - geometryArea);
    if (diff > Math.max(2, rabArea * 0.02)) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'RAB_AREA_MISMATCH',
        message: `Luas bangunan RAB (${round2(rabArea)} m²) berbeda dari total luas denah ${round2(geometryArea)} m²; RAB perlu dianalisis ulang setelah denah diubah.`,
      });
    }
  }
}

function floorTotalArea(floors, meta) {
  const area = floors.reduce((sum, floor) => sum + floor.width_m * floor.depth_m, 0);
  return meta?.geometry_area ?? round2(area);
}

/* ------------------------------ Model utama ------------------------------ */

function normalizeEngineeringRecordInput(input) {
  if (!input || typeof input !== 'object') return null;
  if (input.bridge && typeof input.bridge === 'object') {
    return {
      revision: input.revision ?? null,
      status: input.status ?? null,
      stale: Boolean(input.stale),
      generated_at: input.generated_at ?? null,
      bridge: input.bridge,
    };
  }
  if (input.schema === 'gasin-dah.drawing-bridge/1' && input.elements) {
    return {
      revision: input.revision ?? null,
      status: input.status ?? null,
      stale: Boolean(input.stale),
      generated_at: input.generated_at ?? null,
      bridge: input,
    };
  }
  return null;
}

/**
 * Lengkapi bukaan dengan dimensi & desain fisik yang dipakai bersama oleh
 * gambar kerja (tampak) dan 3D Pameran. Semua nilai diturunkan deterministik
 * dari tinggi plafon lantai dan lebar bukaan — bukan dikarang di frontend.
 */
function enrichOpenings(derived, floor, showcase) {
  const ceiling = Number(floor.ceiling_height_m) || DEFAULT_CEILING;
  const windows = derived.windows.map((win) => {
    const width = Number(win.width) || 0;
    return {
      ...win,
      height_m: round2(Math.min(ceiling * 0.42, 1.35)),
      sill_m: round2(Math.min(ceiling * 0.26, 0.9)),
      panes: width >= 1.5 ? 3 : width >= 0.9 ? 2 : 1,
      rows: 1,
    };
  });
  const doors = derived.doors.map((door) => {
    const exteriorDoor = Boolean(door.exterior || door.role === 'entry');
    return {
      ...door,
      height_m: round2(Math.min(ceiling * 0.68, door.role === 'entry' ? 2.15 : 2.05)),
      design: exteriorDoor
        ? (showcase === 'house' ? 'panel-slit' : showcase === 'building' ? 'glass-double' : 'glass-portal')
        : 'panel',
    };
  });
  return { ...derived, doors, windows };
}

export function buildBuildingModel({
  project,
  analysis = null,
  floors = [],
  generatedAt = new Date().toISOString(),
  engineeringRecord = null,
} = {}) {
  const inputFloors = Array.isArray(floors) ? floors : [];
  const normalized = inputFloors.map((floor, index) => normalizeFloor(floor, project, index));
  const issues = [];
  const engineering = normalizeEngineeringRecordInput(engineeringRecord);
  const engineeringBridge = engineering && !engineering.stale ? engineering.bridge : null;
  const engineeringCalcCount = Number(engineeringBridge?.counts?.calculated) || 0;
  // Hasil desain hanya diterapkan bila record tidak stale DAN ada minimal satu
  // elemen berstatus calculated; selain itu gambar tetap skematik.
  const appliedEngineeringBridge = engineeringCalcCount > 0 ? engineeringBridge : null;

  // Grid struktur skematik dihitung lebih dulu agar bukaan menghindari kolom.
  const structure = normalized.length ? buildStructure(normalized, issues) : null;
  if (structure && appliedEngineeringBridge) {
    structure.engineering = appliedEngineeringBridge;
    structure.summary.engineering_calculated = engineeringCalcCount;
    structure.summary.engineering_total = Number(engineeringBridge.counts?.total) || 0;
    // Pesan skematik "struktur belum dihitung" tidak boleh bertahan saat
    // record engineering berisi elemen calculated sudah diterapkan.
    const staleInfo = issues.findIndex((issue) => issue.code === 'STRUCTURE_NOT_CALCULATED');
    if (staleInfo >= 0) issues.splice(staleInfo, 1);
  } else if (structure && engineering) {
    structure.engineering = null;
    structure.engineering_record = {
      revision: engineering.revision,
      stale: engineering.stale,
      bridge_status: engineering.bridge?.status || null,
    };
  }
  const grid = structure?.grid || null;

  // Gaya bangunan dipakai untuk lebar pintu masuk & desain pintu/jendela agar
  // gambar kerja dan 3D Pameran memakai satu spesifikasi bukaan yang sama.
  const showcase = classifyBuildingShowcase(projectBuildingType(project));
  const entryDoorWidth = showcase === 'house' ? 1.0 : showcase === 'building' ? 1.8 : 2.2;
  normalized.forEach((floor) => {
    validateFloor(floor, issues);
    const derived = deriveOpenings(floor, floor.width_m, floor.depth_m, grid, { entryDoorWidth });
    const openings = enrichOpenings(derived, floor, showcase);
    floor.walls = derived.walls;
    floor.doors = openings.doors;
    floor.windows = openings.windows;
    floor.openings = { doors: openings.doors, windows: openings.windows };
    floor.entry_room = derived.entry_room;
    floor.reachable_rooms = derived.reachable_rooms;
    floor.wall_area_m2 = round2(derived.walls.reduce((sum, wall) => sum + (wall.b - wall.a) * floor.ceiling_height_m, 0));
    issues.push(...derived.issues.map((issue) => ({ ...issue, floor: floor.floor_index })));
  });

  const base = normalized[0] || null;
  const widthM = Number(base?.width_m) || 0;
  const depthM = Number(base?.depth_m) || 0;
  const ceiling = Number(base?.ceiling_height_m) || DEFAULT_CEILING;
  const roofSpec = roofSpecForShowcase(showcase, widthM, depthM);
  const roofHeight = base ? roofSpec.height_m : 0;
  const roof = {
    ...roofSpec,
    height_m: roofHeight,
    pitch: null,
    validated: false,
  };
  // Elevasi: lantai 1 = 0; lantai berikutnya = puncak plafon lantai sebelumnya.
  let cumulative = 0;
  const levels = normalized.map((floor) => {
    const baseLevel = round2(cumulative);
    const topLevel = round2(baseLevel + Number(floor.ceiling_height_m || ceiling));
    cumulative = topLevel;
    return {
      floor_index: floor.floor_index,
      base: baseLevel,
      top: topLevel,
      ceiling_height_m: floor.ceiling_height_m,
    };
  });
  const totalHeight = round2(cumulative);
  const footprint = base ? { width: widthM, depth: depthM } : null;
  const geometryArea = round2(normalized.reduce((sum, floor) => sum + floor.width_m * floor.depth_m, 0));
  const landArea = Number(project?.land_info?.area)
    || (Number(project?.land_info?.length) * Number(project?.land_info?.width)) || null;

  const model = {
    project,
    analysis,
    floors: normalized,
    meta: {
      land_area: Number.isFinite(landArea) && landArea > 0 ? landArea : null,
      geometry_area: geometryArea,
      building_area: geometryArea,
      floors: normalized.length || Number(project?.building_requirements?.floors) || 1,
      footprint,
      ceiling_height: ceiling,
      total_height: totalHeight,
      roof_height: roofHeight,
      roof_type: roof.type,
      building_showcase: showcase,
      generated_at: generatedAt,
      schematic: true,
      architecture_model: true,
      source: 'project_floors',
      note: 'Gambar kerja skematik dari model bangunan deterministik (denah tersimpan/kustomisasi); BUKAN DED tervalidasi.',
    },
    architecture: {
      footprint,
      levels,
      total_height: totalHeight,
      roof,
      grid: null,
      structure: null,
    },
    validation: null,
  };

  validateConsistency(model, issues);
  if (structure) {
    model.architecture.structure = structure;
    model.architecture.grid = structure.grid;
  }

  for (const floor of normalized) {
    if (floor.derived_from_floor) {
      issues.push({
        severity: SEVERITY.INFO,
        code: 'FLOOR_DERIVED',
        message: `Denah lantai ${floor.floor_index} masih salinan lantai ${floor.derived_from_floor}; sesuaikan bila tata ruang lantai ini berbeda.`,
        floor: floor.floor_index,
      });
    }
  }
  issues.push({
    severity: SEVERITY.INFO,
    code: 'DRAWING_SCHEMATIC',
    message: 'Bukaan (pintu/jendela), tangga, atap, dan elemen struktur digambar skematik dari geometri ruang; detail arsitektur/struktur belum tervalidasi.',
  });

  if (engineering) {
    if (engineering.stale) {
      issues.push({
        severity: SEVERITY.WARNING,
        code: 'ENGINEERING_RECORD_STALE',
        source: 'engineering_record',
        message: 'Record engineering lebih lama dari geometri denah saat ini; hasil desain tidak diterapkan pada gambar sampai pipeline dijalankan ulang.',
      });
    } else {
      for (const issue of engineeringBridge?.issues || []) {
        issues.push({
          severity: issue.severity === 'error' ? SEVERITY.ERROR : (issue.severity === 'info' ? SEVERITY.INFO : SEVERITY.WARNING),
          code: issue.code || 'ENGINEERING_RECORD_ISSUE',
          source: 'engineering_record',
          message: issue.message || '',
        });
      }
    }
  }

  const errors = issues.filter((issue) => issue.severity === SEVERITY.ERROR);
  const warnings = issues.filter((issue) => issue.severity === SEVERITY.WARNING);
  const infos = issues.filter((issue) => issue.severity === SEVERITY.INFO);
  const geometryErrors = errors.filter((issue) => issue.source !== 'engineering_record');
  const bridgeCounts = engineeringBridge?.counts || null;
  const bridgeFailures = engineeringBridge
    ? (Number(bridgeCounts?.design_check_failed) || 0) + (Number(bridgeCounts?.section_insufficient) || 0)
    : 0;
  const hasCalculatedDesign = Boolean(appliedEngineeringBridge);
  let validationStatus = 'schematic_unvalidated';
  let documentStatus = 'SKEMATIK — BUKAN DED';
  let validationNote = 'Bukan dokumen DED tervalidasi: dimensi penampang, tulangan, dan detail engineering belum dihitung.';
  if (geometryErrors.length) {
    validationStatus = 'invalid_geometry';
    documentStatus = 'PERLU PERBAIKAN GEOMETRI — BUKAN DED';
  } else if (engineering?.stale) {
    validationStatus = 'stale_engineering_record';
    documentStatus = 'PERLU PERBAIKAN — BUKAN DED';
    validationNote = 'Record engineering lebih lama dari denah saat ini (stale); jalankan ulang pipeline untuk memperbarui dimensi/tulangan.';
  } else if (hasCalculatedDesign && bridgeFailures > 0) {
    validationStatus = 'design_check_required';
    documentStatus = 'PERLU PERBAIKAN — BUKAN DED';
    validationNote = 'Ada elemen desain yang gagal pemeriksaan (design_check_failed/section_insufficient); perbaiki parameter/penampang lalu jalankan ulang.';
  } else if (hasCalculatedDesign) {
    validationStatus = 'design_based_review';
    documentStatus = 'BERBASIS DESAIN — PERLU TINJAUAN ENGINEER';
    validationNote = `${engineeringCalcCount} dari ${Number(bridgeCounts?.total) || 0} elemen memakai hasil desain deterministik (revisi ${engineering.revision ?? '—'}). Tetap perlu tinjauan engineer; bukan DED tervalidasi.`;
  }

  const engineeringSummary = engineering ? {
    present: true,
    revision: engineering.revision ?? null,
    status: engineering.status ?? null,
    stale: Boolean(engineering.stale),
    bridge_status: engineering.bridge?.status || null,
    counts: bridgeCounts,
    applied: hasCalculatedDesign,
    generated_at: engineering.generated_at ?? null,
  } : {
    present: false,
    revision: null,
    status: 'not_saved',
    stale: null,
    bridge_status: null,
    counts: null,
    applied: false,
    generated_at: null,
  };

  model.meta.schematic = !hasCalculatedDesign;
  if (hasCalculatedDesign) {
    model.meta.note = 'Gambar kerja disusun dari model bangunan deterministik dan hasil desain Engineering Engine pada elemen berstatus calculated; tetap PERLU TINJAUAN ENGINEER dan BUKAN DED tervalidasi.';
  }

  model.validation = {
    issues,
    counts: { error: errors.length, warning: warnings.length, info: infos.length },
    status: validationStatus,
    engineering_validated: false,
    document_status: documentStatus,
    note: validationNote,
    engineering_record: engineeringSummary,
    geometry_basis: {
      source: normalized.length ? 'project_floors' : 'none',
      footprint: footprint,
      total_area_m2: geometryArea,
      floor_count: normalized.length,
      rooms: normalized.reduce((sum, floor) => sum + floor.rooms.length, 0),
      doors: normalized.reduce((sum, floor) => sum + floor.doors.length, 0),
      windows: normalized.reduce((sum, floor) => sum + floor.windows.length, 0),
    },
  };
  return model;
}

/** Bukaan pada satu fasad, dipakai gambar tampak & potongan. */
export function facadeOpenings(floor, view) {
  if (!floor) return [];
  const width = floor.width_m;
  const depth = floor.depth_m;
  const all = [...floor.doors, ...floor.windows];
  const matches = all.filter((opening) => {
    if (view === 'front') return opening.orient === 'h' && Math.abs(opening.coord - depth) < 0.06;
    if (view === 'back') return opening.orient === 'h' && Math.abs(opening.coord) < 0.06;
    if (view === 'left') return opening.orient === 'v' && Math.abs(opening.coord) < 0.06;
    if (view === 'right') return opening.orient === 'v' && Math.abs(opening.coord - width) < 0.06;
    return false;
  });
  const span = view === 'front' || view === 'back' ? width : depth;
  return matches.map((opening) => {
    let pos = opening.center;
    // Tampak belakang/kanan dilihat dari sisi luar: sumbu horizontal dicerminkan.
    if (view === 'back' || view === 'right') pos = span - opening.center;
    return { ...opening, pos: round2(pos) };
  });
}

/** Profil atap pada potongan/tampak: konsisten dengan rencana atap. */
export function roofProfile(model, spanAxis) {
  const roof = model.architecture.roof;
  const span = spanAxis === 'x'
    ? model.meta.footprint?.width || 0
    : model.meta.footprint?.depth || 0;
  // Arah ridge: 'x' berarti ridge sejajar sumbu X (potongan A-A).
  if (!roof || !span) return { kind: 'triangle', apex: round2(span / 2), height: 0, ridgeStart: round2(span / 2), ridgeEnd: round2(span / 2) };
  if (roof.type === 'flat') {
    return { kind: 'flat', ridgeStart: 0, ridgeEnd: span, height: roof.height_m };
  }
  const ridge = roof.ridge || { axis: 'x', a: [0, 0], b: [0, 0] };
  const parallel = ridge.axis === spanAxis;
  if (roof.type === 'arch') {
    if (parallel) return { kind: 'arch-parallel', ridgeStart: 0, ridgeEnd: span, height: roof.height_m };
    return { kind: 'arch', ridgeStart: round2(span / 2), ridgeEnd: round2(span / 2), height: roof.height_m };
  }
  if (parallel) {
    const start = spanAxis === 'x' ? ridge.a[0] : ridge.a[1];
    const end = spanAxis === 'x' ? ridge.b[0] : ridge.b[1];
    return { kind: 'trapezoid', ridgeStart: start, ridgeEnd: end, height: roof.height_m };
  }
  return { kind: 'triangle', ridgeStart: round2(span / 2), ridgeEnd: round2(span / 2), height: roof.height_m };
}

export { isInternalCirculation, isStair, isCorridor };

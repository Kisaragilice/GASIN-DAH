/**
 * Generator denah deterministik (Tahap 4).
 *
 * Denah awal dibangun dari data proyek yang sudah ada (land_info +
 * building_requirements.rooms) dengan pembagian pita (strip layout)
 * sederhana. Semua angka diturunkan dari data proyek — luas yang tidak
 * tercatat dibagi proporsional dan ditandai `area_source: 'derived'`,
 * bukan dikarang sebagai standar.
 *
 * Modul ini murni (tanpa DB) agar bisa diuji dengan angka sintetis dan
 * dipakai routes/floors.js.
 */

const DEFAULT_CEILING_HEIGHT_M = 3;
const DEFAULT_WIDTH_M = 10;
const DEFAULT_DEPTH_M = 8;

/** Kategori ruang; warna denah 2D dan material 3D memakai kategori ini. */
export const ROOM_CATEGORIES = ['living', 'bedroom', 'bathroom', 'kitchen', 'work', 'circulation', 'other'];

const CATEGORY_KEYWORDS = [
  ['bathroom', ['kamar mandi', 'toilet', 'wc', 'bathroom', 'mandi', 'kamar mandi']],
  ['kitchen', ['dapur', 'kitchen', 'pantry', 'servis', 'laundry', 'jemur', 'ruang servis']],
  ['living', ['tamu', 'keluarga', 'ronggeng', 'ruang utama', 'balai', 'aul', 'auditorium', 'lobi', 'lobby', 'resepsionis', 'reception', 'class', 'kelas', 'meeting', 'rapat']],
  ['bedroom', ['kamar tidur', 'tidur', 'bedroom', 'kamar']],
  ['work', ['kantor', 'studio', 'workshop', 'bengkel', 'gudang', 'klinik', 'toko', 'ruang kerja']],
  ['circulation', ['koridor', 'lorong', 'tangga', 'teras', 'carport', 'garasi', 'selasar', 'halaman', 'parkir']],
];

/** Kunci template wizard (snake_case) -> kategori. */
const KEY_CATEGORY = {
  tamu: 'living', ruang_tamu: 'living', keluarga: 'living', ruang_keluarga: 'living',
  kamar_tidur: 'bedroom', tidur: 'bedroom', bedroom: 'bedroom',
  kamar_mandi: 'bathroom', mandi: 'bathroom', bathroom: 'bathroom', toilet: 'bathroom',
  dapur: 'kitchen', servis: 'kitchen', laundry: 'kitchen', jemur: 'kitchen',
  kerja: 'work', kantor: 'work', studio: 'work', gudang: 'work', bengkel: 'work', workshop: 'work',
  koridor: 'circulation', tangga: 'circulation', teras: 'circulation', carport: 'circulation', garasi: 'circulation',
};

export function categoryForRoom(room) {
  const key = String(room?.key || room?.type || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (KEY_CATEGORY[key]) return KEY_CATEGORY[key];
  const label = ` ${String(room?.label || room?.key || '').toLowerCase()} `;
  for (const [category, keywords] of CATEGORY_KEYWORDS) {
    if (keywords.some((word) => label.includes(word))) return category;
  }
  return 'other';
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Pecah ruang ber-`count` menjadi instance individual dan alokasikan luas.
 * Ruang dengan `area` eksplisit dipakai apa adanya (`project_data`); ruang
 * lain membagi sisa target secara proporsional terhadap jumlah instance
 * (`derived`). Sisa pembulatan masuk instance pertama agar total tepat.
 */
export function allocateRooms(rooms, targetArea) {
  const instances = [];
  for (const room of rooms) {
    const count = Math.max(1, Math.min(30, Number(room.count) || 1));
    const area = Number(room.area);
    for (let i = 0; i < count; i += 1) {
      instances.push({
        key: count > 1 ? `${room.key || room.type || 'ruang'}_${i + 1}` : String(room.key || room.type || 'ruang'),
        label: count > 1 ? `${room.label || room.key || 'Ruang'} ${i + 1}` : String(room.label || room.key || 'Ruang'),
        area: Number.isFinite(area) && area > 0 ? area : null,
        category: categoryForRoom(room),
      });
    }
  }
  if (!instances.length) return instances;

  const known = instances.reduce((sum, room) => sum + (room.area || 0), 0);
  const missing = instances.filter((room) => room.area === null);
  for (const room of instances) room.area_source = room.area === null ? 'derived' : 'project_data';
  if (missing.length) {
    const remaining = Math.max(targetArea - known, missing.length * 2);
    const each = remaining / missing.length;
    for (const room of missing) room.area = round2(each);
  }
  // Koreksi pembulatan pada instance terbesar.
  const total = instances.reduce((sum, room) => sum + room.area, 0);
  const drift = round2(targetArea - total);
  if (Math.abs(drift) >= 0.01) {
    const largest = instances.reduce((best, room) => (room.area > best.area ? room : best), instances[0]);
    largest.area = round2(largest.area + drift);
  }
  return instances;
}

/**
 * Tata ruang ke dalam pita: setiap instance menempati satu pita dengan
 * lebar sebanding luasnya,orientation bergantian (pita vertikal lalu
 * horizontal) agar tidak menghasilkan strip setipis garis.
 * Origin (0,0) = sudut barat laut denah; satuan meter.
 */
export function layoutRooms(instances, width, depth) {
  const placed = [];
  const totalArea = instances.reduce((sum, room) => sum + (Number(room.area) || 0), 0);
  if (!instances.length || width <= 0 || depth <= 0 || totalArea <= 0) return placed;

  let x = 0;
  let y = 0;
  let vertical = true; // pita vertikal tumbuh sepanjang sumbu X, lalu horizontal

  for (const room of instances) {
    const ratio = (Number(room.area) || 0) / totalArea;

    if (vertical) {
      const bandWidth = Math.min(width - x, width * ratio);
      if (bandWidth <= 0.05) break;
      placed.push(roomShape(room, x, y, bandWidth, depth));
      x = round2(x + bandWidth);
      if (width - x <= 0.05) { vertical = false; x = 0; y = round2(y + depth); }
    } else {
      const bandDepth = Math.min(depth - y, depth * ratio);
      if (bandDepth <= 0.05) break;
      placed.push(roomShape(room, x, y, width, bandDepth));
      y = round2(y + bandDepth);
      if (depth - y <= 0.05) { vertical = true; y = 0; x = round2(x + width); }
    }
  }

  return placed;
}

function roomShape(room, x, y, w, d) {
  return {
    key: room.key,
    label: room.label,
    category: room.category || 'other',
    area: round2(w * d),
    allocated_area: room.area,
    area_source: room.area_source || 'derived',
    x: round2(x),
    y: round2(y),
    width: round2(w),
    depth: round2(d),
  };
}

/**
 * Denah otomatis satu lantai dari data proyek.
 *
 * @param {object} project proyek ter-parse { land_info, building_requirements }
 * @param {number} floorIndex lantai yang dibuat (1-based)
 * @param {number} floorCount total lantai proyek
 */
export function generateFloorPlan(project, floorIndex = 1, floorCount = 1) {
  const land = project?.land_info || {};
  const building = project?.building_requirements || {};
  const notes = [];

  const hasLandDims = Number(land.length) > 0 && Number(land.width) > 0;
  if (!hasLandDims) {
    notes.push('Dimensi lahan belum diisi — denah memakai ukuran umum 10 × 8 m sebagai titik awal dan wajib dikustomisasi.');
  }
  const width = round2(Number(land.length) || DEFAULT_WIDTH_M);
  const depth = round2(Number(land.width) || DEFAULT_DEPTH_M);
  const ceilingHeight = round2(Number(building.ceiling_height_m) || DEFAULT_CEILING_HEIGHT_M);
  const kdb = Math.min(0.9, Math.max(0.3, Number(land.kdb) || 0.6));
  const footprint = round2(width * depth * kdb);

  const declared = Array.isArray(building.rooms)
    ? building.rooms.filter((room) => room && typeof room === 'object')
    : [];

  if (!declared.length) {
    notes.push('Data proyek tidak memuat daftar ruang — tata letak dasar dibuat dan harus dikustomisasi.');
    const fallback = [
      { key: 'ruang_utama', label: 'Ruang utama', count: 1, area: round2(footprint * 0.55), category: 'living' },
      { key: 'ruang_kedua', label: 'Ruang kedua', count: 1, area: round2(footprint * 0.3), category: 'other' },
      { key: 'sirkulasi', label: 'Sirkulasi', count: 1, area: round2(footprint * 0.15), category: 'circulation' },
    ];
    return {
      floor_index: floorIndex,
      width_m: width,
      depth_m: depth,
      ceiling_height_m: ceilingHeight,
      building_area_m2: footprint,
      notes,
      rooms: layoutRooms(fallback.map((room) => ({ ...room, area_source: 'derived' })), width, depth),
    };
  }

  const instances = allocateRooms(declared, footprint);
  const totalRoomArea = instances.reduce((sum, room) => sum + (room.area || 0), 0);
  if (totalRoomArea > footprint * 1.02) {
    notes.push(`Total luas ruang (${round2(totalRoomArea)} m²) melebihi footprint lahan × KDB (${footprint} m²); denah mengikuti total ruang — periksa lebar lahan/KDB.`);
  }

  const rooms = layoutRooms(instances, width, depth);
  const placedArea = round2(rooms.reduce((sum, room) => sum + room.width * room.depth, 0));
  if (Math.abs(placedArea - totalRoomArea) > 1) {
    notes.push('Beberapa pita terpotong batas lahan sehingga luas tergamba berbeda dari alokasi; sesuaikan lewat kustomisasi.');
  }

  return {
    floor_index: floorIndex,
    width_m: width,
    depth_m: depth,
    ceiling_height_m: ceilingHeight,
    building_area_m2: placedArea,
    notes,
    rooms,
  };
}

/**
 * Denah untuk seluruh lantai proyek. Lantai 1 digenerate dari data; lantai
 * di atasnya disalin dari lantai 1 (ditandai `derived_from_floor: 1`) dan
 * dapat dikustomisasi terpisah per lantai.
 */
export function buildFloorPlans(project, floorCount) {
  const count = Math.max(1, Math.min(8, Number(floorCount) || Number(project?.building_requirements?.floors) || 1));
  const base = generateFloorPlan(project, 1, count);
  const floors = [base];
  for (let index = 2; index <= count; index += 1) {
    floors.push({
      ...base,
      floor_index: index,
      derived_from_floor: 1,
      notes: [...base.notes, 'Lantai ini disalin dari denah lantai 1; gunakan tombol Kustomisasi untuk mengubah.'],
    });
  }
  return floors;
}
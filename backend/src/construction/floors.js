/**
 * Generator denah deterministik (Tahap 4).
 *
 * Denah awal dibangun dari data proyek yang sudah ada (land_info +
 * building_requirements.rooms) dan ditata dengan slice-and-dice di dalam
 * **tapak bangunan** (lahan × KDB) — bukan memenuhi seluruh lahan. Semua angka
 * diturunkan dari data proyek: luas yang tidak tercatat dibagi proporsional
 * dan ditandai `area_source: 'derived'`, bukan dikarang sebagai standar.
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

const DEFAULT_ROOM_AREA = {
  living: 18,
  bedroom: 12,
  bathroom: 4,
  kitchen: 8,
  work: 12,
  circulation: 8,
  other: 10,
};

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** Angka untuk pesan catatan; dua desimal tanpa nol berlebih. */
function format(value) {
  return Number.isFinite(value) ? String(round2(value)) : '—';
}

/**
 * Pecah ruang ber-`count` menjadi instance individual dan alokasikan luas.
 * Ruang dengan `area` eksplisit dipakai apa adanya (`project_data`); ruang
 * lain membagi sisa target secara proporsional terhadap jumlah instance
 * (`derived`). Sisa pembulatan masuk instance pertama agar total tepat.
 */
export function allocateRooms(rooms, targetArea, { fillTarget = true } = {}) {
  const instances = [];
  const usedKeys = new Set();
  for (const room of rooms) {
    const count = Math.max(1, Math.min(30, Number(room.count) || 1));
    const area = Number(room.area);
    const baseKey = String(room.key || room.type || 'ruang');
    // Instance boleh berada di lantai berbeda (`floor` opsional per baris);
    // kunci tetap unik lintas lantai karena UI dan server menolak duplikat.
    const floorIndex = Number.isInteger(Number(room.floor)) && Number(room.floor) >= 1
      ? Math.min(8, Number(room.floor))
      : null;
    for (let i = 0; i < count; i += 1) {
      // Kunci wajib unik: UI mencari ruang lewat `data-room`, jadi dua entri
      // wizard dengan kunci sama (mis. `kamar` count 1 dua kali) akan membuat
      // ruang kedua tidak bisa digeser/diubah. Beri sufiks saat bentrok.
      let key = count > 1 ? `${baseKey}_${i + 1}` : baseKey;
      let suffix = 2;
      while (usedKeys.has(key)) {
        key = `${baseKey}_${suffix}`;
        suffix += 1;
      }
      usedKeys.add(key);
      instances.push({
        key,
        label: count > 1 ? `${room.label || room.key || 'Ruang'} ${i + 1}` : String(room.label || room.key || 'Ruang'),
        area: Number.isFinite(area) && area > 0 ? area : null,
        category: categoryForRoom(room),
        floor: floorIndex,
      });
    }
  }
  if (!instances.length) return instances;

  const known = instances.reduce((sum, room) => sum + (room.area || 0), 0);
  const missing = instances.filter((room) => room.area === null);
  for (const room of instances) room.area_source = room.area === null ? 'derived' : 'project_data';
  if (!fillTarget) {
    // Generator denah: ruang tanpa luas memakai luas awal menurut kategori
    // (bukan menelan seluruh sisa tapak), lalu proporsi geometri ditentukan
    // oleh layout. Ini mencegah satu kamar mandi menjadi sebesar seluruh lantai.
    for (const room of missing) room.area = round2(DEFAULT_ROOM_AREA[room.category] || DEFAULT_ROOM_AREA.other);
    return instances;
  }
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
 * Tata ruang dengan algoritma *slice-and-dice* (squarified-lite).
 *
 * Setiap potongan dibelah pada sumbu terpanjang secara bergantian, sehingga
 * rasio ruang mendekati target dan tidak ada sisa lahan. Ini menggantikan
 * "pita" vertikal/horizontal lama yang mengabaikan D setelah pita pertama
 * (ruang kedua dan seterusnya dapat meluber ke luar denah) dan menaruh sisa
 * luas ke ruang terakhir.
 *
 * Proporsi tiap belahan mengikuti alokasi `room.area` (target), lalu luas
 * geometri dibulatkan dan `area_source` + `allocated_area` tetap dibawa.
 */
export function layoutRooms(instances, width, depth) {
  if (!instances.length || width <= 0 || depth <= 0) return [];
  const valid = instances.filter((room) => (Number(room.area) || 0) > 0);
  if (!valid.length) return [];

  const out = [];

  const slice = (rooms, x, y, w, d) => {
    if (!rooms.length) return;
    if (rooms.length === 1) {
      out.push(roomShape(rooms[0], x, y, w, d));
      return;
    }
    const total = rooms.reduce((sum, room) => sum + (Number(room.area) || 0), 0);

    // Empat ruang terakhir disusun 2x2 bila denahnya mendekati persegi: ini
    // menghindari baris akhir yang sangat tipis.
    if (rooms.length === 4 && Math.abs(w - d) <= Math.max(w, d) * 0.45) {
      slice(rooms.slice(0, 2), x, y, w, d / 2);
      slice(rooms.slice(2, 4), x, y + d / 2, w, d / 2);
      return;
    }
    if (rooms.length === 3) {
      // Satu ruang memakan setengah denah, dua sisanya dibagi separuh lainnya.
      const [first, ...rest] = rooms;
      const firstRatio = clamp((Number(first.area) || 0) / total, 0.3, 0.7);
      if (w >= d) {
        const w1 = w * firstRatio;
        slice([first], x, y, w1, d);
        slice(rest, x + w1, y, w - w1, d);
      } else {
        const d1 = d * firstRatio;
        slice([first], x, y, w, d1);
        slice(rest, x, y + d1, w, d - d1);
      }
      return;
    }

    const horizontal = w >= d;
    // Belah pada sekitar 62% sisi terpanjang agar dua kelompok dapat berisi
    // lebih dari satu ruang tanpa jadi strip tipis.
    const minimumGroup = 2;
    const head = rooms.slice(0, Math.min(minimumGroup, rooms.length - 1));
    const tail = rooms.slice(head.length);
    const headRatio = clamp(
      head.reduce((sum, room) => sum + (Number(room.area) || 0), 0) / total,
      0.25,
      0.75,
    );
    if (horizontal) {
      const w1 = round2(w * headRatio);
      slice(head, x, y, w1, d);
      slice(tail, x + w1, y, round2(w - w1), d);
    } else {
      const d1 = round2(d * headRatio);
      slice(head, x, y, w, d1);
      slice(tail, x, y + d1, w, round2(d - d1));
    }
  };

  slice(valid, 0, 0, round2(width), round2(depth));
  return out.filter((room) => room.width > 0.05 && room.depth > 0.05);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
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

/* ---------------------- Sirkulasi & tangga otomatis ---------------------- */

function isCirculationRoom(room) {
  return room?.category === 'circulation';
}

function isStairRoom(room) {
  return /tangga|stair/i.test(`${room?.label || ''} ${room?.key || ''}`);
}

/**
 * Pastikan denah memiliki sirkulasi horizontal (koridor) dan tangga untuk
 * bangunan bertingkat. Data pengguna yang sudah memuat koridor/tangga tidak
 * ditambah lagi. Semua luas yang ditambahkan bertanda `area_source: 'derived'`
 * dan diturunkan dari tapak — bukan standar yang diklaim sebagai data proyek.
 */
function ensureCirculation(instances, { width, depth, floorCount, floorIndex }) {
  const out = [...instances];
  const footprint = round2(width * depth);
  const keys = new Set(out.map((room) => room.key));
  const uniqueKey = (base) => {
    let key = base;
    let suffix = 2;
    while (keys.has(key)) { key = `${base}_${suffix}`; suffix += 1; }
    keys.add(key);
    return key;
  };
  const floorTag = floorIndex > 1 ? `_l${floorIndex}` : '';
  const nonCirc = out.filter((room) => !isCirculationRoom(room));

  // Koridor hanya bila ada >= 2 ruang non-sirkulasi (ruang tunggal tidak butuh
  // koridor internal).
  if (nonCirc.length >= 2 && footprint >= 24 && !out.some((room) => isCirculationRoom(room) && !isStairRoom(room))) {
    out.push({
      key: uniqueKey(`koridor${floorTag}`),
      label: 'Koridor',
      area: round2(Math.max(1.5, footprint * 0.1)),
      category: 'circulation',
      floor: floorIndex,
      area_source: 'derived',
      _generated: 'corridor',
    });
  }
  if (floorCount > 1 && !out.some(isStairRoom)) {
    out.push({
      key: uniqueKey(`tangga${floorTag}`),
      label: 'Tangga',
      area: round2(Math.min(Math.max(2.0 * 3.6, footprint * 0.08), footprint * 0.2)),
      category: 'circulation',
      floor: floorIndex,
      area_source: 'derived',
      _generated: 'stair',
    });
  }
  return out;
}

/**
 * Tata ruang dengan koridor di tengah dan tangga di tepi (untuk bangunan
 * bertingkat). Semua ruang tetap terhubung ke koridor; tangga berada di posisi
 * yang sama setiap lantai karena dihitung dari dimensi tapak yang sama.
 * Bila tapak terlalu kecil atau tidak ada koridor, jatuh kembali ke
 * slice-and-dice (`layoutRooms`).
 */
function layoutWithCirculation(instances, width, depth) {
  const corridorRoom = instances.find((room) => isCirculationRoom(room) && !isStairRoom(room));
  const stairRoom = instances.find(isStairRoom) || instances.find((room) => room._generated === 'stair');
  const regular = instances.filter((room) => room !== corridorRoom && room !== stairRoom);
  if (!regular.length) {
    return stairRoom ? [roomShape(stairRoom, 0, 0, width, depth)] : [];
  }
  if (!corridorRoom || width < 4 || depth < 4) {
    // Tanpa koridor (mis. lantai hanya 1 ruang) tetapi ada tangga: sisakan
    // strip tangga di tepi kanan dengan posisi yang sama seperti lantai lain.
    if (stairRoom) {
      const stripW = round2(Math.min(2.6, Math.max(1.9, width * 0.22)));
      const mainW = round2(width - stripW);
      if (mainW >= 1.8) {
        const placed = layoutRooms(regular, mainW, depth);
        return [
          ...placed.map((room) => ({ ...room, x: round2(room.x) })),
          roomShape(stairRoom, mainW, 0, stripW, depth),
        ];
      }
    }
    return layoutRooms(instances.filter((room) => room !== stairRoom), width, depth);
  }

  const corridorD = round2(Math.min(1.5, Math.max(1.05, depth * 0.12)));
  const corridorY = round2((depth - corridorD) / 2);
  const stairW = stairRoom ? round2(Math.min(2.6, Math.max(1.9, width * 0.22))) : 0;
  const stairX = round2(width - stairW);
  const corridorEndX = stairRoom ? stairX : width;
  if (corridorEndX < 1.6 || (stairRoom && stairW > width * 0.45)) {
    return layoutRooms(instances.filter((room) => room !== stairRoom), width, depth);
  }

  // Tangga memenuhi tepi kanan (tangga lurus/tipe U skematik) dan koridor
  // membentang horizontal di tengah kiri sampai tepi tangga. Dua zona ruang
  // (atas & bawah koridor) menyederhanakan tata letak dan menjamin semua
  // ruang berbatasan langsung dengan koridor.
  const zoneW = corridorEndX;
  const topH = corridorY;
  const bottomY = round2(corridorY + corridorD);
  const bottomH = round2(depth - bottomY);
  const zones = [];
  if (topH >= 0.7) zones.push({ id: 'top', side: 'top', x: 0, y: 0, w: zoneW, d: topH, area: zoneW * topH, rooms: [] });
  if (bottomH >= 0.7) zones.push({ id: 'bottom', side: 'bottom', x: 0, y: bottomY, w: zoneW, d: bottomH, area: zoneW * bottomH, rooms: [] });
  if (!zones.length) return layoutRooms(instances.filter((room) => room !== stairRoom), width, depth);

  // Bagi ruang ke zona dengan penyeimbangan beban (luas target / luas zona)
  // agar ruang besar tidak menumpuk di satu sisi.
  const ordered = [...regular].sort((a, b) => (Number(b.area) || 0) - (Number(a.area) || 0));
  const loads = zones.map(() => 0);
  ordered.forEach((room) => {
    let best = 0;
    for (let i = 1; i < zones.length; i += 1) {
      const loadI = loads[i] / zones[i].area;
      const loadBest = loads[best] / zones[best].area;
      if (loadI < loadBest) best = i;
    }
    zones[best].rooms.push(room);
    loads[best] += Number(room.area) || 1;
  });
  // Jangan biarkan zona kosong bila ada ruang di zona lain.
  for (let i = 0; i < zones.length; i += 1) {
    if (zones[i].rooms.length) continue;
    const donor = zones.map((z, idx) => ({ z, idx })).sort((a, b) => b.z.rooms.length - a.z.rooms.length)[0];
    if (donor && donor.z.rooms.length > 1) zones[i].rooms.push(donor.z.rooms.pop());
  }

  // Preferensi zonasi: ruang tamu/keluarga/kerja di sisi depan (zona bawah,
  // berbatasan sisi masuk), dapur/kamar mandi di sisi belakang. Tukar hanya
  // bila luas target sebanding agar proporsi ruang tetap seimbang.
  const frontScore = (room) => {
    if (room.category === 'living' || room.category === 'work') return 0;
    if (room.category === 'bedroom') return 1;
    if (room.category === 'kitchen' || room.category === 'bathroom') return 2;
    return 1;
  };
  const bottomZone = zones.find((zone) => zone.side === 'bottom');
  const topZone = zones.find((zone) => zone.side === 'top');
  if (bottomZone && topZone) {
    for (let pass = 0; pass < 3; pass += 1) {
      let swapped = false;
      for (let bi = 0; bi < bottomZone.rooms.length; bi += 1) {
        for (let ti = 0; ti < topZone.rooms.length; ti += 1) {
          const b = bottomZone.rooms[bi];
          const t = topZone.rooms[ti];
          if (frontScore(b) <= frontScore(t)) continue;
          const areaB = Number(b.area) || 1;
          const areaT = Number(t.area) || 1;
          const ratio = areaB / areaT;
          const singleEach = bottomZone.rooms.length === 1 && topZone.rooms.length === 1;
          if (!singleEach && (ratio < 0.7 || ratio > 1.4)) continue;
          bottomZone.rooms[bi] = t;
          topZone.rooms[ti] = b;
          swapped = true;
          break;
        }
        if (swapped) break;
      }
      if (!swapped) break;
    }
  }

  const out = [];
  zones.forEach((zone) => {
    const placed = layoutRooms(zone.rooms, zone.w, zone.d);
    placed.forEach((room) => out.push({ ...room, x: round2(zone.x + room.x), y: round2(zone.y + room.y) }));
  });
  out.push(roomShape(corridorRoom, 0, corridorY, corridorEndX, corridorD));
  if (stairRoom) out.push(roomShape(stairRoom, stairX, 0, stairW, depth));
  return out.filter((room) => room.width > 0.05 && room.depth > 0.05);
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
  const landWidth = round2(Number(land.length) || DEFAULT_WIDTH_M);
  const landDepth = round2(Number(land.width) || DEFAULT_DEPTH_M);
  const ceilingHeight = round2(Number(building.ceiling_height_m) || DEFAULT_CEILING_HEIGHT_M);
  const kdb = Math.min(0.9, Math.max(0.3, Number(land.kdb) || 0.6));

  // Denah menggambarkan TAPAK BANGUNAN (lahan × KDB), bukan seluruh lahan.
  // Versi sebelumnya menata ruang memenuhi seluruh lahan, sehingga luas tiap
  // ruang tergambar ±1/KDB kali lipat dari alokasinya dan denah tidak lagi
  // cocok dengan volume RAB (yang memakai luas bangunan). Skala akar KDB
  // menjaga proporsi lahan tetap terlihat.
  const scale = Math.sqrt(kdb);
  const width = round2(landWidth * scale);
  const depth = round2(landDepth * scale);
  const footprint = round2(width * depth);
  notes.push(`Tapak bangunan ${width} × ${depth} m (${format(landWidth)} × ${format(landDepth)} m lahan × KDB ${format(kdb)}); luas tapak ${format(footprint)} m².`);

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
      land: { length: landWidth, width: landDepth, kdb },
      notes,
      rooms: layoutWithCirculation(
        ensureCirculation(fallback.map((room) => ({ ...room, area_source: 'derived' })), { width, depth, floorCount, floorIndex }),
        width, depth,
      ),
    };
  }

  const allocated = allocateRooms(declared, footprint, { fillTarget: false });
  const totalRoomArea = allocated.reduce((sum, room) => sum + (room.area || 0), 0);
  if (totalRoomArea > footprint * 1.02) {
    notes.push(`Total luas ruang yang diminta (${format(totalRoomArea)} m²) melebihi luas tapak (${format(footprint)} m²); ruang digambar proporsional agar tetap muat — periksa daftar ruang atau KDB.`);
  }

  const instances = ensureCirculation(allocated, { width, depth, floorCount, floorIndex });
  const rooms = layoutWithCirculation(instances, width, depth);
  if (rooms.some((room) => ['Koridor', 'Tangga'].includes(room.label))) {
    notes.push('Koridor dan/atau tangga ditambahkan otomatis (luas turunan) agar sirkulasi dan akses antar-ruang/antar-lantai tersedia; dapat diubah lewat kustomisasi denah.');
  }
  const placedArea = round2(rooms.reduce((sum, room) => sum + room.width * room.depth, 0));
  if (rooms.length < instances.length) {
    notes.push(`${instances.length - rooms.length} ruang tidak tergambar karena ukuran tapak terlalu kecil; kurangi jumlah ruang atau perbesar lahan.`);
  }

  return {
    floor_index: floorIndex,
    width_m: width,
    depth_m: depth,
    ceiling_height_m: ceilingHeight,
    building_area_m2: placedArea,
    land: { length: landWidth, width: landDepth, kdb },
    notes,
    rooms,
  };
}

/**
 * Denah untuk seluruh lantai proyek.
 *
 * - Bila data proyek memuat penugasan ruang per lantai (`room.floor`), tiap
 *   lantai digenerate dari ruang yang memang ditugaskan di lantai itu —
 *   lantai tidak lagi identik. Lantai tanpa penugasan (atau data lama tanpa
 *   field `floor`) mendapat salinan lantai 1 seperti sebelumnya.
 * - Salinan harus DALAM (deep): versi sebelumnya memakai `{ ...base }`,
 *   sehingga array `rooms` beserta objek ruangnya dipakai bersama semua
 *   lantai — menggeser ruang di lantai 2 ikut menggesernya di lantai 1.
 */
export function buildFloorPlans(project, floorCount) {
  const count = Math.max(1, Math.min(8, Number(floorCount) || Number(project?.building_requirements?.floors) || 1));
  const declared = Array.isArray(project?.building_requirements?.rooms)
    ? project.building_requirements.rooms
      .filter((room) => room && typeof room === 'object')
      .map((room) => {
        const floor = Number(room.floor);
        // Penugasan lantai di luar jumlah lantai proyek dirapatkan ke lantai
        // terakhir agar ruang tidak hilang dari denah.
        if (Number.isInteger(floor) && floor >= 1) return { ...room, floor: Math.min(count, floor) };
        return room;
      })
    : [];
  const assigned = declared.some((room) => Number.isInteger(Number(room.floor)) && Number(room.floor) >= 1);

  if (!assigned) {
    const base = generateFloorPlan(project, 1, count);
    const floors = [base];
    for (let index = 2; index <= count; index += 1) {
      floors.push({
        ...base,
        rooms: base.rooms.map((room) => ({ ...room })),
        notes: [...base.notes, 'Lantai ini disalin dari denah lantai 1; gunakan tombol Kustomisasi untuk mengubah.'],
        floor_index: index,
        derived_from_floor: 1,
      });
    }
    return floors;
  }

  // Ruang per lantai:instances di-alokasi sekali terhadap TOTAL luas bangunan
  // (tapak × jumlah lantai) agar luas yang tidak tercatat tetap proporsional,
  // lalu dibagi per lantai dan ditata di tapak masing-masing.
  const land = project?.land_info || {};
  const hasLandDims = Number(land.length) > 0 && Number(land.width) > 0;
  const landWidth = round2(Number(land.length) || DEFAULT_WIDTH_M);
  const landDepth = round2(Number(land.width) || DEFAULT_DEPTH_M);
  const kdb = Math.min(0.9, Math.max(0.3, Number(land.kdb) || 0.6));
  const scale = Math.sqrt(kdb);
  const width = round2(landWidth * scale);
  const depth = round2(landDepth * scale);
  const footprint = round2(width * depth);
  const ceilingHeight = round2(Number(project?.building_requirements?.ceiling_height_m) || DEFAULT_CEILING_HEIGHT_M);

  const instances = allocateRooms(declared, round2(footprint * count), { fillTarget: false });
  const floors = [];
  for (let index = 1; index <= count; index += 1) {
    const floorRooms = instances.filter((room) => room.floor === index || (!room.floor && index === 1));
    const notes = [`Tapak bangunan ${width} × ${depth} m; luas tapak ${format(footprint)} m².`];
    if (!hasLandDims) {
      notes.push('Dimensi lahan belum diisi — denah memakai ukuran umum 10 × 8 m sebagai titik awal dan wajib dikustomisasi.');
    }
    const targetArea = round2(footprint * (floorRooms.length ? 1 : 0));
    let rooms = [];
    if (floorRooms.length) {
      const roomTarget = floorRooms.reduce((sum, room) => sum + (room.area || 0), 0);
      const withCirc = ensureCirculation(floorRooms, { width, depth, floorCount: count, floorIndex: index });
      rooms = layoutWithCirculation(withCirc, width, depth);
      if (!roomTarget) notes.push('Luas ruang lantai ini dibagi proporsional terhadap tapak.');
      if (withCirc.some((room) => ['Koridor', 'Tangga'].includes(room.label) && room._generated)) {
        notes.push('Koridor dan/atau tangga ditambahkan otomatis (luas turunan) agar sirkulasi dan akses antar-ruang/antar-lantai tersedia.');
      }
    } else {
      notes.push('Tidak ada ruang yang ditugaskan di lantai ini — tata letak dasar dibuat dan harus dikustomisasi.');
      const fallback = [
        { key: `ruang_utama_l${index}`, label: 'Ruang utama', count: 1, area: round2(footprint * 0.55), category: 'living' },
        { key: `sirkulasi_l${index}`, label: 'Sirkulasi', count: 1, area: round2(footprint * 0.45), category: 'circulation' },
      ];
      const withCirc = ensureCirculation(fallback.map((room) => ({ ...room, area_source: 'derived' })), { width, depth, floorCount: count, floorIndex: index });
      rooms = layoutWithCirculation(withCirc, width, depth);
    }
    const placedArea = round2(rooms.reduce((sum, room) => sum + room.width * room.depth, 0));
    if (targetArea && placedArea > footprint * 1.02) {
      notes.push(`Total luas ruang melebihi luas tapak (${format(footprint)} m²); ruang digambar proporsional agar tetap muat.`);
    }
    floors.push({
      floor_index: index,
      width_m: width,
      depth_m: depth,
      ceiling_height_m: ceilingHeight,
      building_area_m2: placedArea,
      land: { length: landWidth, width: landDepth, kdb },
      notes,
      rooms,
    });
  }
  return floors;
}
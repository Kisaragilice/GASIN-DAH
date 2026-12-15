/**
 * Tahap I — Project Take-off.
 *
 * Mengubah data proyek pengguna (luas bangunan, lantai, luas tanah, jumlah
 * kamar mandi, jumlah titik listrik) menjadi VOLUME pekerjaan per baris RAB.
 *
 * Mengapa modul ini ada: sebelum 15 Des 2026 `computeCostEstimation()` tanpa
 * `items` memakai 72 baris RAB proyek referensi (gedung sekolah Bandar
 * Lampung) BESERTA volumenya. Akibatnya setiap proyek — rumah 2 lantai maupun
 * ruko 4 lantai — menghasilkan total yang sama persis Rp1.914.768.000.
 *
 * Aturan yang ditegakkan:
 *
 * 1. TIDAK ADA VOLUME YANG DIKARANG. Setiap volume berasal dari:
 *    (a) geometri proyek yang dihitung modul ini, atau
 *    (b) rasio volume-sumber / luas-bangunan-sumber yang dinyatakan sebagai
 *        ASUMSI TERBUKA (parameter `basis`), bukan angka tersembunyi.
 * 2. Setiap baris membawa `basis` dan `formula` sehingga pengguna bisa
 *    memeriksa dari mana volumenya. Rasio skala selalu dilaporkan.
 * 3. Baris yang volumenya tidak bisa diturunkan (mis. pekerjaan tiang pancang
 *    untuk bangunan 2 lantai) DIBUANG dengan alasan, bukan diberi angka.
 * 4. Harga satuan tetap dari AHSP (`calculateRab`), bukan dari modul ini.
 */
import { round } from './result.js';

/** Luas bangunan proyek referensi RAB — P 20,5 m × L 9 m = 184,5 m2. */
export const REFERENCE_BUILDING_AREA = 184.5;

/**
 * Tinggi dinding asumsi bila proyek tidak menyebutkan. Nilai ini hanya
 * dipakai untuk menurunkan luas dinding & volume kolom; dilaporkan di
 * `assumptions` supaya pengguna bisa menggantinya.
 */
export const DEFAULT_CEILING_HEIGHT = 3.2;

/** Rentang rasio skala yang masih dianggap masuk akal untuk perumahan. */
const SCALE_MIN = 0.3;
const SCALE_MAX = 4;

/**
 * Definisi take-off satu baris RAB.
 *
 * `derive` menerima konteks terhitung dan mengembalikan:
 *   - `volume`          angka (unit sama dengan unit baris katalog)
 *   - `basis`           dari mana angka itu berasal
 *   - `formula`         rumus yang bisa diperiksa pengguna
 *   - `per_floor`       (opsional) volume yang nilainya tumbuh per lantai
 *   - `skip` + `reason` (opsional) baris tidak berlaku untuk proyek ini
 *
 * `per_floor` dipakai agar jumlah lantai benar-benar mengubah biaya: nilai
 * akhir = per_floor + (floors - 1) × per_lantai_tambahan, dengan tambahan
 * dihitung dari rasio lantai bangunan yang sama. Tanpa ini, "4 lantai" dan
 * "2 lantai" hanya mengubah pekerjaan lantai 2 — bukan struktur di atasnya.
 */
const TAKEOFF_DEFINITIONS = {
  /* ---------------- 1.1 Persiapan ---------------- */
  '1.1.1': {
    derive: (c) => ({
      volume: c.landArea ?? c.footprint,
      basis: c.landArea ? 'luas tanah proyek' : 'luas tapak proyek (luas tanah tidak diisi)',
      formula: 'volume = luas tanah',
    }),
  },
  '1.1.2': {
    derive: (c) => ({
      volume: 2 * (c.length + c.width),
      basis: 'keliling tapak bangunan',
      formula: 'volume = 2 x (panjang + lebar)',
    }),
  },

  /* ---------------- 1.2 Galian & urugan ---------------- */
  // Semua volume galian/urugan mengikuti rasio terhadap luas bangunan:
  // kedalaman dan lebar galian adalah keputusan desain pondasi yang tidak
  // tersedia pada data proyek.
  '1.2.1': { derive: (c) => c.scaled('1.2.1') },
  '1.2.2': { derive: (c) => c.scaled('1.2.2') },
  '1.2.3': { derive: (c) => c.scaled('1.2.3') },
  '1.2.4': { derive: (c) => c.scaled('1.2.4') },
  '1.2.5': { derive: (c) => c.scaled('1.2.5') },
  '1.2.6': { derive: (c) => c.scaled('1.2.6') },
  '1.2.7': {
    derive: (c) => ({
      volume: c.footprint * 0.6,
      basis: 'urugan bawah lantai 1 setebal 60 cm (mengikuti nama pekerjaan sumber)',
      formula: 'volume = luas tapak x 0,60 m',
    }),
  },
  '1.2.8': {
    derive: (c) => ({
      volume: c.footprint * 0.15,
      basis: 'pasir bawah lantai 1 setebal 15 cm (mengikuti nama pekerjaan sumber)',
      formula: 'volume = luas tapak x 0,15 m',
    }),
  },
  '1.2.9': {
    derive: (c) => ({
      volume: c.footprint * 0.05,
      basis: 'rabat lantai 1 setebal 5 cm (mengikuti nama pekerjaan sumber)',
      formula: 'volume = luas tapak x 0,05 m',
    }),
  },

  /* ---------------- 1.3 Pondasi dalam ---------------- */
  // Jenis pondasi adalah keputusan desain yang tidak ada pada data proyek.
  // Semua baris diskalakan dengan rasio yang sama seperti pekerjaan lain agar
  // tidak ada bagian struktur yang hilang diam-diam; asumsinya dinyatakan di
  // `assumptions` (jenis pondasi mengikuti proyek referensi).
  '1.3.1': { derive: (c) => c.scaled('1.3.1') },
  '1.3.2': { derive: (c) => c.scaled('1.3.2') },
  '1.3.3': { derive: (c) => c.scaled('1.3.3') },
  '1.3.4': { derive: (c) => c.scaled('1.3.4') },
  '1.3.5': { derive: (c) => c.scaled('1.3.5') },
  '1.3.6': { derive: (c) => c.scaled('1.3.6') },
  '1.3.7': { derive: (c) => c.scaled('1.3.7') },
  // Volume pondasi menerus diskalakan langsung (bukan dari volume galian)
  // karena kedalaman galian berbeda per desain pondasi.
  '1.3.8': { derive: (c) => c.scaled('1.3.8') },

  /* ---------------- 1.4 Struktur ---------------- */
  '1.4.1': { derive: (c) => c.scaled('1.4.1') },
  '1.4.2': { derive: (c) => c.scaled('1.4.2') },
  '1.4.3': { derive: (c) => c.scaled('1.4.3') },
  '1.4.4': {
    derive: (c) => ({
      ...c.perFloor('1.4.4'),
      basis: 'penulangan kolom per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },
  '1.4.5': {
    derive: (c) => ({
      ...c.perFloor('1.4.5'),
      basis: 'bekisting kolom per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },
  '1.4.6': {
    derive: (c) => ({
      ...c.perFloor('1.4.6'),
      basis: 'beton kolom per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },
  '1.4.7': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.7'),
      basis: 'balok lantai dihitung untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  '1.4.8': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.8'),
      basis: 'bekisting balok untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  '1.4.9': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.9'),
      basis: 'beton balok untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  '1.4.10': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.10'),
      basis: 'plat lantai untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  '1.4.11': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.11'),
      basis: 'bekisting plat untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  '1.4.12': {
    derive: (c) => ({
      ...c.perAboveGround('1.4.12'),
      basis: 'penulangan plat untuk setiap lantai di atas lantai 1',
      formula: 'volume = rasio sumber x luas bangunan x (lantai - 1)',
    }),
  },
  // Tangga hanya ada bila bangunan lebih dari satu lantai.
  '1.4.13': { derive: (c) => (c.floors > 1 ? c.scaled('1.4.13') : { skip: true, reason: 'bangunan satu lantai tidak memerlukan tangga' }) },
  '1.4.14': { derive: (c) => (c.floors > 1 ? c.scaled('1.4.14') : { skip: true, reason: 'bangunan satu lantai tidak memerlukan tangga' }) },
  '1.4.15': { derive: (c) => (c.floors > 1 ? c.scaled('1.4.15') : { skip: true, reason: 'bangunan satu lantai tidak memerlukan tangga' }) },
  '1.4.16': { derive: (c) => (c.floors > 1 ? c.scaled('1.4.16') : { skip: true, reason: 'bangunan satu lantai tidak memerlukan tangga' }) },

  /* ---------------- 1.5 Dinding ---------------- */
  '1.5.1': {
    derive: (c) => ({
      volume: c.wallArea,
      basis: 'keliling bangunan x tinggi dinding x jumlah lantai, dikurangi luas bukaan',
      formula: `volume = 2 x (panjang + lebar) x ${c.ceilingHeight} m x lantai - bukaan`,
    }),
  },
  '1.5.2': { derive: (c) => c.scaled('1.5.2') },
  '1.5.3': {
    derive: (c) => ({
      volume: c.wallArea * 2,
      basis: 'plesteran dua sisi dinding',
      formula: 'volume = luas dinding x 2',
    }),
  },
  '1.5.4': {
    derive: (c) => ({
      volume: c.wallArea * 2,
      basis: 'acian dua sisi dinding',
      formula: 'volume = luas dinding x 2',
    }),
  },

  /* ---------------- 1.6 Ring balok ---------------- */
  '1.6.1': {
    derive: (c) => ({
      ...c.perFloor('1.6.1'),
      basis: 'ring balok per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },
  '1.6.2': {
    derive: (c) => ({
      ...c.perFloor('1.6.2'),
      basis: 'bekisting ring balok per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },
  '1.6.3': {
    derive: (c) => ({
      ...c.perFloor('1.6.3'),
      basis: 'beton ring balok per lantai, dikali jumlah lantai',
      formula: 'volume = (rasio sumber x luas bangunan) x lantai',
    }),
  },

  /* ---------------- 1.7 Lantai & keramik ---------------- */
  '1.7.1': {
    derive: (c) => ({
      volume: c.footprint * c.floors,
      basis: 'keramik lantai untuk seluruh lantai',
      formula: 'volume = luas tapak x lantai',
    }),
  },
  '1.7.2': {
    derive: (c) => ({
      volume: c.bathrooms * 10,
      basis: 'keramik dinding kamar mandi setinggi 1,5 m keliling 6,7 m per kamar mandi',
      formula: 'volume = jumlah kamar mandi x 10 m2',
    }),
  },

  /* ---------------- 1.8 Atap ---------------- */
  '1.8.1': {
    derive: (c) => ({
      volume: c.roofArea,
      basis: 'luas atap miring (faktor kemiringan 1,3) di atas tapak',
      formula: 'volume = luas tapak x 1,3',
    }),
  },
  '1.8.2': {
    derive: (c) => ({
      volume: c.roofArea,
      basis: 'rangka atap mengikuti luas penutup atap',
      formula: 'volume = luas penutup atap',
    }),
  },
  '1.8.3': {
    derive: (c) => ({
      volume: c.roofRidge,
      basis: 'panjang nok sepanjang sisi terpanjang tapak',
      formula: 'volume = panjang bangunan',
    }),
  },

  /* ---------------- 1.9 Plafon ---------------- */
  '1.9.1': {
    derive: (c) => ({
      volume: c.footprint * c.floors,
      basis: 'rangka plafon untuk seluruh lantai',
      formula: 'volume = luas tapak x lantai',
    }),
  },
  '1.9.2': {
    derive: (c) => ({
      volume: c.footprint * c.floors,
      basis: 'plafon gypsum untuk seluruh lantai',
      formula: 'volume = luas tapak x lantai',
    }),
  },
  '1.9.3': {
    derive: (c) => ({
      volume: round(2 * (c.length + c.width) * c.floors, 4),
      basis: 'list plafon sepanjang keliling bangunan per lantai',
      formula: 'volume = 2 x (panjang + lebar) x lantai',
    }),
  },

  /* ---------------- 1.10 Kusen, pintu, jendela ---------------- */
  '1.10.1': {
    derive: (c) => ({
      volume: c.doorCount * 5,
      basis: 'kusen pintu 5 m per daun pintu',
      formula: 'volume = jumlah pintu x 5 m',
    }),
  },
  '1.10.2': { derive: (c) => c.scaled('1.10.2') },
  '1.10.3': {
    derive: (c) => ({
      volume: round(c.doorCount * 1.89, 4),
      basis: 'daun pintu 0,9 m x 2,1 m per pintu',
      formula: 'volume = jumlah pintu x 1,89 m2',
    }),
  },
  '1.10.4': {
    derive: (c) => ({
      volume: round(c.doorCount * 0.45, 4),
      basis: 'panel fanlight 0,9 m x 0,5 m per pintu',
      formula: 'volume = jumlah pintu x 0,45 m2',
    }),
  },
  '1.10.5': { derive: (c) => c.scaled('1.10.5') },
  '1.10.6': { derive: (c) => c.scaled('1.10.6') },
  '1.10.7': {
    derive: (c) => {
      const leaves = c.scaled('1.10.5');
      if (leaves.volume === null) return leaves;
      return {
        volume: round(c.doorCount * 3 + leaves.volume * 2, 4),
        basis: 'engsel 3 per pintu + 2 per m2 daun jendela',
        formula: 'volume = pintu x 3 + luas daun jendela x 2',
      };
    },
  },
  '1.10.8': {
    derive: (c) => ({
      volume: c.doorCount,
      basis: 'satu kunci tanam per pintu',
      formula: 'volume = jumlah pintu',
    }),
  },
  '1.10.9': {
    derive: (c) => ({
      volume: c.windowCount * 2,
      basis: 'dua kait per daun jendela',
      formula: 'volume = jumlah jendela x 2',
    }),
  },

  /* ---------------- 1.11 Sanitair ---------------- */
  '1.11.1': { derive: (c) => ({ volume: c.bathrooms, basis: 'satu kloset per kamar mandi', formula: 'volume = jumlah kamar mandi' }) },
  '1.11.2': { derive: (c) => ({ volume: c.bathrooms, basis: 'satu bak air per kamar mandi', formula: 'volume = jumlah kamar mandi' }) },
  '1.11.3': { derive: (c) => ({ volume: c.bathrooms, basis: 'satu kran per kamar mandi', formula: 'volume = jumlah kamar mandi' }) },
  '1.11.4': { derive: (c) => ({ volume: c.bathrooms, basis: 'satu floor drain per kamar mandi', formula: 'volume = jumlah kamar mandi' }) },

  /* ---------------- 1.12 Listrik ---------------- */
  '1.12.1': { derive: (c) => ({ volume: round(c.lightPoints * 0.33, 4), basis: 'sepertiga titik lampu memakai SL 18 Watt', formula: 'volume = titik lampu x 1/3' }) },
  '1.12.2': { derive: (c) => ({ volume: round(c.lightPoints - c.lightPoints * 0.33, 4), basis: 'dua pertiga titik lampu memakai SL 24 Watt', formula: 'volume = titik lampu - titik SL 18' }) },
  '1.12.3': { derive: (c) => ({ volume: c.outlets, basis: 'satu stop kontak per 8 m2 luas bangunan', formula: 'volume = luas bangunan / 8' }) },
  '1.12.4': { derive: (c) => ({ volume: c.switchPairs, basis: 'saklar ganda sebanding dengan jumlah ruang', formula: 'volume = jumlah ruang' }) },
  '1.12.5': { derive: (c) => ({ volume: round(c.switchPairs / 2, 4), basis: 'saklar tunggal setengah jumlah saklar ganda', formula: 'volume = saklar ganda / 2' }) },
  '1.12.6': { derive: (c) => ({ volume: c.floors > 1 ? 2 : 1, basis: 'satu MCB per lantai (maksimum dua)', formula: 'volume = min(lantai, 2)' }) },

  /* ---------------- 1.13 Pengecatan ---------------- */
  '1.13.1': {
    derive: (c) => ({
      volume: round(c.wallArea, 4),
      basis: 'cat interior seluas dinding (satu sisi)',
      formula: 'volume = luas dinding',
    }),
  },
  '1.13.2': {
    derive: (c) => ({
      volume: round(c.wallArea, 4),
      basis: 'cat eksterior seluas dinding (satu sisi)',
      formula: 'volume = luas dinding',
    }),
  },
  '1.13.3': {
    derive: (c) => ({
      volume: c.footprint * c.floors,
      basis: 'cat plafon seluas plafon terpasang',
      formula: 'volume = luas tapak x lantai',
    }),
  },
};

/** Kode baris yang punya definisi take-off. */
export const TAKEOFF_CODES = Object.freeze(Object.keys(TAKEOFF_DEFINITIONS));

/**
 * Bangun konteks terhitung dari data proyek.
 *
 * Semua nilai di sini geometri eksplisit; tidak ada yang berasal dari baris
 * katalog. `scaled()` membandingkan volume sumber dengan luas bangunan
 * referensi untuk baris yang tidak punya rumus geometri sederhana.
 */
function buildContext({
  buildingArea, floors, landArea, length, width, bathrooms, rooms,
  ceilingHeight, doorCount, windowCount, catalog,
}) {
  const footprint = buildingArea / floors;
  const ref = REFERENCE_BUILDING_AREA;
  const scale = buildingArea / ref;

  /** Volume sumber per m2 luas bangunan referensi, dikali luas proyek. */
  const scaled = (wbsCode) => {
    const row = catalog.get(wbsCode);
    if (!row || typeof row.volume !== 'number' || !Number.isFinite(row.volume)) {
      return { volume: null, missing: `volume sumber ${wbsCode} tidak tersedia di RAB referensi` };
    }
    return {
      volume: round(row.volume * scale, 4),
      basis: `rasio volume RAB referensi (${row.volume} ${row.unit} per ${ref} m2) x luas bangunan ${buildingArea} m2`,
      formula: `volume = ${row.volume} x (${buildingArea} / ${ref})`,
      source_ratio: round(row.volume / ref, 6),
    };
  };

  /** Volume sumber per lantai di atas lantai 1. */
  const perAboveGround = (wbsCode) => {
    const base = scaled(wbsCode);
    if (base.volume === null) return base;
    return {
      volume: round(base.volume * (floors - 1), 4),
      basis: `${base.basis}, dikali ${floors - 1} lantai di atas lantai 1`,
      formula: `${base.formula} x (${floors} - 1)`,
      source_ratio: base.source_ratio,
    };
  };

  /** Volume sumber per lantai, dikali jumlah lantai. */
  const perFloor = (wbsCode) => {
    const base = scaled(wbsCode);
    if (base.volume === null) return base;
    return {
      volume: round(base.volume * floors, 4),
      basis: `${base.basis}, dikali ${floors} lantai`,
      formula: `${base.formula} x ${floors}`,
      source_ratio: base.source_ratio,
    };
  };

  const roomCount = Array.isArray(rooms) && rooms.length > 0
    ? rooms.reduce((sum, room) => sum + (Number(room.count) || 1), 0)
    : Math.max(3, Math.ceil(buildingArea / 30));
  const bathroomCount = bathrooms ?? Math.max(1, Math.ceil(buildingArea / 90));
  const roomArea = rooms && rooms.length > 0
    ? rooms.reduce((sum, room) => sum + (Number(room.area) || 0) * (Number(room.count) || 1), 0)
    : null;

  return {
    buildingArea,
    footprint: round(footprint, 4),
    floors,
    landArea: landArea ?? null,
    length,
    width,
    ceilingHeight,
    bathrooms: bathroomCount,
    rooms: roomCount,
    roomArea,
    scale: round(scale, 6),
    doorCount: doorCount ?? Math.max(2, roomCount),
    windowCount: windowCount ?? Math.max(2, Math.ceil(buildingArea / 25)),
    lightPoints: Math.max(4, Math.round(buildingArea / 12)),
    outlets: Math.max(2, Math.round(buildingArea / 8)),
    switchPairs: roomCount,
    wallArea: round(
      Math.max(0, 2 * (length + width) * ceilingHeight * floors - (doorCount ?? Math.max(2, roomCount)) * 1.89),
      4,
    ),
    roofArea: round(footprint * 1.3, 4),
    roofRidge: length,
    scaled,
    perFloor,
    perAboveGround,
  };
}

/**
 * Turunkan volume pekerjaan proyek dari data proyek.
 *
 * @param {object} options
 *   - catalog: Map(nama pekerjaan -> { volume, unit }) dari RAB referensi
 *   - building_area, floors, land_area | (length & width)
 *   - bathrooms, rooms, ceiling_height, doors, windows
 * @returns {{ items, skipped, assumptions, scale, context }}
 */
export function deriveTakeoff({
  catalog = new Map(),
  building_area: buildingArea,
  floors = 1,
  land_area: landArea = null,
  length = null,
  width = null,
  bathrooms = null,
  rooms = null,
  ceiling_height: ceilingHeight = null,
  doors = null,
  windows = null,
  quality_mix: qualityMix = null,
} = {}) {
  const area = Number(buildingArea);
  if (!Number.isFinite(area) || area <= 0) {
    throw new Error('building_area wajib diisi untuk menurunkan volume pekerjaan proyek');
  }
  const level = Number(floors) || 1;
  if (level < 1) throw new Error('floors minimal 1');

  // Tapak: bila dimensi tidak diberikan, dipakai bentuk persegi agar
  // keliling tersedia untuk pekerjaan dinding/bowplank. Bentuk ini asumsi
  // terbuka, bukan denah sesungguhnya.
  let dims = { length, width };
  if (!(Number(dims.length) > 0 && Number(dims.width) > 0)) {
    const side = Math.sqrt(area / level);
    dims = { length: round(side, 4), width: round(side, 4) };
  }

  const height = Number(ceilingHeight) > 0 ? Number(ceilingHeight) : DEFAULT_CEILING_HEIGHT;

  const context = buildContext({
    buildingArea: area,
    floors: level,
    landArea: Number(landArea) > 0 ? Number(landArea) : null,
    length: Number(dims.length),
    width: Number(dims.width),
    bathrooms,
    rooms,
    ceilingHeight: height,
    doorCount: doors,
    windowCount: windows,
    catalog,
  });

  const items = [];
  const skipped = [];
  const assumptions = [
    `Volume pekerjaan diturunkan dari data proyek: luas bangunan ${area} m2, ${level} lantai, `
    + `tapak ${context.footprint} m2.`,
    `Pekerjaan yang tidak punya rumus geometri (galian, poer, kusen) diturunkan dari rasio `
    + `volume RAB referensi (${REFERENCE_BUILDING_AREA} m2) terhadap luas bangunan proyek. `
    + `Rasio skala ${context.scale}x; rasio ini asumsi, bukan hasil desain struktur.`,
    `Tinggi dinding ${height} m dipakai untuk luas dinding dan volume kolom.`,
    'Jenis pondasi (termasuk tiang pancang bila ada pada RAB referensi) mengikuti proyek '
    + 'referensi; data proyek tidak memuat desain pondasi.',
  ];
  if (!(Number(length) > 0 && Number(width) > 0)) {
    assumptions.push(
      `Panjang dan lebar tapak tidak diisi; dipakai bentuk persegi ${dims.length} m x ${dims.width} m `
      + 'sebagai asumsi agar keliling bangunan dapat dihitung.',
    );
  }
  if (context.scale < SCALE_MIN || context.scale > SCALE_MAX) {
    assumptions.push(
      `Rasio skala ${context.scale}x berada di luar rentang wajar perumahan `
      + `(${SCALE_MIN}x-${SCALE_MAX}x); hasil harus diperiksa manual.`,
    );
  }

  // Kualitas material per kelompok diterima, tetapi tidak mengubah harga:
  // sumber hanya punya satu harga dasar per AHSP. Dinyatakan terbuka supaya
  // pengguna tidak menyimpulkan RAB sudah memperhitungkan spesifikasi premium.
  const qualityNote = describeQualityMix(qualityMix);
  if (qualityNote) assumptions.push(qualityNote);

  for (const [wbsCode, definition] of Object.entries(TAKEOFF_DEFINITIONS)) {
    const derived = definition.derive(context);
    if (derived.skip) {
      skipped.push({ wbs_code: wbsCode, reason: derived.reason });
      continue;
    }
    if (derived.volume === null || !Number.isFinite(derived.volume)) {
      skipped.push({ wbs_code: wbsCode, reason: derived.missing || 'volume tidak dapat diturunkan' });
      continue;
    }
    if (derived.volume <= 0) {
      skipped.push({ wbs_code: wbsCode, reason: `volume terhitung ${derived.volume}; baris tidak masuk RAB` });
      continue;
    }
    items.push({
      wbs_code: wbsCode,
      volume: round(derived.volume, 4),
      basis: derived.basis,
      formula: derived.formula ?? null,
      source_ratio: derived.source_ratio ?? null,
    });
  }

  return {
    items,
    skipped,
    assumptions,
    scale: context.scale,
    context,
    quality_mix: normalizeQualityMix(qualityMix),
  };
}

/** Kualitas per kelompok yang dikenal; selain ini diabaikan (bukan ditebak). */
export const QUALITY_GROUPS = Object.freeze(['struktur', 'dinding', 'atap', 'mep']);
const QUALITY_LEVELS = Object.freeze(['hemat', 'standar', 'premium']);

/** Ambil hanya pasangan kelompok/nilai yang dikenal. */
function normalizeQualityMix(value) {
  if (!value || typeof value !== 'object') return null;
  const out = {};
  for (const group of QUALITY_GROUPS) {
    const level = value[group];
    if (typeof level === 'string' && QUALITY_LEVELS.includes(level)) out[group] = level;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Kalimat asumsi untuk kualitas campuran, atau null bila tidak diisi. */
function describeQualityMix(value) {
  const mix = normalizeQualityMix(value);
  if (!mix) return null;
  const parts = QUALITY_GROUPS
    .filter((group) => mix[group])
    .map((group) => `${group}: ${mix[group]}`);
  return `Kualitas material per kelompok (${parts.join(', ')}) diterima, tetapi BELUM mengubah `
    + 'harga satuan: sumber hanya menyediakan satu harga dasar per AHSP dan tidak memuat '
    + 'katalog harga per spesifikasi. Spesifikasi hemat/premium belum diperhitungkan.';
}

/**
 * Skala RAB referensi untuk perbandingan. Dipakai UI/QA untuk menyatakan
 * "seberapa besar proyek ini dibanding RAB acuan".
 */
export function referenceScale(buildingArea) {
  const area = Number(buildingArea);
  if (!Number.isFinite(area) || area <= 0) return null;
  return round(area / REFERENCE_BUILDING_AREA, 6);
}

/**
 * Tahap B — Quantity & Geometry Calculator.
 *
 * Satu fungsi = satu rumus. Tidak ada penggabungan rumus berbeda hanya karena
 * nama pekerjaan mirip (luas dinding ≠ luas lantai ≠ luas plafon). Parameter
 * pengurang (bukaan, jumlah lapisan, jumlah sisi) selalu eksplisit.
 *
 * Semua fungsi memakai satuan SI: panjang m, luas m2, volume m3.
 * Input satuan lain (mm/cm) hanya diterima pada fungsi yang menyatakan
 * dukungannya lewat `unit` eksplisit.
 */
import {
  CalculationError, makeResult, round, requireInteger, requireNumber, optionalNumber,
} from './result.js';

const METHOD_GEOMETRY = 'geometry';

/** Pastikan dua panjang memakai satuan yang sama; konversi hanya lewat eksplisit. */
function toMeters(value, unit = 'm') {
  if (unit === 'm') return value;
  if (unit === 'cm') return value / 100;
  if (unit === 'mm') return value / 1000;
  throw new CalculationError('INCOMPATIBLE_UNIT', `Satuan panjang tidak didukung: ${unit}`, {
    unit, supported: ['m', 'cm', 'mm'],
  });
}

/* ------------------------------- Luas ---------------------------------- */

/** Luas persegi: sisi × sisi. */
export function rectangleArea({ length, width, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  return makeResult({
    kind: 'geometry.area.rectangle',
    inputs: { length, width, unit },
    method: METHOD_GEOMETRY,
    formula: 'area = length * width',
    value: round(l * w, 4),
    unit: 'm2',
    components: [
      { label: 'length', value: l, unit: 'm' },
      { label: 'width', value: w, unit: 'm' },
    ],
  });
}

/** Luas persegi (sisi sama) — rumus eksplisit, bukan alias diam-diam. */
export function squareArea({ side, unit = 'm' } = {}) {
  const s = toMeters(requireNumber(side, 'side'), unit);
  return makeResult({
    kind: 'geometry.area.square',
    inputs: { side, unit },
    method: METHOD_GEOMETRY,
    formula: 'area = side^2',
    value: round(s * s, 4),
    unit: 'm2',
    components: [{ label: 'side', value: s, unit: 'm' }],
  });
}

/** Luas segitiga: ½ × alas × tinggi. */
export function triangleArea({ base, height, unit = 'm' } = {}) {
  const b = toMeters(requireNumber(base, 'base'), unit);
  const h = toMeters(requireNumber(height, 'height'), unit);
  return makeResult({
    kind: 'geometry.area.triangle',
    inputs: { base, height, unit },
    method: METHOD_GEOMETRY,
    formula: 'area = 0.5 * base * height',
    value: round(0.5 * b * h, 4),
    unit: 'm2',
    components: [
      { label: 'base', value: b, unit: 'm' },
      { label: 'height', value: h, unit: 'm' },
    ],
  });
}

/**
 * Luas dinding: panjang × tinggi − luas bukaan.
 * `openings` adalah daftar luas bukaan dalam m2 (pintu/jendela/lubang).
 * Jumlah bukaan (count) eksplisit; tanpa `openings` dianggap 0 tapi dicatat
 * sebagai asumsi.
 */
export function wallArea({ length, height, openings = [], unit = 'm', groutFactor = 1 } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const h = toMeters(requireNumber(height, 'height'), unit);
  if (!Array.isArray(openings)) {
    throw new CalculationError('INVALID_INPUT', 'openings harus berupa array luas bukaan (m2)', {
      received_type: typeof openings,
    });
  }
  const openingTotal = openings.reduce((sum, item, index) => {
    if (typeof item === 'object' && item !== null) {
      // Boleh {width, height} untuk bukaan persegi panjang; luas dihitung eksplisit.
      const ow = toMeters(requireNumber(item.width, `openings[${index}].width`), unit);
      const oh = toMeters(requireNumber(item.height, `openings[${index}].height`), unit);
      return sum + ow * oh;
    }
    return sum + requireNumber(item, `openings[${index}]`, { allowZero: true });
  }, 0);
  const net = l * h - openingTotal;
  if (net < 0) {
    throw new CalculationError('NEGATIVE_RESULT', 'Luas bukaan melebihi luas dinding', {
      gross_area: round(l * h, 4), openings_total: round(openingTotal, 4),
    });
  }
  const factor = requireNumber(groutFactor, 'groutFactor', { allowZero: false });
  const assumptions = openings.length === 0 ? ['Tidak ada bukaan (openings) diberikan; dikurangi 0 m2'] : [];
  if (groutFactor !== 1) assumptions.push(`groutFactor=${groutFactor} diterapkan eksplisit pada luas bersih`);
  return makeResult({
    kind: 'geometry.area.wall',
    inputs: { length, height, openings, unit, groutFactor },
    method: METHOD_GEOMETRY,
    formula: 'area = length * height - sum(openings)',
    value: round(net * factor, 4),
    unit: 'm2',
    components: [
      { label: 'gross_area', value: round(l * h, 4), unit: 'm2' },
      { label: 'openings_area', value: round(openingTotal, 4), unit: 'm2' },
      { label: 'net_area', value: round(net, 4), unit: 'm2' },
    ],
    assumptions,
  });
}

/** Luas lantai: panjang × lebar × jumlah lapisan/tingkat (eksplisit). */
export function floorArea({ length, width, floors = 1, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  const n = requireInteger(floors, 'floors', { min: 1 });
  return makeResult({
    kind: 'geometry.area.floor',
    inputs: { length, width, floors, unit },
    method: METHOD_GEOMETRY,
    formula: 'area = length * width * floors',
    value: round(l * w * n, 4),
    unit: 'm2',
    components: [
      { label: 'per_floor_area', value: round(l * w, 4), unit: 'm2' },
      { label: 'floors', value: n, unit: 'level' },
    ],
  });
}

/**
 * Luas plafon: panjang × lebar per ruang × jumlah ruang.
 * Rumus sama dengan luas lantai tetapi entitas berbeda (plafon punya
 * `rooms`), jadi dipisah agar tidak ada asumsi silang.
 */
export function ceilingArea({ length, width, rooms = 1, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  const r = requireInteger(rooms, 'rooms', { min: 1 });
  return makeResult({
    kind: 'geometry.area.ceiling',
    inputs: { length, width, rooms, unit },
    method: METHOD_GEOMETRY,
    formula: 'area = length * width * rooms',
    value: round(l * w * r, 4),
    unit: 'm2',
    components: [
      { label: 'per_room_area', value: round(l * w, 4), unit: 'm2' },
      { label: 'rooms', value: r, unit: 'room' },
    ],
  });
}

/** Panjang pekerjaan: panjang × jumlah sisi (eksplisit), mis. keliling. */
export function workLength({ length, sides = 1, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const n = requireInteger(sides, 'sides', { min: 1 });
  return makeResult({
    kind: 'geometry.length',
    inputs: { length, sides, unit },
    method: METHOD_GEOMETRY,
    formula: 'length_total = length * sides',
    value: round(l * n, 4),
    unit: 'm',
    components: [
      { label: 'length', value: l, unit: 'm' },
      { label: 'sides', value: n, unit: 'side' },
    ],
  });
}

/** Keliling persegi panjang: 2 × (p + l). */
export function rectanglePerimeter({ length, width, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  return makeResult({
    kind: 'geometry.perimeter.rectangle',
    inputs: { length, width, unit },
    method: METHOD_GEOMETRY,
    formula: 'perimeter = 2 * (length + width)',
    value: round(2 * (l + w), 4),
    unit: 'm',
    components: [
      { label: 'length', value: l, unit: 'm' },
      { label: 'width', value: w, unit: 'm' },
    ],
  });
}

/* ------------------------------ Volume --------------------------------- */

/** Volume balok: panjang × lebar × tinggi. */
export function blockVolume({ length, width, height, unit = 'm' } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  const h = toMeters(requireNumber(height, 'height'), unit);
  return makeResult({
    kind: 'geometry.volume.block',
    inputs: { length, width, height, unit },
    method: METHOD_GEOMETRY,
    formula: 'volume = length * width * height',
    value: round(l * w * h, 4),
    unit: 'm3',
    components: [
      { label: 'length', value: l, unit: 'm' },
      { label: 'width', value: w, unit: 'm' },
      { label: 'height', value: h, unit: 'm' },
    ],
  });
}

/**
 * Volume beton: sama dengan volume balok tetapi mengembalikan `concrete_m3`
 * dan menerima `wasteFactor` eksplisit (default 1 = tanpa pemborosan).
 * Dimensi bisa berbeda satuan (mis. lebar cm pada struktur tipis).
 */
export function concreteVolume({
  length, width, height, unit = 'm', widthUnit, heightUnit, wasteFactor = 1,
} = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), widthUnit || unit);
  const h = toMeters(requireNumber(height, 'height'), heightUnit || unit);
  const factor = requireNumber(wasteFactor, 'wasteFactor', { allowZero: false, min: 1 });
  const volume = l * w * h;
  const assumptions = [];
  if (factor !== 1) assumptions.push(`wasteFactor=${factor} (pemborosan) diterapkan eksplisit`);
  return makeResult({
    kind: 'geometry.volume.concrete',
    inputs: { length, width, height, unit, widthUnit: widthUnit || unit, heightUnit: heightUnit || unit, wasteFactor },
    method: METHOD_GEOMETRY,
    formula: 'volume = length * width * height * wasteFactor',
    value: round(volume * factor, 4),
    unit: 'm3',
    components: [
      { label: 'length', value: l, unit: 'm' },
      { label: 'width', value: w, unit: 'm' },
      { label: 'height', value: h, unit: 'm' },
      { label: 'gross_volume', value: round(volume, 4), unit: 'm3' },
    ],
    assumptions,
  });
}

/**
 * Volume galian: luas alas × kedalaman × jumlah sisi/tipe galian.
 * `sides` eksplisit (mis. galian menerus 2 sisi pondasi); tidak diasumsikan.
 * `slopeFactor` (kemiringan dinding galian) opsional dan dicatat bila ≠ 1.
 */
export function excavationVolume({
  length, width, depth, unit = 'm', count = 1, slopeFactor = 1,
} = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  const d = toMeters(requireNumber(depth, 'depth'), unit);
  const n = requireInteger(count, 'count', { min: 1 });
  const s = requireNumber(slopeFactor, 'slopeFactor', { allowZero: false, min: 1 });
  const assumptions = [];
  if (s !== 1) assumptions.push(`slopeFactor=${s} (dinding galian miring) diterapkan eksplisit`);
  return makeResult({
    kind: 'geometry.volume.excavation',
    inputs: { length, width, depth, unit, count, slopeFactor },
    method: METHOD_GEOMETRY,
    formula: 'volume = length * width * depth * count * slopeFactor',
    value: round(l * w * d * n * s, 4),
    unit: 'm3',
    components: [
      { label: 'base_area', value: round(l * w, 4), unit: 'm2' },
      { label: 'depth', value: d, unit: 'm' },
      { label: 'count', value: n, unit: 'point' },
    ],
    assumptions,
  });
}

/**
 * Volume urugan: volume ruang × faktor pemadatan (eksplisit).
 * `compactionFactor` > 1 berarti material lepas lebih banyak dari volume padat.
 */
export function fillVolume({ length, width, height, unit = 'm', compactionFactor = 1 } = {}) {
  const l = toMeters(requireNumber(length, 'length'), unit);
  const w = toMeters(requireNumber(width, 'width'), unit);
  const h = toMeters(requireNumber(height, 'height'), unit);
  const factor = requireNumber(compactionFactor, 'compactionFactor', { allowZero: false });
  const assumptions = [];
  if (factor !== 1) assumptions.push(`compactionFactor=${factor} diterapkan eksplisit`);
  return makeResult({
    kind: 'geometry.volume.fill',
    inputs: { length, width, height, unit, compactionFactor },
    method: METHOD_GEOMETRY,
    formula: 'volume = length * width * height * compactionFactor',
    value: round(l * w * h * factor, 4),
    unit: 'm3',
    components: [
      { label: 'compact_volume', value: round(l * w * h, 4), unit: 'm3' },
      { label: 'compaction_factor', value: factor, unit: 'ratio' },
    ],
    assumptions,
  });
}

/**
 * Volume urugan kembali galian: volume galian − volume terpakai (mis. beton).
 * `reuseFactor` eksplisit untuk material yang dipakai ulang.
 */
export function backfillVolume({ excavation, occupied = 0, reuseFactor = 1 } = {}) {
  const e = requireNumber(excavation, 'excavation', { allowZero: false });
  const o = optionalNumber(occupied, 'occupied', 0);
  const f = requireNumber(reuseFactor, 'reuseFactor', { allowZero: false });
  const value = (e - o) * f;
  if (value < 0) {
    throw new CalculationError('NEGATIVE_RESULT', 'Volume terpakai melebihi volume galian', {
      excavation: e, occupied: o,
    });
  }
  return makeResult({
    kind: 'geometry.volume.backfill',
    inputs: { excavation, occupied, reuseFactor },
    method: METHOD_GEOMETRY,
    formula: 'volume = (excavation - occupied) * reuseFactor',
    value: round(value, 4),
    unit: 'm3',
    components: [
      { label: 'excavation', value: e, unit: 'm3' },
      { label: 'occupied', value: o, unit: 'm3' },
    ],
  });
}

/** Registry fungsi geometri untuk dipanggil lewat kontrak seragam. */
export const GEOMETRY_FUNCTIONS = {
  'area.rectangle': rectangleArea,
  'area.square': squareArea,
  'area.triangle': triangleArea,
  'area.wall': wallArea,
  'area.floor': floorArea,
  'area.ceiling': ceilingArea,
  'length.work': workLength,
  'perimeter.rectangle': rectanglePerimeter,
  'volume.block': blockVolume,
  'volume.concrete': concreteVolume,
  'volume.excavation': excavationVolume,
  'volume.fill': fillVolume,
  'volume.backfill': backfillVolume,
};

export function calculateGeometry(type, args = {}) {
  const fn = GEOMETRY_FUNCTIONS[type];
  if (!fn) {
    throw new CalculationError('UNKNOWN_CALCULATION', `Jenis kalkulasi geometri tidak dikenal: ${type}`, {
      type, available: Object.keys(GEOMETRY_FUNCTIONS),
    });
  }
  return fn(args);
}

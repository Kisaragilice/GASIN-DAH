/**
 * Aturan satuan Fase 3.
 *
 * Prinsip: satuan TIDAK ditebak. Alias yang jelas (m²/m2/M2) dipetakan, tetapi
 * satuan yang berbeda dimensi (m2 vs m3) tidak pernah dikonversi diam-diam.
 * Bila satuan tidak dikenali, hasilnya `unknown` — bukan `null` yang bisa
 * dianggap cocok.
 */

/** Satuan kanonis per dimensi. */
export const UNIT_DIMENSION = {
  m: 'length', m1: 'length', "m'": 'length', mm: 'length', cm: 'length',
  m2: 'area',
  'm²': 'area',
  m3: 'volume',
  'm³': 'volume',
  kg: 'mass', ton: 'mass',
  liter: 'liquid', l: 'liquid',
  oh: 'person_day', orang: 'person_day', org: 'person_day', hok: 'person_day',
  jam: 'hour', hari: 'day', bulan: 'month',
  ls: 'lumpsum', paket: 'lumpsum', la: 'lumpsum',
};

/**
 * Alias tulisan tangan dari spreadsheet/PDF ke satuan kanonis.
 * Sengaja tidak memasukkan satuan satuan-ukur seperti "Bh"/"buah"/"Unit":
 * itu satuan hitung, bukan satuan ukur, sehingga tidak perlu konversi.
 */
const ALIASES = {
  m2: 'm2', 'm²': 'm2', 'm^2': 'm2', sqm: 'm2',
  m3: 'm3', 'm³': 'm3', 'm^3': 'm3', cbm: 'm3',
  m1: 'm1', "m'": 'm1', m: 'm', meter: 'm', mm: 'mm', cm: 'cm',
  kg: 'kg', kilogram: 'kg', ton: 'ton',
  liter: 'liter', l: 'liter',
  oh: 'oh', 'o.h': 'oh', oj: 'oh', orang: 'oh', org: 'oh', hok: 'oh',
  jam: 'jam', hari: 'hari', 'hari kerja': 'hari', bulan: 'bulan',
  ls: 'ls', la: 'ls', paket: 'ls',
};

/** Satuan hitung (bilangan diskrit) — tidak punya dimensi ukur. */
const COUNT_UNITS = new Set([
  'buah', 'bh', 'unit', 'set', 'batang', 'lembar', 'lbr', 'roll', 'tube',
  'sak', 'kotak', 'kd', 'hari', 'jam', 'bulan', 'oh', 'ls', 'paket', 'la', 'liter',
]);

export function normalizeUnit(unit) {
  if (unit === undefined || unit === null) return null;
  const raw = String(unit).trim().toLowerCase();
  if (!raw) return null;
  return ALIASES[raw] || raw;
}

export function unitDimension(unit) {
  const normalized = normalizeUnit(unit);
  if (!normalized) return 'unknown';
  return UNIT_DIMENSION[normalized] || (COUNT_UNITS.has(normalized) ? 'count' : 'unknown');
}

/**
 * Apakah dua satuan kompatibel untuk perbandingan/penggabungan.
 * - sama persis → true
 * - dimensi sama dan ada faktor konversi eksplisit → true (hasil konversi)
 * - selain itu → false. Tidak ada tebakan.
 */
export function unitsCompatible(a, b) {
  const na = normalizeUnit(a);
  const nb = normalizeUnit(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const da = unitDimension(na);
  const db = unitDimension(nb);
  if (da === 'unknown' || db === 'unknown') return false;
  if (da !== db) return false;
  return CONVERSIONS[da]?.[na]?.[nb] !== undefined;
}

/**
 * Faktor konversi antar satuan satu dimensi. Hanya panjang dan massa yang
 * punya konversi di sini; m2/m3 tidak dikonversi silang.
 */
const CONVERSIONS = {
  length: {
    mm: { cm: 0.1, m: 0.001 },
    cm: { mm: 10, m: 0.01 },
    m: { mm: 1000, cm: 100 },
    m1: { m: 1, mm: 1000, cm: 100 },
  },
  mass: {
    kg: { ton: 0.001 },
    ton: { kg: 1000 },
  },
};

/**
 * Konversi nilai antar satuan. Melempar bila tidak kompatibel — tidak pernah
 * mengembalikan nilai setengah benar.
 */
export function convert(value, from, to) {
  const nf = normalizeUnit(from);
  const nt = normalizeUnit(to);
  if (nf === nt) return value;
  if (!unitsCompatible(nf, nt)) {
    const error = new Error(`Satuan tidak kompatibel: ${from} -> ${to}`);
    error.code = 'INCOMPATIBLE_UNIT';
    throw error;
  }
  const dimension = unitDimension(nf);
  const factor = CONVERSIONS[dimension]?.[nf]?.[nt];
  if (factor === undefined) {
    const error = new Error(`Konversi ${from} -> ${to} belum didefinisikan`);
    error.code = 'INCOMPATIBLE_UNIT';
    throw error;
  }
  return value * factor;
}

/** Satuan hitung yang boleh dipakai apa adanya tanpa konversi. */
export const isCountUnit = (unit) => COUNT_UNITS.has(normalizeUnit(unit) || '');

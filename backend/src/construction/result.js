/**
 * Kontrak hasil semua calculator Fase 3.
 *
 * Setiap hasil wajib membawa: jenis kalkulasi, input mentah, metode/rumus,
 * nilai, satuan, rincian komponen, sumber, status kelengkapan, dan peringatan.
 * Tujuannya agar angka dapat diaudit ulang tanpa membaca kode calculator.
 */

/** Status kelengkapan hasil — satu-satunya nilai yang boleh dipakai. */
export const STATUS = {
  COMPLETE: 'complete',
  PARTIAL: 'partial',
  UNAVAILABLE: 'unavailable',
};

/** Error khusus input kalkulasi; route memetakannya ke 422. */
export class CalculationError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'CalculationError';
    this.code = code;
    this.status = 422;
    this.details = details;
  }
}

export function makeResult({
  kind,
  inputs,
  method,
  formula,
  value = null,
  unit = null,
  components = [],
  sources = [],
  status = STATUS.COMPLETE,
  warnings = [],
  assumptions = [],
  extra = {},
}) {
  return {
    kind,
    inputs,
    method,
    formula,
    value,
    unit,
    components,
    sources,
    status,
    warnings,
    assumptions,
    // Field tambahan selalu di namespace `extra` agar kontrak stabil dan
    // pemanggil tidak menebak nama field bebas di level atas.
    extra,
  };
}

/** Gabungkan status anak menjadi status induk yang jujur. */
export function combineStatus(items) {
  const list = (items || []).map((item) => item?.status).filter(Boolean);
  if (list.length === 0) return STATUS.UNAVAILABLE;
  if (list.every((s) => s === STATUS.COMPLETE)) return STATUS.COMPLETE;
  if (list.every((s) => s === STATUS.UNAVAILABLE)) return STATUS.UNAVAILABLE;
  return STATUS.PARTIAL;
}

/** Pembulatan eksplisit; default 2 desimal (rupiah & satuan metrik). */
export function round(value, digits = 2) {
  if (!Number.isFinite(value)) return null;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Pembulatan dengan langkah eksplisit (mis. 1000 untuk "ke ribuan terdekat").
 * mode: nearest | up | down. Tidak ada default tersembunyi: caller harus
 * menyebut step dan mode.
 */
export function roundToStep(value, step, mode = 'nearest') {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return null;
  const q = value / step;
  const n = mode === 'up' ? Math.ceil(q) : mode === 'down' ? Math.floor(q) : Math.round(q);
  return round(n * step, 6);
}

/**
 * Validasi angka input kalkulasi.
 * - `allowZero: false` menolak nol (dimensi nol tidak bermakna fisik).
 * - string/boolean/NaN/Infinity ditolak: input harus number eksplisit.
 */
export function requireNumber(value, field, { allowZero = false, min = 0 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CalculationError('INVALID_NUMBER', `${field} harus berupa angka berhingga`, {
      field, received: value === undefined ? 'undefined' : String(value), received_type: typeof value,
    });
  }
  if (value < 0) {
    throw new CalculationError('NEGATIVE_INPUT', `${field} tidak boleh negatif`, { field, received: value });
  }
  if (!allowZero && value === 0) {
    throw new CalculationError('ZERO_INPUT', `${field} tidak boleh nol`, { field, received: value });
  }
  if (value < min) {
    throw new CalculationError('OUT_OF_RANGE', `${field} minimal ${min}`, { field, received: value, min });
  }
  return value;
}

/** Validasi angka opsional yang boleh nol (mis. jumlah bukaan). */
export const optionalNumber = (value, field, fallback) => (
  value === undefined || value === null ? fallback : requireNumber(value, field, { allowZero: true })
);

/** Validasi integer ≥ min (mis. jumlah sisi, lapisan). */
export function requireInteger(value, field, { allowZero = false, min = 0 } = {}) {
  requireNumber(value, field, { allowZero, min });
  if (!Number.isInteger(value)) {
    throw new CalculationError('INVALID_INTEGER', `${field} harus bilangan bulat`, { field, received: value });
  }
  return value;
}

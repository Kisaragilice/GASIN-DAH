/**
 * Satuan eksplisit Engineering Engine (sistem SI konsisten).
 * Semua parameter numerik pada Building Model dan solver memakai satuan ini;
 * jangan menafsirkan angka tanpa satuan.
 */
export const UNITS = Object.freeze({
  length: 'm',
  force: 'kN',
  moment: 'kN*m',
  stress: 'kPa',
  area: 'm2',
  inertia: 'm4',
  distributed_load: 'kN/m',
  displacement: 'm',
  rotation: 'rad',
  density: 'kN/m3',
});

export const UNIT_NOTES = Object.freeze({
  stress: '1 kPa = 1 kN/m2; 1 MPa = 1000 kPa',
  moment: 'kN*m',
  inertia: 'm4',
});

export function round(value, digits = 6) {
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** digits;
  return Math.round(number * factor) / factor;
}

export function finiteOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function positiveOrNull(value) {
  const number = finiteOrNull(value);
  return number !== null && number > 0 ? number : null;
}

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  rectangleArea, squareArea, triangleArea, wallArea, floorArea, ceilingArea,
  workLength, rectanglePerimeter, blockVolume, concreteVolume, excavationVolume,
  fillVolume, backfillVolume, calculateGeometry, GEOMETRY_FUNCTIONS,
} from '../src/construction/geometry.js';
import { CalculationError, roundToStep, requireNumber, combineStatus } from '../src/construction/result.js';
import {
  normalizeUnit, unitDimension, unitsCompatible, convert,
} from '../src/construction/units.js';

/* ---------------------------------------------------------------- */
/* Angka di file ini dibuat khusus untuk menguji RUMUS, bukan data   */
/* sumber. Data nyata diuji di construction-data.test.js.            */
/* ---------------------------------------------------------------- */

test('luas persegi panjang: 4 x 3 = 12 m2', () => {
  const r = rectangleArea({ length: 4, width: 3 });
  assert.equal(r.value, 12);
  assert.equal(r.unit, 'm2');
  assert.equal(r.formula, 'area = length * width');
  assert.equal(r.status, 'complete');
});

test('luas persegi: sisi 5 = 25 m2 (rumus eksplisit, bukan alias)', () => {
  const r = squareArea({ side: 5 });
  assert.equal(r.value, 25);
  assert.equal(r.kind, 'geometry.area.square');
});

test('luas segitiga: 0.5 x 6 x 4 = 12 m2', () => {
  assert.equal(triangleArea({ base: 6, height: 4 }).value, 12);
});

test('luas dinding mengurangi bukaan (angka)', () => {
  const r = wallArea({ length: 10, height: 3, openings: [2, 1.5] });
  assert.equal(r.value, 26.5); // 30 - 3.5
  assert.equal(r.components.find((c) => c.label === 'openings_area').value, 3.5);
});

test('luas dinding menerima bukaan {width,height}', () => {
  const r = wallArea({ length: 10, height: 3, openings: [{ width: 2, height: 1 }] });
  assert.equal(r.value, 28);
});

test('luas dinding tanpa openings mencatat asumsi, bukan diam', () => {
  const r = wallArea({ length: 5, height: 2 });
  assert.equal(r.value, 10);
  assert.equal(r.assumptions.length, 1);
  assert.match(r.assumptions[0], /Tidak ada bukaan/);
});

test('luas dinding menolak bukaan melebihi luas dinding', () => {
  assert.throws(() => wallArea({ length: 4, height: 2, openings: [10] }), (e) => {
    assert.ok(e instanceof CalculationError);
    assert.equal(e.code, 'NEGATIVE_RESULT');
    return true;
  });
});

test('luas lantai mengalikan jumlah lantai secara eksplisit', () => {
  const r = floorArea({ length: 10, width: 8, floors: 2 });
  assert.equal(r.value, 160);
  const single = floorArea({ length: 10, width: 8 });
  assert.equal(single.value, 80, 'default 1 lantai, bukan 2');
});

test('luas plafon memakai rooms, bukan floors', () => {
  const r = ceilingArea({ length: 4, width: 3, rooms: 3 });
  assert.equal(r.value, 36);
  assert.equal(r.kind, 'geometry.area.ceiling');
});

test('panjang pekerjaan mengalikan jumlah sisi', () => {
  assert.equal(workLength({ length: 20, sides: 4 }).value, 80);
  assert.equal(rectanglePerimeter({ length: 20, width: 6 }).value, 52);
});

test('volume balok: 2 x 3 x 4 = 24 m3', () => {
  assert.equal(blockVolume({ length: 2, width: 3, height: 4 }).value, 24);
});

test('volume beton: wasteFactor eksplisit dan dicatat', () => {
  const plain = concreteVolume({ length: 10, width: 0.2, height: 0.3 });
  assert.equal(plain.value, 0.6);
  assert.equal(plain.assumptions.length, 0, 'tanpa wasteFactor tidak ada asumsi tambahan');

  const wasted = concreteVolume({ length: 10, width: 0.2, height: 0.3, wasteFactor: 1.05 });
  assert.equal(wasted.value, 0.63);
  assert.equal(wasted.assumptions.length, 1);
  assert.match(wasted.assumptions[0], /wasteFactor=1.05/);
});

test('volume beton menerima satuan lebar berbeda (cm) secara eksplisit', () => {
  const r = concreteVolume({ length: 10, width: 20, height: 0.3, widthUnit: 'cm' });
  assert.equal(r.value, 0.6); // 20 cm = 0.2 m
});

test('volume beton menolak wasteFactor < 1 (pengurangan tidak diminta)', () => {
  assert.throws(() => concreteVolume({ length: 1, width: 1, height: 1, wasteFactor: 0.9 }), (e) => {
    assert.equal(e.code, 'OUT_OF_RANGE');
    return true;
  });
});

test('volume galian: luas alas x kedalaman x jumlah titik', () => {
  const r = excavationVolume({ length: 2, width: 1, depth: 1.5, count: 4 });
  assert.equal(r.value, 12);
});

test('volume urugan menerapkan compactionFactor eksplisit', () => {
  const r = fillVolume({ length: 10, width: 5, height: 0.3, compactionFactor: 1.2 });
  assert.equal(r.value, 18);
  assert.match(r.assumptions[0], /compactionFactor=1.2/);
});

test('volume urugan kembali = galian - terpakai', () => {
  assert.equal(backfillVolume({ excavation: 10, occupied: 4 }).value, 6);
  assert.throws(() => backfillVolume({ excavation: 2, occupied: 5 }), (e) => {
    assert.equal(e.code, 'NEGATIVE_RESULT');
    return true;
  });
});

/* ------------------------------- validasi ------------------------------- */

test('input negatif ditolak dengan kode NEGATIVE_INPUT', () => {
  assert.throws(() => rectangleArea({ length: -1, width: 2 }), (e) => {
    assert.equal(e.code, 'NEGATIVE_INPUT');
    assert.equal(e.details.field, 'length');
    return true;
  });
});

test('input nol ditolak pada dimensi (ZERO_INPUT)', () => {
  assert.throws(() => blockVolume({ length: 0, width: 1, height: 1 }), (e) => {
    assert.equal(e.code, 'ZERO_INPUT');
    return true;
  });
});

test('input non-angka (string, null, NaN, Infinity) ditolak', () => {
  for (const bad of ['4', null, undefined, NaN, Infinity, true]) {
    assert.throws(() => rectangleArea({ length: bad, width: 2 }), (e) => {
      assert.equal(e.code, 'INVALID_NUMBER');
      return true;
    }, `harus menolak ${String(bad)}`);
  }
});

test('jumlah sisi/lantai harus bilangan bulat', () => {
  assert.throws(() => workLength({ length: 5, sides: 1.5 }), (e) => {
    assert.equal(e.code, 'INVALID_INTEGER');
    return true;
  });
});

test('requireNumber dengan allowZero menerima nol', () => {
  assert.equal(requireNumber(0, 'x', { allowZero: true }), 0);
});

test('kalkulasi tidak dikenal menghasilkan daftar yang tersedia', () => {
  assert.throws(() => calculateGeometry('area.hexagon', {}), (e) => {
    assert.equal(e.code, 'UNKNOWN_CALCULATION');
    assert.ok(e.details.available.includes('area.rectangle'));
    return true;
  });
});

test('setiap geometri terdaftar dan mengembalikan kontrak lengkap', () => {
  const args = {
    'area.rectangle': { length: 2, width: 2 },
    'area.square': { side: 2 },
    'area.triangle': { base: 2, height: 2 },
    'area.wall': { length: 2, height: 2 },
    'area.floor': { length: 2, width: 2 },
    'area.ceiling': { length: 2, width: 2 },
    'length.work': { length: 2 },
    'perimeter.rectangle': { length: 2, width: 2 },
    'volume.block': { length: 2, width: 2, height: 2 },
    'volume.concrete': { length: 2, width: 2, height: 2 },
    'volume.excavation': { length: 2, width: 2, depth: 2 },
    'volume.fill': { length: 2, width: 2, height: 2 },
    'volume.backfill': { excavation: 4, occupied: 1 },
  };
  assert.deepEqual(Object.keys(GEOMETRY_FUNCTIONS).sort(), Object.keys(args).sort());
  for (const [type, input] of Object.entries(args)) {
    const r = calculateGeometry(type, input);
    for (const field of ['kind', 'inputs', 'method', 'formula', 'value', 'unit', 'components', 'sources', 'status', 'warnings', 'assumptions', 'extra']) {
      assert.ok(field in r, `${type} kehilangan field ${field}`);
    }
    assert.ok(Number.isFinite(r.value), `${type} harus menghasilkan angka`);
    assert.equal(r.method, 'geometry');
  }
});

/* -------------------------------- satuan -------------------------------- */

test('normalisasi satuan: m²/m2/M2 -> m2, OH/o.h -> oh', () => {
  assert.equal(normalizeUnit('m²'), 'm2');
  assert.equal(normalizeUnit('M2'), 'm2');
  assert.equal(normalizeUnit('OH'), 'oh');
  assert.equal(normalizeUnit('o.h'), 'oh');
  assert.equal(normalizeUnit("M'"), 'm1');
  assert.equal(normalizeUnit(''), null);
  assert.equal(normalizeUnit(undefined), null);
});

test('dimensi satuan dipetakan; satuan tak dikenal = unknown', () => {
  assert.equal(unitDimension('m3'), 'volume');
  assert.equal(unitDimension('Kg'), 'mass');
  assert.equal(unitDimension('OH'), 'person_day');
  assert.equal(unitDimension('zzz'), 'unknown');
});

test('satuan berbeda dimensi tidak kompatibel', () => {
  assert.equal(unitsCompatible('m2', 'm3'), false);
  assert.equal(unitsCompatible('kg', 'm3'), false);
  assert.equal(unitsCompatible('m2', 'm2'), true);
});

test('konversi tidak pernah diam-diam untuk dimensi berbeda', () => {
  assert.equal(convert(100, 'cm', 'm'), 1);
  assert.equal(convert(1000, 'kg', 'ton'), 1);
  assert.throws(() => convert(1, 'm2', 'm3'), (e) => {
    assert.equal(e.code, 'INCOMPATIBLE_UNIT');
    return true;
  });
});

/* ------------------------------ pembulatan ------------------------------ */

test('pembulatan eksplisit: step dan mode', () => {
  assert.equal(roundToStep(1234.5, 1000), 1000);
  assert.equal(roundToStep(1234.5, 1000, 'up'), 2000);
  assert.equal(roundToStep(1934.5, 1000, 'down'), 1000);
  assert.equal(roundToStep(1234.5, 2), 1234);
  assert.equal(roundToStep(1234.5, 0), null, 'step 0 tidak bermakna');
});

test('combineStatus jujur: unavailable hanya bila semua tidak tersedia', () => {
  assert.equal(combineStatus([{ status: 'complete' }, { status: 'complete' }]), 'complete');
  assert.equal(combineStatus([{ status: 'complete' }, { status: 'partial' }]), 'partial');
  assert.equal(combineStatus([{ status: 'unavailable' }, { status: 'partial' }]), 'partial');
  assert.equal(combineStatus([{ status: 'unavailable' }]), 'unavailable');
  assert.equal(combineStatus([]), 'unavailable');
});

/**
 * House Planning Agent (Fase 4).
 *
 * Tanggung jawab: program ruang, kebutuhan luas, zona, dan ringkasan kebutuhan
 * desain untuk diteruskan ke agen lain.
 *
 * Semua luas/dimensi dihitung lewat `construction/geometry.js`. Tidak boleh
 * mengarang standar teknis, regulasi, atau dimensi lahan.
 */
import { z } from 'zod';
import { calculateGeometry } from '../../construction/geometry.js';
import { combineSpecialistStatus, createEnvelope, runSpecialist, SPECIALIST_STATUS } from './runtime.js';

/** Rentang luas per jenis ruang. BUKAN standar teknis atau SNI; ini asumsi
 *  perencanaan yang selalu dilaporkan di `assumptions`. */
export const SPACE_BENCHMARKS = Object.freeze({
  master_bedroom: { label: 'Kamar utama', min: 12, max: 20 },
  bedroom: { label: 'Kamar tidur', min: 9, max: 14 },
  bathroom: { label: 'Kamar mandi', min: 3, max: 6 },
  living: { label: 'Ruang tamu/keluarga', min: 12, max: 24 },
  dining: { label: 'Ruang makan', min: 8, max: 14 },
  kitchen: { label: 'Dapur', min: 6, max: 12 },
  service: { label: 'Area servis/cuci', min: 3, max: 6 },
  garage: { label: 'Carport', min: 12, max: 18 },
});

// `type` sengaja TIDAK dibatasi enum: jenis bangunan dan kebutuhan ruang
// ditentukan pengguna. Tipe yang tidak ada di benchmark tetap diterima dan
// memakai luas dari input atau asumsi generik yang dinyatakan terbuka.
const roomSchema = z.object({
  type: z.string().min(1).max(40),
  count: z.number().int().min(1).max(20).optional(),
  area: z.number().positive().max(500).optional(),
  name: z.string().max(80).optional(),
});

export const housePlanningInputSchema = z.object({
  occupants: z.number().int().min(1).max(30).optional(),
  land: z.object({
    length: z.number().positive().max(200).optional(),
    width: z.number().positive().max(200).optional(),
    area: z.number().positive().max(50000).optional(),
  }).strict().optional(),
  rooms: z.array(roomSchema).optional(),
  floors: z.number().int().min(1).max(4).optional(),
  preferred_zone: z.enum(Object.keys(SPACE_BENCHMARKS)).optional(),
  notes: z.string().max(1000).optional(),
}).strict();

/**
 * Program ruang default dari jumlah penghuni. Aturan ini dinyatakan terbuka
 * di `assumptions` dan dapat diganti pengguna lewat `rooms`.
 */
function defaultProgram(occupants) {
  const bedrooms = Math.max(1, Math.ceil(occupants / 2));
  const bathrooms = Math.max(1, Math.ceil(occupants / 3));
  const program = [
    { type: 'master_bedroom', count: 1 },
    { type: 'bedroom', count: Math.max(0, bedrooms - 1) },
    { type: 'bathroom', count: bathrooms },
    { type: 'living', count: 1 },
    { type: 'dining', count: 1 },
    { type: 'kitchen', count: 1 },
    { type: 'service', count: 1 },
  ];
  return program.filter((room) => room.count > 0);
}

function resolveProgram(input) {
  const occupants = input.occupants ?? 4;
  const generated = !input.rooms || input.rooms.length === 0;
  const program = generated ? defaultProgram(occupants) : input.rooms;
  return { program, generated, occupants };
}

/** Tipe ruang di luar benchmark: asumsi perencanaan generik, dinyatakan terbuka. */
const GENERIC_ROOM = Object.freeze({ label: 'Ruang', min: 9, max: 16 });

function benchmarkFor(type) {
  return SPACE_BENCHMARKS[type] ?? GENERIC_ROOM;
}

function areaForRoom(room) {
  if (room.area) return { area: room.area, fromInput: true, min: null, max: null };
  const benchmark = benchmarkFor(room.type);
  return {
    // Titik tengah rentang: dipilih sistem, bukan standar.
    area: (benchmark.min + benchmark.max) / 2,
    fromInput: false,
    min: benchmark.min,
    max: benchmark.max,
    known: Boolean(SPACE_BENCHMARKS[room.type]),
  };
}

export async function computeHousePlanning(input = {}) {
  const assumptions = [];
  const missing = [];
  const warnings = [];
  const nextActions = [];
  const sources = [];
  const calculations = [];

  const { program, generated, occupants } = resolveProgram(input);
  const floors = input.floors ?? 1;

  if (generated) {
    assumptions.push(
      `Program ruang dihasilkan sistem dari ${occupants} penghuni `
      + `(${Math.ceil(occupants / 2)} kamar tidur, ${Math.ceil(occupants / 3)} kamar mandi). `
      + 'Aturan ini bukan standar teknis; ganti lewat `rooms` bila kebutuhan berbeda.',
    );
  }
  if (!input.land) {
    missing.push('Dimensi/luas lahan belum diberikan, sehingga pengecekan batas lahan tidak dapat dilakukan.');
  }

  /* ---------------- luas per ruang (geometry calculator) ---------------- */
  const rooms = [];
  for (const room of program) {
    const resolved = areaForRoom(room);
    const count = room.count ?? 1;
    const benchmark = benchmarkFor(room.type);
    const subtotal = resolved.area * count;
    calculations.push({
      step: `room:${room.type}`,
      kind: 'geometry.area.room',
      inputs: { area: resolved.area, count },
      value: subtotal,
      unit: 'm2',
      source: resolved.fromInput ? 'input_pengguna' : 'benchmark_perencanaan',
    });
    rooms.push({
      type: room.type,
      name: room.name || benchmark.label,
      count,
      area: resolved.area,
      subtotal_area: Number(subtotal.toFixed(2)),
      area_basis: resolved.fromInput
        ? 'diberikan pengguna'
        : `rentang perencanaan ${resolved.min}-${resolved.max} m2, dipakai titik tengah`,
    });
    if (!resolved.fromInput) {
      assumptions.push(
        `${benchmark.label}: luas ${resolved.area} m2 diambil dari titik tengah rentang `
        + `${resolved.min}-${resolved.max} m2 (asumsi perencanaan, bukan standar).`,
      );
      if (!resolved.known) {
        assumptions.push(
          `Tipe ruang "${room.type}" tidak ada di benchmark internal; dipakai rentang generik `
          + `${resolved.min}-${resolved.max} m2. Sebutkan luas sendiri agar lebih akurat.`,
        );
      }
    }
  }

  const netArea = rooms.reduce((sum, room) => sum + room.subtotal_area, 0);

  /* ---------------- luas bangunan ---------------- */
  const grossFactor = 1.15; // sirkulasi & dinding
  const buildingArea = Number((netArea * grossFactor).toFixed(2));
  assumptions.push(
    `Luas bangunan menambahkan faktor sirkulasi/dinding ${grossFactor} `
    + `di atas luas bersih ruang ${netArea} m2.`,
  );
  calculations.push({
    step: 'building_area',
    kind: 'geometry.area.floor',
    formula: `net_area * ${grossFactor}`,
    inputs: { net_area: netArea, floors },
    value: buildingArea,
    unit: 'm2',
  });

  /* ---------------- batas lahan ---------------- */
  let landInfo = null;
  if (input.land) {
    const landArea = input.land.area
      ?? calculateGeometry('area.rectangle', {
        length: input.land.length, width: input.land.width,
      }).value;
    calculations.push({
      step: 'land_area',
      kind: 'geometry.area.rectangle',
      inputs: { length: input.land.length ?? null, width: input.land.width ?? null, area: input.land.area ?? null },
      value: landArea,
      unit: 'm2',
    });

    const footprint = buildingArea / floors;
    const kdb = Number((footprint / landArea).toFixed(3));
    landInfo = {
      area: landArea,
      footprint_area: Number(footprint.toFixed(2)),
      floors,
      footprint_to_land_ratio: kdb,
      // Batas KDB berbeda per wilayah; sistem tidak punya referensinya.
      kdb_limit: null,
      kdb_limit_note: 'Batas KDB/KLB per wilayah tidak tersedia di Knowledge Engine; tidak dinilai.',
    };
    if (kdb > 1) {
      warnings.push(
        `Kebutuhan luas bangunan (${buildingArea} m2) melebihi luas lahan (${landArea} m2) `
        + 'pada 1 lantai; perlu tambahan lantai atau pengurangan program ruang.',
      );
      nextActions.push('Kurangi program ruang atau tambah jumlah lantai.');
    } else if (kdb > 0.6) {
      warnings.push(
        `Perbandingan luas tapak terhadap lahan ${(kdb * 100).toFixed(1)}%; nilai ini tinggi dan `
        + 'perlu diperiksa terhadap ketentuan wilayah setempat (referensi belum tersedia).',
      );
      nextActions.push('Periksa ketentuan KDB wilayah sebelum melanjutkan desain.');
    }
    assumptions.push('KDB dinilai dari perbandingan luas, bukan dari regulasi wilayah tertentu.');
  } else {
    nextActions.push('Lengkapi dimensi atau luas lahan agar kelayakan tapak dapat diperiksa.');
  }

  /* ---------------- zona & hubungan ruang ---------------- */
  // Zona mengikuti tipe ruang yang dikenal; ruang kustom yang tidak masuk
  // daftar mana pun tetap ditampilkan lewat "Zona lain" agar tidak hilang.
  const publicTypes = ['living', 'dining', 'kitchen', 'garage', 'retail', 'reception', 'classroom', 'prayer', 'multipurpose', 'canteen'];
  const privateTypes = ['master_bedroom', 'bedroom', 'rented_room', 'workspace', 'office', 'meeting', 'examination', 'library', 'laboratory'];
  const serviceTypes = ['bathroom', 'service', 'storage', 'pantry', 'ablution', 'pharmacy', 'waiting', 'loading', 'bar'];
  const classified = new Set([...publicTypes, ...privateTypes, ...serviceTypes]);
  const zones = [
    { id: 'zona-publik', name: 'Zona publik', rooms: rooms.filter((r) => publicTypes.includes(r.type)).map((r) => r.name) },
    { id: 'zona-privat', name: 'Zona privat', rooms: rooms.filter((r) => privateTypes.includes(r.type)).map((r) => r.name) },
    { id: 'zona-servis', name: 'Zona servis', rooms: rooms.filter((r) => serviceTypes.includes(r.type)).map((r) => r.name) },
    { id: 'zona-lain', name: 'Zona lain', rooms: rooms.filter((r) => !classified.has(r.type)).map((r) => r.name) },
  ].filter((zone) => zone.rooms.length > 0);

  const relationships = [
    { from: 'Ruang tamu/keluarga', to: 'Ruang makan', relation: 'berdampingan langsung' },
    { from: 'Ruang makan', to: 'Dapur', relation: 'berdampingan langsung' },
    { from: 'Kamar utama', to: 'Kamar mandi', relation: 'akses langsung' },
    { from: 'Area servis/cuci', to: 'Dapur', relation: 'akses dekat' },
  ].filter((rel) => rooms.some((r) => r.name === rel.from) && rooms.some((r) => r.name === rel.to))
    .map((rel) => ({ ...rel, basis: 'usulan tata ruang, bukan hasil analisis arsitektur' }));

  /* ---------------- status ---------------- */
  const statuses = [SPECIALIST_STATUS.COMPLETE];
  if (!input.land) statuses.push(SPECIALIST_STATUS.UNAVAILABLE);
  const status = combineSpecialistStatus(statuses);

  const facts = {
    occupants,
    land: landInfo,
    rooms,
    net_area: netArea,
    building_area: buildingArea,
    zones,
    relationships,
  };

  const summary = [
    `Program ruang untuk ${occupants} penghuni: ${rooms.length} jenis ruang,`
      + ` luas bersih ${netArea} m2, luas bangunan ±${buildingArea} m2`
      + ` (${floors} lantai).`,
    landInfo
      ? `Lahan ${landInfo.area} m2 dengan tapak ${landInfo.footprint_area} m2.`
      : 'Luas lahan belum tersedia sehingga kelayakan tapak belum diperiksa.',
    'Ini ringkasan kebutuhan, bukan desain arsitektur final.',
  ].join(' ');

  if (sources.length === 0) {
    sources.push({
      kind: 'benchmark',
      id: 'space-benchmarks',
      label: 'Rentang luas ruang perencanaan internal',
      detail: { note: 'asumsi perencanaan, bukan standar teknis atau SNI' },
    });
  }

  return createEnvelope({
    agent: 'house_planning',
    status: statuses.includes(SPECIALIST_STATUS.UNAVAILABLE) ? SPECIALIST_STATUS.PARTIAL : SPECIALIST_STATUS.COMPLETE,
    summary,
    result: facts,
    assumptions,
    missingInformation: missing,
    warnings,
    sources,
    nextActions,
    calculations,
  });
}

export async function runHousePlanning({ input = {}, llm, narrate } = {}) {
  const parsed = housePlanningInputSchema.parse(input);
  return runSpecialist({
    agent: 'house_planning',
    compute: (valid) => computeHousePlanning(valid),
    inputs: parsed,
    llm,
    narrate,
  });
}

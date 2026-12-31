/**
 * Aturan tipe bangunan untuk 3D Pameran dan gambar kerja.
 *
 * `building_type` tetap teks bebas dari pengguna (bukan enum). Rule ini hanya
 * memetakan teks tersebut ke satu dari tiga gaya deterministik agar 3D pameran
 * (`frontend/src/components/building-showcase.ts`) dan gambar kerja
 * (tampak/potongan/rencana atap) memakai bentuk yang sama:
 *
 * - `house`    : rumah/tempat tinggal/hunian → atap miring pelana (gable).
 * - `building` : gedung/hotel/sekolah/gudang/rumah sakit/ruko/kantor, dll.
 *                → atap cor datar (flat) dengan parapet.
 * - `hall`     : semua jenis lain → bangunan hall dengan atap lengkung (arch).
 *
 * Pola regex sengaja disamakan dengan `classifyBuildingShowcase()` di
 * frontend. Bila pola diubah di satu sisi, ubah juga sisi lainnya.
 */

const BUILDING_PATTERN = /(gedung|hotel|sekolah|kampus|universitas|gudang|rumah\s*sakit|puskesmas|klinik|ruko|rumah\s*toko|kantor|mall|\bmal\b|pusat\s*perbelanjaan|supermarket|\bpasar\b|apartemen|pabrik|bank|perpustakaan|auditorium|terminal|stasiun|konvensi)/i;
const HOUSE_PATTERN = /(rumah|tempat\s*tinggal|hunian|residential|\bhouse\b|\bhome\b|villa|\bvila\b|kos|kost|kontrakan|bungalow|cottage|paviliun)/i;

export const SHOWCASE_META = {
  house: {
    label: 'Rumah',
    roofType: 'gable',
    roofLabel: 'Atap miring pelana (gable)',
    roofNote: 'Bentuk atap miring pelana skematik; kemiringan, penutup, dan rangka belum dihitung.',
  },
  building: {
    label: 'Gedung',
    roofType: 'flat',
    roofLabel: 'Atap cor datar (flat)',
    roofNote: 'Bentuk atap cor datar dengan parapet skematik; tebal pelat, drainase, dan waterproofing belum dihitung.',
  },
  hall: {
    label: 'Bangunan lain',
    roofType: 'arch',
    roofLabel: 'Atap lengkung (hall)',
    roofNote: 'Bentuk atap lengkung skematik; radius, penutup, dan rangka belum dihitung.',
  },
};

/** Tentukan gaya pratinjau/gambar dari teks jenis bangunan bebas pengguna. */
export function classifyBuildingShowcase(buildingType) {
  const raw = String(buildingType ?? '').trim();
  if (!raw) return 'house';
  // "Rumah sakit" harus terbaca sebagai gedung, jadi cek pola gedung lebih dulu.
  if (BUILDING_PATTERN.test(raw)) return 'building';
  if (HOUSE_PATTERN.test(raw)) return 'house';
  return 'hall';
}

export function buildingShowcaseMeta(style) {
  return SHOWCASE_META[style] || SHOWCASE_META.house;
}

/** Ambil teks jenis bangunan dari proyek (building_requirements diutamakan). */
export function projectBuildingType(project) {
  return project?.building_requirements?.building_type
    || project?.building_type
    || '';
}

/** Hitung spesifikasi atap skematik yang konsisten dengan gaya 3D pameran. */
export function roofSpecForShowcase(style, widthM, depthM) {
  const meta = buildingShowcaseMeta(style);
  const width = Math.max(0, Number(widthM) || 0);
  const depth = Math.max(0, Number(depthM) || 0);
  let height = 0;
  if (width > 0 && depth > 0) {
    if (meta.roofType === 'flat') height = 0.62;
    else if (meta.roofType === 'arch') height = Math.max(1.8, Math.min(3.6, depth * 0.34));
    else height = Math.max(1.7, Math.min(3.7, depth * 0.38));
  }
  const heightM = Math.round(height * 100) / 100;
  // Semua gaya memakai ridge/apex sejajar sumbu X (lebar), sama seperti
  // bangunan di 3D pameran; untuk atap datar garis ini hanya penanda arah.
  const ridge = {
    axis: 'x',
    a: [0, Math.round((depth / 2) * 100) / 100],
    b: [Math.round(width * 100) / 100, Math.round((depth / 2) * 100) / 100],
  };
  return {
    showcase: style,
    type: meta.roofType,
    label: meta.roofLabel,
    note: meta.roofNote,
    height_m: heightM,
    overhang_m: meta.roofType === 'flat' ? 0.25 : 0.5,
    ridge,
  };
}

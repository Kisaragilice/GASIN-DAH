/**
 * Prompt -> form dinamis (Tahap 1).
 *
 * Mengubah deskripsi bebas pengguna menjadi struktur form yang dirender UI.
 * Semua di sini deterministik (regex + katalog template): tidak ada angka
 * biaya yang dikarang, dan jenis bangunan TIDAK dibatasi daftar tetap —
 * kata kunci hanya memberi template awal yang tetap dapat diubah pengguna.
 */

/** Katalog template ruang per jenis bangunan. Bukan standar teknis. */
const TEMPLATES = {
  rumah: { label: 'Rumah tinggal', rooms: ['master_bedroom', 'bedroom', 'bathroom', 'living', 'dining', 'kitchen', 'service', 'garage'] },
  ruko: { label: 'Ruko / bangunan usaha', rooms: ['retail', 'storage', 'bathroom', 'pantry', 'bedroom'] },
  kos: { label: 'Rumah kos', rooms: ['rented_room', 'bathroom', 'kitchen', 'living', 'service'] },
  kantor: { label: 'Kantor', rooms: ['workspace', 'meeting', 'reception', 'pantry', 'bathroom'] },
  sekolah: { label: 'Sekolah', rooms: ['classroom', 'office', 'library', 'laboratory', 'bathroom', 'canteen'] },
  masjid: { label: 'Tempat ibadah', rooms: ['prayer', 'ablution', 'bathroom', 'multipurpose'] },
  gudang: { label: 'Gudang', rooms: ['storage', 'office', 'bathroom', 'loading'] },
  cafe: { label: 'Kafe / restoran', rooms: ['dining', 'kitchen', 'bar', 'bathroom', 'service'] },
  klinik: { label: 'Klinik', rooms: ['examination', 'waiting', 'pharmacy', 'bathroom', 'office'] },
  umum: { label: 'Bangunan', rooms: ['main', 'support', 'bathroom', 'storage'] },
};

export const ROOM_OPTIONS = Object.freeze({
  master_bedroom: { label: 'Kamar utama', low: 12, high: 20 },
  bedroom: { label: 'Kamar tidur', low: 9, high: 14 },
  bathroom: { label: 'Kamar mandi', low: 3, high: 6 },
  living: { label: 'Ruang tamu/keluarga', low: 12, high: 24 },
  dining: { label: 'Ruang makan', low: 8, high: 14 },
  kitchen: { label: 'Dapur', low: 6, high: 12 },
  service: { label: 'Area servis/cuci', low: 3, high: 6 },
  garage: { label: 'Carport', low: 12, high: 18 },
  retail: { label: 'Area usaha', low: 18, high: 60 },
  storage: { label: 'Gudang', low: 6, high: 20 },
  pantry: { label: 'Pantry', low: 3, high: 8 },
  rented_room: { label: 'Kamar sewa', low: 9, high: 16 },
  workspace: { label: 'Ruang kerja', low: 8, high: 24 },
  meeting: { label: 'Ruang rapat', low: 12, high: 30 },
  reception: { label: 'Resepsionis', low: 6, high: 14 },
  classroom: { label: 'Ruang kelas', low: 36, high: 64 },
  office: { label: 'Ruang kantor/guru', low: 12, high: 32 },
  library: { label: 'Perpustakaan', low: 24, high: 60 },
  laboratory: { label: 'Laboratorium', low: 30, high: 64 },
  canteen: { label: 'Kantin', low: 18, high: 40 },
  prayer: { label: 'Ruang salat', low: 40, high: 200 },
  ablution: { label: 'Tempat wudhu', low: 8, high: 20 },
  multipurpose: { label: 'Ruang serba guna', low: 24, high: 80 },
  loading: { label: 'Area bongkar muat', low: 12, high: 40 },
  bar: { label: 'Bar / counter', low: 4, high: 10 },
  examination: { label: 'Ruang periksa', low: 9, high: 16 },
  waiting: { label: 'Ruang tunggu', low: 12, high: 30 },
  pharmacy: { label: 'Apotek', low: 6, high: 12 },
  main: { label: 'Ruang utama', low: 16, high: 40 },
  support: { label: 'Ruang penunjang', low: 9, high: 20 },
});

/** Kata kunci -> template. Urutan penting: yang lebih spesifik lebih dulu. */
const TYPE_KEYWORDS = [
  { key: 'sekolah', words: ['sekolah', 'kelas', 'sd', 'smp', 'sma', 'kampus'] },
  { key: 'masjid', words: ['masjid', 'musholla', 'musala', 'ibadah'] },
  { key: 'klinik', words: ['klinik', 'puskesmas', 'praktik dokter'] },
  { key: 'cafe', words: ['kafe', 'cafe', 'resto', 'restoran', 'warung', 'coffee'] },
  { key: 'kantor', words: ['kantor', 'workspace', 'coworking'] },
  { key: 'ruko', words: ['ruko', 'toko', 'usaha', 'komersial'] },
  { key: 'kos', words: ['kos', 'kost', 'asrama', 'sewa kamar'] },
  { key: 'gudang', words: ['gudang', 'warehouse', 'produksi'] },
  { key: 'rumah', words: ['rumah', 'hunian', 'tinggal', 'villa'] },
];

const QUALITY_GROUPS = [
  { key: 'struktur', label: 'Struktur & pondasi' },
  { key: 'dinding', label: 'Dinding & finishing' },
  { key: 'atap', label: 'Atap' },
  { key: 'mep', label: 'Listrik & sanitasi' },
];

const QUALITY_OPTIONS = ['hemat', 'standar', 'premium'];

const STYLE_SUGGESTIONS = ['Minimalis', 'Tropis modern', 'Skandinavia', 'Japandi', 'Industrial', 'Tradisional'];

const PRIORITY_OPTIONS = [
  'Kualitas struktur', 'Biaya awal', 'Kecepatan pembangunan', 'Kemudahan perawatan',
  'Kapasitas ruang', 'Estetika', 'Efisiensi energi',
];

const number = (raw) => {
  const value = Number(String(raw).replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
};

function detectType(text) {
  const lower = text.toLowerCase();
  for (const entry of TYPE_KEYWORDS) {
    if (entry.words.some((word) => lower.includes(word))) return entry.key;
  }
  return 'umum';
}

function buildRooms(typeKey, text, { bedrooms, bathrooms }) {
  const template = TEMPLATES[typeKey] ?? TEMPLATES.umum;
  const counts = {};
  const lower = text.toLowerCase();

  if (bedrooms) counts.bedroom = Math.max(1, Math.round(bedrooms));
  if (bathrooms) counts.bathroom = Math.max(1, Math.round(bathrooms));
  if (/dapur/.test(lower)) counts.kitchen = 1;
  if (/garasi|carport|mobil/.test(lower)) counts.garage = 1;
  if (/kolam|taman/.test(lower)) counts.service = 1;

  return template.rooms.map((key) => {
    const meta = ROOM_OPTIONS[key] ?? { label: key, low: 9, high: 14 };
    return {
      key,
      label: meta.label,
      count: counts[key] ?? 1,
      area: Number(((meta.low + meta.high) / 2).toFixed(1)),
      area_range: [meta.low, meta.high],
    };
  });
}

/** Ruang yang ditulis pengguna tapi tidak ada di template (mis. "ruang server"). */
function extraRoomsFromPrompt(text) {
  const matches = [...text.matchAll(/ruang\s+([a-z]+)/gi)].map((match) => match[1].toLowerCase());
  const known = new Set(['tamu', 'makan', 'kerja', 'rapat', 'kelas', 'salat', 'servis', 'utama', 'penunjang', 'tunggu']);
  return [...new Set(matches)]
    .filter((word) => !known.has(word))
    .slice(0, 4)
    .map((word) => ({
      key: `custom_${word}`,
      label: `Ruang ${word}`,
      count: 1,
      area: 9,
      area_range: [6, 16],
    }));
}

/**
 * Ubah teks bebas menjadi { values, fields, notes }.
 * `values` adalah prefill; `fields` adalah skema render form.
 */
export function promptToForm(prompt = '') {
  const text = String(prompt || '').slice(0, 2000);
  const lower = text.toLowerCase();
  const typeKey = detectType(text);

  const area = number((text.match(/(\d+(?:[.,]\d+)?)\s*m(?:2|²|eter)\b/i) ?? [])[1]);
  // Luas lahan eksplisit, mis. "luas lahan 150 m2" atau "tanah 200 m²".
  const explicitLandArea = number((
    text.match(/(?:luas\s+(?:lahan|tanah)|(?:lahan|tanah)(?:\s+seluas|\s+luas)?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*m(?:2|²|eter)?/i) ?? []
  )[1]);
  const dims = text.match(/(\d+(?:[.,]\d+)?)\s*(?:m|meter)?\s*[x×]\s*(\d+(?:[.,]\d+)?)/i);
  const floors = number((text.match(/(\d+)\s*lantai/i) ?? [])[1]);
  const occupants = number((text.match(/(\d+)\s*(?:orang|penghuni|jiwa)/i) ?? [])[1]);
  const bedrooms = number((text.match(/(\d+)\s*kamar tidur/i) ?? [])[1]);
  const bathrooms = number((text.match(/(\d+)\s*kamar mandi/i) ?? [])[1]);
  const locationMatch = text.match(/\bdi\s+([A-Za-zÀ-ÿ.'\s]+?)(?:\s*,|\s+\d|\s*$)/i);

  let length = dims ? number(dims[1]) : null;
  let width = dims ? number(dims[2]) : null;
  if (!length && area) {
    length = Math.max(4, Math.round(Math.sqrt(area * 1.2)));
    width = Math.max(4, Math.round(area / length));
  }
  if (length && !width) width = Math.max(4, Math.round((area || length * length) / length));
  const landArea = explicitLandArea
    || (dims && length && width ? Math.round(length * width * 100) / 100 : null)
    || area
    || (length && width ? Math.round(length * width * 100) / 100 : null);

  // Kualitas: prompt boleh menyebut kombinasi, mis. "rumah premium, dinding hemat".
  // Kata tingkat yang menempel pada nama kelompok hanya berlaku bagi kelompok
  // itu; tingkat yang berdiri sendiri menjadi default semua kelompok.
  const quality = Object.fromEntries(QUALITY_GROUPS.map((group) => [group.key, 'standar']));
  const mentions = [];
  for (const option of QUALITY_OPTIONS) {
    for (const match of lower.matchAll(new RegExp(`\\b${option}\\b`, 'g'))) {
      mentions.push({ option, index: match.index ?? 0 });
    }
  }
  const groupPositions = QUALITY_GROUPS
    .map((group) => ({ key: group.key, index: lower.indexOf(group.key) }))
    .filter((entry) => entry.index >= 0);
  const usedMentions = new Set();
  for (const group of groupPositions) {
    const nearest = mentions
      .map((mention, order) => ({ ...mention, order, distance: Math.abs(mention.index - group.index) }))
      .filter((mention) => !usedMentions.has(mention.order))
      .sort((a, b) => a.distance - b.distance)[0];
    if (nearest && nearest.distance <= 40) {
      quality[group.key] = nearest.option;
      usedMentions.add(nearest.order);
    }
  }
  const globalQuality = mentions.find((mention, order) => !usedMentions.has(order))?.option ?? null;
  if (globalQuality) {
    for (const group of QUALITY_GROUPS) if (lower.indexOf(group.key) < 0) quality[group.key] = globalQuality;
  }

  const style = STYLE_SUGGESTIONS.find((option) => lower.includes(option.toLowerCase())) || '';
  const priorities = PRIORITY_OPTIONS.filter((option) => lower.includes(option.toLowerCase().split(' ')[0]));
  const timeline = !/tanpa\s+timeline|tidak\s+perlu\s+timeline/i.test(lower);
  const rooms = [...buildRooms(typeKey, text, { bedrooms, bathrooms }), ...extraRoomsFromPrompt(text)];
  const template = TEMPLATES[typeKey] ?? TEMPLATES.umum;

  const detected = [];
  if (area || (length && width) || explicitLandArea) detected.push('dimensi lahan');
  if (explicitLandArea) detected.push('luas lahan');
  if (floors) detected.push('jumlah lantai');
  if (bedrooms || bathrooms) detected.push('kamar');
  if (locationMatch) detected.push('lokasi');
  if (style) detected.push('gaya');

  const values = {
    name: '',
    location: locationMatch ? locationMatch[1].trim().replace(/[.,]$/, '') : '',
    building_type: template.label,
    length: length ?? 12,
    width: width ?? 10,
    land_area: landArea ?? (12 * 10),
    floors: floors ? Math.min(8, Math.max(1, Math.round(floors))) : 2,
    occupants: occupants ? Math.round(occupants) : 4,
    rooms,
    quality_mix: quality,
    style: style || 'Minimalis',
    priorities: priorities.length ? priorities : ['Kualitas struktur'],
    timeline_enabled: timeline,
    notes: '',
  };
  if (!values.name) {
    values.name = `${template.label}${values.location ? ` ${values.location.split(',')[0]}` : ''}`.trim();
  }

  const fields = [
    { key: 'name', type: 'text', label: 'Nama proyek', required: true, max: 255 },
    { key: 'location', type: 'text', label: 'Lokasi', required: true, max: 255 },
    {
      key: 'building_type', type: 'text', label: 'Jenis bangunan', free_text: true,
      suggestions: Object.values(TEMPLATES).map((item) => item.label),
      hint: 'Bebas diisi; template ruang menyesuaikan saat diubah.',
    },
    { key: 'length', type: 'number', label: 'Panjang lahan (m)', min: 3, max: 200, step: 0.5, required: true },
    { key: 'width', type: 'number', label: 'Lebar lahan (m)', min: 3, max: 200, step: 0.5, required: true },
    {
      key: 'land_area', type: 'number', label: 'Luas lahan (m²)', min: 9, max: 40000, step: 1,
      hint: 'Terisi otomatis dari panjang × lebar. Ubah langsung bila luas lahan sudah diketahui dari sertifikat/denah.',
    },
    { key: 'floors', type: 'number', label: 'Jumlah lantai', min: 1, max: 8, step: 1, required: true },
    { key: 'occupants', type: 'number', label: 'Jumlah penghuni', min: 1, max: 30, step: 1 },
    { key: 'rooms', type: 'rooms', label: 'Kebutuhan ruang', options: Object.entries(ROOM_OPTIONS).map(([key, meta]) => ({ key, label: meta.label })) },
    { key: 'quality_mix', type: 'quality_mix', label: 'Kualitas material', groups: QUALITY_GROUPS, options: QUALITY_OPTIONS },
    { key: 'style', type: 'text', label: 'Gaya bangunan', free_text: true, suggestions: STYLE_SUGGESTIONS },
    { key: 'priorities', type: 'multi', label: 'Prioritas pembangunan', options: PRIORITY_OPTIONS },
    { key: 'timeline_enabled', type: 'toggle', label: 'Sertakan timeline konstruksi', hint: 'Opsional; dapat dimatikan bila jadwal belum dibutuhkan.' },
    { key: 'notes', type: 'textarea', label: 'Catatan tambahan', max: 1000 },
  ];

  return {
    building_type: template.label,
    detected,
    detected_sources: detected.length
      ? ['dibaca dari teks prompt']
      : ['tidak ada detail yang dikenali; nilai default dipakai dan dapat diubah'],
    fields,
    values,
    notes: [
      'Form dihasilkan otomatis dari teks prompt — dihitung dari data, bukan tebakan LLM.',
      'Luas ruang awal memakai titik tengah rentang perencanaan internal, bukan standar teknis.',
      'Anggaran tidak diinput: RAB dihitung sistem dari kebutuhan ruang.',
    ],
  };
}

/** Ubah ruang hasil form menjadi bentuk yang dibaca house planning specialist. */
export function toPlanningRooms(rooms) {
  if (!Array.isArray(rooms)) return undefined;
  const mapped = rooms
    .filter((room) => room && (room.key || room.type))
    .slice(0, 30)
    .map((room) => ({
      type: String(room.key ?? room.type).slice(0, 40),
      count: Math.max(1, Math.min(20, Math.round(Number(room.count) || 1))),
      ...(Number(room.area) > 0 ? { area: Math.min(500, Number(room.area)) } : {}),
      ...(room.label || room.name ? { name: String(room.label ?? room.name).slice(0, 80) } : {}),
    }));
  return mapped.length ? mapped : undefined;
}

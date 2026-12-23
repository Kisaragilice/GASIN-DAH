/**
 * Generator gambar kerja teknis (deterministik, monokrom) dari data proyek.
 *
 * Sumber angka:
 * - denah 2D: `project_floors` (atau hasil `buildFloorPlans` bila belum ada)
 * - tampak/potongan: dimensi tapak, jumlah lantai, dan tinggi plafon proyek
 * - jadwal volume: baris RAB aktual hasil perhitungan deterministik
 *
 * Keluaran utama adalah PDF vektor langsung (`renderDrawingsPdf`) dengan gaya
 * gambar teknik: kertas A4 landscape, kop gambar di kanan, garis tipis
 * hitam/abu, dimensi, as denah, level, arsiran, dan daftar ruang. Gambar tetap
 * SKEMATIK: tidak mengarang detail struktur, tulangan, kusen, atau MEP yang
 * tidak ada di data proyek. Semua label berasal dari data atau ditandai "—".
 */
import { createPdf, measureTextWidth } from '../export/pdf.js';

const PAGE = { width: 842, height: 595 };
const FRAME = { x: 24, y: 24, w: 794, h: 547 };
const TB = { x: 660, w: 158 };
const DRAW = { x: 36, y: 36, w: 612, h: 527 };
const CENTER_X = DRAW.x + DRAW.w / 2;
const KIND_CENTER_X = DRAW.x + 618 / 2;

const SCALES = [20, 25, 30, 40, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];

const CATEGORY_LABEL = {
  living: 'Ruang utama',
  bedroom: 'Kamar tidur',
  bathroom: 'Kamar mandi',
  kitchen: 'Dapur / servis',
  work: 'Ruang kerja',
  circulation: 'Sirkulasi',
  other: 'Lainnya',
};

const CATEGORY_FILL = {
  living: 1,
  bedroom: 1,
  bathroom: 0.93,
  kitchen: 0.95,
  work: 0.98,
  circulation: 0.965,
  other: 0.985,
};

function fmt(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return String(Number(num.toFixed(digits)));
}

function idr(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return `Rp${Math.round(Number(value)).toLocaleString('id-ID')}`;
}

function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return `${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`;
}

function uniqueSorted(values, epsilon = 0.051) {
  const sorted = [...values].filter(Number.isFinite).sort((a, b) => a - b);
  const out = [];
  for (const value of sorted) {
    if (!out.length || Math.abs(value - out[out.length - 1]) > epsilon) out.push(Number(value.toFixed(2)));
  }
  return out;
}

function roomDimensions(room) {
  return `${fmt(room.width, 2)} × ${fmt(room.depth, 2)} m`;
}

function axisLetters(count) {
  const out = [];
  for (let index = 0; index < count; index += 1) out.push(String.fromCharCode(65 + (index % 26)));
  return out;
}

function chooseScale({ spanWidth, spanHeight, maxWidth, maxHeight }) {
  for (const scale of SCALES) {
    const ptPerM = 2834.6457 / scale;
    if (spanWidth * ptPerM <= maxWidth && spanHeight * ptPerM <= maxHeight) return scale;
  }
  return SCALES[SCALES.length - 1];
}

function ptPerMeter(scale) {
  return 2834.6457 / scale;
}

/* ------------------------------- Facilities ------------------------------- */

function drawDimensionHorizontal(ctx, x1, x2, y, label, { size = 6.2, extension = 4, tick = 3.2, gray = 0.15 } = {}) {
  ctx.line(x1, y, x2, y, { width: 0.35, gray });
  ctx.line(x1, y - extension, x1, y + extension, { width: 0.35, gray });
  ctx.line(x2, y - extension, x2, y + extension, { width: 0.35, gray });
  ctx.line(x1 - tick * 0.7, y + tick * 0.7, x1 + tick * 0.7, y - tick * 0.7, { width: 0.55, gray });
  ctx.line(x2 - tick * 0.7, y + tick * 0.7, x2 + tick * 0.7, y - tick * 0.7, { width: 0.55, gray });
  const text = String(label);
  const width = measureTextWidth(text, size, 'regular');
  const px = (x1 + x2) / 2;
  ctx.rect(px - width / 2 - 1.5, y - size + 0.5, width + 3, size + 1, { fill: 1 });
  ctx.text(text, px, y - 1.4, { size, align: 'center', gray: 0 });
}

function drawDimensionVertical(ctx, x, y1, y2, label, { size = 6.2, extension = 4, tick = 3.2, gray = 0.15 } = {}) {
  ctx.line(x, y1, x, y2, { width: 0.35, gray });
  ctx.line(x - extension, y1, x + extension, y1, { width: 0.35, gray });
  ctx.line(x - extension, y2, x + extension, y2, { width: 0.35, gray });
  ctx.line(x - tick * 0.7, y1 + tick * 0.7, x + tick * 0.7, y1 - tick * 0.7, { width: 0.55, gray });
  ctx.line(x - tick * 0.7, y2 + tick * 0.7, x + tick * 0.7, y2 - tick * 0.7, { width: 0.55, gray });
  const text = String(label);
  const width = measureTextWidth(text, size, 'regular');
  const my = (y1 + y2) / 2;
  ctx.rect(x - width / 2 - 1.5, my - size / 2 - 0.5, width + 3, size + 1, { fill: 1 });
  ctx.text(text, x, my + size * 0.35, { size, align: 'center', gray: 0 });
}

function drawAxisBubble(ctx, cx, cy, label, { radius = 7 } = {}) {
  ctx.circle(cx, cy, radius, { stroke: 0, width: 0.8, fill: 1 });
  ctx.text(String(label), cx, cy + 2.3, { size: 7, font: 'bold', align: 'center' });
}

function drawScaleBar(ctx, x, y, scale) {
  const pt = ptPerMeter(scale);
  const unit = 1;
  const segments = 5;
  const total = unit * segments * pt;
  ctx.text(`SKALA 1 : ${scale}`, x, y - 4, { size: 6.2, font: 'bold' });
  for (let index = 0; index < segments; index += 1) {
    ctx.rect(x + index * unit * pt, y, unit * pt, 3.4, {
      fill: index % 2 === 0 ? 0.15 : 1,
      stroke: 0,
      width: 0.35,
    });
  }
  ctx.line(x, y, x + total, y, { width: 0.35 });
  [0, 1, 2, 3, 4, 5].forEach((value) => {
    const tx = x + value * unit * pt;
    ctx.line(tx, y, tx, y + 5, { width: 0.35 });
    ctx.text(String(value), tx, y + 10.5, { size: 5.4, align: 'center', gray: 0.1 });
  });
  ctx.text('m', x + total + 8, y + 10.5, { size: 5.4, gray: 0.1 });
  return total;
}

function drawNorthArrow(ctx, cx, cy, radius = 11) {
  ctx.circle(cx, cy, radius, { stroke: 0.2, width: 0.4, fill: 1 });
  ctx.polygon([[cx, cy - radius + 2], [cx - 3.2, cy + 2], [cx, cy + 0.2], [cx + 3.2, cy + 2]], { fill: 0, stroke: 0, width: 0.3 });
  ctx.line(cx, cy + 0.2, cx, cy + radius - 2, { width: 0.5 });
  ctx.text('U', cx, cy + radius + 8, { size: 6.2, font: 'bold', align: 'center' });
}

function drawLevelMarker(ctx, x, y, label, { side = 'right', size = 6 } = {}) {
  const dir = side === 'right' ? 1 : -1;
  ctx.line(x, y, x + 26 * dir, y, { width: 0.4, gray: 0.1 });
  ctx.line(x + 26 * dir, y, x + 38 * dir, y, { width: 0.3, gray: 0.35, dash: [2, 1.5] });
  ctx.polygon([
    [x + 14 * dir, y],
    [x + 18 * dir, y - 4],
    [x + 22 * dir, y],
  ], { fill: 0, stroke: 0, width: 0.4 });
  ctx.text(label, x + 24 * dir, y - 3, {
    size, font: 'bold', align: side === 'right' ? 'left' : 'right', gray: 0,
  });
}

function drawRoofTrapezoid(ctx, points, hatch = true) {
  // points: [kiri-bawah, kiri-atas, kanan-atas, kanan-bawah]
  const [bl, tl, tr, br] = points;
  ctx.polygon([bl, tl, tr, br], { fill: 0.97, stroke: 0, width: 0.9 });
  if (hatch) {
    const step = 3.2;
    const yTop = Math.min(tl[1], tr[1]);
    const yBottom = Math.max(bl[1], br[1]);
    const lerp = (a, b, t) => a + (b - a) * t;
    for (let y = yTop + step; y < yBottom - 1; y += step) {
      const tLeft = (y - bl[1]) / (tl[1] - bl[1]);
      const tRight = (y - br[1]) / (tr[1] - br[1]);
      const xl = lerp(bl[0], tl[0], Math.min(1, Math.max(0, tLeft)));
      const xr = lerp(br[0], tr[0], Math.min(1, Math.max(0, tRight)));
      if (xr - xl > 1) ctx.line(xl + 1, y, xr - 1, y, { width: 0.22, gray: 0.55 });
    }
  }
  ctx.polygon([bl, tl, tr, br], { stroke: 0, width: 0.95 });
}

/* ------------------------------- Title block ------------------------------- */

function drawSheet(ctx, {
  project, analysis, meta, pageNumber, pageCount, kind = 'drawing', title, subtitle, scale,
  notes = null,
}) {
  const now = new Date(meta.generated_at || Date.now());
  ctx.rect(0, 0, PAGE.width, PAGE.height, { fill: 1 });
  ctx.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, { stroke: 0, width: 1.3 });
  ctx.line(TB.x, FRAME.y, TB.x, FRAME.y + FRAME.h, { width: 1.1 });

  const x0 = TB.x;
  const x1 = TB.x + TB.w;
  const pad = 6;
  const hline = (y, width = 0.55) => ctx.line(x0, y, x1, y, { width });
  const label = (text, x, y) => ctx.text(text, x, y, { size: 5.4, gray: 0.35, font: 'bold' });
  const sheetCode = `A-${String(pageNumber).padStart(2, '0')}`;

  // 1. Header
  hline(70, 0.8);
  ctx.text('GAMBAR KERJA', x0 + TB.w / 2, 42, { size: 14, font: 'bold', align: 'center' });
  ctx.text('DOKUMEN TEKNIS SKEMATIK', x0 + TB.w / 2, 54, { size: 5.8, align: 'center', gray: 0.3 });
  ctx.text('RUMAH TUMBUH AI', x0 + TB.w / 2, 64, { size: 5.6, font: 'bold', align: 'center', gray: 0.35 });

  // 2. Proyek & lokasi
  hline(144);
  label('PROYEK', x0 + pad, 81);
  ctx.text(ctx.truncate(project?.name || '—', TB.w - pad * 2, 8.4, 'bold'), x0 + pad, 93, { size: 8.4, font: 'bold' });
  if ((project?.name || '').length > 34) {
    ctx.text(ctx.truncate(project?.name || '', TB.w - pad * 2, 8.2, 'bold'), x0 + pad, 104, { size: 8.2, font: 'bold' });
  }
  label('LOKASI', x0 + pad, 119);
  ctx.text(ctx.truncate(project?.location || project?.land_info?.location || '—', TB.w - pad * 2, 7.4), x0 + pad, 131, { size: 7.4 });

  // 3. Jenis bangunan & jumlah lantai
  hline(166, 0.35);
  hline(191);
  label('JENIS BANGUNAN', x0 + pad, 154);
  const buildingType = project?.building_requirements?.building_type || project?.building_type || '—';
  ctx.text(ctx.truncate(String(buildingType), TB.w - pad * 2, 7.3), x0 + pad, 163, { size: 7.3 });
  label('JUMLAH LANTAI', x0 + pad, 179);
  ctx.text(`${meta.floors || 1} lantai`, x0 + pad, 188, { size: 7.3 });

  // 4. Judul gambar
  hline(252, 0.8);
  label('JUDUL GAMBAR', x0 + pad, 202);
  const titleLines = ctx.wrapLines(title || '—', TB.w - pad * 2, 10.6, 'bold').slice(0, 2);
  titleLines.forEach((line, index) => {
    ctx.text(line, x0 + pad, 217 + index * 13, { size: 10.6, font: 'bold' });
  });
  ctx.text(ctx.truncate(subtitle || '', TB.w - pad * 2, 6.3), x0 + pad, 245, { size: 6.3, gray: 0.35 });

  // 5. Skala & kode lembar
  hline(295);
  ctx.line(x0 + TB.w / 2, 252, x0 + TB.w / 2, 336, { width: 0.35 });
  const colL = x0 + pad;
  const colR = x0 + TB.w / 2 + pad;
  label('SKALA', colL, 263);
  ctx.text(scale || '—', colL, 279, { size: 9.2, font: 'bold' });
  label('KODE LEMBAR', colR, 263);
  ctx.text(sheetCode, colR, 279, { size: 9.2, font: 'bold' });

  hline(316, 0.35);
  label('UKURAN', colL, 306);
  ctx.text('A4 (297 x 210 mm)', colL, 314, { size: 6.3 });
  label('HALAMAN', colR, 306);
  ctx.text(`${pageNumber} / ${pageCount}`, colR, 314, { size: 7.2, font: 'bold' });

  // 6. Catatan
  hline(401, 0.8);
  hline(336, 0.55);
  label('CATATAN', colL, 348);
  const defaultNotes = [
    'Gambar skematik dari data proyek dan RAB aktual.',
    'Bukan gambar konstruksi: detail struktur, tulangan,',
    'kusen, MEP, dan dimensi arsitek belum dihitung.',
    'Wajib diverifikasi arsitek/engineer sebelum membangun.',
  ];
  const noteLines = (notes || defaultNotes).flatMap((line) => ctx.wrapLines(`- ${line}`, TB.w - pad * 2, 5.5, 'regular'));
  noteLines.slice(0, 8).forEach((line, index) => {
    ctx.text(line, colL, 359 + index * 7.2, { size: 5.5, gray: 0.12 });
  });

  // 7. Tanda tangan
  hline(463, 0.8);
  ['DIGAMBAR', 'DIPERIKSA', 'DISETUJUI'].forEach((role, index) => {
    const y = 401 + index * 20.7;
    if (index > 0) hline(y, 0.25);
    label(role, colL, y + 8);
    ctx.line(x0 + 58, y + 16, x1 - pad, y + 16, { width: 0.35, gray: 0.5 });
  });

  // 8. Revisi & footer
  label('CATATAN REVISI', colL, 475);
  ctx.line(colL, 489, x1, 489, { width: 0.35 });
  ctx.text('NO', colL + 2, 486, { size: 5, font: 'bold', gray: 0.35 });
  ctx.text('URAIAN', colL + 18, 486, { size: 5, font: 'bold', gray: 0.35 });
  ctx.text('TANGGAL', x1 - pad, 486, { size: 5, font: 'bold', gray: 0.35, align: 'right' });
  ctx.line(colL, 511, x1, 511, { width: 0.25, gray: 0.5 });
  ctx.line(colL, 533, x1, 533, { width: 0.25, gray: 0.5 });
  ctx.line(colL, 555, x1, 555, { width: 0.55 });
  ctx.text('DOKUMEN DIHASILKAN OTOMATIS', x0 + TB.w / 2, 563, { size: 5.2, align: 'center', gray: 0.35 });
  ctx.text(`Dicetak ${dateLabel(meta.generated_at)}`, x0 + pad, 545, { size: 5.2, gray: 0.45 });

  // Isi gambar berada di dalam area kiri (di luar kop).
  void kind;
  void now;
  void analysis;
}

function drawBottomTitle(ctx, title, scale) {
  ctx.text(String(title || '').toUpperCase(), KIND_CENTER_X, 548, { size: 10.5, font: 'bold', align: 'center' });
  if (scale) ctx.text(`SKALA 1 : ${scale}`, KIND_CENTER_X, 560, { size: 7.2, align: 'center', gray: 0.1 });
}

function drawAreaHeading(ctx, title, subtitle = '') {
  ctx.text(title, DRAW.x + 4, DRAW.y + 12, { size: 10.5, font: 'bold' });
  if (subtitle) ctx.text(subtitle, DRAW.x + DRAW.w - 4, DRAW.y + 12, { size: 6.4, gray: 0.35, align: 'right' });
  ctx.line(DRAW.x + 2, DRAW.y + 18, DRAW.x + DRAW.w - 2, DRAW.y + 18, { width: 0.6 });
}

/* --------------------------------- Cover --------------------------------- */

function drawCover(ctx, frame, model, descriptors) {
  drawSheet(ctx, frame);
  const { project, meta, analysis } = model;
  const rab = analysis?.rab_estimate || {};
  drawAreaHeading(ctx, 'DAFTAR GAMBAR & RINGKASAN PROYEK', `Dibuat ${dateLabel(meta.generated_at)}`);

  const leftX = DRAW.x + 6;
  const leftW = 286;
  const rightX = DRAW.x + 312;
  const rightW = DRAW.w - 318;
  let y = DRAW.y + 36;

  ctx.text('IDENTITAS PROYEK', leftX, y, { size: 8, font: 'bold' });
  y += 8;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.6 });
  const identity = [
    ['Nama proyek', project?.name || '—'],
    ['Lokasi', project?.location || project?.land_info?.location || '—'],
    ['Jenis bangunan', project?.building_requirements?.building_type || project?.building_type || '—'],
    ['Jumlah lantai', `${meta.floors || 1} lantai`],
    ['Luas lahan', meta.land_area ? `${fmt(meta.land_area, 2)} m²` : '—'],
    ['Luas bangunan', meta.building_area ? `${fmt(meta.building_area, 2)} m²` : '—'],
    ['Tapak denah', meta.footprint ? `${fmt(meta.footprint.width, 2)} × ${fmt(meta.footprint.depth, 2)} m` : '—'],
    ['Tinggi plafon', meta.ceiling_height ? `${fmt(meta.ceiling_height, 2)} m` : '—'],
    ['Sumber volume RAB', meta.volume_source === 'project_takeoff'
      ? 'Take-off data proyek'
      : (meta.volume_source === 'reference_catalog' ? 'Katalog referensi (perlu data proyek)' : '—')],
  ];
  y += 4;
  identity.forEach(([key, value], index) => {
    if (index % 2 === 0) ctx.rect(leftX, y, leftW, 17, { fill: 0.965 });
    ctx.text(key, leftX + 4, y + 11.4, { size: 6.4, gray: 0.25 });
    ctx.text(ctx.truncate(String(value), leftW - 104, 6.9, 'bold'), leftX + 96, y + 11.4, { size: 6.9, font: 'bold' });
    ctx.line(leftX, y + 17, leftX + leftW, y + 17, { width: 0.25, gray: 0.55 });
    y += 17;
  });

  y += 16;
  ctx.text('RINGKASAN BIAYA (RAB AKTUAL)', leftX, y, { size: 8, font: 'bold' });
  y += 8;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.6 });
  y += 6;
  const wallLine = model.volumeByWbs?.get('1.5.1');
  const roofLine = model.volumeByWbs?.get('1.8.1');
  const summary = [
    ['Total RAB', idr(meta.total_estimate)],
    ['Jumlah baris pekerjaan', rab.lines?.length ?? '—'],
    ['Lengkap / parsial / belum', `${rab.counts?.complete ?? '—'} / ${rab.counts?.partial ?? '—'} / ${rab.counts?.unavailable ?? '—'}`],
    ['Volume take-off', `${meta.volume_basis_count ?? 0} / ${rab.lines?.length ?? 0} baris berdasar take-off`],
    ['Luas dinding / atap', `${lineVolumeText(wallLine)} / ${lineVolumeText(roofLine)}`],
    ['Status validasi RAB', rab.validation?.status || rab.status || 'belum divalidasi'],
    ['Analisis terakhir', analysis ? `#${analysis.id} · ${dateLabel(analysis.completed_at || analysis.created_at)}` : 'belum ada'],
  ];
  summary.forEach(([key, value], index) => {
    if (index % 2 === 0) ctx.rect(leftX, y, leftW, 16, { fill: 0.965 });
    ctx.text(key, leftX + 4, y + 10.8, { size: 6.4, gray: 0.25 });
    ctx.text(ctx.truncate(String(value), leftW - 142, 6.9, 'bold'), leftX + 136, y + 10.8, { size: 6.9, font: 'bold' });
    ctx.line(leftX, y + 16, leftX + leftW, y + 16, { width: 0.25, gray: 0.55 });
    y += 16;
  });

  y += 17;
  ctx.text('BATAS PENGGUNAAN', leftX, y, { size: 8, font: 'bold' });
  y += 8;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.6 });
  y = ctx.paragraph(
    meta.note,
    leftX,
    y + 10,
    leftW,
    { size: 6.4, lineHeight: 8.3, gray: 0.15 },
  );
  y = ctx.paragraph(
    'Gambar memuat denah tata ruang, tampak, potongan, rencana atap skematik, dan jadwal volume dari baris RAB aktual. '
    + 'Detail struktur, tulangan, kusen, sanitasi, listrik, dan dimensi arsitek tidak digambar karena tidak tersedia di data proyek.',
    leftX,
    y + 4,
    leftW,
    { size: 6.4, lineHeight: 8.3, gray: 0.15 },
  );
  void y;

  // Daftar gambar
  let ry = DRAW.y + 36;
  ctx.text('DAFTAR LEMBAR GAMBAR', rightX, ry, { size: 8, font: 'bold' });
  ry += 8;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.6 });
  ry += 4;
  const cols = [
    { label: 'KODE', x: rightX + 4, w: 30 },
    { label: 'JUDUL LEMBAR', x: rightX + 38, w: rightW - 94 },
    { label: 'SKALA', x: rightX + rightW - 4, w: 50, align: 'right' },
  ];
  ctx.rect(rightX, ry, rightW, 15, { fill: 0.88, stroke: 0, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x, ry + 10.2, { size: 5.7, font: 'bold', align: col.align || 'left' }));
  ry += 15;
  const rowH = Math.min(15.2, Math.max(10, 385 / Math.max(descriptors.length, 1)));
  descriptors.forEach((desc, index) => {
    if (index % 2 === 1) ctx.rect(rightX, ry, rightW, rowH, { fill: 0.97 });
    ctx.text(`A-${String(index + 1).padStart(2, '0')}`, cols[0].x, ry + rowH - 4, { size: 6.1, font: 'bold' });
    ctx.text(ctx.truncate(desc.title, cols[1].w, 6.4), cols[1].x, ry + rowH - 4, { size: 6.4 });
    ctx.text(desc.scale || '—', cols[2].x, ry + rowH - 4, { size: 6.1, align: 'right', gray: 0.25 });
    ctx.line(rightX, ry + rowH, rightX + rightW, ry + rowH, { width: 0.25, gray: 0.55 });
    ry += rowH;
  });
  ctx.rect(rightX, DRAW.y + 36, rightW, ry - (DRAW.y + 36), { stroke: 0.2, width: 0.45 });
}

/* ------------------------------- Floor plan ------------------------------- */

function drawFloorPlan(ctx, frame, model, floor, index) {
  const { project } = model;
  const width = Number(floor?.width_m) || 0;
  const depth = Number(floor?.depth_m) || 0;
  const rooms = Array.isArray(floor?.rooms) ? floor.rooms : [];
  const floorLabel = `DENAH LANTAI ${floor?.floor_index ?? index + 1}`;

  if (!width || !depth) {
    drawSheet(ctx, { ...frame, title: floorLabel, subtitle: 'Dimensi tapak belum tersedia', scale: '—' });
    drawAreaHeading(ctx, floorLabel, project?.name || '');
    ctx.text('Dimensi tapak belum tersedia; denah tidak dapat digambar.', CENTER_X, 260, { size: 10, align: 'center' });
    drawBottomTitle(ctx, floorLabel, '—');
    return;
  }

  const bounds = { x1: 74, x2: 610, y1: 118, y2: 346 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({ spanWidth: width, spanHeight: depth, maxWidth: maxW, maxHeight: maxH });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (maxW - planW) / 2;
  const oy = bounds.y1 + (maxH - planD) / 2;

  const floorAreaForSubtitle = width * depth;
  drawSheet(ctx, {
    ...frame,
    title: floorLabel,
    subtitle: `Skematik ${width && depth ? `${fmt(width)} × ${fmt(depth)} m` : ''} · lantai ${floor?.floor_index ?? 1}${floor?.is_custom ? ' · kustom' : ''}`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, floorLabel, `${project?.name || ''} · tapak ${fmt(width)} × ${fmt(depth)} m · luas ${fmt(floorAreaForSubtitle, 2)} m²`);

  // As denah dari batas ruang aktual
  const xs = uniqueSorted([0, ...rooms.flatMap((room) => [Number(room.x) || 0, (Number(room.x) || 0) + (Number(room.width) || 0)]), width]);
  const ys = uniqueSorted([0, ...rooms.flatMap((room) => [Number(room.y) || 0, (Number(room.y) || 0) + (Number(room.depth) || 0)]), depth]);
  const letters = axisLetters(xs.length);
  const numbers = ys.map((_, idx) => idx + 1);

  // Latar tapak
  ctx.rect(ox, oy, planW, planD, { fill: 0.995, stroke: 0, width: 1.8 });

  rooms.forEach((room, roomIndex) => {
    const rx = ox + (Number(room.x) || 0) * pt;
    const ry = oy + (Number(room.y) || 0) * pt;
    const rw = Math.max(2, (Number(room.width) || 0) * pt);
    const rd = Math.max(2, (Number(room.depth) || 0) * pt);
    const fill = CATEGORY_FILL[room.category] ?? CATEGORY_FILL.other;
    ctx.rect(rx, ry, rw, rd, { fill, stroke: 0, width: 0.85 });
    // Nomor ruang
    if (rw >= 34 && rd >= 24) {
      ctx.circle(rx + 8, ry + 8, 6, { stroke: 0.25, width: 0.4, fill: 1 });
      ctx.text(String(roomIndex + 1).padStart(2, '0'), rx + 8, ry + 10.1, { size: 4.8, font: 'bold', align: 'center' });
    }
    const label = String(room.label || room.key || 'Ruang');
    const labelSize = rw > 90 && rd > 42 ? 6.8 : 5.9;
    if (rw > 24 && rd > 16) {
      const maxTextW = rw - 6;
      ctx.text(ctx.truncate(label, maxTextW, labelSize, 'bold'), rx + rw / 2, ry + rd / 2 - 1, {
        size: labelSize, font: 'bold', align: 'center',
      });
      if (rd > 26) {
        const area = room.area ?? (Number(room.width) * Number(room.depth));
        ctx.text(`${fmt(area, 1)} m²`, rx + rw / 2, ry + rd / 2 + labelSize + 2, {
          size: Math.max(4.9, labelSize - 1.2), align: 'center', gray: 0.25,
        });
      }
    }
  });

  // Dinding luar tebal
  ctx.rect(ox, oy, planW, planD, { stroke: 0, width: 2.1 });
  // Partisi ruang tegas (batas interior)
  rooms.forEach((room) => {
    const rx = ox + (Number(room.x) || 0) * pt;
    const ry = oy + (Number(room.y) || 0) * pt;
    const rw = Math.max(2, (Number(room.width) || 0) * pt);
    const rd = Math.max(2, (Number(room.depth) || 0) * pt);
    ctx.rect(rx, ry, rw, rd, { stroke: 0.05, width: 0.65 });
  });
  ctx.rect(ox, oy, planW, planD, { stroke: 0, width: 2.1 });

  // As denah: gelembung huruf di atas, angka di kanan
  xs.forEach((value, axisIndex) => {
    const x = ox + value * pt;
    ctx.line(x, oy - 26, x, oy - 8, { width: 0.3, gray: 0.55, dash: [2, 2] });
    drawAxisBubble(ctx, x, oy - 34, letters[axisIndex]);
  });
  ys.forEach((value, axisIndex) => {
    const y = oy + value * pt;
    ctx.line(ox + planW + 8, y, ox + planW + 24, y, { width: 0.3, gray: 0.55, dash: [2, 2] });
    drawAxisBubble(ctx, ox + planW + 32, y, numbers[axisIndex]);
  });

  // Rantai dimensi bawah
  const dimY = oy + planD + 16;
  xs.slice(1).forEach((value, idx) => {
    const a = ox + xs[idx] * pt;
    const b = ox + value * pt;
    if (b - a > 8) drawDimensionHorizontal(ctx, a, b, dimY, fmt(value - xs[idx], 2));
  });
  drawDimensionHorizontal(ctx, ox, ox + planW, dimY + 17, `${fmt(width, 2)} m`);
  // Rantai dimensi kiri
  const dimX = ox - 16;
  ys.slice(1).forEach((value, idx) => {
    const a = oy + ys[idx] * pt;
    const b = oy + value * pt;
    if (b - a > 8) drawDimensionVertical(ctx, dimX, a, b, fmt(value - ys[idx], 2));
  });
  drawDimensionVertical(ctx, ox - 33, oy, oy + planD, `${fmt(depth, 2)} m`);

  // Utilitas gambar
  drawScaleBar(ctx, 48, 62, scale);
  drawNorthArrow(ctx, 622, 62, 10);

  // Volume terhitung yang terkait dengan denah (dari baris RAB aktual).
  const floorArea = Number(floor?.width_m) * Number(floor?.depth_m) || 0;
  drawVolumeStrip(ctx, 386, [
    { label: 'LUAS LANTAI (DENAH)', value: floorArea ? `${fmt(floorArea, 2)} m²` : '—' },
    { label: 'LUAS DINDING (RAB)', value: lineVolumeText(model.volumeByWbs?.get('1.5.1')) },
    { label: 'KERAMIK LANTAI', value: lineVolumeText(model.volumeByWbs?.get('1.7.1')) },
    { label: 'RANGKA PLAFON', value: lineVolumeText(model.volumeByWbs?.get('1.9.1')) },
    { label: 'CAT DINDING', value: lineVolumeText(model.volumeByWbs?.get('1.13.1')) },
  ]);

  // Tabel daftar ruang (judul 14 + header 15 + baris)
  const tableTop = 418;
  const tableBottom = 528;
  const tableHeaderH = 14 + 15;
  const rowMax = Math.max(1, rooms.length);
  const rowH = Math.min(11.2, (tableBottom - tableTop - tableHeaderH) / rowMax);
  thead(ctx, DRAW.x + 2, tableTop, DRAW.w - 4, 15, [
    { label: 'NO', x: 8, w: 22, align: 'center' },
    { label: 'NAMA RUANG', x: 34, w: 150 },
    { label: 'KATEGORI', x: 190, w: 90 },
    { label: 'UKURAN (m)', x: 286, w: 94 },
    { label: 'LUAS (m²)', x: 388, w: 62, align: 'right' },
    { label: '% TAPAK', x: 458, w: 52, align: 'right' },
    { label: 'SUMBER LUAS', x: 518, w: 80 },
  ], 'DAFTAR RUANG');
  let rowY = tableTop + tableHeaderH;
  rooms.forEach((room, roomIndex) => {
    if (rowIndexEven(roomIndex)) ctx.rect(DRAW.x + 2, rowY, DRAW.w - 4, rowH, { fill: 0.97 });
    const area = Number(room.area ?? (Number(room.width) * Number(room.depth))) || 0;
    const pct = width * depth > 0 ? (area / (width * depth)) * 100 : 0;
    const cells = [
      String(roomIndex + 1).padStart(2, '0'),
      room.label || room.key || 'Ruang',
      CATEGORY_LABEL[room.category] || room.category || 'Lainnya',
      roomDimensions(room),
      fmt(area, 2),
      `${fmt(pct, 1)}%`,
      room.area_source === 'derived' ? 'Turunan' : 'Data proyek',
    ];
    const xsCol = [8, 34, 190, 286, 388, 458, 518];
    const aligns = ['center', 'left', 'left', 'left', 'right', 'right', 'left'];
    cells.forEach((cell, cellIndex) => {
      const widthCell = cellIndex === 0 ? 22 : (cellIndex === 1 ? 150 : (cellIndex === 2 ? 90 : (cellIndex === 3 ? 94 : (cellIndex === 4 ? 62 : (cellIndex === 5 ? 52 : 80)))));
      ctx.text(
        ctx.truncate(String(cell), widthCell - 3, 5.6),
        DRAW.x + 2 + xsCol[cellIndex] + (aligns[cellIndex] === 'right' ? widthCell - 3 : (aligns[cellIndex] === 'center' ? widthCell / 2 : 3)),
        rowY + rowH - 2.8,
        { size: 5.6, align: aligns[cellIndex], font: cellIndex === 0 ? 'bold' : 'regular' },
      );
    });
    ctx.line(DRAW.x + 2, rowY + rowH, DRAW.x + DRAW.w - 2, rowY + rowH, { width: 0.22, gray: 0.55 });
    rowY += rowH;
  });
  ctx.rect(DRAW.x + 2, tableTop, DRAW.w - 4, rowY - tableTop, { stroke: 0.15, width: 0.45 });

  drawBottomTitle(ctx, floorLabel, scale);
}

function rowIndexEven(index) {
  return index % 2 === 1;
}

function thead(ctx, x, y, w, h, columns, title = '') {
  if (title) {
    ctx.rect(x, y, w, 14, { fill: 0.12, stroke: 0, width: 0.4 });
    ctx.text(title, x + 6, y + 9.8, { size: 6.2, font: 'bold', gray: 1 });
    y += 14;
  }
  ctx.rect(x, y, w, h, { fill: 0.86, stroke: 0.15, width: 0.4 });
  columns.forEach((col) => {
    const tx = col.align === 'right'
      ? x + col.x + col.w - 3
      : (col.align === 'center' ? x + col.x + col.w / 2 : x + col.x + 3);
    ctx.text(ctx.truncate(col.label, col.w - 4, 5.3, 'bold'), tx, y + h - 4, {
      size: 5.3, font: 'bold', align: col.align || 'left',
    });
  });
  return y + h;
}

/* ------------------------ Tampak & potongan ------------------------ */

function floorLevels(floors) {
  const levels = [0];
  let cumulative = 0;
  floors.forEach((floor) => {
    cumulative += Number(floor.ceiling_height_m) || 3;
    levels.push(Number(cumulative.toFixed(2)));
  });
  return levels;
}

function drawLevelSuffix(value) {
  const num = Number(value) || 0;
  if (Math.abs(num) < 0.005) return '±0.00';
  return `${num > 0 ? '+' : '-'} ${Math.abs(num).toFixed(2)}`;
}

function drawOpening(ctx, x, y, w, h, { door = false } = {}) {
  ctx.rect(x, y, w, h, { fill: 1, stroke: 0, width: 0.75 });
  if (door) {
    ctx.line(x, y + h, x + w, y, { width: 0.45, gray: 0.25 });
    ctx.line(x + w / 2, y, x + w / 2, y + h, { width: 0.45, gray: 0.25 });
  } else {
    ctx.line(x + w / 2, y, x + w / 2, y + h, { width: 0.4, gray: 0.2 });
    ctx.line(x, y + h / 2, x + w, y + h / 2, { width: 0.4, gray: 0.2 });
  }
}

function drawElevation(ctx, frame, model, floors, view) {
  const { project } = model;
  const baseFloor = floors[0] || {};
  const width = Number(baseFloor.width_m) || 10;
  const depth = Number(baseFloor.depth_m) || 8;
  const horizontal = view === 'front' || view === 'back';
  const span = horizontal ? width : depth;
  const levels = floorLevels(floors);
  const totalHeight = levels[levels.length - 1] || 3;
  const roofH = Math.max(1.2, Math.min(3, span * 0.13));
  const titleMap = {
    front: 'TAMPAK DEPAN',
    back: 'TAMPAK BELAKANG',
    left: 'TAMPAK SAMPING KIRI',
    right: 'TAMPAK SAMPING KANAN',
  };
  const title = titleMap[view];

  const bounds = { x1: 108, x2: 598, y1: 74, y2: 462 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({
    spanWidth: span + 0.8,
    spanHeight: totalHeight + roofH + 1.4,
    maxWidth: maxW,
    maxHeight: maxH,
  });
  const pt = ptPerMeter(scale);
  const drawW = span * pt;
  const drawH = totalHeight * pt;
  const roofPx = roofH * pt;
  const ox = bounds.x1 + (maxW - drawW) / 2;
  const groundY = bounds.y2 - 14;
  const topY = groundY - drawH;

  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: `${floors.length} lantai · tinggi plafon ${fmt(baseFloor.ceiling_height_m || 3)} m`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${horizontal ? `lebar ${fmt(width)} m` : `kedalaman ${fmt(depth)} m`}`);

  // Badan bangunan
  ctx.rect(ox, topY, drawW, drawH, { fill: 0.995, stroke: 0, width: 1.5 });
  // Lantai: garis lantai dan plafon
  levels.forEach((level, idx) => {
    const y = groundY - level * pt;
    if (idx > 0) {
      ctx.line(ox, y, ox + drawW, y, { width: 0.75, gray: 0.1 });
      ctx.line(ox, y + 2.2, ox + drawW, y + 2.2, { width: 0.3, gray: 0.5 });
    }
    if (idx < levels.length - 1) {
      const ceilingY = groundY - (level + (Number(floors[idx]?.ceiling_height_m) || 3)) * pt;
      ctx.line(ox, ceilingY, ox + drawW, ceilingY, { width: 0.35, gray: 0.6, dash: [3, 2] });
    }
  });
  // As vertikal dari pembagian ruang pada tapak
  const roomEdges = horizontal
    ? uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.x) || 0, (Number(room.x) || 0) + (Number(room.width) || 0)])), width])
    : uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.y) || 0, (Number(room.y) || 0) + (Number(room.depth) || 0)])), depth]);
  const bays = roomEdges.slice(1).map((edge, idx) => [roomEdges[idx], edge]).filter(([a, b]) => b - a > 0.25);

  // Bukaan skematik per lantai (posisi ilustratif)
  const floorsCount = floors.length;
  for (let levelIndex = 0; levelIndex < floorsCount; levelIndex += 1) {
    const bottom = groundY - levels[levelIndex] * pt;
    const height = (levels[levelIndex + 1] - levels[levelIndex]) * pt;
    const winH = Math.min(height * 0.36, 1.25 * pt);
    const winY = bottom - height * 0.58 - winH / 2;
    bays.forEach(([a, b], bayIndex) => {
      const bayX = ox + (a + b) / 2 * pt;
      const bayW = (b - a) * pt;
      const openingW = Math.min(bayW * 0.42, 1.35 * pt);
      if (openingW < 9) return;
      const isDoor = levelIndex === 0 && view === 'front' && bayIndex === Math.floor(bays.length / 2);
      if (isDoor) {
        const doorH = Math.min(height * 0.62, 2.15 * pt);
        drawOpening(ctx, bayX - openingW / 2, bottom - doorH, openingW, doorH, { door: true });
      } else if (levelIndex === 0 && view === 'front' && bayIndex === Math.floor(bays.length / 2)) {
        // sudah pintu
      } else {
        drawOpening(ctx, bayX - openingW / 2, winY, openingW, winH);
      }
    });
  }

  // Atap (bentuk skematik)
  const eave = 0.45 * pt;
  const ridgeInset = drawW * 0.22;
  drawRoofTrapezoid(ctx, [
    [ox - eave, topY],
    [ox + ridgeInset, topY - roofPx],
    [ox + drawW - ridgeInset, topY - roofPx],
    [ox + drawW + eave, topY],
  ]);
  // Talang & garis tepi
  ctx.line(ox - eave - 2, topY, ox + drawW + eave + 2, topY, { width: 0.8 });

  // Garis tanah + arsiran tanah
  ctx.line(ox - 34, groundY, ox + drawW + 98, groundY, { width: 1.6 });
  const hatchCount = Math.max(12, Math.floor((drawW + 132) / 9));
  for (let index = 0; index <= hatchCount; index += 1) {
    const x = ox - 34 + (index * (drawW + 132)) / hatchCount;
    ctx.line(x, groundY, x - 6, groundY + 8, { width: 0.3, gray: 0.45 });
  }

  // Level lantai di kanan
  levels.forEach((level) => {
    const y = groundY - level * pt;
    drawLevelMarker(ctx, ox + drawW + 12, y, drawLevelSuffix(level), { side: 'right' });
  });
  drawLevelMarker(ctx, ox + drawW + 12, topY - roofPx, drawLevelSuffix(levels[levels.length - 1] + roofH), { side: 'right' });

  // Dimensi bawah
  const dimY = groundY + 24;
  bays.forEach(([a, b]) => {
    const x1 = ox + a * pt;
    const x2 = ox + b * pt;
    if (x2 - x1 > 12) drawDimensionHorizontal(ctx, x1, x2, dimY, fmt(b - a, 2));
  });
  drawDimensionHorizontal(ctx, ox, ox + drawW, dimY + 17, `${fmt(span, 2)} m`);

  // Tinggi plafon/ lantai di kiri
  levels.slice(1).forEach((level, idx) => {
    const y1 = groundY - levels[idx] * pt;
    const y2 = groundY - level * pt;
    if (y2 - y1 > 8) drawDimensionVertical(ctx, ox - 18, y2, y1, fmt(level - levels[idx], 2));
  });

  drawVolumeStrip(ctx, 504, [
    { label: 'LUAS DINDING', value: lineVolumeText(model.volumeByWbs?.get('1.5.1')) },
    { label: 'CAT INTERIOR', value: lineVolumeText(model.volumeByWbs?.get('1.13.1')) },
    { label: 'CAT EKSTERIOR', value: lineVolumeText(model.volumeByWbs?.get('1.13.2')) },
    { label: 'KUSEN PINTU', value: lineVolumeText(model.volumeByWbs?.get('1.10.1')) },
  ]);
  ctx.text('Bukaan (pintu/jendela) dan bentuk atap adalah skematik, bukan gambar arsitek.', DRAW.x + 4, DRAW.y + DRAW.h - 6, {
    size: 5.6, gray: 0.35,
  });
  drawBottomTitle(ctx, title, scale);
}

function drawSection(ctx, frame, model, floors, axis) {
  const { project } = model;
  const baseFloor = floors[0] || {};
  const width = Number(baseFloor.width_m) || 10;
  const depth = Number(baseFloor.depth_m) || 8;
  const longitudinal = axis === 'A';
  const span = longitudinal ? width : depth;
  const levels = floorLevels(floors);
  const totalHeight = levels[levels.length - 1] || 3;
  const roofH = Math.max(1.2, Math.min(3, span * 0.13));
  const title = longitudinal ? 'POTONGAN A - A' : 'POTONGAN B - B';

  const bounds = { x1: 108, x2: 598, y1: 78, y2: 486 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1 - 54;
  const scale = chooseScale({
    spanWidth: span + 1,
    spanHeight: totalHeight + roofH + 1.8,
    maxWidth: maxW,
    maxHeight: maxH,
  });
  const pt = ptPerMeter(scale);
  const drawW = span * pt;
  const drawH = totalHeight * pt;
  const roofPx = roofH * pt;
  const ox = bounds.x1 + (maxW - drawW) / 2;
  const groundY = bounds.y2 - 52;
  const topY = groundY - drawH;

  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: `${longitudinal ? 'Potongan memanjang' : 'Potongan melintang'} · ${floors.length} lantai`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${longitudinal ? `bentang ${fmt(width)} m` : `bentang ${fmt(depth)} m`}`);

  // Badan terpotong
  ctx.rect(ox, topY, drawW, drawH, { fill: 1, stroke: 0, width: 1.1 });
  // Dinding tepi terpotong (arsir)
  const wallT = Math.max(3, Math.min(6, 0.16 * pt));
  ctx.rect(ox, topY, wallT, drawH, { fill: 0.78, stroke: 0, width: 0.6 });
  ctx.rect(ox + drawW - wallT, topY, wallT, drawH, { fill: 0.78, stroke: 0, width: 0.6 });
  ctx.hatchRect(ox, topY, wallT, drawH, { spacing: 3.2, gray: 0.2, width: 0.25 });
  ctx.hatchRect(ox + drawW - wallT, topY, wallT, drawH, { spacing: 3.2, gray: 0.2, width: 0.25 });

  // Pelat lantai & atap
  const slabT = 4.2;
  levels.forEach((level, index) => {
    const y = groundY - level * pt;
    if (index === 0) {
      ctx.rect(ox - 5, y, drawW + 10, slabT + 1, { fill: 0.8, stroke: 0, width: 0.6 });
      ctx.hatchRect(ox - 5, y, drawW + 10, slabT + 1, { spacing: 3.5, gray: 0.25, width: 0.25 });
    } else if (index < levels.length) {
      ctx.rect(ox, y - slabT / 2, drawW, slabT, { fill: 0.78, stroke: 0, width: 0.6 });
      ctx.hatchRect(ox, y - slabT / 2, drawW, slabT, { spacing: 3.2, gray: 0.2, width: 0.25 });
    }
  });
  // Plafon per lantai
  for (let index = 0; index < floors.length; index += 1) {
    const y = groundY - levels[index + 1] * pt + slabT / 2 + 2;
    ctx.line(ox + wallT, y, ox + drawW - wallT, y, { width: 0.45, gray: 0.55, dash: [3, 2] });
  }

  // Kolom/pondasi skematik pada batas ruang
  const edges = longitudinal
    ? uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.x) || 0, (Number(room.x) || 0) + (Number(room.width) || 0)])), width])
    : uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.y) || 0, (Number(room.y) || 0) + (Number(room.depth) || 0)])), depth]);
  const colW = Math.max(4, Math.min(8, 0.22 * pt));
  const footW = Math.max(12, 0.75 * pt);
  const footH = Math.max(8, 0.42 * pt);
  edges.forEach((value) => {
    const x = ox + value * pt;
    const cx = Math.max(ox + colW / 2, Math.min(ox + drawW - colW / 2, x));
    // Kolom dari pelat bawah ke pelat atas per lantai
    for (let index = 0; index < floors.length; index += 1) {
      const yBottom = groundY - levels[index] * pt;
      const yTop = groundY - (levels[index + 1]) * pt;
      ctx.rect(cx - colW / 2, yTop, colW, yBottom - yTop, { stroke: 0.1, width: 0.45, fill: 0.94 });
    }
    // Pondasi telapak skematik
    ctx.polygon([
      [cx - footW / 2, groundY + 12],
      [cx - footW / 2 + 4, groundY + 12 + footH],
      [cx + footW / 2 - 4, groundY + 12 + footH],
      [cx + footW / 2, groundY + 12],
    ], { fill: 0.85, stroke: 0, width: 0.55 });
    ctx.line(cx, groundY + 12, cx, groundY + 12 + footH + 7, { width: 0.5, gray: 0.35 });
  });

  // Atap
  const eave = 0.45 * pt;
  if (longitudinal) {
    const ridgeInset = drawW * 0.18;
    drawRoofTrapezoid(ctx, [
      [ox - eave, topY - 2],
      [ox + ridgeInset, topY - roofPx],
      [ox + drawW - ridgeInset, topY - roofPx],
      [ox + drawW + eave, topY - 2],
    ]);
  } else {
    drawRoofTrapezoid(ctx, [
      [ox - eave, topY - 2],
      [ox + drawW / 2, topY - roofPx],
      [ox + drawW / 2 + 0.01, topY - roofPx],
      [ox + drawW + eave, topY - 2],
    ], false);
  }
  ctx.line(ox - eave - 2, topY - 2, ox + drawW + eave + 2, topY - 2, { width: 0.8 });

  // Garis tanah
  ctx.line(ox - 36, groundY, ox + drawW + 100, groundY, { width: 1.5 });
  const hatchCount = Math.max(12, Math.floor((drawW + 136) / 9));
  for (let index = 0; index <= hatchCount; index += 1) {
    const x = ox - 36 + (index * (drawW + 136)) / hatchCount;
    ctx.line(x, groundY, x - 6, groundY + 8, { width: 0.3, gray: 0.45 });
  }

  // Label lantai di dalam ruang
  for (let index = 0; index < floors.length; index += 1) {
    const yMid = groundY - ((levels[index] + levels[index + 1]) / 2) * pt;
    ctx.text(`LANTAI ${index + 1}`, ox + drawW / 2, yMid - 2, { size: 6.4, font: 'bold', align: 'center', gray: 0.25 });
    ctx.text(`TINGGI ${fmt(floors[index].ceiling_height_m || 3)} m`, ox + drawW / 2, yMid + 7, { size: 5.4, align: 'center', gray: 0.4 });
  }

  // Level di kiri
  levels.forEach((level) => {
    const y = groundY - level * pt;
    drawLevelMarker(ctx, ox - 12, y, drawLevelSuffix(level), { side: 'left' });
  });
  drawLevelMarker(ctx, ox - 12, topY - roofPx, drawLevelSuffix(levels[levels.length - 1] + roofH), { side: 'left' });

  // Dimensi bawah
  const dimY = groundY + 30;
  edges.slice(1).forEach((value, idx) => {
    const x1 = ox + edges[idx] * pt;
    const x2 = ox + value * pt;
    if (x2 - x1 > 12) drawDimensionHorizontal(ctx, x1, x2, dimY, fmt(value - edges[idx], 2));
  });
  drawDimensionHorizontal(ctx, ox, ox + drawW, dimY + 17, `${fmt(span, 2)} m`);

  // Dimensi tinggi di kanan
  const dimX = ox + drawW + 108;
  levels.slice(1).forEach((level, idx) => {
    const y1 = groundY - levels[idx] * pt;
    const y2 = groundY - level * pt;
    if (y2 - y1 > 8) drawDimensionVertical(ctx, dimX, y2, y1, fmt(level - levels[idx], 2));
  });

  drawVolumeStrip(ctx, 500, [
    { label: 'GALIAN PONDASI', value: lineVolumeText(model.volumeByWbs?.get('1.2.1')) },
    { label: 'BETON KOLOM', value: lineVolumeText(model.volumeByWbs?.get('1.4.6')) },
    { label: 'BETON BALOK', value: lineVolumeText(model.volumeByWbs?.get('1.4.9')) },
    { label: 'BETON PLAT', value: lineVolumeText(model.volumeByWbs?.get('1.4.10')) },
    { label: 'RING BALOK', value: lineVolumeText(model.volumeByWbs?.get('1.6.3')) },
  ]);
  ctx.text('Potongan dan pondasi bersifat skematik; detail struktur harus dihitung engineer.', DRAW.x + 4, DRAW.y + DRAW.h - 6, {
    size: 5.6, gray: 0.35,
  });
  drawBottomTitle(ctx, title, scale);
}

/* ------------------------------- Roof plan ------------------------------- */

function drawRoofPlan(ctx, frame, model, floors) {
  const { project } = model;
  const base = floors[0] || {};
  const width = Number(base.width_m) || 10;
  const depth = Number(base.depth_m) || 8;
  const title = 'RENCANA ATAP';
  const bounds = { x1: 104, x2: 580, y1: 98, y2: 420 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({ spanWidth: width + 1.2, spanHeight: depth + 1.2, maxWidth: maxW, maxHeight: maxH });
  const pt = ptPerMeter(scale);
  const w = width * pt;
  const d = depth * pt;
  const overhang = 0.4 * pt;
  const ox = bounds.x1 + (maxW - w) / 2;
  const oy = bounds.y1 + (maxH - d) / 2;

  drawSheet(ctx, { ...frame, title, subtitle: `Bentuk atap skematik · ${fmt(width)} × ${fmt(depth)} m`, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · denah atap skematik`);

  // Dinding di bawah atap (garis putus)
  ctx.rect(ox, oy, w, d, { stroke: 0.45, width: 0.5, dash: [3, 2] });
  // Bidang atap (overstek)
  const rx = ox - overhang;
  const ry = oy - overhang;
  const rw = w + overhang * 2;
  const rd = d + overhang * 2;
  ctx.rect(rx, ry, rw, rd, { fill: 0.97, stroke: 0, width: 1.1 });
  // Ridge sesuai sisi terpanjang
  if (width >= depth) {
    const inset = rw * 0.24;
    ctx.line(rx + inset, ry + rd / 2, rx + rw - inset, ry + rd / 2, { width: 1.05 });
    ctx.line(rx, ry, rx + inset, ry + rd / 2, { width: 0.75 });
    ctx.line(rx, ry + rd, rx + inset, ry + rd / 2, { width: 0.75 });
    ctx.line(rx + rw, ry, rx + rw - inset, ry + rd / 2, { width: 0.75 });
    ctx.line(rx + rw, ry + rd, rx + rw - inset, ry + rd / 2, { width: 0.75 });
    // Arah kemiringan
    [0.25, 0.75].forEach((ratio) => {
      const cx = rx + rw * ratio;
      ctx.line(cx, ry + 8, cx, ry + rd / 2 - 8, { width: 0.35, gray: 0.4 });
      ctx.polygon([[cx, ry + 6], [cx - 4, ry + 14], [cx + 4, ry + 14]], { fill: 0, stroke: 0, width: 0.3 });
      ctx.line(cx, ry + rd - 8, cx, ry + rd / 2 + 8, { width: 0.35, gray: 0.4 });
      ctx.polygon([[cx, ry + rd - 6], [cx - 4, ry + rd - 14], [cx + 4, ry + rd - 14]], { fill: 0, stroke: 0, width: 0.3 });
    });
  } else {
    const inset = rd * 0.24;
    ctx.line(rx + rw / 2, ry + inset, rx + rw / 2, ry + rd - inset, { width: 1.05 });
    ctx.line(rx, ry, rx + rw / 2, ry + inset, { width: 0.75 });
    ctx.line(rx + rw, ry, rx + rw / 2, ry + inset, { width: 0.75 });
    ctx.line(rx, ry + rd, rx + rw / 2, ry + rd - inset, { width: 0.75 });
    ctx.line(rx + rw, ry + rd, rx + rw / 2, ry + rd - inset, { width: 0.75 });
    [0.25, 0.75].forEach((ratio) => {
      const cy = ry + rd * ratio;
      ctx.line(rx + 8, cy, rx + rw / 2 - 8, cy, { width: 0.35, gray: 0.4 });
      ctx.polygon([[rx + 6, cy], [rx + 14, cy - 4], [rx + 14, cy + 4]], { fill: 0, stroke: 0, width: 0.3 });
      ctx.line(rx + rw - 8, cy, rx + rw / 2 + 8, cy, { width: 0.35, gray: 0.4 });
      ctx.polygon([[rx + rw - 6, cy], [rx + rw - 14, cy - 4], [rx + rw - 14, cy + 4]], { fill: 0, stroke: 0, width: 0.3 });
    });
  }
  ctx.rect(rx, ry, rw, rd, { stroke: 0, width: 1.1 });
  ctx.text('GARIS ATAP', rx + rw / 2, ry + rd / 2 - 5, { size: 7.2, font: 'bold', align: 'center', gray: 0.25 });
  ctx.text('BENTUK SKEMATIK', rx + rw / 2, ry + rd / 2 + 6, { size: 5.8, align: 'center', gray: 0.4 });

  // Dimensi luar
  drawDimensionHorizontal(ctx, ox, ox + w, oy + d + 30, `${fmt(width, 2)} m`);
  drawDimensionVertical(ctx, ox - 28, oy, oy + d, `${fmt(depth, 2)} m`);
  drawScaleBar(ctx, 48, 66, scale);
  drawNorthArrow(ctx, 624, 66, 10);

  // Keterangan
  const noteY = 444;
  ctx.rect(74, noteY, 520, 78, { stroke: 0.35, width: 0.45, fill: 0.985 });
  ctx.text('KETERANGAN', 84, noteY + 14, { size: 7, font: 'bold' });
  ctx.paragraph(
    'Rencana atap digambar dari tapak bangunan dan bentuk kemiringan tipikal. Data proyek tidak memuat desain rangka atap, '
    + 'material penutup, atau dimensi overstek; gambar ini hanya untuk orientasi awal dan wajib dikembangkan oleh arsitek/engineer.',
    84,
    noteY + 27,
    500,
    { size: 6.3, lineHeight: 8.4, gray: 0.2 },
  );
  const roofCover = model.volumeByWbs?.get('1.8.1');
  const roofRidge = model.volumeByWbs?.get('1.8.3');
  ctx.line(84, noteY + 62, 584, noteY + 62, { width: 0.3, gray: 0.6 });
  ctx.text(
    `VOLUME ATAP TERHITUNG (RAB AKTUAL): penutup/rangka ${lineVolumeText(roofCover)} · nok ${lineVolumeText(roofRidge)}`,
    84,
    noteY + 72,
    { size: 6, font: 'bold', gray: 0.15 },
  );
  drawBottomTitle(ctx, title, scale);
}

/* ------------------------------ Schedule ------------------------------ */

function lineVolumeText(line) {
  if (!line || line.volume === null || line.volume === undefined) return '—';
  const value = Number(line.volume);
  if (!Number.isFinite(value)) return '—';
  return `${fmt(value, 2)} ${line.unit || ''}`.trim();
}

function drawVolumeStrip(ctx, y, items, { height = 24 } = {}) {
  const x = DRAW.x + 2;
  const totalW = DRAW.w - 4;
  if (!items.length) return;
  const cellW = totalW / items.length;
  ctx.rect(x, y, totalW, height, { fill: 0.99, stroke: 0.3, width: 0.4 });
  items.forEach((item, index) => {
    const cx = x + index * cellW;
    if (index > 0) ctx.line(cx, y, cx, y + height, { width: 0.25, gray: 0.55 });
    ctx.text(ctx.truncate(String(item.label), cellW - 6, 4.9, 'bold'), cx + 4, y + 8.2, {
      size: 4.9, font: 'bold', gray: 0.4,
    });
    ctx.text(ctx.truncate(String(item.value), cellW - 6, 7.2, 'bold'), cx + 4, y + 19, {
      size: 7.2, font: 'bold', gray: 0.05,
    });
  });
}

/** Halaman "Perhitungan Volume Pekerjaan": setiap baris RAB + asal & rumus. */
const VOLUME_COLUMNS = [
  { key: 'no', label: 'NO', w: 18, align: 'center' },
  { key: 'wbs', label: 'KODE WBS', w: 44 },
  { key: 'name', label: 'URAIAN PEKERJAAN', w: 142 },
  { key: 'volume', label: 'VOLUME', w: 40, align: 'right' },
  { key: 'unit', label: 'SAT', w: 26, align: 'center' },
  { key: 'basis', label: 'ASAL / DASAR VOLUME', w: 190 },
  { key: 'formula', label: 'RUMUS VOLUME', w: 148 },
];

function drawVolumeCalculationPage(ctx, frame, model, rows, part, totalParts, startIndex) {
  drawSheet(ctx, {
    ...frame,
    title: frame.title || 'PERHITUNGAN VOLUME PEKERJAAN',
    subtitle: `Bagian ${part} dari ${totalParts} · asal & rumus volume`,
    scale: '—',
  });
  const rab = model.analysis?.rab_estimate || {};
  const takeoff = rab.takeoff || {};
  drawAreaHeading(
    ctx,
    'PERHITUNGAN VOLUME PEKERJAAN',
    `Bagian ${part} dari ${totalParts} · ${rab.lines?.length ?? 0} baris RAB · skala take-off ${fmt(takeoff.scale_vs_reference, 3)}x`,
  );

  const x = DRAW.x + 2;
  const yStart = DRAW.y + 26;
  const widths = VOLUME_COLUMNS.map((col) => col.w);
  const totalW = widths.reduce((sum, w) => sum + w, 0);
  const headerH = 18;
  const rowH = 18;
  const maxBottom = DRAW.y + DRAW.h - 16;

  let y = yStart;
  ctx.rect(x, y, totalW, headerH, { fill: 0.12, stroke: 0, width: 0.4 });
  let cx = x;
  VOLUME_COLUMNS.forEach((col, index) => {
    const align = col.align || 'left';
    const tx = align === 'right'
      ? cx + widths[index] - 3
      : (align === 'center' ? cx + widths[index] / 2 : cx + 3);
    const lines = ctx.wrapLines(col.label, widths[index] - 4, 5, 'bold').slice(0, 2);
    lines.forEach((line, lineIndex) => {
      ctx.text(line, tx, y + 8 + lineIndex * 6, {
        size: 5, font: 'bold', align, gray: 1,
      });
    });
    cx += widths[index];
  });
  y += headerH;

  rows.forEach((row, rowIndex) => {
    if (rowIndex % 2 === 1) ctx.rect(x, y, totalW, rowH, { fill: 0.97 });
    const unavailable = row.status === 'unavailable' || row.volume === null || row.volume === undefined;
    const values = {
      no: String(startIndex + rowIndex + 1),
      wbs: row.wbs_code || '—',
      name: row.name || '—',
      volume: unavailable ? '—' : fmt(row.volume, 2),
      unit: row.unit || '—',
      basis: row.volume_basis || (unavailable ? 'belum dapat dihitung' : '—'),
      formula: row.volume_formula || (unavailable ? '—' : '—'),
    };
    let colX = x;
    VOLUME_COLUMNS.forEach((col, index) => {
      const align = col.align || 'left';
      const colW = widths[index];
      const tx = align === 'right'
        ? colX + colW - 3
        : (align === 'center' ? colX + colW / 2 : colX + 3);
      if (col.key === 'name' || col.key === 'basis' || col.key === 'formula') {
        const font = col.key === 'volume' ? 'bold' : 'regular';
        const lines = ctx.wrapLines(String(values[col.key] ?? '—'), colW - 4, 5.2, font).slice(0, 2);
        lines.forEach((line, lineIndex) => {
          ctx.text(ctx.truncate(line, colW - 4, 5.2, font), tx, y + 7.5 + lineIndex * 6.2, {
            size: 5.2, align, font,
          });
        });
      } else {
        const font = col.key === 'volume' ? 'bold' : 'regular';
        ctx.text(ctx.truncate(String(values[col.key] ?? '—'), colW - 4, 5.7, font), tx, y + rowH - 5.2, {
          size: 5.7, align, font,
        });
      }
      colX += colW;
    });
    ctx.line(x, y + rowH, x + totalW, y + rowH, { width: 0.22, gray: 0.55 });
    y += rowH;
  });
  ctx.rect(x, yStart, totalW, y - yStart, { stroke: 0.15, width: 0.5 });
  for (let index = 1; index < widths.length; index += 1) {
    const lx = x + widths.slice(0, index).reduce((sum, w) => sum + w, 0);
    ctx.line(lx, yStart + headerH, lx, y, { width: 0.2, gray: 0.6 });
  }
  if (y + 13 <= maxBottom) {
    ctx.text(
      'Volume berasal dari take-off data proyek (atau rasio referensi yang dinyatakan terbuka); angka sama dengan baris RAB aktual.',
      x, y + 12, { size: 5.5, gray: 0.35 },
    );
  }
}

const SCHEDULE_COLUMNS = [
  { key: 'no', label: 'NO', w: 22, align: 'center' },
  { key: 'wbs', label: 'KODE WBS', w: 58 },
  { key: 'ahsp', label: 'KODE AHSP', w: 64 },
  { key: 'name', label: 'URAIAN PEKERJAAN', w: 176 },
  { key: 'volume', label: 'VOLUME', w: 42, align: 'right' },
  { key: 'unit', label: 'SAT', w: 34, align: 'center' },
  { key: 'unit_price', label: 'HARGA SATUAN', w: 64, align: 'right' },
  { key: 'total', label: 'JUMLAH', w: 78, align: 'right' },
  { key: 'status', label: 'STATUS', w: 74 },
];

function scheduleRows(analysis) {
  const rab = analysis?.rab_estimate || {};
  const lines = Array.isArray(rab.lines) ? rab.lines : [];
  return {
    rows: lines,
    total: rab.total_estimate ?? rab.grand_total ?? null,
    counts: rab.counts || null,
  };
}

function drawScheduleHeader(ctx, part, totalParts, analysis) {
  const rab = analysis?.rab_estimate || {};
  drawAreaHeading(
    ctx,
    'JADWAL VOLUME PEKERJAAN',
    `Bagian ${part} dari ${totalParts} · ${rab.lines?.length ?? 0} baris RAB`,
  );
}

function drawSchedulePage(ctx, frame, model, rows, part, totalParts, isLast, total) {
  drawSheet(ctx, {
    ...frame,
    title: 'JADWAL VOLUME PEKERJAAN',
    subtitle: `Baris RAB aktual · bagian ${part} dari ${totalParts}`,
    scale: '—',
  });
  drawScheduleHeader(ctx, part, totalParts, model.analysis);

  const x = DRAW.x + 2;
  const yStart = DRAW.y + 26;
  const widths = SCHEDULE_COLUMNS.map((col) => col.w);
  const totalW = widths.reduce((sum, w) => sum + w, 0);
  const rowH = 13;
  const maxBottom = DRAW.y + DRAW.h - 18;

  // Header
  let y = yStart;
  ctx.rect(x, y, totalW, 20, { fill: 0.12, stroke: 0, width: 0.4 });
  let cx = x;
  SCHEDULE_COLUMNS.forEach((col, index) => {
    const align = col.align || 'left';
    const tx = align === 'right' ? cx + widths[index] - 3 : (align === 'center' ? cx + widths[index] / 2 : cx + 3);
    const lines = ctx.wrapLines(col.label, widths[index] - 4, 5.2, 'bold').slice(0, 2);
    lines.forEach((line, lineIndex) => {
      ctx.text(line, tx, y + 8 + lineIndex * 6.5, {
        size: 5.2, font: 'bold', align, gray: 1,
      });
    });
    cx += widths[index];
  });
  y += 20;

  rows.forEach((row, rowIndex) => {
    if (rowIndex % 2 === 1) ctx.rect(x, y, totalW, rowH, { fill: 0.97 });
    const values = {
      no: String(row.__index ?? rowIndex + 1),
      wbs: row.wbs_code || '—',
      ahsp: row.work_code || '—',
      name: row.name || '—',
      volume: fmt(row.volume, 2),
      unit: row.unit || '—',
      unit_price: idr(row.unit_price),
      total: idr(row.total),
      status: row.status || '—',
    };
    let colX = x;
    SCHEDULE_COLUMNS.forEach((col, index) => {
      const align = col.align || 'left';
      const raw = String(values[col.key] ?? '—');
      const tx = align === 'right' ? colX + widths[index] - 3 : (align === 'center' ? colX + widths[index] / 2 : colX + 3);
      ctx.text(ctx.truncate(raw, widths[index] - 4, 5.8), tx, y + rowH - 3.2, {
        size: 5.8, align, font: col.key === 'total' ? 'bold' : 'regular',
      });
      colX += widths[index];
    });
    ctx.line(x, y + rowH, x + totalW, y + rowH, { width: 0.22, gray: 0.55 });
    y += rowH;
  });
  ctx.rect(x, yStart, totalW, y - yStart, { stroke: 0.15, width: 0.5 });
  for (let index = 1; index < widths.length; index += 1) {
    const lx = x + widths.slice(0, index).reduce((sum, w) => sum + w, 0);
    ctx.line(lx, yStart + 20, lx, y, { width: 0.2, gray: 0.6 });
  }

  if (isLast) {
    // Baris total
    if (y + 18 > maxBottom) {
      // tetap muat karena maxRows dihitung dengan margin
    }
    ctx.rect(x, y, totalW, 18, { fill: 0.88, stroke: 0.15, width: 0.5 });
    ctx.text('TOTAL RAB AKTUAL', x + 8, y + 12, { size: 6.4, font: 'bold' });
    ctx.text(idr(total), x + totalW - 6, y + 12, { size: 6.6, font: 'bold', align: 'right' });
    y += 18;
    const counts = model.analysis?.rab_estimate?.counts;
    if (counts) {
      ctx.text(
        `Kelengkapan: ${counts.complete ?? '—'} lengkap · ${counts.partial ?? '—'} parsial · ${counts.unavailable ?? '—'} belum dapat dihitung.`,
        x, y + 12, { size: 6, gray: 0.3 },
      );
    }
  }

  ctx.text('Nilai mengikuti baris RAB aktual; gambar kerja tidak mengubah angka RAB.', x, DRAW.y + DRAW.h - 5, {
    size: 5.6, gray: 0.35,
  });
}

/* --------------------------------- Notes --------------------------------- */

function drawNotesPage(ctx, frame, model) {
  const { project, analysis, meta } = model;
  const rab = analysis?.rab_estimate || {};
  drawSheet(ctx, {
    ...frame,
    title: 'CATATAN & ASUMSI',
    subtitle: 'Baca sebelum menggunakan gambar kerja',
    scale: '—',
  });
  drawAreaHeading(ctx, 'CATATAN & ASUMSI', project?.name || '');

  const leftX = DRAW.x + 6;
  const leftW = 292;
  const rightX = DRAW.x + 320;
  const rightW = DRAW.w - 326;

  const notes = [
    'Gambar kerja dihasilkan otomatis dari data proyek, denah 2D tersimpan, dan baris RAB hasil perhitungan deterministik.',
    'Volume pekerjaan yang digambar mengikuti baris RAB aktual; lembar Perhitungan Volume memuat asal (basis) dan rumus setiap volume.',
    'Gambar bersifat SKEMATIK: tidak memuat detail struktur, tulangan, kusen, sanitasi, listrik, MEP, atau dimensi arsitek yang belum dihitung.',
    'Sebelum dipakai membangun, gambar wajib diperiksa, dilengkapi, dan ditandatangani arsitek/engineer berwenang.',
    meta.note,
    rab.building_area ? `Luas bangunan yang dipakai take-off: ${fmt(rab.building_area, 2)} m².` : 'Luas bangunan belum tercatat pada hasil analisis.',
    rab.volume_source === 'project_takeoff'
      ? 'Volume pekerjaan diturunkan dari data proyek (take-off).'
      : 'Volume pekerjaan masih memakai RAB proyek referensi; lengkapi data proyek lalu jalankan analisis ulang.',
  ];
  if (meta.land_area) notes.push(`Luas lahan tercatat: ${fmt(meta.land_area, 2)} m².`);
  if (meta.footprint) notes.push(`Tapak denah yang digambar: ${fmt(meta.footprint.width, 2)} × ${fmt(meta.footprint.depth, 2)} m (lahan × KDB).`);

  let y = DRAW.y + 34;
  ctx.text('CATATAN UMUM', leftX, y, { size: 8, font: 'bold' });
  y += 8;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.6 });
  y += 12;
  notes.forEach((note, index) => {
    ctx.text(`${index + 1}.`, leftX, y, { size: 6.6, font: 'bold' });
    y = ctx.paragraph(note, leftX + 12, y, leftW - 12, { size: 6.6, lineHeight: 8.4, gray: 0.12 });
    y += 5;
  });

  let ry = DRAW.y + 34;
  ctx.text('ASUMSI PERHITUNGAN', rightX, ry, { size: 8, font: 'bold' });
  ry += 8;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.6 });
  ry += 12;
  const assumptions = Array.isArray(rab.assumptions) ? rab.assumptions : [];
  if (assumptions.length) {
    assumptions.slice(0, 8).forEach((item) => {
      ctx.text('•', rightX, ry, { size: 6.4, font: 'bold' });
      ry = ctx.paragraph(String(item), rightX + 8, ry, rightW - 8, { size: 6.3, lineHeight: 8, gray: 0.15 });
      ry += 4;
    });
  } else {
    ry = ctx.paragraph('Tidak ada asumsi tambahan yang tercatat pada analisis terakhir.', rightX, ry, rightW, { size: 6.3, lineHeight: 8.2, gray: 0.35 });
  }

  ry += 12;
  ctx.text('PERINGATAN PERHITUNGAN', rightX, ry, { size: 8, font: 'bold' });
  ry += 8;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.6 });
  ry += 12;
  const warnings = Array.isArray(rab.warnings) ? rab.warnings : [];
  if (warnings.length) {
    warnings.slice(0, 8).forEach((item) => {
      ctx.text('•', rightX, ry, { size: 6.4, font: 'bold' });
      ry = ctx.paragraph(String(item), rightX + 8, ry, rightW - 8, { size: 6.3, lineHeight: 8.2, gray: 0.15 });
      ry += 4;
    });
  } else {
    ry = ctx.paragraph('Tidak ada peringatan perhitungan yang tercatat.', rightX, ry, rightW, { size: 6.3, lineHeight: 8.2, gray: 0.35 });
  }

  // Sumber data & status di bagian bawah
  const boxY = Math.max(y, ry) + 10;
  const boxH = Math.min(128, 526 - boxY);
  if (boxH > 55) {
    ctx.rect(leftX, boxY, DRAW.w - 12, boxH, { stroke: 0.35, width: 0.45, fill: 0.985 });
    ctx.text('SUMBER DATA & STATUS DOKUMEN', leftX + 8, boxY + 13, { size: 7, font: 'bold' });
    const rows = [
      ['Proyek', project?.name || '—'],
      ['Analisis', analysis ? `#${analysis.id} · ${dateLabel(analysis.completed_at || analysis.created_at)}` : 'belum ada'],
      ['Total RAB aktual', idr(meta.total_estimate)],
      ['Volume take-off', `${meta.volume_basis_count ?? 0} dari ${rab.lines?.length ?? 0} baris RAB memuat asal & rumus volume`],
      ['Kelengkapan baris', `${rab.counts?.complete ?? '—'} lengkap · ${rab.counts?.partial ?? '—'} parsial · ${rab.counts?.unavailable ?? '—'} belum dapat dihitung`],
      ['Status dokumen', 'SKEMATIK — wajib verifikasi arsitek/engineer'],
    ];
    rows.forEach(([key, value], index) => {
      const rowY = boxY + 27 + index * 14;
      if (rowY + 6 > boxY + boxH) return;
      ctx.text(key, leftX + 10, rowY, { size: 6.3, gray: 0.3 });
      ctx.text(ctx.truncate(String(value), DRAW.w - 194, 6.5, index === rows.length - 1 ? 'bold' : 'regular'), leftX + 112, rowY, {
        size: 6.5, font: index === rows.length - 1 ? 'bold' : 'regular',
      });
      ctx.line(leftX + 6, rowY + 4.5, leftX + DRAW.w - 18, rowY + 4.5, { width: 0.2, gray: 0.65 });
    });
  }

  drawBottomTitle(ctx, 'CATATAN & ASUMSI', null);
}

/* -------------------------------- Model -------------------------------- */

function computeModel({
  project,
  analysis = null,
  floors = [],
  generatedAt = new Date().toISOString(),
}) {
  const resolvedFloors = Array.isArray(floors) ? floors : [];
  const rab = analysis?.rab_estimate || {};
  const landArea = Number(project?.land_info?.area)
    || (Number(project?.land_info?.length) * Number(project?.land_info?.width)) || null;
  const floorFootprint = resolvedFloors[0]
    ? {
      width: Number(resolvedFloors[0].width_m) || null,
      depth: Number(resolvedFloors[0].depth_m) || null,
    }
    : null;
  const buildingArea = Number(rab.building_area)
    || (resolvedFloors.length
      ? resolvedFloors.reduce((sum, floor) => sum + ((Number(floor.width_m) || 0) * (Number(floor.depth_m) || 0)), 0)
      : null);
  const floorsCount = resolvedFloors.length || Number(project?.building_requirements?.floors) || 1;
  const ceiling = Number(resolvedFloors[0]?.ceiling_height_m) || Number(project?.building_requirements?.ceiling_height_m) || 3;
  const volumeLines = Array.isArray(rab.lines) ? rab.lines : [];
  const volumeByWbs = new Map();
  for (const line of volumeLines) {
    if (line?.wbs_code && !volumeByWbs.has(line.wbs_code)) volumeByWbs.set(line.wbs_code, line);
  }
  const volumeBasisCount = volumeLines.filter((line) => line?.volume_basis).length;

  return {
    project,
    analysis,
    floors: resolvedFloors,
    volumeByWbs,
    meta: {
      land_area: landArea,
      building_area: buildingArea,
      floors: floorsCount,
      footprint: floorFootprint,
      ceiling_height: ceiling,
      total_estimate: rab.total_estimate ?? rab.grand_total ?? null,
      volume_source: rab.volume_source || null,
      volume_lines: volumeLines.length,
      volume_basis_count: volumeBasisCount,
      generated_at: generatedAt,
      schematic: true,
      note: 'Gambar kerja skematik dari hasil perhitungan; wajib diverifikasi arsitek/engineer sebelum dipakai membangun.',
    },
  };
}

function sheetMetadata(model) {
  const { floors, meta } = model;
  const sheets = [
    { id: 'cover', type: 'cover', title: 'Daftar gambar & ringkasan proyek', description: 'Identitas proyek, ringkasan biaya RAB aktual, dan daftar lembar.' },
  ];
  floors.forEach((floor) => {
    sheets.push({
      id: `denah-lantai-${floor.floor_index}`,
      type: 'plan',
      floor_index: floor.floor_index,
      title: `Denah lantai ${floor.floor_index}`,
      description: `Tata letak ruang lantai ${floor.floor_index} (${fmt(floor.width_m)} × ${fmt(floor.depth_m)} m).`,
    });
  });
  if (floors.length) {
    [
      ['tampak-depan', 'Tampak depan', 'Tampak depan skematik dari lebar tapak dan jumlah lantai.'],
      ['tampak-belakang', 'Tampak belakang', 'Tampak belakang skematik.'],
      ['tampak-kiri', 'Tampak samping kiri', 'Tampak samping kiri skematik dari kedalaman tapak.'],
      ['tampak-kanan', 'Tampak samping kanan', 'Tampak samping kanan skematik dari kedalaman tapak.'],
      ['potongan-aa', 'Potongan A - A', 'Potongan memanjang skematik: lantai, plafon, dan pondasi skematik.'],
      ['potongan-bb', 'Potongan B - B', 'Potongan melintang skematik: lantai, plafon, dan pondasi skematik.'],
      ['rencana-atap', 'Rencana atap', 'Rencana atap skematik dari tapak bangunan.'],
    ].forEach(([id, title, description]) => sheets.push({ id, type: id.split('-')[0], title, description }));
  }
  sheets.push({
    id: 'perhitungan-volume',
    type: 'table',
    title: 'Perhitungan volume pekerjaan',
    description: 'Volume setiap baris RAB aktual beserta asal (basis) dan rumus volume take-off proyek.',
  });
  sheets.push({
    id: 'jadwal-volume',
    type: 'table',
    title: 'Jadwal volume pekerjaan',
    description: 'Daftar volume dan harga baris RAB aktual sebagai dasar gambar kerja.',
  });
  sheets.push({
    id: 'catatan',
    type: 'notes',
    title: 'Catatan & asumsi',
    description: 'Batas penggunaan gambar dan asumsi perhitungan.',
  });
  return sheets.map((sheet, index) => ({ ...sheet, sheet_no: `A-${String(index + 1).padStart(2, '0')}`, floors: meta.floors }));
}

export function buildDrawingSheets(input) {
  const model = computeModel(input);
  return {
    project_id: model.project?.id ?? null,
    project_name: model.project?.name || null,
    generated_at: model.meta.generated_at,
    meta: model.meta,
    sheets: sheetMetadata(model),
  };
}

function buildPageDescriptors(model) {
  const { floors, analysis } = model;
  const descriptors = [];
  descriptors.push({ kind: 'cover', title: 'Daftar gambar & ringkasan proyek', subtitle: 'Cover', scale: '—' });
  floors.forEach((floor) => {
    descriptors.push({
      kind: 'plan',
      floor,
      title: `Denah lantai ${floor.floor_index}`,
      subtitle: `Tapak ${fmt(floor.width_m)} × ${fmt(floor.depth_m)} m`,
      scale: null,
    });
  });
  if (floors.length) {
    [
      ['elevation', 'front', 'Tampak depan', 'Tampak depan'],
      ['elevation', 'back', 'Tampak belakang', 'Tampak belakang'],
      ['elevation', 'left', 'Tampak samping kiri', 'Tampak samping kiri'],
      ['elevation', 'right', 'Tampak samping kanan', 'Tampak samping kanan'],
      ['section', 'A', 'Potongan A - A', 'Potongan memanjang'],
      ['section', 'B', 'Potongan B - B', 'Potongan melintang'],
    ].forEach(([kind, view, title, subtitle]) => {
      descriptors.push({ kind, view, title, subtitle, scale: null });
    });
    descriptors.push({ kind: 'roof', title: 'Rencana atap', subtitle: 'Bentuk atap skematik', scale: null });
  }

  const { rows, total } = scheduleRows(analysis);
  const maxVolumeRows = 24;
  const volumeChunkCount = Math.max(1, Math.ceil(rows.length / maxVolumeRows));
  for (let part = 1; part <= volumeChunkCount; part += 1) {
    const startIndex = (part - 1) * maxVolumeRows;
    const slice = rows.slice(startIndex, part * maxVolumeRows);
    descriptors.push({
      kind: 'volume',
      rows: slice,
      part,
      totalParts: volumeChunkCount,
      startIndex,
      title: volumeChunkCount > 1
        ? `Perhitungan volume pekerjaan (${part}/${volumeChunkCount})`
        : 'Perhitungan volume pekerjaan',
      subtitle: `Bagian ${part} dari ${volumeChunkCount} · asal & rumus volume`,
      scale: '—',
    });
  }

  const maxRows = 31;
  const chunkCount = Math.max(1, Math.ceil(rows.length / maxRows));
  for (let part = 1; part <= chunkCount; part += 1) {
    const slice = rows.slice((part - 1) * maxRows, part * maxRows);
    descriptors.push({
      kind: 'schedule',
      rows: slice,
      total,
      part,
      totalParts: chunkCount,
      isLast: part === chunkCount,
      title: 'Jadwal volume pekerjaan',
      subtitle: chunkCount > 1 ? `Bagian ${part} dari ${chunkCount}` : 'Baris RAB aktual',
      scale: '—',
    });
  }
  descriptors.push({ kind: 'notes', title: 'Catatan & asumsi', subtitle: 'Batas penggunaan gambar', scale: '—' });
  return descriptors;
}

/** Render gambar kerja langsung sebagai berkas PDF vektor (tanpa HTML). */
export function renderDrawingsPdf(input) {
  const model = computeModel(input);
  const descriptors = buildPageDescriptors(model);
  const pageCount = descriptors.length;
  const pdf = createPdf({
    title: `Gambar Kerja - ${model.project?.name || 'Proyek'}`,
    subject: 'Gambar kerja teknis skematik',
    width: PAGE.width,
    height: PAGE.height,
    generatedAt: new Date(model.meta.generated_at),
  });

  descriptors.forEach((desc, index) => {
    pdf.addPage((ctx) => {
      const frame = {
        project: model.project,
        analysis: model.analysis,
        meta: model.meta,
        pageNumber: index + 1,
        pageCount,
        kind: desc.kind,
        title: desc.title,
        subtitle: desc.subtitle,
        scale: desc.scale || '—',
      };
      if (desc.kind === 'cover') {
        drawCover(ctx, frame, model, descriptors);
      } else if (desc.kind === 'plan') {
        drawFloorPlan(ctx, frame, model, desc.floor, index);
      } else if (desc.kind === 'elevation') {
        drawElevation(ctx, frame, model, model.floors, desc.view);
      } else if (desc.kind === 'section') {
        drawSection(ctx, frame, model, model.floors, desc.view);
      } else if (desc.kind === 'roof') {
        drawRoofPlan(ctx, frame, model, model.floors);
      } else if (desc.kind === 'volume') {
        drawVolumeCalculationPage(ctx, frame, model, desc.rows, desc.part, desc.totalParts, desc.startIndex);
      } else if (desc.kind === 'schedule') {
        drawSchedulePage(ctx, frame, model, desc.rows, desc.part, desc.totalParts, desc.isLast, desc.total);
      } else {
        drawNotesPage(ctx, frame, model);
      }
    });
  });

  return pdf.toBuffer();
}

export function drawingsExportFilename({ project }) {
  const slug = String(project?.name || 'proyek')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'proyek';
  return `Gambar-Kerja-${project.id}-${slug}.pdf`;
}

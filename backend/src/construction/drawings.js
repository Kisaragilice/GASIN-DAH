/**
 * Generator gambar kerja teknis (deterministik, monokrom) dari data proyek.
 *
 * Sumber data:
 * - denah 2D: `project_floors` (atau hasil `buildFloorPlans` bila belum ada)
 * - tampak/potongan: dimensi tapak, jumlah lantai, dan tinggi plafon proyek
 *
 * Keluaran utama adalah PDF vektor langsung (`renderDrawingsPdf`) bergaya
 * gambar rancangan (DED): kertas A4 landscape, kop gambar di kanan, dinding
 * terarsir, bukaan pintu/jendela skematik, dimensi berantai, as denah,
 * level lantai, dan daftar gambar. Gambar tetap SKEMATIK: tidak mengarang
 * detail struktur, tulangan, kusen detail, atau MEP yang tidak ada di data
 * proyek. Tabel volume/harga RAB tidak digambar di sini (ada di PDF RAB).
 */
import { createPdf, measureTextWidth } from '../export/pdf.js';
import { buildBuildingModel, facadeOpenings, roofProfile } from './building-model.js';

const PAGE = { width: 842, height: 595 };
const FRAME = { x: 20, y: 20, w: 802, h: 555 };
const TB = { x: 654, w: 168 };
const DRAW = { x: 30, y: 28, w: 612, h: 500 };
const CENTER_X = DRAW.x + DRAW.w / 2;
const TITLE_Y = 543;
const SCALE_Y = 555;

const EPS = 0.035;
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
  bedroom: 0.995,
  bathroom: 0.985,
  kitchen: 0.988,
  work: 0.996,
  circulation: 0.978,
  other: 0.993,
};

function fmt(value, digits = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return String(Number(num.toFixed(digits)));
}

function dateLabel(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return `${String(date.getDate()).padStart(2, '0')}-${String(date.getMonth() + 1).padStart(2, '0')}-${date.getFullYear()}`;
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(Number(value) * factor) / factor;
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

function sanitizeRooms(floor) {
  const width = Number(floor?.width_m) || 0;
  const depth = Number(floor?.depth_m) || 0;
  return (Array.isArray(floor?.rooms) ? floor.rooms : [])
    .map((room, index) => ({
      ...room,
      key: room.key || `room-${index}`,
      x: Number(room.x) || 0,
      y: Number(room.y) || 0,
      width: Number(room.width) || 0,
      depth: Number(room.depth) || 0,
      _index: index,
    }))
    .filter((room) => room.width > 0.05 && room.depth > 0.05
      && room.x >= -0.02 && room.y >= -0.02
      && room.x + room.width <= width + 0.08
      && room.y + room.depth <= depth + 0.08);
}

/* ------------------------------- Facilities ------------------------------- */

function drawDimensionHorizontal(ctx, x1, x2, y, label, { size = 5.6, extension = 4, tick = 3, gray = 0.15, textGray = 0 } = {}) {
  if (x2 - x1 < 2) return;
  ctx.line(x1, y - extension, x1, y + extension * 0.5, { width: 0.3, gray });
  ctx.line(x2, y - extension, x2, y + extension * 0.5, { width: 0.3, gray });
  ctx.line(x1, y, x2, y, { width: 0.35, gray });
  // Tick arsitek 45 derajat
  ctx.line(x1 - tick, y + tick, x1 + tick, y - tick, { width: 0.6, gray: 0 });
  ctx.line(x2 - tick, y + tick, x2 + tick, y - tick, { width: 0.6, gray: 0 });
  const text = String(label);
  const width = measureTextWidth(text, size, 'regular');
  const px = (x1 + x2) / 2;
  ctx.rect(px - width / 2 - 1.2, y - size - 0.6, width + 2.4, size + 0.8, { fill: 1 });
  ctx.text(text, px, y - 1.4, { size, align: 'center', gray: textGray });
}

function drawDimensionVertical(ctx, x, y1, y2, label, { size = 5.6, extension = 4, tick = 3, gray = 0.15, textGray = 0 } = {}) {
  if (y2 - y1 < 2) return;
  ctx.line(x - extension, y1, x + extension * 0.5, y1, { width: 0.3, gray });
  ctx.line(x - extension, y2, x + extension * 0.5, y2, { width: 0.3, gray });
  ctx.line(x, y1, x, y2, { width: 0.35, gray });
  ctx.line(x - tick, y1 + tick, x + tick, y1 - tick, { width: 0.6, gray: 0 });
  ctx.line(x - tick, y2 + tick, x + tick, y2 - tick, { width: 0.6, gray: 0 });
  const text = String(label);
  const my = (y1 + y2) / 2;
  const width = measureTextWidth(text, size, 'regular');
  // Label dibaca dari bawah ke atas (rotasi 90 derajat) dengan latar putih.
  ctx.rect(x - size / 2 - 0.6, my - width / 2 - 1.2, size + 0.8, width + 2.4, { fill: 1 });
  ctx.text(text, x + size * 0.35, my, { size, align: 'center', gray: textGray, rotate: 90 });
}

function drawAxisBubble(ctx, cx, cy, label, { radius = 8 } = {}) {
  ctx.circle(cx, cy, radius, { stroke: 0.2, width: 0.55, fill: 1 });
  ctx.text(String(label), cx, cy + 2.4, { size: 7, font: 'bold', align: 'center' });
}

function drawSectionBubble(ctx, cx, cy, label, radius = 6.5) {
  ctx.circle(cx, cy, radius, { stroke: 0.1, width: 0.7, fill: 1 });
  ctx.text(String(label), cx, cy + 2.2, { size: 6.4, font: 'bold', align: 'center' });
}

function drawScaleBar(ctx, x, y, scale) {
  const pt = ptPerMeter(scale);
  const segments = 5;
  const total = segments * pt;
  ctx.text(`SKALA 1 : ${scale}`, x, y - 4, { size: 6, font: 'bold' });
  for (let index = 0; index < segments; index += 1) {
    ctx.rect(x + index * pt, y, pt, 3.4, {
      fill: index % 2 === 0 ? 0.15 : 1,
      stroke: 0.15,
      width: 0.3,
    });
  }
  [0, 1, 2, 3, 4, 5].forEach((value) => {
    const tx = x + value * pt;
    ctx.line(tx, y, tx, y + 5, { width: 0.3 });
    ctx.text(String(value), tx, y + 10.5, { size: 5, align: 'center', gray: 0.1 });
  });
  ctx.text('m', x + total + 7, y + 10.5, { size: 5, gray: 0.1 });
  return total;
}

function drawNorthArrow(ctx, cx, cy, radius = 11) {
  ctx.circle(cx, cy, radius, { stroke: 0.15, width: 0.4, fill: 1 });
  ctx.line(cx, cy, cx, cy + radius - 2, { width: 0.5 });
  ctx.polygon([[cx, cy - radius + 1.5], [cx - 3.4, cy + 2.5], [cx, cy + 0.2]], { fill: 0, stroke: 0, width: 0.3 });
  ctx.polygon([[cx, cy - radius + 1.5], [cx + 3.4, cy + 2.5], [cx, cy + 0.2]], { fill: 1, stroke: 0.15, width: 0.3 });
  ctx.text('U', cx, cy + radius + 8, { size: 6, font: 'bold', align: 'center' });
}

function drawLevelMarker(ctx, x, y, label, { side = 'right', size = 5.6 } = {}) {
  const dir = side === 'right' ? 1 : -1;
  ctx.line(x, y, x + 20 * dir, y, { width: 0.35, gray: 0.1 });
  ctx.line(x + 20 * dir, y, x + 46 * dir, y, { width: 0.25, gray: 0.4, dash: [2, 1.5] });
  ctx.polygon([
    [x + 12 * dir, y],
    [x + 16 * dir, y - 3.6],
    [x + 20 * dir, y],
    [x + 16 * dir, y + 3.6],
  ], { fill: 0, stroke: 0, width: 0.3 });
  ctx.text(label, x + 22 * dir, y - 3.2, {
    size, align: side === 'right' ? 'left' : 'right', gray: 0,
  });
}

/** Pola ubin atap: baris horizontal + takik vertikal bergantian pada trapesium. */
function drawTileHatchTrapezoid(ctx, bl, tl, tr, br, { rowGap = 4.6, tileGap = 5.2 } = {}) {
  const yTop = Math.min(tl[1], tr[1]);
  const yBottom = Math.max(bl[1], br[1]);
  if (yBottom <= yTop + 2) return;
  const rows = Math.max(2, Math.floor((yBottom - yTop) / rowGap));
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    const y = lerp(yTop, yBottom, t);
    const xl = lerp(tl[0], bl[0], t);
    const xr = lerp(tr[0], br[0], t);
    if (row > 0 && row < rows) ctx.line(xl, y, xr, y, { width: 0.22, gray: 0.5 });
    if (row < rows) {
      const nextY = lerp(yTop, yBottom, (row + 1) / rows);
      const nextXl = lerp(tl[0], bl[0], (row + 1) / rows);
      const nextXr = lerp(tr[0], br[0], (row + 1) / rows);
      const width = Math.min(xr - xl, nextXr - nextXl);
      const count = Math.max(2, Math.floor(width / tileGap));
      const offset = row % 2 === 0 ? 0.5 : 0;
      for (let col = 0; col <= count; col += 1) {
        const u = (col + offset) / count;
        if (u <= 0.02 || u >= 0.98) continue;
        const x = lerp(xl, xr, u);
        const xn = lerp(nextXl, nextXr, u);
        ctx.line(x, y, xn, nextY, { width: 0.18, gray: 0.55 });
      }
    }
  }
}

/** Pola dinding bata ringan (garis horizontal tipis) di dalam bidang. */
function drawMasonryHatch(ctx, x, y, w, h, { gap = 6, gray = 0.82, width = 0.18 } = {}) {
  for (let yy = y + gap; yy < y + h - 0.5; yy += gap) {
    ctx.line(x + 0.5, yy, x + w - 0.5, yy, { width, gray });
  }
}

function drawSalmonBlockHatch(ctx, x, y, w, h, { spacing = 3.2, gray = 0.55, width = 0.22, cross = false } = {}) {
  ctx.hatchRect(x, y, w, h, { spacing, gray, width, slope: 1 });
  if (cross) ctx.hatchRect(x, y, w, h, { spacing, gray, width, slope: -1 });
}

/* ------------------------------- Title block ------------------------------- */

function drawSheet(ctx, {
  project, meta, pageNumber, pageCount, title, subtitle, scale, notes = null,
}) {
  ctx.rect(0, 0, PAGE.width, PAGE.height, { fill: 1 });
  ctx.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, { stroke: 0, width: 1.4 });
  ctx.line(TB.x, FRAME.y, TB.x, FRAME.y + FRAME.h, { width: 1.2 });

  const x0 = TB.x;
  const x1 = TB.x + TB.w;
  const pad = 6;
  const hline = (y, width = 0.5) => ctx.line(x0, y, x1, y, { width });
  const label = (text, x, y) => ctx.text(text, x, y, { size: 5, gray: 0.35, font: 'bold' });
  const sheetCode = `A-${String(pageNumber).padStart(2, '0')}`;

  // 1. Header
  ctx.text('GAMBAR KERJA', x0 + TB.w / 2, 48, { size: 14.5, font: 'bold', align: 'center' });
  ctx.text('DOKUMEN TEKNIS SKEMATIK', x0 + TB.w / 2, 61, { size: 5.5, align: 'center', gray: 0.35 });
  ctx.text('RUMAH TUMBUH AI', x0 + TB.w / 2, 72, { size: 5.4, font: 'bold', align: 'center', gray: 0.35 });
  hline(80, 0.8);

  // 2. Proyek & lokasi
  label('PROYEK', x0 + pad, 92);
  const projectName = project?.name || '—';
  const nameLines = ctx.wrapLines(projectName, TB.w - pad * 2, 7.6, 'bold').slice(0, 2);
  nameLines.forEach((line, index) => ctx.text(line, x0 + pad, 103 + index * 9.4, { size: 7.6, font: 'bold' }));
  const afterName = 103 + nameLines.length * 9.4;
  label('LOKASI', x0 + pad, afterName + 4);
  const location = project?.location || project?.land_info?.location || '—';
  const locLines = ctx.wrapLines(location, TB.w - pad * 2, 6.4).slice(0, 2);
  locLines.forEach((line, index) => ctx.text(line, x0 + pad, afterName + 15 + index * 8, { size: 6.4 }));
  const rowY = 152;
  hline(rowY - 11, 0.3);
  label('JENIS BANGUNAN', x0 + pad, rowY);
  label('JUMLAH LANTAI', x0 + TB.w / 2 + 2, rowY);
  ctx.line(x0 + TB.w / 2, rowY - 6, x0 + TB.w / 2, 176, { width: 0.3 });
  const buildingType = project?.building_requirements?.building_type || project?.building_type || '—';
  ctx.text(ctx.truncate(String(buildingType), TB.w / 2 - pad - 2, 6.8, 'bold'), x0 + pad, rowY + 9.5, { size: 6.8, font: 'bold' });
  ctx.text(`${meta.floors || 1} lantai`, x0 + TB.w / 2 + 4, rowY + 9.5, { size: 6.8, font: 'bold' });
  hline(180, 0.8);

  // 3. Judul gambar
  label('JUDUL GAMBAR', x0 + pad, 192);
  const titleLines = ctx.wrapLines(String(title || '—').toUpperCase(), TB.w - pad * 2, 9.8, 'bold').slice(0, 2);
  titleLines.forEach((line, index) => {
    ctx.text(line, x0 + pad, 207 + index * 12.5, { size: 9.8, font: 'bold' });
  });
  const subY = 207 + titleLines.length * 12.5 + 2;
  ctx.text(ctx.truncate(subtitle || '', TB.w - pad * 2, 5.9), x0 + pad, subY, { size: 5.9, gray: 0.35 });
  hline(252, 0.8);

  // 4. Skala & kode lembar
  const colL = x0 + pad;
  const colR = x0 + TB.w / 2 + pad;
  ctx.line(x0 + TB.w / 2, 252, x0 + TB.w / 2, 294, { width: 0.3 });
  label('SKALA', colL, 264);
  ctx.text(String(scale || '—'), colL, 277, { size: 8.4, font: 'bold' });
  label('KODE LEMBAR', colR, 264);
  ctx.text(sheetCode, colR, 277, { size: 8.4, font: 'bold' });
  hline(282, 0.3);
  label('NO. GAMBAR', colL, 294);
  ctx.text(String(pageNumber).padStart(2, '0'), colL, 307, { size: 7.4, font: 'bold' });
  label('HALAMAN', colR, 294);
  ctx.text(`${pageNumber} / ${pageCount}`, colR, 307, { size: 7.4, font: 'bold' });
  hline(316, 0.8);

  // 5. Catatan
  label('CATATAN', colL, 328);
  const defaultNotes = [
    'Gambar skematik dari data proyek.',
    'Tabel volume dan biaya ada di PDF RAB.',
    'Bukan gambar konstruksi: detail struktur, tulangan, kusen, MEP,',
    'dan dimensi arsitek belum dihitung.',
    'Wajib diverifikasi arsitek/engineer sebelum membangun.',
  ];
  const noteLines = (notes || defaultNotes).flatMap((line) => ctx.wrapLines(line, TB.w - pad * 2 - 2, 5.1)).slice(0, 12);
  noteLines.forEach((line, index) => {
    ctx.text(line, colL, 339 + index * 6.5, { size: 5.1, gray: 0.15 });
  });
  hline(426, 0.8);

  // 6. Tanda tangan
  ['DIGAMBAR', 'DIPERIKSA', 'DISETUJUI'].forEach((role, index) => {
    const y = 426 + index * 19;
    if (index > 0) hline(y, 0.25);
    label(role, colL, y + 8);
    const roleWidth = measureTextWidth(role, 5, 'bold');
    ctx.line(colL + roleWidth + 6, y + 10, x1 - pad, y + 10, { width: 0.3, gray: 0.55 });
  });
  hline(483, 0.8);

  // 7. Revisi & footer
  label('CATATAN REVISI', colL, 495);
  ctx.line(colL, 510, x1 - 2, 510, { width: 0.3 });
  ctx.text('NO', colL + 2, 507, { size: 4.8, font: 'bold', gray: 0.35 });
  ctx.text('URAIAN', colL + 18, 507, { size: 4.8, font: 'bold', gray: 0.35 });
  ctx.text('TANGGAL', x1 - pad, 507, { size: 4.8, font: 'bold', gray: 0.35, align: 'right' });
  ctx.line(colL, 527, x1 - 2, 527, { width: 0.22, gray: 0.55 });
  ctx.line(colL, 544, x1 - 2, 544, { width: 0.22, gray: 0.55 });
  ctx.line(colL, 558, x1 - 2, 558, { width: 0.5 });
  ctx.text('DOKUMEN DIHASILKAN OTOMATIS', x0 + TB.w / 2, 567, { size: 4.8, align: 'center', gray: 0.4 });
  ctx.text(`Dicetak ${dateLabel(meta.generated_at)}`, colL, 537, { size: 5, gray: 0.45 });
}

function drawBottomTitle(ctx, title, scale) {
  ctx.line(CENTER_X - 118, TITLE_Y - 12, CENTER_X + 118, TITLE_Y - 12, { width: 0.4, gray: 0.35 });
  ctx.text(String(title || '').toUpperCase(), CENTER_X, TITLE_Y, { size: 10.2, font: 'bold', align: 'center' });
  ctx.line(CENTER_X - 92, TITLE_Y + 4.5, CENTER_X + 92, TITLE_Y + 4.5, { width: 0.55 });
  if (scale) ctx.text(`SKALA 1 : ${scale}`, CENTER_X, SCALE_Y, { size: 6.8, align: 'center', gray: 0.1 });
}

function drawAreaHeading(ctx, title, subtitle = '') {
  ctx.text(title, DRAW.x + 4, DRAW.y + 11, { size: 8.4, font: 'bold' });
  if (subtitle) {
    const titleWidth = measureTextWidth(title, 8.4, 'bold');
    const maxWidth = Math.max(80, DRAW.w - 16 - titleWidth);
    const text = ctx.truncate(subtitle, maxWidth, 5.8);
    ctx.text(text, DRAW.x + DRAW.w - 4, DRAW.y + 11, { size: 5.8, gray: 0.4, align: 'right' });
  }
  ctx.line(DRAW.x + 2, DRAW.y + 17, DRAW.x + DRAW.w - 2, DRAW.y + 17, { width: 0.5, gray: 0.2 });
}

/* --------------------------------- Cover --------------------------------- */

function symbolLegend(ctx, x, y, w) {
  ctx.text('KETERANGAN SIMBOL GAMBAR', x, y, { size: 6.6, font: 'bold' });
  y += 5;
  ctx.line(x, y, x + w, y, { width: 0.5 });
  y += 12;
  const rows = [
    ['wall', 'Dinding (terarsir)'],
    ['window', 'Jendela / bukaan cahaya'],
    ['door', 'Pintu (arah bukaan skematik)'],
    ['axis', 'As denah / grid ruang'],
    ['dim', 'Dimensi (satuan meter)'],
    ['level', 'Level / elevasi lantai'],
  ];
  rows.forEach(([kind, label], index) => {
    const cy = y + index * 15;
    if (kind === 'wall') {
      ctx.rect(x, cy - 3, 28, 5, { fill: 0.82, stroke: 0.15, width: 0.35 });
      ctx.hatchRect(x, cy - 3, 28, 5, { spacing: 2.4, gray: 0.15, width: 0.18 });
    } else if (kind === 'window') {
      ctx.rect(x, cy - 3.5, 28, 7, { stroke: 0.1, width: 0.4, fill: 1 });
      ctx.line(x + 2, cy - 1.2, x + 26, cy - 1.2, { width: 0.35, gray: 0.3 });
      ctx.line(x + 2, cy + 1.2, x + 26, cy + 1.2, { width: 0.35, gray: 0.3 });
      ctx.line(x + 14, cy - 3.5, x + 14, cy + 3.5, { width: 0.3, gray: 0.35 });
    } else if (kind === 'door') {
      ctx.line(x + 2, cy + 3, x + 2, cy - 5, { width: 0.6 });
      ctx.arc(x + 2, cy + 3, 8, -Math.PI / 2, 0, { width: 0.35, gray: 0.25 });
      ctx.line(x + 2, cy + 3, x + 10, cy + 3, { width: 0.35, gray: 0.35, dash: [1.5, 1.2] });
    } else if (kind === 'axis') {
      drawAxisBubble(ctx, x + 14, cy, 'A', { radius: 6.4 });
    } else if (kind === 'dim') {
      ctx.line(x, cy, x + 28, cy, { width: 0.35, gray: 0.15 });
      ctx.line(x, cy - 4, x, cy + 2, { width: 0.3, gray: 0.15 });
      ctx.line(x + 28, cy - 4, x + 28, cy + 2, { width: 0.3, gray: 0.15 });
      ctx.line(x + 10, cy + 2.5, x + 15, cy - 4.5, { width: 0.5 });
      ctx.line(x + 22, cy + 2.5, x + 27, cy - 4.5, { width: 0.5 });
      ctx.text('3.00', x + 14, cy - 2, { size: 4.6, align: 'center' });
    } else {
      drawLevelMarker(ctx, x + 2, cy, '±0.00', { side: 'right', size: 4.8 });
    }
    ctx.text(label, x + 36, cy + 2, { size: 5.6, gray: 0.2 });
  });
  ctx.rect(x - 5, y - 12, w + 10, rows.length * 15 + 16, { stroke: 0.35, width: 0.4 });
}

function descriptorScale(model, desc) {
  const { floors } = model;
  const base = floors[0] || {};
  const width = Number(base.width_m) || 10;
  const depth = Number(base.depth_m) || 8;
  if (desc.kind === 'plan') {
    return `1 : ${chooseScale({ spanWidth: Number(desc.floor?.width_m) || width, spanHeight: Number(desc.floor?.depth_m) || depth, maxWidth: 472, maxHeight: 356 })}`;
  }
  const roofH = Number(model.meta.roof_height) || Math.max(1.2, Math.min(3.2, Math.min(width, depth) * 0.22));
  // Rumus skala di bawah harus sama persis dengan fungsi gambar tiap lembar
  // agar daftar gambar di cover tidak berbeda dari kop lembar.
  if (desc.kind === 'elevation') {
    const span = desc.view === 'front' || desc.view === 'back' ? width : depth;
    const levels = floorLevels(floors);
    const totalHeight = model.meta.total_height || levels[levels.length - 1] || 3;
    return `1 : ${chooseScale({ spanWidth: span + 1.4, spanHeight: totalHeight + roofH + 2.0, maxWidth: 476, maxHeight: 366 })}`;
  }
  if (desc.kind === 'section') {
    const span = desc.view === 'A' ? width : depth;
    const levels = floorLevels(floors);
    const totalHeight = model.meta.total_height || levels[levels.length - 1] || 3;
    return `1 : ${chooseScale({ spanWidth: span + 1.2, spanHeight: totalHeight + roofH + 2.0, maxWidth: 468, maxHeight: 358 })}`;
  }
  if (desc.kind === 'roof') {
    return `1 : ${chooseScale({ spanWidth: width + 2.2, spanHeight: depth + 2.2, maxWidth: 470, maxHeight: 320 })}`;
  }
  if (desc.kind === 'foundation' || desc.kind === 'structure') {
    return `1 : ${chooseScale({ spanWidth: width + 2, spanHeight: depth + 2, maxWidth: 462, maxHeight: 324 })}`;
  }
  if (desc.kind === 'roof-frame') {
    return `1 : ${chooseScale({ spanWidth: width + 2.2, spanHeight: depth + 2.2, maxWidth: 462, maxHeight: 324 })}`;
  }
  return desc.scale || '—';
}

function drawCover(ctx, frame, model, descriptors) {
  drawSheet(ctx, frame);
  const { project, meta, analysis } = model;
  // Lengkapi skala tiap lembar agar daftar gambar mudah dibaca.
  descriptors = descriptors.map((desc) => ({ ...desc, scale: descriptorScale(model, desc) }));
  ctx.text('DAFTAR GAMBAR & INFORMASI PROYEK', DRAW.x + 4, DRAW.y + 20, { size: 11, font: 'bold' });
  ctx.line(DRAW.x + 2, DRAW.y + 26, DRAW.x + DRAW.w - 2, DRAW.y + 26, { width: 0.6 });
  ctx.text(`Dibuat ${dateLabel(meta.generated_at)}`, DRAW.x + DRAW.w - 4, DRAW.y + 20, { size: 6, gray: 0.35, align: 'right' });

  const leftX = DRAW.x + 8;
  const leftW = 262;
  const rightX = DRAW.x + 292;
  const rightW = DRAW.w - 300;
  let y = DRAW.y + 42;

  ctx.text('IDENTITAS PROYEK', leftX, y, { size: 7.6, font: 'bold' });
  y += 7;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.55 });
  const identity = [
    ['Nama proyek', project?.name || '—'],
    ['Lokasi', project?.location || project?.land_info?.location || '—'],
    ['Jenis bangunan', project?.building_requirements?.building_type || project?.building_type || '—'],
    ['Jumlah lantai', `${meta.floors || 1} lantai`],
    ['Luas lahan', meta.land_area ? `${fmt(meta.land_area, 2)} m²` : '—'],
    ['Luas bangunan', meta.building_area ? `${fmt(meta.building_area, 2)} m²` : '—'],
    ['Tapak denah', meta.footprint ? `${fmt(meta.footprint.width, 2)} × ${fmt(meta.footprint.depth, 2)} m` : '—'],
    ['Tinggi plafon', meta.ceiling_height ? `${fmt(meta.ceiling_height, 2)} m` : '—'],
    ['Analisis terakhir', analysis ? `#${analysis.id} · ${dateLabel(analysis.completed_at || analysis.created_at)}` : 'belum ada'],
    ['Basis gambar', model.meta.schematic === false ? 'Model + record engineering (hasil desain)' : 'Denah tersimpan/kustomisasi (satu model)'],
    ['Record engineering', model.validation?.engineering_record?.present
      ? `rev ${model.validation.engineering_record.revision ?? '—'} · ${model.validation.engineering_record.stale ? 'STALE' : (model.validation.engineering_record.applied ? 'diterapkan' : 'tidak diterapkan')}`
      : 'belum ada'],
    ['Status dokumen', model.validation?.document_status || 'SKEMATIK — BUKAN DED'],
  ];
  y += 5;
  identity.forEach(([key, value], index) => {
    if (index % 2 === 0) ctx.rect(leftX, y, leftW, 17, { fill: 0.965 });
    ctx.text(key, leftX + 4, y + 11.2, { size: 5.9, gray: 0.3 });
    ctx.text(ctx.truncate(String(value), leftW - 100, 6.4, 'bold'), leftX + 92, y + 11.2, { size: 6.4, font: 'bold' });
    ctx.line(leftX, y + 17, leftX + leftW, y + 17, { width: 0.22, gray: 0.6 });
    y += 17;
  });

  y += 14;
  ctx.text('BATAS PENGGUNAAN', leftX, y, { size: 7.6, font: 'bold' });
  y += 7;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.55 });
  y = ctx.paragraph(
    'Gambar kerja ini berisi denah, tampak, potongan, rencana atap, dan catatan teknis. '
    + 'Seluruh angka volume pekerjaan, harga, dan rekapitulasi biaya berada di dokumen RAB terpisah, bukan di gambar kerja.',
    leftX, y + 12, leftW, { size: 6, lineHeight: 7.8, gray: 0.15 },
  );
  y = ctx.paragraph(meta.note, leftX, y + 5, leftW, { size: 6, lineHeight: 7.8, gray: 0.15 });
  void y;

  // Daftar gambar
  let ry = DRAW.y + 42;
  ctx.text('DAFTAR LEMBAR GAMBAR', rightX, ry, { size: 7.6, font: 'bold' });
  ry += 7;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.55 });
  ry += 5;
  const cols = [
    { label: 'KODE', x: rightX + 4, w: 28 },
    { label: 'JUDUL LEMBAR', x: rightX + 36, w: rightW - 84 },
    { label: 'SKALA', x: rightX + rightW - 4, w: 44, align: 'right' },
  ];
  ctx.rect(rightX, ry, rightW, 15, { fill: 0.88, stroke: 0.2, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x, ry + 10.2, { size: 5.4, font: 'bold', align: col.align || 'left' }));
  ry += 15;
  const rowH = Math.min(15.5, Math.max(9.2, 300 / Math.max(descriptors.length, 1)));
  descriptors.forEach((desc, index) => {
    if (index % 2 === 1) ctx.rect(rightX, ry, rightW, rowH, { fill: 0.97 });
    ctx.text(`A-${String(index + 1).padStart(2, '0')}`, cols[0].x, ry + rowH - 3.8, { size: 5.8, font: 'bold' });
    ctx.text(ctx.truncate(desc.title, cols[1].w, 6), cols[1].x, ry + rowH - 3.8, { size: 6 });
    ctx.text(desc.scale || '—', cols[2].x, ry + rowH - 3.8, { size: 5.8, align: 'right', gray: 0.3 });
    ctx.line(rightX, ry + rowH, rightX + rightW, ry + rowH, { width: 0.22, gray: 0.6 });
    ry += rowH;
  });
  ctx.rect(rightX, DRAW.y + 42, rightW, ry - (DRAW.y + 42), { stroke: 0.2, width: 0.45 });

  // Legenda simbol di kiri bawah
  symbolLegend(ctx, leftX, Math.max(y + 26, 390), leftW);
}

/* --------------------------------- Plan ---------------------------------- */

function collectWallSegments(rooms, width, depth) {
  const intervals = new Map();
  const add = (orient, coord, a, b) => {
    if (b - a < 0.05) return;
    const c = round(coord, 2);
    const key = `${orient}:${c}`;
    if (!intervals.has(key)) intervals.set(key, { orient, coord: c, list: [] });
    intervals.get(key).list.push([round(Math.min(a, b), 2), round(Math.max(a, b), 2)]);
  };
  for (const room of rooms) {
    add('h', room.y, room.x, room.x + room.width);
    add('h', room.y + room.depth, room.x, room.x + room.width);
    add('v', room.x, room.y, room.y + room.depth);
    add('v', room.x + room.width, room.y, room.y + room.depth);
  }
  const segments = [];
  for (const group of intervals.values()) {
    group.list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let current = null;
    for (const pair of group.list) {
      if (!current) current = [...pair];
      else if (pair[0] <= current[1] + 0.03) current[1] = Math.max(current[1], pair[1]);
      else {
        segments.push({ orient: group.orient, coord: group.coord, a: current[0], b: current[1] });
        current = [...pair];
      }
    }
    if (current) segments.push({ orient: group.orient, coord: group.coord, a: current[0], b: current[1] });
  }
  return segments.map((segment) => {
    const exterior = segment.orient === 'h'
      ? (Math.abs(segment.coord) < 0.02 || Math.abs(segment.coord - depth) < 0.02)
      : (Math.abs(segment.coord) < 0.02 || Math.abs(segment.coord - width) < 0.02);
    return { ...segment, exterior };
  });
}

function collectOpenings(rooms, width, depth, walls) {
  const doors = [];
  const windows = [];
  const doorKey = (orient, coord) => `${orient}:${round(coord, 2)}`;
  const doorCount = new Map();

  const pushDoor = (orient, coord, center, w, exterior = false, swing = 1) => {
    const key = doorKey(orient, coord);
    const existing = doors.filter((d) => d.orient === orient && Math.abs(d.coord - coord) < 0.03);
    if (existing.some((d) => Math.abs(d.center - center) < (d.width + w) / 2 + 0.15)) return false;
    if ((doorCount.get(key) || 0) >= (exterior ? 1 : 2)) return false;
    doors.push({ orient, coord, center, width: w, exterior, swing });
    doorCount.set(key, (doorCount.get(key) || 0) + 1);
    return true;
  };

  // Pintu masuk dari ruang sirkulasi / ruang pertama di sisi depan (bawah).
  const entryCandidates = rooms.filter((room) => room.category === 'circulation');
  const entryRooms = entryCandidates.length ? entryCandidates : rooms.slice(0, 1);
  for (const room of entryRooms) {
    const bottom = Math.abs(room.y + room.depth - depth) < 0.05;
    if (bottom && room.width >= 1.1) {
      pushDoor('h', depth, room.x + room.width / 2, Math.min(1.05, room.width * 0.55), true, -1);
    }
  }

  // Pintu antar-ruang: utamakan pasangan sirkulasi <-> ruang lain.
  const hasDoor = new Set();
  const pairs = [];
  for (let i = 0; i < rooms.length; i += 1) {
    for (let j = i + 1; j < rooms.length; j += 1) {
      const a = rooms[i];
      const b = rooms[j];
      const aCirc = a.category === 'circulation';
      const bCirc = b.category === 'circulation';
      if (!aCirc && !bCirc) continue;
      // Sentuh vertikal (sisi kiri/kanan)
      if (Math.abs(a.x + a.width - b.x) < 0.05 || Math.abs(b.x + b.width - a.x) < 0.05) {
        const coord = Math.abs(a.x + a.width - b.x) < 0.05 ? a.x + a.width : b.x + b.width;
        const lo = Math.max(a.y, b.y);
        const hi = Math.min(a.y + a.depth, b.y + b.depth);
        if (hi - lo >= 0.95) pairs.push({ orient: 'v', coord, center: (lo + hi) / 2, roomA: a, roomB: b });
      }
      if (Math.abs(a.y + a.depth - b.y) < 0.05 || Math.abs(b.y + b.depth - a.y) < 0.05) {
        const coord = Math.abs(a.y + a.depth - b.y) < 0.05 ? a.y + a.depth : b.y + b.depth;
        const lo = Math.max(a.x, b.x);
        const hi = Math.min(a.x + a.width, b.x + b.width);
        if (hi - lo >= 0.95) pairs.push({ orient: 'h', coord, center: (lo + hi) / 2, roomA: a, roomB: b });
      }
    }
  }
  for (const pair of pairs) {
    const target = pair.roomA.category === 'circulation' ? pair.roomB : pair.roomA;
    const id = target.key;
    if (hasDoor.has(id)) continue;
    if (pushDoor(pair.orient, pair.coord, pair.center, 0.9, false, 1)) {
      hasDoor.add(id);
    }
  }

  // Jendela pada sisi luar tiap ruang non-sirkulasi.
  for (const room of rooms) {
    if (room.category === 'circulation') continue;
    const edges = [
      { orient: 'h', coord: room.y, a: room.x, b: room.x + room.width, side: 'top' },
      { orient: 'h', coord: room.y + room.depth, a: room.x, b: room.x + room.width, side: 'bottom' },
      { orient: 'v', coord: room.x, a: room.y, b: room.y + room.depth, side: 'left' },
      { orient: 'v', coord: room.x + room.width, a: room.y, b: room.y + room.depth, side: 'right' },
    ];
    for (const edge of edges) {
      const onBoundary = edge.orient === 'h'
        ? (Math.abs(edge.coord) < 0.03 || Math.abs(edge.coord - depth) < 0.03)
        : (Math.abs(edge.coord) < 0.03 || Math.abs(edge.coord - width) < 0.03);
      if (!onBoundary) continue;
      const length = edge.b - edge.a;
      if (length < 1.5) continue;
      const w = Math.min(1.5, Math.max(0.85, length * 0.42));
      if (w > length - 0.5) continue;
      const center = (edge.a + edge.b) / 2;
      const conflict = doors.some((d) => d.orient === edge.orient
        && Math.abs(d.coord - edge.coord) < 0.03
        && Math.abs(d.center - center) < (d.width + w) / 2 + 0.2);
      if (conflict) continue;
      windows.push({ orient: edge.orient, coord: edge.coord, center, width: w });
    }
  }
  void walls;
  return { doors, windows };
}

function drawPlanOpenings(ctx, plan, openings, pt, ox, oy) {
  const { width, depth } = plan;
  // Jendela dulu, lalu pintu menimpanya bila perlu.
  for (const win of openings.windows) {
    const wPx = win.width * pt;
    const wallT = Math.max(3.4, 0.18 * pt);
    if (win.orient === 'h') {
      const cx = ox + win.center * pt;
      const cy = oy + win.coord * pt;
      ctx.rect(cx - wPx / 2, cy - wallT / 2 - 0.5, wPx, wallT + 1, { fill: 1, stroke: 0, width: 0.2 });
      ctx.rect(cx - wPx / 2, cy - wallT / 2, wPx, wallT, { stroke: 0.1, width: 0.45 });
      ctx.line(cx - wPx / 2, cy - wallT * 0.22, cx + wPx / 2, cy - wallT * 0.22, { width: 0.3, gray: 0.15 });
      ctx.line(cx - wPx / 2, cy + wallT * 0.22, cx + wPx / 2, cy + wallT * 0.22, { width: 0.3, gray: 0.15 });
      ctx.line(cx - wPx / 2, cy, cx + wPx / 2, cy, { width: 0.25, gray: 0.45 });
      ctx.line(cx - wPx / 2, cy - wallT / 2 - 1.6, cx - wPx / 2, cy + wallT / 2 + 1.6, { width: 0.35 });
      ctx.line(cx + wPx / 2, cy - wallT / 2 - 1.6, cx + wPx / 2, cy + wallT / 2 + 1.6, { width: 0.35 });
      const panes = Math.max(2, Math.round(win.width / 0.65));
      for (let index = 1; index < panes; index += 1) {
        const px = cx - wPx / 2 + (wPx * index) / panes;
        ctx.line(px, cy - wallT * 0.22, px, cy + wallT * 0.22, { width: 0.25, gray: 0.25 });
      }
    } else {
      const cx = ox + win.coord * pt;
      const cy = oy + win.center * pt;
      ctx.rect(cx - wallT / 2 - 0.5, cy - wPx / 2, wallT + 1, wPx, { fill: 1, stroke: 0, width: 0.2 });
      ctx.rect(cx - wallT / 2, cy - wPx / 2, wallT, wPx, { stroke: 0.1, width: 0.45 });
      ctx.line(cx - wallT * 0.22, cy - wPx / 2, cx - wallT * 0.22, cy + wPx / 2, { width: 0.3, gray: 0.15 });
      ctx.line(cx + wallT * 0.22, cy - wPx / 2, cx + wallT * 0.22, cy + wPx / 2, { width: 0.3, gray: 0.15 });
      ctx.line(cx, cy - wPx / 2, cx, cy + wPx / 2, { width: 0.25, gray: 0.45 });
      ctx.line(cx - wallT / 2 - 1.6, cy - wPx / 2, cx + wallT / 2 + 1.6, cy - wPx / 2, { width: 0.35 });
      ctx.line(cx - wallT / 2 - 1.6, cy + wPx / 2, cx + wallT / 2 + 1.6, cy + wPx / 2, { width: 0.35 });
      const panes = Math.max(2, Math.round(win.width / 0.65));
      for (let index = 1; index < panes; index += 1) {
        const py = cy - wPx / 2 + (wPx * index) / panes;
        ctx.line(cx - wallT * 0.22, py, cx + wallT * 0.22, py, { width: 0.25, gray: 0.25 });
      }
    }
  }

  for (const door of openings.doors) {
    const wPx = door.width * pt;
    const wallT = Math.max(3.4, 0.18 * pt);
    if (door.orient === 'h') {
      const cx = ox + door.center * pt;
      const cy = oy + door.coord * pt;
      ctx.rect(cx - wPx / 2, cy - wallT / 2 - 0.5, wPx, wallT + 1, { fill: 1, stroke: 0, width: 0.2 });
      // daun pintu terbuka 90 derajat + busur bukaan
      const hingeX = cx - wPx / 2;
      const up = door.coord < depth / 2 ? 1 : -1;
      const openY = cy + up * wPx * 0.92;
      ctx.line(hingeX, cy, hingeX, openY, { width: 0.65 });
      ctx.line(hingeX, cy, hingeX + wPx * 0.15, cy, { width: 0.35, gray: 0.3 });
      const start = 0;
      const end = up > 0 ? Math.PI / 2 : -Math.PI / 2;
      ctx.arc(hingeX, cy, wPx * 0.92, start, end, { width: 0.3, gray: 0.35 });
    } else {
      const cx = ox + door.coord * pt;
      const cy = oy + door.center * pt;
      ctx.rect(cx - wallT / 2 - 0.5, cy - wPx / 2, wallT + 1, wPx, { fill: 1, stroke: 0, width: 0.2 });
      const hingeY = cy - wPx / 2;
      const right = door.coord < width / 2 ? 1 : -1;
      const openX = cx + right * wPx * 0.92;
      ctx.line(cx, hingeY, openX, hingeY, { width: 0.65 });
      const start = right > 0 ? 0 : Math.PI;
      const end = start + (right > 0 ? Math.PI / 2 : -Math.PI / 2);
      ctx.arc(cx, hingeY, wPx * 0.92, start, end, { width: 0.3, gray: 0.35 });
    }
  }
}

function drawFloorPlan(ctx, frame, model, floor, index) {
  const { project } = model;
  const width = Number(floor?.width_m) || 0;
  const depth = Number(floor?.depth_m) || 0;
  const rooms = Array.isArray(floor?.rooms) ? floor.rooms : sanitizeRooms(floor);
  const floorLabel = `DENAH LANTAI ${floor?.floor_index ?? index + 1}`;

  if (!width || !depth) {
    drawSheet(ctx, { ...frame, title: floorLabel, subtitle: 'Dimensi tapak belum tersedia', scale: '—' });
    drawAreaHeading(ctx, floorLabel, project?.name || '');
    ctx.text('Dimensi tapak belum tersedia; denah tidak dapat digambar.', CENTER_X, 260, { size: 10, align: 'center' });
    drawBottomTitle(ctx, floorLabel, '—');
    return;
  }

  const bounds = { x1: 94, x2: 566, y1: 92, y2: 448 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({ spanWidth: width, spanHeight: depth, maxWidth: maxW, maxHeight: maxH });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (maxW - planW) / 2;
  const oy = bounds.y1 + (maxH - planD) / 2;

  drawSheet(ctx, {
    ...frame,
    title: floorLabel,
    subtitle: `Tata letak ruang · ${fmt(width)} × ${fmt(depth)} m${floor?.is_custom ? ' · kustom' : ''}`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(
    ctx,
    floorLabel,
    `${project?.name || ''} · tapak ${fmt(width)} × ${fmt(depth)} m · luas ${fmt(width * depth, 2)} m²`,
  );

  // Latar tapak & bidang ruang
  ctx.rect(ox, oy, planW, planD, { fill: 1, stroke: 0, width: 1.5 });
  rooms.forEach((room) => {
    const fill = CATEGORY_FILL[room.category] ?? CATEGORY_FILL.other;
    ctx.rect(
      ox + room.x * pt,
      oy + room.y * pt,
      room.width * pt,
      room.depth * pt,
      { fill, stroke: 0, width: 0.3 },
    );
  });

  // Tangga: beri garis anak tangga skematik (arah naik/turun belum dihitung).
  rooms.filter((room) => /tangga|stair/i.test(`${room.label || ''} ${room.key || ''}`)).forEach((room) => {
    const rx = ox + room.x * pt;
    const ry = oy + room.y * pt;
    const rw = room.width * pt;
    const rd = room.depth * pt;
    const steps = Math.max(4, Math.floor(Math.min(rw, rd) / 7));
    for (let step = 1; step < steps; step += 1) {
      const sy = ry + (rd * step) / steps;
      ctx.line(rx + 2, sy, rx + rw - 2, sy, { width: 0.22, gray: 0.5 });
    }
    ctx.line(rx + rw / 2, ry + rd - 4, rx + rw / 2, ry + 4, { width: 0.45, gray: 0.3 });
    ctx.polygon([[rx + rw / 2, ry + 3], [rx + rw / 2 - 2.4, ry + 8], [rx + rw / 2 + 2.4, ry + 8]], { fill: 0.25, stroke: 0, width: 0.2 });
  });

  // Dinding: segmen unik dari model bangunan (sumber sama dengan 3D & struktur).
  const walls = Array.isArray(floor.walls) ? floor.walls : collectWallSegments(rooms, width, depth);
  const extT = Math.max(3.4, 0.18 * pt);
  const intT = Math.max(2.0, 0.10 * pt);
  walls.forEach((wall) => {
    const t = wall.exterior ? extT : intT;
    if (wall.orient === 'h') {
      const x = ox + wall.a * pt;
      const y = oy + wall.coord * pt - t / 2;
      const w = (wall.b - wall.a) * pt;
      ctx.rect(x, y, w, t, { fill: wall.exterior ? 0.76 : 0.84, stroke: 0, width: 0.3 });
      ctx.hatchRect(x, y, w, t, { spacing: 2.2, gray: 0.12, width: 0.18 });
      ctx.rect(x, y, w, t, { stroke: 0.1, width: wall.exterior ? 0.55 : 0.4 });
    } else {
      const x = ox + wall.coord * pt - t / 2;
      const y = oy + wall.a * pt;
      const h = (wall.b - wall.a) * pt;
      ctx.rect(x, y, t, h, { fill: wall.exterior ? 0.76 : 0.84, stroke: 0, width: 0.3 });
      ctx.hatchRect(x, y, t, h, { spacing: 2.2, gray: 0.12, width: 0.18 });
      ctx.rect(x, y, t, h, { stroke: 0.1, width: wall.exterior ? 0.55 : 0.4 });
    }
  });

  const openings = floor.openings || collectOpenings(rooms, width, depth, walls);
  drawPlanOpenings(ctx, { width, depth }, openings, pt, ox, oy);

  // Grid struktur & kolom skematik (ukuran penampang belum dihitung).
  const grid = model.architecture?.grid;
  if (grid) {
    grid.x.forEach((axis) => {
      if (axis.coord <= 0.02 || axis.coord >= width - 0.02) return;
      const x = ox + axis.coord * pt;
      ctx.line(x, oy - 4, x, oy + planD + 4, { width: 0.2, gray: 0.68, dash: [4, 2, 1, 2] });
    });
    grid.y.forEach((axis) => {
      if (axis.coord <= 0.02 || axis.coord >= depth - 0.02) return;
      const y = oy + axis.coord * pt;
      ctx.line(ox - 4, y, ox + planW + 4, y, { width: 0.2, gray: 0.68, dash: [4, 2, 1, 2] });
    });
    grid.x.forEach((ax) => grid.y.forEach((ay) => {
      const cx = ox + ax.coord * pt;
      const cy = oy + ay.coord * pt;
      const s = Math.max(2.2, Math.min(4.2, 0.16 * pt));
      ctx.rect(cx - s / 2, cy - s / 2, s, s, { fill: 0.35, stroke: 0.1, width: 0.3 });
    }));
  }

  // Label ruang
  rooms.forEach((room) => {
    const rw = room.width * pt;
    const rd = room.depth * pt;
    if (rw < 24 || rd < 16) return;
    const rx = ox + room.x * pt;
    const ry = oy + room.y * pt;
    const label = String(room.label || room.key || 'Ruang');
    const labelSize = rw > 95 && rd > 50 ? 6.7 : (rw > 55 && rd > 30 ? 5.8 : 5);
    if (rw > 30 && rd > 18) {
      ctx.text(ctx.truncate(label.toUpperCase(), rw - 6, labelSize, 'bold'), rx + rw / 2, ry + rd / 2 - 1, {
        size: labelSize, font: 'bold', align: 'center',
      });
      const area = room.area ?? (room.width * room.depth);
      if (rd > 28) {
        ctx.text(`${fmt(area, 1)} m²`, rx + rw / 2, ry + rd / 2 + labelSize + 2, {
          size: Math.max(4.6, labelSize - 1.3), align: 'center', gray: 0.3,
        });
      }
    }
  });

  // As denah dari grid struktur model (sama dengan rencana struktur/potongan).
  const gridX = grid ? grid.x : uniqueSorted([0, ...rooms.flatMap((room) => [room.x, room.x + room.width]), width]).map((coord, idx) => ({ coord, label: axisLetters(1)[0] && String.fromCharCode(65 + idx) }));
  const gridY = grid ? grid.y : uniqueSorted([0, ...rooms.flatMap((room) => [room.y, room.y + room.depth]), depth]).map((coord, idx) => ({ coord, label: String(idx + 1) }));
  gridX.forEach((axis) => {
    const x = ox + axis.coord * pt;
    ctx.line(x, oy - 22, x, oy - 8, { width: 0.25, gray: 0.55, dash: [3, 1.6, 0.8, 1.6] });
    drawAxisBubble(ctx, x, oy - 30, axis.label);
  });
  gridY.forEach((axis) => {
    const y = oy + axis.coord * pt;
    ctx.line(ox - 34, y, ox - 8, y, { width: 0.25, gray: 0.55, dash: [3, 1.6, 0.8, 1.6] });
    drawAxisBubble(ctx, ox - 42, y, axis.label);
  });

  // Rantai dimensi bawah (grid) + total
  const dimY = oy + planD + 17;
  for (let i = 1; i < gridX.length; i += 1) {
    const a = ox + gridX[i - 1].coord * pt;
    const b = ox + gridX[i].coord * pt;
    if (b - a > 9) drawDimensionHorizontal(ctx, a, b, dimY, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + planW, dimY + 16, `${fmt(width, 2)} m`, { size: 6 });
  // Rantai dimensi kiri (grid) + total
  const dimX = ox - 17;
  for (let i = 1; i < gridY.length; i += 1) {
    const a = oy + gridY[i - 1].coord * pt;
    const b = oy + gridY[i].coord * pt;
    if (b - a > 9) drawDimensionVertical(ctx, dimX, a, b, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, ox - 34, oy, oy + planD, `${fmt(depth, 2)} m`, { size: 6 });

  // Garis potongan A-A (horizontal) dan B-B (vertikal) tipis bergaya DED;
  // penanda diletakkan di luar rantai as/dimensi agar tidak saling menimpa.
  const secY = oy + planD * 0.52;
  const secX = ox + planW * 0.5;
  ctx.line(ox - 68, secY, ox + planW + 16, secY, { width: 0.3, gray: 0.42, dash: [5, 2, 1, 2] });
  drawSectionBubble(ctx, ox - 74, secY, 'A');
  drawSectionBubble(ctx, ox + planW + 22, secY, 'A');
  ctx.line(secX, oy - 46, secX, oy + planD + 42, { width: 0.3, gray: 0.42, dash: [5, 2, 1, 2] });
  drawSectionBubble(ctx, secX, oy - 52, 'B', 6);
  drawSectionBubble(ctx, secX, oy + planD + 48, 'B', 6);

  // Utilitas gambar
  drawScaleBar(ctx, DRAW.x + 8, 516, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 508, 10);
  ctx.text('SKEMATIK · SATUAN: METER · UKURAN STRUKTUR BELUM DIHITUNG', DRAW.x + DRAW.w - 4, 532, {
    size: 5, gray: 0.45, align: 'right',
  });

  drawBottomTitle(ctx, floorLabel, scale);
}

/* ------------------------------ Elevations ------------------------------- */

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

function drawWindowSymbol(ctx, x, y, w, h, { panes = 2, rows = 1 } = {}) {
  ctx.rect(x, y, w, h, { fill: 1, stroke: 0.08, width: 0.8 });
  ctx.rect(x + 2.2, y + 2.2, Math.max(w - 4.4, 1), Math.max(h - 4.4, 1), { stroke: 0.18, width: 0.4 });
  ctx.line(x + w / 2, y + 2, x + w / 2, y + h - 2, { width: 0.4, gray: 0.15 });
  for (let index = 1; index < panes; index += 1) {
    const px = x + (w * index) / panes;
    ctx.line(px, y + 2, px, y + h - 2, { width: 0.4, gray: 0.15 });
  }
  for (let index = 1; index <= rows; index += 1) {
    const py = y + (h * index) / (rows + 1);
    ctx.line(x + 2, py, x + w - 2, py, { width: 0.35, gray: 0.2 });
  }
  // Ambang & lis atas
  ctx.line(x - 2.5, y + h + 1, x + w + 2.5, y + h + 1, { width: 0.55, gray: 0.1 });
  ctx.line(x - 2, y - 1.2, x + w + 2, y - 1.2, { width: 0.45, gray: 0.15 });
}

function drawDoorSymbol(ctx, x, y, w, h) {
  ctx.rect(x, y, w, h, { fill: 1, stroke: 0.08, width: 0.85 });
  ctx.rect(x + 2.4, y + 2.4, Math.max(w - 4.8, 1), h - 4.8, { stroke: 0.2, width: 0.4 });
  const panelH = (h - 8) / 2;
  ctx.rect(x + 4, y + 4, w - 8, panelH - 1, { stroke: 0.3, width: 0.3 });
  ctx.rect(x + 4, y + 4 + panelH + 2, w - 8, panelH - 2, { stroke: 0.3, width: 0.3 });
  ctx.circle(x + w - 5.5, y + h * 0.52, 1.2, { fill: 0.15, stroke: 0, width: 0.2 });
  // Ambang bawah
  ctx.line(x - 2, y + h + 1.2, x + w + 2, y + h + 1.2, { width: 0.6 });
}

function drawElevation(ctx, frame, model, floors, view) {
  const { project, meta, architecture } = model;
  const baseFloor = floors[0] || {};
  const width = Number(meta.footprint?.width) || Number(baseFloor.width_m) || 10;
  const depth = Number(meta.footprint?.depth) || Number(baseFloor.depth_m) || 8;
  const horizontal = view === 'front' || view === 'back';
  const span = horizontal ? width : depth;
  const spanAxis = horizontal ? 'x' : 'y';
  const levels = architecture.levels || [];
  const totalHeight = Number(meta.total_height) || 3;
  const roofH = Number(meta.roof_height) || 1.5;
  const profile = roofProfile(model, spanAxis);
  const titleMap = {
    front: 'TAMPAK DEPAN',
    back: 'TAMPAK BELAKANG',
    left: 'TAMPAK SAMPING KIRI',
    right: 'TAMPAK SAMPING KANAN',
  };
  const title = titleMap[view];

  const bounds = { x1: 112, x2: 588, y1: 82, y2: 448 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({
    spanWidth: span + 1.4,
    spanHeight: totalHeight + roofH + 2.0,
    maxWidth: maxW,
    maxHeight: maxH,
  });
  const pt = ptPerMeter(scale);
  const drawW = span * pt;
  const drawH = totalHeight * pt;
  const roofPx = roofH * pt;
  const ox = bounds.x1 + (maxW - drawW) / 2;
  const groundY = bounds.y2 - 22;
  const topY = groundY - drawH;
  const overhangPx = 0.5 * pt;

  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: `${floors.length} lantai · tinggi plafon ${fmt(baseFloor.ceiling_height_m || meta.ceiling_height || 3)} m · dari model denah`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${horizontal ? `lebar ${fmt(width)} m` : `kedalaman ${fmt(depth)} m`} · bukaan mengikuti denah`);

  // Badan bangunan (dinding terarsir ringan).
  ctx.rect(ox, topY, drawW, drawH, { fill: 0.998, stroke: 0.05, width: 1.3 });
  drawMasonryHatch(ctx, ox + 0.8, topY + 0.8, drawW - 1.6, drawH - 0.8, { gap: 6.5, gray: 0.88, width: 0.16 });

  // Garis pelat/plafon tiap lantai.
  levels.forEach((level, idx) => {
    const yBase = groundY - level.base * pt;
    if (idx > 0) {
      ctx.line(ox, yBase, ox + drawW, yBase, { width: 0.85, gray: 0.08 });
      ctx.line(ox, yBase + 2.2, ox + drawW, yBase + 2.2, { width: 0.3, gray: 0.55 });
    }
    const yCeil = groundY - level.top * pt;
    if (idx < levels.length - 1) {
      ctx.line(ox, yCeil, ox + drawW, yCeil, { width: 0.28, gray: 0.6, dash: [3, 2] });
    }
  });

  // Plint dinding.
  const plinthH = Math.min(0.45 * pt, drawH * 0.08);
  ctx.rect(ox, groundY - plinthH, drawW, plinthH, { fill: 0.88, stroke: 0.1, width: 0.4 });
  ctx.hatchRect(ox, groundY - plinthH, drawW, plinthH, { spacing: 3.6, gray: 0.35, width: 0.18 });

  // Bukaan fasad: diambil dari model pintu/jendela denah (bukan dibuat ulang).
  floors.forEach((floor, floorIdx) => {
    const level = levels[floorIdx];
    if (!level) return;
    const bottom = groundY - level.base * pt;
    const floorHeight = (level.top - level.base) * pt;
    const openings = facadeOpenings(floor, view);
    openings.forEach((opening) => {
      const cx = ox + opening.pos * pt;
      const ow = Math.max(5, opening.width * pt);
      if (opening.kind === 'door') {
        const isEntry = Boolean(opening.exterior);
        const doorH = Math.min(floorHeight * 0.68, (isEntry ? 2.15 : 2.05) * pt);
        const x = cx - ow / 2;
        drawDoorSymbol(ctx, x, bottom - doorH, ow, doorH);
        if (isEntry && floorIdx === 0) {
          // Tangga masuk skematik di depan pintu.
          for (let step = 0; step < 3; step += 1) {
            const sy = groundY + 1.5 + step * 3.0;
            const sw = ow + 8 + step * 4;
            ctx.rect(cx - sw / 2, sy, sw, 3.0, { fill: 1, stroke: 0.18, width: 0.4 });
          }
        }
      } else {
        const winH = Math.min(floorHeight * 0.42, 1.35 * pt);
        const sill = Math.min(floorHeight * 0.26, 0.9 * pt);
        const winY = bottom - sill - winH;
        const panes = ow > 30 ? 3 : 2;
        const rows = winH > 48 ? 1 : 0;
        drawWindowSymbol(ctx, cx - ow / 2, winY, ow, winH, { panes, rows });
      }
    });
    // Label lantai tipis di tepi kiri dinding.
    ctx.text(`LT.${floor.floor_index}`, ox - 3, bottom - floorHeight * 0.55, { size: 4.8, align: 'right', gray: 0.4 });
  });

  // Atap: profil konsisten dengan rencana atap & potongan.
  const roofBaseY = topY;
  const rx = ox - overhangPx;
  const rw = drawW + overhangPx * 2;
  let roofPoly;
  if (profile.kind === 'trapezoid') {
    const r1 = ox + profile.ridgeStart * pt;
    const r2 = ox + profile.ridgeEnd * pt;
    roofPoly = [[rx, roofBaseY], [r1, roofBaseY - roofPx], [r2, roofBaseY - roofPx], [rx + rw, roofBaseY]];
  } else {
    const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
    roofPoly = [[rx, roofBaseY], [apexX, roofBaseY - roofPx], [rx + rw, roofBaseY]];
  }
  ctx.polygon(roofPoly, { fill: 0.978, stroke: 0, width: 0.8 });
  // Arsiran penutup atap ringan terbatas di dalam polygon.
  const roofTop = roofBaseY - roofPx;
  for (let row = 1; row <= Math.max(2, Math.floor(roofPx / 7)); row += 1) {
    const y = roofBaseY - (roofPx * row) / (Math.floor(roofPx / 7) + 1);
    const ratio = (roofBaseY - y) / Math.max(roofPx, 1);
    let xa;
    let xb;
    if (profile.kind === 'trapezoid') {
      const r1 = ox + profile.ridgeStart * pt;
      const r2 = ox + profile.ridgeEnd * pt;
      xa = rx + (r1 - rx) * ratio;
      xb = rx + rw + (r2 - (rx + rw)) * ratio;
    } else {
      const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
      const half = rw / 2;
      const dx = half * (1 - ratio);
      xa = apexX - dx;
      xb = apexX + dx;
    }
    if (xb - xa > 4) ctx.line(xa + 1.5, y, xb - 1.5, y, { width: 0.28, gray: 0.62, dash: [5, 2] });
  }
  ctx.polygon(roofPoly, { stroke: 0.08, width: 1.0 });
  ctx.line(rx - 2, roofBaseY + 1, rx + rw + 2, roofBaseY + 1, { width: 1.5 });
  ctx.line(rx - 2, roofBaseY + 4.0, rx + rw + 2, roofBaseY + 4.0, { width: 0.45, gray: 0.3 });
  // Garis ridge/nok.
  if (profile.kind === 'trapezoid') {
    ctx.line(ox + profile.ridgeStart * pt, roofTop, ox + profile.ridgeEnd * pt, roofTop, { width: 1.35 });
  }
  ctx.line(ox + drawW - 4, roofBaseY + 4, ox + drawW - 4, groundY - 2, { width: 0.65, gray: 0.28 });

  // Garis tanah + arsiran.
  ctx.line(ox - 32, groundY, ox + drawW + 96, groundY, { width: 1.7 });
  const hatchCount = Math.max(14, Math.floor((drawW + 128) / 8));
  for (let index = 0; index <= hatchCount; index += 1) {
    const x = ox - 32 + (index * (drawW + 128)) / hatchCount;
    ctx.line(x, groundY, x - 5.5, groundY + 7.5, { width: 0.28, gray: 0.5 });
    if (index % 3 === 0) ctx.line(x + 2, groundY + 4.5, x - 1.5, groundY + 11, { width: 0.22, gray: 0.65 });
  }

  // Level elevasi.
  levels.forEach((level) => {
    drawLevelMarker(ctx, ox + drawW + 14, groundY - level.base * pt, drawLevelSuffix(level.base), { side: 'right' });
  });
  drawLevelMarker(ctx, ox + drawW + 14, roofTop, drawLevelSuffix((levels[levels.length - 1]?.top || totalHeight) + roofH), { side: 'right' });

  // Dimensi bawah mengikuti grid struktur.
  const grid = model.architecture.grid;
  const dimY = groundY + 24;
  const gridCoords = horizontal
    ? (grid?.x || [{ coord: 0, label: 'A' }, { coord: width, label: 'B' }])
    : (grid?.y || [{ coord: 0, label: '1' }, { coord: depth, label: '2' }]);
  for (let i = 1; i < gridCoords.length; i += 1) {
    const x1 = ox + gridCoords[i - 1].coord * pt;
    const x2 = ox + gridCoords[i].coord * pt;
    if (x2 - x1 > 12) drawDimensionHorizontal(ctx, x1, x2, dimY, fmt(gridCoords[i].coord - gridCoords[i - 1].coord, 2));
    drawAxisBubble(ctx, x2, dimY + 13, gridCoords[i].label, { radius: 5.5 });
  }
  if (gridCoords.length) drawAxisBubble(ctx, ox, dimY + 13, gridCoords[0].label, { radius: 5.5 });
  drawDimensionHorizontal(ctx, ox, ox + drawW, dimY + 25, `${fmt(span, 2)} m`, { size: 6 });

  // Dimensi tinggi lantai di kiri.
  levels.forEach((level, idx) => {
    const y1 = groundY - level.base * pt;
    const y2 = groundY - level.top * pt;
    if (y1 - y2 > 8) drawDimensionVertical(ctx, ox - 18, y2, y1, fmt(level.top - level.base, 2));
    void idx;
  });

  const note = 'Bukaan, elevasi, dan bentuk atap mengikuti model denah yang sama; detail kusen/struktur belum dihitung.';
  ctx.text(note, DRAW.x + 4, DRAW.y + DRAW.h - 2, { size: 5.0, gray: 0.4 });
  drawBottomTitle(ctx, title, scale);
}

/* ------------------------------- Sections -------------------------------- */

function drawConcreteHatch(ctx, x, y, w, h, { spacing = 4.2 } = {}) {
  ctx.rect(x, y, w, h, { fill: 0.88, stroke: 0, width: 0.3 });
  ctx.hatchRect(x, y, w, h, { spacing, gray: 0.3, width: 0.22, slope: 1 });
  // Bintik agregat sederhana
  const cols = Math.max(1, Math.floor(w / 9));
  const rows = Math.max(1, Math.floor(h / 6));
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const px = x + 3 + ((c + (r % 2) * 0.5) * (w - 6)) / Math.max(cols, 1);
      const py = y + 3 + (r * (h - 5)) / Math.max(rows, 1);
      if (px > x + 1 && px < x + w - 1 && py > y + 1 && py < y + h - 1) {
        ctx.circle(px, py, 0.55, { fill: 0.1, stroke: null });
      }
    }
  }
  ctx.rect(x, y, w, h, { stroke: 0.1, width: 0.45 });
}

function drawSoilHatch(ctx, x, y, w, h) {
  const spacing = 7;
  for (let dx = -h; dx < w; dx += spacing) {
    const x1 = Math.max(x, x + dx);
    const y1 = y + Math.max(0, -(dx));
    const x2 = Math.min(x + w, x + dx + h);
    const y2 = y + Math.min(h, x2 - x - dx);
    if (x2 > x1) ctx.line(x1, y1, x2, y2, { width: 0.25, gray: 0.55 });
  }
  for (let dx = 0; dx < w + h; dx += spacing * 1.6) {
    const px = x + dx;
    if (px < x + w - 2) ctx.line(px, y + h - 2, px + 3, y + h - 5, { width: 0.22, gray: 0.65 });
  }
}

function roofBaseAt(poly, x) {
  // Cari perpotongan vertikal dengan sisi atas profil atap (poly[1]..poly[2] atau puncak).
  const [left, r1, r2] = poly;
  if (poly.length === 3) {
    const apex = poly[1];
    if (x <= apex[0]) {
      const frac = (x - left[0]) / Math.max(1, apex[0] - left[0]);
      return left[1] + (apex[1] - left[1]) * Math.max(0, Math.min(1, frac));
    }
    const right = poly[2];
    const frac = (x - apex[0]) / Math.max(1, right[0] - apex[0]);
    return apex[1] + (right[1] - apex[1]) * Math.max(0, Math.min(1, frac));
  }
  if (x <= r1[0]) {
    const frac = (x - left[0]) / Math.max(1, r1[0] - left[0]);
    return left[1] + (r1[1] - left[1]) * Math.max(0, Math.min(1, frac));
  }
  if (x >= r2[0]) {
    const right = poly[3];
    const frac = (x - r2[0]) / Math.max(1, right[0] - r2[0]);
    return r2[1] + (right[1] - r2[1]) * Math.max(0, Math.min(1, frac));
  }
  return r1[1];
}

function drawSection(ctx, frame, model, floors, axis) {
  const { project } = model;
  const baseFloor = floors[0] || {};
  const width = Number(baseFloor.width_m) || 10;
  const depth = Number(baseFloor.depth_m) || 8;
  const longitudinal = axis === 'A';
  const span = longitudinal ? width : depth;
  const levels = (model.architecture.levels || []).map((level) => level.base).concat([model.meta.total_height || 3]);
  const totalHeight = Number(model.meta.total_height) || levels[levels.length - 1] || 3;
  const roofH = Number(model.meta.roof_height) || 1.5;
  const profile = roofProfile(model, longitudinal ? 'x' : 'y');
  const title = longitudinal ? 'POTONGAN A - A' : 'POTONGAN B - B';

  const bounds = { x1: 116, x2: 584, y1: 82, y2: 500 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1 - 60;
  const scale = chooseScale({
    spanWidth: span + 1.2,
    spanHeight: totalHeight + roofH + 2.0,
    maxWidth: maxW,
    maxHeight: maxH,
  });
  const pt = ptPerMeter(scale);
  const drawW = span * pt;
  const drawH = totalHeight * pt;
  const roofPx = roofH * pt;
  const ox = bounds.x1 + (maxW - drawW) / 2;
  const groundY = 430;
  const topY = groundY - drawH;

  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: `${longitudinal ? 'Potongan memanjang' : 'Potongan melintang'} · ${floors.length} lantai`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${longitudinal ? `bentang ${fmt(width)} m` : `bentang ${fmt(depth)} m`}`);

  // Bidang dalam (ruang) & gambar latar tipis
  ctx.rect(ox, topY, drawW, drawH, { fill: 0.998, stroke: 0, width: 0.4 });
  const edges = longitudinal
    ? uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.x) || 0, (Number(room.x) || 0) + (Number(room.width) || 0)])), width])
    : uniqueSorted([0, ...floors.flatMap((floor) => (floor.rooms || []).flatMap((room) => [Number(room.y) || 0, (Number(room.y) || 0) + (Number(room.depth) || 0)])), depth]);
  const bays = edges.slice(1).map((edge, idx) => [edges[idx], edge]).filter(([a, b]) => b - a > 0.25);
  // Kolom/pondasi hanya pada as utama: ujung bentang + grid berjarak >= 1,2 m.
  const columnEdges = [0];
  edges.forEach((value) => {
    if (value <= 0.05 || value >= span - 0.05) return;
    if (value - columnEdges[columnEdges.length - 1] >= 1.2) columnEdges.push(value);
  });
  if (span - columnEdges[columnEdges.length - 1] < 0.6 && columnEdges.length > 2) columnEdges.pop();
  columnEdges.push(span);

  // Bukaan di dinding latar (tipis, konteks ruang)
  for (let levelIndex = 0; levelIndex < floors.length; levelIndex += 1) {
    const bottom = groundY - levels[levelIndex] * pt;
    const floorHeight = (levels[levelIndex + 1] - levels[levelIndex]) * pt;
    const winH = Math.min(floorHeight * 0.4, 1.3 * pt);
    const sill = Math.min(floorHeight * 0.26, 0.9 * pt);
    bays.forEach(([a, b]) => {
      const bayW = (b - a) * pt;
      if (bayW < 28) return;
      const bayX = ox + ((a + b) / 2) * pt;
      const ow = Math.min(bayW * 0.46, 1.35 * pt);
      if (ow < 12) return;
      const wx = bayX - ow / 2;
      const wy = bottom - sill - winH;
      ctx.rect(wx, wy, ow, winH, { stroke: 0.55, width: 0.35 });
      ctx.line(wx + ow / 2, wy, wx + ow / 2, wy + winH, { width: 0.25, gray: 0.6 });
      ctx.line(wx, wy + winH * 0.55, wx + ow, wy + winH * 0.55, { width: 0.25, gray: 0.6 });
    });
  }

  // Plafon
  for (let index = 0; index < floors.length; index += 1) {
    const ceilingY = groundY - (levels[index] + (Number(floors[index]?.ceiling_height_m) || 3)) * pt;
    ctx.line(ox + 2, ceilingY, ox + drawW - 2, ceilingY, { width: 0.35, gray: 0.55, dash: [3, 2] });
  }

  // Pelat & sloof lantai (beton)
  const slabT = Math.max(4, 0.13 * pt);
  levels.forEach((level, index) => {
    const y = groundY - level * pt;
    if (index === 0) {
      drawConcreteHatch(ctx, ox - 8, y, drawW + 16, slabT + 1.5, { spacing: 4 });
    } else if (index < levels.length) {
      drawConcreteHatch(ctx, ox, y - slabT / 2, drawW, slabT, { spacing: 4 });
    }
  });

  // Arsiran tanah di bawah muka tanah (digambar sebelum pondasi)
  const soilTop = groundY + slabT + 1.5;
  drawSoilHatch(ctx, ox - 40, soilTop, drawW + 152, 44);

  // Kolom & balok skematik pada garis grid
  const colW = Math.max(5, 0.22 * pt);
  const beamH = Math.max(3.5, 0.26 * pt);
  columnEdges.forEach((value) => {
    const rawX = ox + value * pt;
    const cx = Math.max(ox + colW / 2, Math.min(ox + drawW - colW / 2, rawX));
    for (let index = 0; index < floors.length; index += 1) {
      const yBottom = groundY - levels[index] * pt;
      const yTop = groundY - levels[index + 1] * pt;
      // Kolom terpotong
      drawConcreteHatch(ctx, cx - colW / 2, yTop + slabT / 2, colW, (yBottom - yTop) - slabT / 2, { spacing: 4.5 });
      // Balok atas (di bawah pelat)
      if (index < floors.length) {
        drawConcreteHatch(ctx, cx - colW / 2 - 2, yTop + slabT / 2, colW + 4, beamH, { spacing: 4.5 });
      }
    }
    // Pondasi telapak skematik
    const footW = Math.max(16, 0.85 * pt);
    const footH = Math.max(9, 0.42 * pt);
    const stemW = Math.max(5, 0.25 * pt);
    const stemH = Math.max(10, 0.55 * pt);
    ctx.rect(cx - stemW / 2, groundY + slabT + 1.5, stemW, stemH, { fill: 0.82, stroke: 0.1, width: 0.4 });
    ctx.hatchRect(cx - stemW / 2, groundY + slabT + 1.5, stemW, stemH, { spacing: 3.5, gray: 0.3, width: 0.2 });
    ctx.polygon([
      [cx - footW / 2, groundY + slabT + 1.5 + stemH + footH],
      [cx - footW / 2 + 4, groundY + slabT + 1.5 + stemH],
      [cx + footW / 2 - 4, groundY + slabT + 1.5 + stemH],
      [cx + footW / 2, groundY + slabT + 1.5 + stemH + footH],
    ], { fill: 0.86, stroke: 0.1, width: 0.5 });
    ctx.hatchRect(cx - footW / 2 + 2, groundY + slabT + 1.5 + stemH, footW - 4, footH, { spacing: 3.8, gray: 0.35, width: 0.2 });
    // Tulangan/stik pondasi mini
    for (let bar = -1; bar <= 1; bar += 1) {
      ctx.line(cx + bar * 2.6, groundY + slabT + 1.5 + stemH, cx + bar * 2.6, groundY + slabT + 1.5 + stemH + footH - 2, { width: 0.25, gray: 0.3 });
    }
  });

  // Dinding tepi terpotong
  const wallT = Math.max(4.5, 0.16 * pt);
  const wallTop = topY;
  const wallBottom = groundY + slabT + 1.5 + Math.max(10, 0.55 * pt) * 0.3;
  [ox - wallT / 2, ox + drawW - wallT / 2].forEach((wx) => {
    ctx.rect(wx, wallTop, wallT, wallBottom - wallTop, { fill: 0.76, stroke: 0, width: 0.3 });
    ctx.hatchRect(wx, wallTop, wallT, wallBottom - wallTop, { spacing: 2.4, gray: 0.12, width: 0.2 });
    ctx.rect(wx, wallTop, wallT, wallBottom - wallTop, { stroke: 0.1, width: 0.6 });
  });

  // Tangga skematik bila bidang potongan melewati ruang tangga.
  const stairRoom = floors[0]?.rooms?.find((room) => /tangga|stair/i.test(`${room.label || ''} ${room.key || ''}`));
  if (stairRoom) {
    const cutCoord = longitudinal ? depth / 2 : width / 2;
    const intersects = longitudinal
      ? (stairRoom.y - EPS <= cutCoord && stairRoom.y + stairRoom.depth + EPS >= cutCoord)
      : (stairRoom.x - EPS <= cutCoord && stairRoom.x + stairRoom.width + EPS >= cutCoord);
    if (intersects) {
      const a = longitudinal ? stairRoom.x : stairRoom.y;
      const b = longitudinal ? stairRoom.x + stairRoom.width : stairRoom.y + stairRoom.depth;
      const xa = ox + a * pt;
      const xb = ox + b * pt;
      for (let index = 0; index < floors.length; index += 1) {
        const yBottom = groundY - levels[index] * pt;
        const yTop = groundY - levels[index + 1] * pt;
        const steps = 9;
        for (let step = 0; step < steps; step += 1) {
          const frac = step / steps;
          const px = xa + (xb - xa) * frac;
          const py = yBottom + (yTop - yBottom) * frac;
          ctx.line(px, py, px, py + (yBottom - yTop) / steps, { width: 0.25, gray: 0.42 });
        }
        ctx.line(xa, yBottom, xb, yTop, { width: 0.28, gray: 0.48 });
        ctx.line(xa, yTop, xb, yBottom, { width: 0.28, gray: 0.48 });
        ctx.rect(xa, yTop, xb - xa, yBottom - yTop, { stroke: 0.4, width: 0.25, dash: [3, 2] });
      }
      ctx.text('TANGGA (skematik)', (xa + xb) / 2, groundY - levels[levels.length - 1] * pt - 6, { size: 4.8, align: 'center', gray: 0.35 });
    }
  }

  // Atap: profil konsisten dengan rencana atap & tampak.
  const eave = 0.5 * pt;
  let roofPoly;
  if (profile.kind === 'trapezoid') {
    const r1x = ox + profile.ridgeStart * pt;
    const r2x = ox + profile.ridgeEnd * pt;
    roofPoly = [[ox - eave, topY], [r1x, topY - roofPx], [r2x, topY - roofPx], [ox + drawW + eave, topY]];
  } else {
    const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
    roofPoly = [[ox - eave, topY], [apexX, topY - roofPx], [ox + drawW + eave, topY]];
  }
  ctx.polygon(roofPoly, { fill: 0.985, stroke: 0.08, width: 0.9 });
  // Rangka atap skematik di dalam profil (bukan hasil hitung engineer).
  const chordY = topY + 1.5;
  if (profile.kind === 'trapezoid') {
    const r1x = ox + profile.ridgeStart * pt;
    const r2x = ox + profile.ridgeEnd * pt;
    ctx.line(ox - eave + 2, chordY, ox + drawW + eave - 2, chordY, { width: 0.7 });
    const topChordY = topY - roofPx + 2;
    ctx.line(r1x, topChordY, r2x, topChordY, { width: 0.7 });
    const trussCount = Math.max(3, Math.round(span / 1.5));
    for (let index = 0; index <= trussCount; index += 1) {
      const frac = index / trussCount;
      const x = ox + drawW * frac;
      const roofY = roofBaseAt(roofPoly, x);
      ctx.line(x, chordY, x, Math.min(roofY + 2, topY - 1), { width: 0.25, gray: 0.45 });
    }
    for (let index = 0; index < trussCount; index += 1) {
      const x1 = ox + (drawW * index) / trussCount;
      const x2 = ox + (drawW * (index + 1)) / trussCount;
      const y1 = roofBaseAt(roofPoly, x1);
      const y2 = roofBaseAt(roofPoly, x2);
      ctx.line(x1, chordY, x2, Math.max(topChordY + 2, Math.min(y2 + 2, topY - 1)), { width: 0.24, gray: 0.5 });
      ctx.line(x2, chordY, x1, Math.max(topChordY + 2, Math.min(y1 + 2, topY - 1)), { width: 0.24, gray: 0.5 });
    }
  } else {
    const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
    ctx.line(ox - eave + 2, chordY, ox + drawW + eave - 2, chordY, { width: 0.7 });
    const trussCount = Math.max(2, Math.round(span / 1.8));
    for (let index = 0; index <= trussCount; index += 1) {
      const x = ox + (drawW * index) / trussCount;
      const roofY = roofBaseAt(roofPoly, x);
      ctx.line(x, chordY, x, Math.min(roofY + 2, topY - 1), { width: 0.3, gray: 0.45 });
    }
    ctx.line(ox - eave + 2, chordY, apexX, topY - roofPx + 2, { width: 0.35, gray: 0.4 });
    ctx.line(ox + drawW + eave - 2, chordY, apexX, topY - roofPx + 2, { width: 0.35, gray: 0.4 });
  }
  ctx.polygon(roofPoly, { stroke: 0.08, width: 0.95 });
  ctx.line(ox - eave - 2, topY, ox + drawW + eave + 2, topY, { width: 0.95 });

  // Garis tanah
  ctx.line(ox - 40, groundY + slabT + 1.5, ox + drawW + 112, groundY + slabT + 1.5, { width: 1.7 });

  // Label lantai di dalam ruang
  for (let index = 0; index < floors.length; index += 1) {
    const yMid = groundY - ((levels[index] + levels[index + 1]) / 2) * pt;
    ctx.rect(ox + drawW / 2 - 30, yMid - 10, 60, 21, { fill: 1 });
    ctx.text(`LANTAI ${index + 1}`, ox + drawW / 2, yMid - 2, { size: 6.4, font: 'bold', align: 'center', gray: 0.25 });
    ctx.text(`Tinggi ${fmt(floors[index].ceiling_height_m || 3)} m`, ox + drawW / 2, yMid + 7, { size: 5.2, align: 'center', gray: 0.45 });
  }

  // Level di kiri & kanan
  const roofTop = topY - roofPx;
  levels.forEach((level) => {
    const y = groundY - level * pt;
    drawLevelMarker(ctx, ox - wallT / 2 - 2, y, drawLevelSuffix(level), { side: 'left' });
    drawLevelMarker(ctx, ox + drawW + wallT / 2 + 4, y, drawLevelSuffix(level), { side: 'right' });
  });
  const ridgeLevel = levels[levels.length - 1] + roofH;
  drawLevelMarker(ctx, ox - wallT / 2 - 2, roofTop, drawLevelSuffix(ridgeLevel), { side: 'left' });
  drawLevelMarker(ctx, ox + drawW + wallT / 2 + 4, roofTop, drawLevelSuffix(ridgeLevel), { side: 'right' });

  // Dimensi bawah
  const dimY = soilTop + 30;
  bays.forEach(([a, b]) => {
    const x1 = ox + a * pt;
    const x2 = ox + b * pt;
    if (x2 - x1 > 12) drawDimensionHorizontal(ctx, x1, x2, dimY, fmt(b - a, 2));
  });
  drawDimensionHorizontal(ctx, ox, ox + drawW, dimY + 16, `${fmt(span, 2)} m`, { size: 6 });

  // Dimensi tinggi lantai di kanan
  const dimX = ox + drawW + 68;
  levels.slice(1).forEach((level, idx) => {
    const y1 = groundY - levels[idx] * pt;
    const y2 = groundY - level * pt;
    if (y1 - y2 > 8) drawDimensionVertical(ctx, dimX, y2, y1, fmt(level - levels[idx], 2));
  });

  ctx.text('Potongan, kolom, balok, pondasi, dan rangka atap bersifat skematik; detail struktur harus dihitung engineer.', DRAW.x + 4, DRAW.y + DRAW.h - 2, {
    size: 5.2, gray: 0.4,
  });
  drawBottomTitle(ctx, title, scale);
}

/* ------------------------------- Roof plan ------------------------------- */

function drawRoofPlan(ctx, frame, model, floors) {
  const { project, meta, architecture } = model;
  const base = floors[0] || {};
  const width = Number(meta.footprint?.width) || Number(base.width_m) || 10;
  const depth = Number(meta.footprint?.depth) || Number(base.depth_m) || 8;
  const roof = architecture.roof;
  const title = 'RENCANA ATAP';
  const bounds = { x1: 104, x2: 574, y1: 98, y2: 418 };
  const maxW = bounds.x2 - bounds.x1;
  const maxH = bounds.y2 - bounds.y1;
  const scale = chooseScale({ spanWidth: width + 2.2, spanHeight: depth + 2.2, maxWidth: maxW, maxHeight: maxH });
  const pt = ptPerMeter(scale);
  const w = width * pt;
  const d = depth * pt;
  const overhang = (Number(roof.overhang_m) || 0.5) * pt;
  const ox = bounds.x1 + (maxW - w) / 2;
  const oy = bounds.y1 + (maxH - d) / 2;

  drawSheet(ctx, { ...frame, title, subtitle: `Atap ${roof.type === 'hip' ? 'limas (hip)' : roof.type} · ridge sejajar sumbu ${roof.ridge.axis.toUpperCase()} · ${fmt(width)} × ${fmt(depth)} m`, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · rencana atap dari model yang sama dengan denah, tampak, dan potongan`);

  // Dinding di bawah atap (garis putus) & bidang atap dengan overstek.
  ctx.rect(ox, oy, w, d, { stroke: 0.45, width: 0.5, dash: [4, 2] });
  const rx = ox - overhang;
  const ry = oy - overhang;
  const rw = w + overhang * 2;
  const rd = d + overhang * 2;
  ctx.rect(rx, ry, rw, rd, { fill: 0.982, stroke: 0.1, width: 1.1 });
  // Arsiran penutup atap ringan.
  for (let yy = ry + 4; yy < ry + rd - 1; yy += 6) {
    ctx.line(rx + 2, yy, rx + rw - 2, yy, { width: 0.18, gray: 0.72, dash: [5, 2] });
  }

  const a = roof.ridge.a;
  const b = roof.ridge.b;
  const p1 = [ox + a[0] * pt, oy + a[1] * pt];
  const p2 = [ox + b[0] * pt, oy + b[1] * pt];
  const corners = [[rx, ry], [rx + rw, ry], [rx + rw, ry + rd], [rx, ry + rd]];
  // Garis hip: hubungkan ujung ridge ke dua sudut terdekat sesuai arah.
  if (roof.ridge.axis === 'x') {
    ctx.line(p1[0], p1[1], corners[0][0], corners[0][1], { width: 0.95 });
    ctx.line(p1[0], p1[1], corners[3][0], corners[3][1], { width: 0.95 });
    ctx.line(p2[0], p2[1], corners[1][0], corners[1][1], { width: 0.95 });
    ctx.line(p2[0], p2[1], corners[2][0], corners[2][1], { width: 0.95 });
  } else {
    ctx.line(p1[0], p1[1], corners[0][0], corners[0][1], { width: 0.95 });
    ctx.line(p1[0], p1[1], corners[1][0], corners[1][1], { width: 0.95 });
    ctx.line(p2[0], p2[1], corners[3][0], corners[3][1], { width: 0.95 });
    ctx.line(p2[0], p2[1], corners[2][0], corners[2][1], { width: 0.95 });
  }
  ctx.line(p1[0], p1[1], p2[0], p2[1], { width: 1.5 });
  ctx.line(p1[0], p1[1] - 2.4, p2[0], p2[1] - 2.4, { width: 0.4, gray: 0.35 });
  // Arah kemiringan turun dari ridge ke tepi.
  const slopeDir = roof.ridge.axis === 'x' ? 1 : 1;
  const mid1 = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  if (roof.ridge.axis === 'x') {
    [0.25, 0.75].forEach((frac) => {
      const x = p1[0] + (p2[0] - p1[0]) * frac;
      ctx.line(x, p1[1], x, ry + rd - 8, { width: 0.32, gray: 0.35 });
      ctx.polygon([[x, ry + rd - 3], [x - 3, ry + rd - 9], [x + 3, ry + rd - 9]], { fill: 0.3, stroke: 0, width: 0.2 });
      ctx.line(x, p1[1], x, ry + 8, { width: 0.32, gray: 0.35 });
      ctx.polygon([[x, ry + 3], [x - 3, ry + 9], [x + 3, ry + 9]], { fill: 0.3, stroke: 0, width: 0.2 });
    });
  } else {
    [0.25, 0.75].forEach((frac) => {
      const y = p1[1] + (p2[1] - p1[1]) * frac;
      ctx.line(p1[0], y, rx + 8, y, { width: 0.32, gray: 0.35 });
      ctx.polygon([[rx + 3, y], [rx + 9, y - 3], [rx + 9, y + 3]], { fill: 0.3, stroke: 0, width: 0.2 });
      ctx.line(p1[0], y, rx + rw - 8, y, { width: 0.32, gray: 0.35 });
      ctx.polygon([[rx + rw - 3, y], [rx + rw - 9, y - 3], [rx + rw - 9, y + 3]], { fill: 0.3, stroke: 0, width: 0.2 });
    });
  }
  void slopeDir;
  void mid1;
  ctx.rect(rx, ry, rw, rd, { stroke: 0.08, width: 1.15 });
  ctx.rect(rx + 3.5, ry + 3.5, rw - 7, rd - 7, { stroke: 0.3, width: 0.4 });
  ctx.text(`RIDGE ${roof.ridge.axis.toUpperCase()} · TINGGI ATAP ${fmt(roof.height_m, 2)} m (SKEMATIK)`, ox + w / 2, oy + d / 2 + (roof.ridge.axis === 'x' ? 15 : 15), { size: 5.4, font: 'bold', align: 'center', gray: 0.3 });

  // Grid dari model yang sama.
  const grid = architecture.grid;
  const gridX = grid?.x || [{ coord: 0, label: 'A' }, { coord: width, label: 'B' }];
  const gridY = grid?.y || [{ coord: 0, label: '1' }, { coord: depth, label: '2' }];
  gridX.forEach((axis) => {
    const x = ox + axis.coord * pt;
    ctx.line(x, ry - 14, x, ry - 2, { width: 0.25, gray: 0.55, dash: [3, 1.6, 0.8, 1.6] });
    drawAxisBubble(ctx, x, ry - 22, axis.label);
  });
  gridY.forEach((axis) => {
    const y = oy + axis.coord * pt;
    ctx.line(rx - 14, y, rx - 2, y, { width: 0.25, gray: 0.55, dash: [3, 1.6, 0.8, 1.6] });
    drawAxisBubble(ctx, rx - 22, y, axis.label);
  });
  for (let i = 1; i < gridX.length; i += 1) {
    const xa = ox + gridX[i - 1].coord * pt;
    const xb = ox + gridX[i].coord * pt;
    if (xb - xa > 9) drawDimensionHorizontal(ctx, xa, xb, oy + d + overhang + 17, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + w, oy + d + overhang + 31, `${fmt(width, 2)} m`, { size: 6 });
  for (let i = 1; i < gridY.length; i += 1) {
    const ya = oy + gridY[i - 1].coord * pt;
    const yb = oy + gridY[i].coord * pt;
    if (yb - ya > 9) drawDimensionVertical(ctx, rx - 42, ya, yb, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, rx - 58, oy, oy + d, `${fmt(depth, 2)} m`, { size: 6 });

  drawScaleBar(ctx, DRAW.x + 8, 498, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 486, 10);
  const noteY = 470;
  ctx.rect(DRAW.x + 158, noteY, 410, 36, { stroke: 0.35, width: 0.4, fill: 0.99 });
  ctx.text('KETERANGAN', DRAW.x + 166, noteY + 11, { size: 6.2, font: 'bold' });
  ctx.paragraph(roof.note, DRAW.x + 166, noteY + 20, 394, { size: 5.1, lineHeight: 6.6, gray: 0.25 });
  drawBottomTitle(ctx, title, scale);
}

/* ----------------------------- Struktur ---------------------------------- */

function drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, path) {
  const grid = model.architecture.grid;
  if (!grid) return;
  grid.x.forEach((axis) => {
    const x = ox + axis.coord * pt;
    ctx.line(x, oy - 26, x, oy + depth * pt + 8, { width: 0.28, gray: 0.42, dash: [7, 2, 1.4, 2] });
    drawAxisBubble(ctx, x, oy - 34, axis.label);
  });
  grid.y.forEach((axis) => {
    const y = oy + axis.coord * pt;
    ctx.line(ox - 34, y, ox + width * pt + 6, y, { width: 0.28, gray: 0.42, dash: [7, 2, 1.4, 2] });
    drawAxisBubble(ctx, ox - 42, y, axis.label);
  });
  void path;
}

function drawFootingSymbol(ctx, x, y, size) {
  ctx.rect(x - size / 2, y - size / 2, size, size, { fill: 0.92, stroke: 0.1, width: 0.5 });
  ctx.hatchRect(x - size / 2, y - size / 2, size, size, { spacing: 3, gray: 0.4, width: 0.18, slope: 1 });
  ctx.line(x - size / 2, y - size / 2, x + size / 2, y + size / 2, { width: 0.35, gray: 0.15 });
  ctx.line(x + size / 2, y - size / 2, x - size / 2, y + size / 2, { width: 0.35, gray: 0.15 });
}

function drawFoundationPlan(ctx, frame, model) {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || 10;
  const depth = meta.footprint?.depth || 8;
  const structure = architecture.structure;
  const title = 'RENCANA PONDASI & SLOOF';
  const bounds = { x1: 112, x2: 574, y1: 96, y2: 420 };
  const scale = chooseScale({ spanWidth: width + 2, spanHeight: depth + 2, maxWidth: bounds.x2 - bounds.x1, maxHeight: bounds.y2 - bounds.y1 });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  drawSheet(ctx, { ...frame, title, subtitle: 'Pondasi & sloof skematik · belum dihitung', scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · grid ${structure?.grid?.x?.length || 0} × ${structure?.grid?.y?.length || 0} · ukuran penampang belum tervalidasi`);

  // Tapak & garis dinding.
  ctx.rect(ox, oy, planW, planD, { fill: 0.998, stroke: 0.15, width: 0.5, dash: [4, 2] });
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, 'foundation');

  // Sloof sepanjang grid.
  if (structure) {
    structure.sloof.forEach((beam) => {
      if (beam.orient === 'h') {
        ctx.line(ox + beam.a * pt, oy + beam.coord * pt, ox + beam.b * pt, oy + beam.coord * pt, { width: 1.1, gray: 0.2 });
      } else {
        ctx.line(ox + beam.coord * pt, oy + beam.a * pt, ox + beam.coord * pt, oy + beam.b * pt, { width: 1.1, gray: 0.2 });
      }
    });
    // Pondasi telapak di setiap titik grid.
    structure.footings.forEach((footing) => {
      const x = ox + footing.x * pt;
      const y = oy + footing.y * pt;
      const size = Math.max(8, Math.min(15, 0.75 * pt));
      drawFootingSymbol(ctx, x, y, size);
      if (size >= 10) ctx.text(footing.tag, x, y + size / 2 + 6, { size: 4.6, align: 'center', gray: 0.35 });
    });
  }

  // Dimensi grid.
  const grid = architecture.grid;
  const gridX = grid?.x || [{ coord: 0, label: 'A' }, { coord: width, label: 'B' }];
  const gridY = grid?.y || [{ coord: 0, label: '1' }, { coord: depth, label: '2' }];
  for (let i = 1; i < gridX.length; i += 1) {
    const a = ox + gridX[i - 1].coord * pt;
    const b = ox + gridX[i].coord * pt;
    if (b - a > 9) drawDimensionHorizontal(ctx, a, b, oy + planD + 24, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + planW, oy + planD + 40, `${fmt(width, 2)} m`, { size: 6 });
  for (let i = 1; i < gridY.length; i += 1) {
    const a = oy + gridY[i - 1].coord * pt;
    const b = oy + gridY[i].coord * pt;
    if (b - a > 9) drawDimensionVertical(ctx, ox - 17, a, b, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, ox - 54, oy, oy + planD, `${fmt(depth, 2)} m`, { size: 6 });

  // Keterangan + status kejujuran engineering.
  const noteX = DRAW.x + 260;
  ctx.rect(noteX, 452, 356, 58, { fill: 0.992, stroke: 0.35, width: 0.4 });
  ctx.text('CATATAN STRUKTUR', noteX + 7, 463, { size: 6.4, font: 'bold' });
  ctx.paragraph(
    `Pondasi telapak F1 dan sloof S1 digambar pada grid struktur (${structure?.summary?.footings ?? 0} titik). `
    + 'Dimensi, kedalaman, tulangan, dan daya dukung belum dihitung — wajib divalidasi engineer sebelum dipakai. '
    + 'Data tanah/penyelidikan geoteknik tidak tersedia di proyek.',
    noteX + 7, 472, 342, { size: 5.1, lineHeight: 6.6, gray: 0.25 },
  );
  drawScaleBar(ctx, DRAW.x + 8, 510, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 500, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawFloorStructure(ctx, frame, model, floor) {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || floor.width_m || 10;
  const depth = meta.footprint?.depth || floor.depth_m || 8;
  const structure = architecture.structure;
  const title = `RENCANA STRUKTUR LANTAI ${floor.floor_index}`;
  const bounds = { x1: 112, x2: 574, y1: 96, y2: 420 };
  const scale = chooseScale({ spanWidth: width + 2, spanHeight: depth + 2, maxWidth: bounds.x2 - bounds.x1, maxHeight: bounds.y2 - bounds.y1 });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  drawSheet(ctx, { ...frame, title, subtitle: `Kolom K1, balok B1, pelat S1 · skematik · belum dihitung`, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · luas pelat ${fmt(width * depth, 2)} m² · tebal & tulangan belum dihitung`);

  ctx.rect(ox, oy, planW, planD, { fill: 0.998, stroke: 0.15, width: 0.55 });
  // Panel pelat (di antara balok).
  ctx.hatchRect(ox + 1, oy + 1, planW - 2, planD - 2, { spacing: 8, gray: 0.84, width: 0.16, slope: 1 });
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, 'structure');

  if (structure) {
    structure.beams.forEach((beam) => {
      if (beam.orient === 'h') {
        ctx.line(ox + beam.a * pt, oy + beam.coord * pt, ox + beam.b * pt, oy + beam.coord * pt, { width: 1.0, gray: 0.12 });
        ctx.text(beam.tag, ox + ((beam.a + beam.b) / 2) * pt, oy + beam.coord * pt - 3, { size: 4.5, align: 'center', gray: 0.35 });
      } else {
        ctx.line(ox + beam.coord * pt, oy + beam.a * pt, ox + beam.coord * pt, oy + beam.b * pt, { width: 1.0, gray: 0.12 });
        ctx.text(beam.tag, ox + beam.coord * pt + 5, oy + ((beam.a + beam.b) / 2) * pt, { size: 4.5, align: 'center', gray: 0.35 });
      }
    });
    structure.columns.forEach((col) => {
      const x = ox + col.x * pt;
      const y = oy + col.y * pt;
      const s = Math.max(4, Math.min(8, 0.24 * pt));
      ctx.rect(x - s / 2, y - s / 2, s, s, { fill: 0.3, stroke: 0.05, width: 0.4 });
    });
  }
  const grid = architecture.grid;
  const gridX = grid?.x || [{ coord: 0, label: 'A' }, { coord: width, label: 'B' }];
  const gridY = grid?.y || [{ coord: 0, label: '1' }, { coord: depth, label: '2' }];
  for (let i = 1; i < gridX.length; i += 1) {
    const a = ox + gridX[i - 1].coord * pt;
    const b = ox + gridX[i].coord * pt;
    if (b - a > 9) drawDimensionHorizontal(ctx, a, b, oy + planD + 24, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + planW, oy + planD + 40, `${fmt(width, 2)} m`, { size: 6 });
  for (let i = 1; i < gridY.length; i += 1) {
    const a = oy + gridY[i - 1].coord * pt;
    const b = oy + gridY[i].coord * pt;
    if (b - a > 9) drawDimensionVertical(ctx, ox - 17, a, b, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, ox - 54, oy, oy + planD, `${fmt(depth, 2)} m`, { size: 6 });

  ctx.rect(DRAW.x + 260, 452, 356, 58, { fill: 0.992, stroke: 0.35, width: 0.4 });
  ctx.text('CATATAN STRUKTUR', DRAW.x + 267, 463, { size: 6.4, font: 'bold' });
  ctx.paragraph(
    `Grid ${gridX.length} × ${gridY.length} dengan ${structure?.summary?.columns ?? 0} kolom K1 dan ${structure?.summary?.beams ?? 0} segmen balok B1. `
    + 'Label K1/B1/S1 hanya penanda skematik; dimensi penampang, jumlah tulangan, dan tebal pelat BELUM dihitung. '
    + 'Perlu analisis struktur oleh engineer.',
    DRAW.x + 267, 472, 342, { size: 5.1, lineHeight: 6.6, gray: 0.25 },
  );
  drawScaleBar(ctx, DRAW.x + 8, 510, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 500, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawRoofFramePlan(ctx, frame, model) {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || 10;
  const depth = meta.footprint?.depth || 8;
  const roof = architecture.roof;
  const title = 'RENCANA RANGKA ATAP';
  const bounds = { x1: 112, x2: 574, y1: 96, y2: 420 };
  const scale = chooseScale({ spanWidth: width + 2.2, spanHeight: depth + 2.2, maxWidth: bounds.x2 - bounds.x1, maxHeight: bounds.y2 - bounds.y1 });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  drawSheet(ctx, { ...frame, title, subtitle: 'Rangka atap skematik · jarak & dimensi kuda-kuda belum dihitung', scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · tipe atap ${roof.type} · ridge ${roof.ridge.axis.toUpperCase()} · bentang pendek ${fmt(Math.min(width, depth), 2)} m`);

  ctx.rect(ox, oy, planW, planD, { fill: 0.997, stroke: 0.15, width: 0.55 });
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, 'roof-frame');
  const a = roof.ridge.a;
  const b = roof.ridge.b;
  ctx.line(ox + a[0] * pt, oy + a[1] * pt, ox + b[0] * pt, oy + b[1] * pt, { width: 1.3 });
  // Kuda-kuda skematik tegak lurus ridge, jarak seragam skematik.
  const alongX = roof.ridge.axis === 'x';
  const spanLen = alongX ? width : depth;
  const trussCount = Math.max(2, Math.round(spanLen / 3));
  for (let i = 0; i <= trussCount; i += 1) {
    const coord = (spanLen * i) / trussCount;
    if (alongX) {
      const x = ox + coord * pt;
      ctx.line(x, oy, x, oy + planD, { width: 0.65, gray: 0.2 });
      // Bracing diagonal tipikal.
      if (i > 0) {
        const px = ox + ((spanLen * (i - 1)) / trussCount) * pt;
        ctx.line(px, oy + planD, x, oy, { width: 0.28, gray: 0.55, dash: [3, 2] });
      }
    } else {
      const y = oy + coord * pt;
      ctx.line(ox, y, ox + planW, y, { width: 0.65, gray: 0.2 });
      if (i > 0) {
        const py = oy + ((spanLen * (i - 1)) / trussCount) * pt;
        ctx.line(ox + planW, py, ox, y, { width: 0.28, gray: 0.55, dash: [3, 2] });
      }
    }
  }
  // Gording skematik sejajar ridge.
  if (alongX) {
    for (let j = 1; j < 4; j += 1) {
      const y = oy + (planD * j) / 4;
      ctx.line(ox, y, ox + planW, y, { width: 0.35, gray: 0.45 });
    }
  } else {
    for (let j = 1; j < 4; j += 1) {
      const x = ox + (planW * j) / 4;
      ctx.line(x, oy, x, oy + planD, { width: 0.35, gray: 0.45 });
    }
  }
  const grid = architecture.grid;
  const gridX = grid?.x || [{ coord: 0, label: 'A' }, { coord: width, label: 'B' }];
  const gridY = grid?.y || [{ coord: 0, label: '1' }, { coord: depth, label: '2' }];
  for (let i = 1; i < gridX.length; i += 1) {
    const xa = ox + gridX[i - 1].coord * pt;
    const xb = ox + gridX[i].coord * pt;
    if (xb - xa > 9) drawDimensionHorizontal(ctx, xa, xb, oy + planD + 24, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + planW, oy + planD + 40, `${fmt(width, 2)} m`, { size: 6 });
  for (let i = 1; i < gridY.length; i += 1) {
    const ya = oy + gridY[i - 1].coord * pt;
    const yb = oy + gridY[i].coord * pt;
    if (yb - ya > 9) drawDimensionVertical(ctx, ox - 17, ya, yb, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, ox - 54, oy, oy + planD, `${fmt(depth, 2)} m`, { size: 6 });

  ctx.rect(DRAW.x + 260, 452, 356, 58, { fill: 0.992, stroke: 0.35, width: 0.4 });
  ctx.text('CATATAN RANGKA ATAP', DRAW.x + 267, 463, { size: 6.4, font: 'bold' });
  ctx.paragraph(
    `Garis kuda-kuda dan bracing di atas skematik (${trussCount + 1} garis kuda-kuda). `
    + 'Jenis rangka (kayu/baja), dimensi profil, jarak kuda-kuda, sambungan, dan penutup atap BELUM dihitung — '
    + 'wajib divalidasi engineer/arsitek.',
    DRAW.x + 267, 472, 342, { size: 5.1, lineHeight: 6.6, gray: 0.25 },
  );
  drawScaleBar(ctx, DRAW.x + 8, 510, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 500, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawDetailSheet(ctx, frame, model) {
  const title = 'DETAIL KONSTRUKSI SKEMATIK';
  drawSheet(ctx, { ...frame, title, subtitle: 'Tipical detail — dimensi & tulangan belum dihitung', scale: '—' });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · hanya kerangka gambar; bukan detail pelaksanaan`);
  const panels = [
    { x: 38, y: 94, w: 188, h: 190, title: 'DETAIL 1 — PONDASI TELAPAK & SLOOF' },
    { x: 234, y: 94, w: 188, h: 190, title: 'DETAIL 2 — KOLOM, BALOK & PELAT' },
    { x: 430, y: 94, w: 200, h: 190, title: 'DETAIL 3 — SAMBUNGAN RANGKA ATAP' },
  ];
  panels.forEach((panel) => {
    ctx.rect(panel.x, panel.y, panel.w, panel.h, { fill: 0.996, stroke: 0.2, width: 0.55 });
    ctx.rect(panel.x, panel.y, panel.w, 16, { fill: 0.93, stroke: 0.2, width: 0.35 });
    ctx.text(panel.title, panel.x + 6, panel.y + 10.5, { size: 5.6, font: 'bold' });
  });

  // Detail 1: pondasi + sloof + kolom + tanah.
  {
    const { x, y, w, h } = panels[0];
    const cx = x + w / 2;
    const gy = y + h - 56;
    drawSoilHatch(ctx, x + 12, gy + 16, w - 24, 24);
    ctx.line(x + 10, gy + 16, x + w - 10, gy + 16, { width: 1.2 });
    drawFootingSymbol(ctx, cx, gy + 24, 40);
    ctx.rect(cx - 9, gy - 16, 18, 43, { fill: 0.82, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 9, gy - 16, 18, 43, { spacing: 3.4, gray: 0.35, width: 0.2 });
    ctx.rect(x + 28, gy - 2, w - 56, 11, { fill: 0.86, stroke: 0.1, width: 0.5 });
    ctx.hatchRect(x + 28, gy - 2, w - 56, 11, { spacing: 4, gray: 0.35, width: 0.18 });
    ctx.text('SLOOF S1', x + w - 32, gy - 12, { size: 4.8, gray: 0.25 });
    ctx.text('KOLOM K1', cx + 13, gy - 22, { size: 4.8, gray: 0.25 });
    ctx.text('PONDASI TELAPAK F1', cx, y + h - 7, { size: 4.8, align: 'center', gray: 0.25 });
  }
  // Detail 2: kolom + balok + pelat.
  {
    const { x, y, w, h } = panels[1];
    const cx = x + 74;
    ctx.rect(cx - 11, y + 34, 22, h - 58, { fill: 0.82, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 34, 22, h - 58, { spacing: 4, gray: 0.32, width: 0.2 });
    ctx.rect(cx - 11, y + 34, w - 70, 20, { fill: 0.86, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 34, w - 70, 20, { spacing: 4, gray: 0.32, width: 0.2 });
    ctx.rect(cx - 11, y + 22, w - 70, 12, { fill: 0.94, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 22, w - 70, 12, { spacing: 3.6, gray: 0.4, width: 0.16 });
    ctx.text('PELAT S1', x + w - 72, y + 46, { size: 4.8, gray: 0.25 });
    ctx.text('BALOK B1', x + w - 72, y + 60, { size: 4.8, gray: 0.25 });
    ctx.text('KOLOM K1', cx + 18, y + 112, { size: 4.8, gray: 0.25 });
    // Garis tulangan putus-putus simbolis (bukan jumlah tulangan).
    ctx.line(cx - 5, y + 40, cx - 5, y + h - 30, { width: 0.3, gray: 0.4, dash: [2, 2] });
    ctx.line(cx + 5, y + 40, cx + 5, y + h - 30, { width: 0.3, gray: 0.4, dash: [2, 2] });

  }
  // Detail 3: rangka atap.
  {
    const { x, y, w, h } = panels[2];
    const baseY = y + h - 52;
    const left = [x + 22, baseY];
    const right = [x + w - 22, baseY];
    const apex = [x + w / 2, y + 42];
    ctx.line(left[0], left[1], apex[0], apex[1], { width: 1.1 });
    ctx.line(right[0], right[1], apex[0], apex[1], { width: 1.1 });
    ctx.line(left[0], left[1], right[0], right[1], { width: 1.1 });
    ctx.line(x + 36, baseY - 2, x + w - 36, baseY - 2, { width: 0.7 });
    ctx.line(x + w / 2, baseY, apex[0], apex[1], { width: 0.55 });
    ctx.line(x + 56, baseY, x + w / 2 - 12, apex[1] + 32, { width: 0.45, gray: 0.3 });
    ctx.line(x + w - 56, baseY, x + w / 2 + 12, apex[1] + 32, { width: 0.45, gray: 0.3 });
    ctx.line(left[0], left[1], right[0], right[1], { width: 1.1 });
    ctx.text('GORDING', x + w / 2, y + 40, { size: 4.8, align: 'center', gray: 0.25 });
    ctx.text('KUDA-KUDA', x + w / 2, baseY - 12, { size: 4.8, align: 'center', gray: 0.25 });
    ctx.text('IKATAN ANGIN', x + w / 2, baseY + 20, { size: 4.8, align: 'center', gray: 0.25 });

  }

  // Tabel status komponen.
  const rows = [
    ['Pondasi telapak / sloof', 'Belum divalidasi', 'Data tanah & perhitungan struktur belum ada'],
    ['Kolom / balok / pelat', 'Belum divalidasi', 'Dimensi penampang & tulangan belum dihitung'],
    ['Rangka atap', 'Belum divalidasi', 'Jenis, profil, jarak kuda-kuda & sambungan belum dihitung'],
    ['Dinding & bukaan', 'Skematik', 'Posisi mengikuti denah; detail kusen/ambang belum ada'],
  ];
  let ty = 302;
  ctx.text('STATUS KOMPONEN KONSTRUKSI', DRAW.x + 16, ty, { size: 6.6, font: 'bold' });
  ty += 8;
  const colX = [DRAW.x + 16, DRAW.x + 238, DRAW.x + 346];
  ctx.rect(DRAW.x + 12, ty, DRAW.w - 24, 15, { fill: 0.9, stroke: 0.2, width: 0.35 });
  ['KOMPONEN', 'STATUS', 'DASAR / KETERANGAN'].forEach((label, idx) => ctx.text(label, colX[idx] + 4, ty + 10, { size: 5.4, font: 'bold' }));
  ty += 15;
  rows.forEach((row, idx) => {
    if (idx % 2) ctx.rect(DRAW.x + 12, ty, DRAW.w - 24, 16, { fill: 0.975 });
    row.forEach((cell, cidx) => ctx.text(cell, colX[cidx] + 4, ty + 10.5, {
      size: 5.4, font: cidx === 1 ? 'bold' : 'regular',
      gray: cidx === 1 ? 0.1 : 0.25,
    }));
    ctx.line(DRAW.x + 12, ty + 16, DRAW.x + DRAW.w - 12, ty + 16, { width: 0.2, gray: 0.65 });
    ty += 16;
  });
  ctx.rect(DRAW.x + 12, 310, DRAW.w - 24, 15 + rows.length * 16, { stroke: 0.25, width: 0.4 });
  ctx.paragraph(
    'SEMUA detail di atas hanya kerangka gambar (blok ukuran); angka dimensi/tulangan belum dihitung dan tidak boleh dibaca sebagai spesifikasi pelaksanaan. '
    + 'Lengkapi dengan perhitungan struktur dan detail standar engineer sebelum dikerjakan.',
    DRAW.x + 16, ty + 16, DRAW.w - 32, { size: 5.5, lineHeight: 7.2, gray: 0.2 },
  );
  drawBottomTitle(ctx, title, null);
}

/* ------------------------- Engineering record sheets ---------------------- */

function appliedEngineeringBridge(model) {
  return model.architecture?.structure?.engineering || null;
}

function formatSectionMm(item) {
  const section = item?.section_m;
  if (!section) return 'DATA BELUM TERSEDIA';
  if (item.kind === 'column' || item.kind === 'beam') {
    if (section.b_m == null || section.h_m == null) return 'DATA BELUM TERSEDIA';
    return `${fmt(section.b_m * 1000, 0)} × ${fmt(section.h_m * 1000, 0)} mm (b × h)`;
  }
  if (item.kind === 'slab') {
    if (section.thickness_m == null) return 'DATA BELUM TERSEDIA';
    return `t = ${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  if (item.kind === 'foundation') {
    const parts = [section.width_m, section.length_m, section.thickness_m];
    if (parts.some((value) => value == null)) return 'DATA BELUM TERSEDIA';
    return `${fmt(section.width_m * 1000, 0)} × ${fmt(section.length_m * 1000, 0)} × ${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  return 'DATA BELUM TERSEDIA';
}

function formatMaterial(item) {
  const material = item?.material;
  if (!material) return '—';
  const parts = [];
  if (material.fc_kPa != null) parts.push(`fc ${fmt(material.fc_kPa / 1000, 1)} MPa`);
  if (material.fy_kPa != null) parts.push(`fy ${fmt(material.fy_kPa / 1000, 0)} MPa`);
  return parts.length ? parts.join(' · ') : '—';
}

function formatReinforcement(item) {
  if (!item?.calculated || !item.reinforcement) return 'DATA BELUM TERSEDIA';
  const rebar = item.reinforcement;
  if (item.kind === 'column') {
    const bars = rebar.longitudinal || {};
    const tie = rebar.tie || {};
    const main = bars.bars_count != null && bars.bar_diameter_mm != null
      ? `${fmt(bars.bars_count, 0)}Ø${fmt(bars.bar_diameter_mm, 0)}`
      : 'DATA BELUM TERSEDIA';
    const stirrup = tie.diameter_mm != null && tie.spacing_mm != null
      ? `sengkang Ø${fmt(tie.diameter_mm, 0)}@${fmt(tie.spacing_mm, 0)} mm`
      : 'sengkang DATA BELUM TERSEDIA';
    return `${main} · ${stirrup}`;
  }
  if (item.kind === 'beam') {
    const flex = rebar.flexure || {};
    const stirrup = rebar.stirrup || {};
    const main = flex.bars_count != null && flex.bar_diameter_mm != null
      ? `${fmt(flex.bars_count, 0)}Ø${fmt(flex.bar_diameter_mm, 0)}`
      : 'DATA BELUM TERSEDIA';
    const shear = stirrup.diameter_mm != null && stirrup.spacing_mm != null
      ? `sengkang Ø${fmt(stirrup.diameter_mm, 0)}@${fmt(stirrup.spacing_mm, 0)} mm`
      : 'sengkang DATA BELUM TERSEDIA';
    return `${main} · ${shear}`;
  }
  if (item.kind === 'slab' || item.kind === 'foundation') {
    const flex = rebar.flexure || {};
    if (flex.bar_diameter_mm == null || flex.spacing_mm == null) return 'DATA BELUM TERSEDIA';
    return `Ø${fmt(flex.bar_diameter_mm, 0)}@${fmt(flex.spacing_mm, 0)} mm`;
  }
  return 'DATA BELUM TERSEDIA';
}

function drawSchedulePage(ctx, frame, model) {
  const title = 'JADWAL ELEMEN STRUKTUR';
  const record = model.validation?.engineering_record || {};
  const bridge = appliedEngineeringBridge(model);
  const subtitle = record.revision != null
    ? `Record revisi ${record.revision} · ${record.stale ? 'STALE' : (record.applied ? 'diterapkan' : 'tidak diterapkan')}`
    : 'Belum ada record engineering';
  drawSheet(ctx, { ...frame, title, subtitle, scale: '—' });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · hanya nilai dari desain berstatus calculated`);

  if (!bridge) {
    ctx.rect(DRAW.x + 12, 108, DRAW.w - 24, 96, { fill: 0.99, stroke: 0.25, width: 0.5 });
    ctx.text('DATA BELUM TERSEDIA', DRAW.x + DRAW.w / 2, 142, { size: 13, font: 'bold', align: 'center' });
    const reason = record.present
      ? (record.stale
        ? 'Record engineering lebih lama dari geometri denah (stale); jalankan ulang pipeline agar jadwal terisi.'
        : 'Record engineering ada tetapi belum ada elemen yang diterapkan ke gambar.')
      : 'Belum ada record engineering yang tersimpan untuk proyek ini.';
    ctx.paragraph(reason, DRAW.x + 30, 162, DRAW.w - 60, { size: 6.4, lineHeight: 8.4, gray: 0.2 });
    drawBottomTitle(ctx, title, null);
    return;
  }

  const counts = bridge.counts || {};
  const summary = [
    ['TOTAL', counts.total, 'elemen model'],
    ['TERHITUNG', counts.calculated, 'calculated'],
    ['PERLU DATA', counts.requires_data, 'requires_data'],
    ['GAGAL', (Number(counts.design_check_failed) || 0) + (Number(counts.section_insufficient) || 0), 'check failed'],
    ['BELUM DIDESAIN', counts.not_designed, 'not_designed'],
  ];
  summary.forEach(([label, value, note], idx) => {
    const x = DRAW.x + 8 + idx * 119;
    ctx.rect(x, 78, 112, 34, { fill: idx === 0 ? 0.96 : 0.985, stroke: 0.3, width: 0.4 });
    ctx.text(label, x + 6, 90, { size: 5.4, font: 'bold', gray: 0.3 });
    ctx.text(String(value ?? 0), x + 105, 92, { size: 12, font: 'bold', align: 'right' });
    ctx.text(note, x + 6, 102, { size: 4.8, gray: 0.4 });
  });

  const cols = [
    { x: DRAW.x + 8, w: 54, label: 'JENIS' },
    { x: DRAW.x + 64, w: 150, label: 'TIPE / TAG ELEMEN' },
    { x: DRAW.x + 216, w: 120, label: 'DIMENSI' },
    { x: DRAW.x + 338, w: 92, label: 'MUTU' },
    { x: DRAW.x + 432, w: 118, label: 'TULANGAN' },
    { x: DRAW.x + 552, w: 30, label: 'JLH' },
    { x: DRAW.x + 584, w: 42, label: 'STATUS' },
  ];
  let y = 120;
  ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 15, { fill: 0.9, stroke: 0.25, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x + 2, y + 10, { size: 5.2, font: 'bold' }));
  y += 15;

  const kindLabel = { columns: 'KOLOM', beams: 'BALOK', slabs: 'PELAT', foundations: 'PONDASI' };
  const rows = [];
  for (const kind of ['columns', 'beams', 'slabs', 'foundations']) {
    const list = bridge.schedules?.[kind] || [];
    for (const group of list) {
      const item = (bridge.elements?.[kind] || []).find((entry) => group.tags.includes(entry.tag)) || { kind: kind.slice(0, -1) };
      const tags = group.tags.length > 2
        ? `${group.tags[0]} … (+${group.tags.length - 1})`
        : group.tags.join(', ');
      rows.push([
        kindLabel[kind],
        tags || '—',
        formatSectionMm(item),
        formatMaterial(item),
        formatReinforcement(item),
        String(group.count),
        'TERHITUNG',
      ]);
    }
    const pending = list.uncalculated || [];
    if (pending.length) {
      const byStatus = {};
      for (const entry of pending) byStatus[entry.status] = (byStatus[entry.status] || 0) + 1;
      rows.push([
        kindLabel[kind],
        pending.slice(0, 2).map((entry) => entry.element_id).join(', ') + (pending.length > 2 ? ' …' : ''),
        'DATA BELUM TERSEDIA',
        '—',
        'DATA BELUM TERSEDIA',
        String(pending.length),
        Object.entries(byStatus).map(([key, value]) => `${key}:${value}`).join(' '),
      ]);
    }
  }
  if (!rows.length) {
    rows.push(['—', '—', 'DATA BELUM TERSEDIA', '—', 'DATA BELUM TERSEDIA', '0', 'KOSONG']);
  }
  const maxRows = Math.max(1, Math.floor((488 - y) / 16));
  const shown = rows.slice(0, maxRows);
  shown.forEach((row, idx) => {
    if (idx % 2) ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 16, { fill: 0.975 });
    cols.forEach((col, cidx) => {
      ctx.text(ctx.truncate(String(row[cidx] ?? '—'), col.w - 4, 4.9), col.x + 2, y + 10.4, {
        size: 4.9,
        font: cidx === 0 || cidx === 6 ? 'bold' : 'regular',
        gray: cidx === 6 && row[6] !== 'TERHITUNG' ? 0.25 : 0.12,
      });
    });
    ctx.line(DRAW.x + 6, y + 16, DRAW.x + DRAW.w - 6, y + 16, { width: 0.18, gray: 0.7 });
    y += 16;
  });
  if (rows.length > shown.length) {
    ctx.text(`… ${rows.length - shown.length} baris jadwal lain tidak muat di lembar ini.`, DRAW.x + 10, y + 11, { size: 5.3, gray: 0.35 });
  }
  ctx.rect(DRAW.x + 6, 120, DRAW.w - 12, y - 120, { stroke: 0.22, width: 0.4 });
  ctx.text(
    `Status dokumen: ${model.validation?.document_status || '—'} · ${bridge.note || ''}`,
    DRAW.x + 10, 515, { size: 5.2, gray: 0.28 },
  );
  drawBottomTitle(ctx, title, null);
}

function pickCalculated(bridge, kind) {
  return (bridge?.elements?.[kind] || []).find((item) => item.calculated) || null;
}

function drawReinforcementDetailPage(ctx, frame, model) {
  const title = 'DETAIL PEMBESIAN DARI DESAIN';
  const record = model.validation?.engineering_record || {};
  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: record.revision != null ? `Record revisi ${record.revision} · hanya elemen calculated` : 'Belum ada record',
    scale: '—',
  });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · angka disalin dari hasil desain; bukan DED tervalidasi`);
  const bridge = appliedEngineeringBridge(model);
  const panels = [
    { kind: 'columns', title: 'DETAIL PEMBESIAN KOLOM', x: 32, y: 82, w: 290, h: 190 },
    { kind: 'beams', title: 'DETAIL PEMBESIAN BALOK', x: 330, y: 82, w: 290, h: 190 },
    { kind: 'slabs', title: 'DETAIL PEMBESIAN PELAT', x: 32, y: 282, w: 290, h: 190 },
    { kind: 'foundations', title: 'DETAIL PEMBESIAN PONDASI', x: 330, y: 282, w: 290, h: 190 },
  ];
  panels.forEach((panel) => {
    ctx.rect(panel.x, panel.y, panel.w, panel.h, { fill: 0.996, stroke: 0.2, width: 0.55 });
    ctx.rect(panel.x, panel.y, panel.w, 16, { fill: 0.93, stroke: 0.2, width: 0.35 });
    ctx.text(panel.title, panel.x + 6, panel.y + 10.5, { size: 5.8, font: 'bold' });
    const item = pickCalculated(bridge, panel.kind);
    if (!item) {
      ctx.rect(panel.x + 16, panel.y + 40, panel.w - 32, 48, { fill: 0.97, stroke: 0.35, width: 0.45 });
      ctx.text('DATA BELUM TERSEDIA', panel.x + panel.w / 2, panel.y + 62, { size: 8.2, font: 'bold', align: 'center' });
      ctx.paragraph(
        record.stale
          ? 'Record engineering stale terhadap geometri denah; hasil desain tidak diterapkan.'
          : 'Belum ada elemen terhitung untuk jenis ini pada record engineering.',
        panel.x + 24, panel.y + 76, panel.w - 48, { size: 5.4, lineHeight: 7, gray: 0.3 },
      );
      return;
    }
    const sx = panel.x + 22;
    const sy = panel.y + 34;
    const sw = 104;
    const sh = 112;
    const section = item.section_m || {};
    if (panel.kind === 'columns' || panel.kind === 'beams') {
      const b = Number(section.b_m) || 0.3;
      const hDim = Number(section.h_m) || 0.4;
      const ratio = b / hDim;
      let rw = sw * 0.62;
      let rh = rw / ratio;
      if (rh > sh * 0.8) { rh = sh * 0.8; rw = rh * ratio; }
      const rx = sx + (sw - rw) / 2;
      const ry = sy + (sh - rh) / 2;
      ctx.rect(rx, ry, rw, rh, { fill: 0.9, stroke: 0.1, width: 0.7 });
      ctx.hatchRect(rx, ry, rw, rh, { spacing: 4.2, gray: 0.45, width: 0.16, slope: 1 });
      // Titik tulangan digambar sesuai jumlah yang dilaporkan (maks 24 titik).
      const bars = panel.kind === 'columns' ? item.reinforcement?.longitudinal : item.reinforcement?.flexure;
      const count = Math.min(24, Math.max(0, Number(bars?.bars_count) || 0));
      if (count > 0) {
        const colsN = Math.min(count, Math.ceil(Math.sqrt(count)));
        const rowsN = Math.ceil(count / colsN);
        for (let i = 0; i < count; i += 1) {
          const cx = rx + 4 + ((i % colsN) * (rw - 8)) / Math.max(1, colsN - 1);
          const cy = ry + 4 + (Math.floor(i / colsN) * (rh - 8)) / Math.max(1, rowsN - 1);
          ctx.circle(cx, cy, 1.6, { fill: 0.15, stroke: 0, width: 0.2 });
        }
      }
      ctx.text(`${fmt(b * 1000, 0)} × ${fmt(hDim * 1000, 0)} mm`, rx + rw / 2, ry + rh + 8, { size: 5.2, align: 'center', gray: 0.25 });
    } else if (panel.kind === 'slabs') {
      const rx = sx + 4;
      const ry = sy + 26;
      const rw = sw - 8;
      const rh = 34;
      ctx.rect(rx, ry, rw, rh, { fill: 0.92, stroke: 0.1, width: 0.65 });
      ctx.hatchRect(rx, ry, rw, rh, { spacing: 4, gray: 0.45, width: 0.15, slope: 1 });
      for (let i = 0; i <= 6; i += 1) {
        const cx = rx + 6 + (i * (rw - 12)) / 6;
        ctx.circle(cx, ry + 7, 1.5, { fill: 0.15, stroke: 0, width: 0.2 });
      }
      ctx.text(`t = ${fmt((Number(section.thickness_m) || 0) * 1000, 0)} mm`, rx + rw / 2, ry + rh + 9, { size: 5.2, align: 'center', gray: 0.25 });
    } else {
      const rx = sx + 4;
      const ry = sy + 18;
      const rw = sw - 8;
      const rh = 58;
      ctx.rect(rx, ry, rw, rh, { fill: 0.92, stroke: 0.1, width: 0.65 });
      ctx.hatchRect(rx, ry, rw, rh, { spacing: 4, gray: 0.45, width: 0.15, slope: 1 });
      const colsN = 4;
      const rowsN = 3;
      for (let r = 0; r < rowsN; r += 1) {
        for (let c = 0; c < colsN; c += 1) {
          ctx.circle(rx + 8 + (c * (rw - 16)) / (colsN - 1), ry + 8 + (r * (rh - 16)) / (rowsN - 1), 1.5, { fill: 0.15, stroke: 0, width: 0.2 });
        }
      }
      ctx.text(
        `${fmt((Number(section.width_m) || 0) * 1000, 0)} × ${fmt((Number(section.length_m) || 0) * 1000, 0)} × ${fmt((Number(section.thickness_m) || 0) * 1000, 0)} mm`,
        rx + rw / 2, ry + rh + 9, { size: 4.8, align: 'center', gray: 0.25 },
      );
    }

    const tx = panel.x + 138;
    let ty = panel.y + 36;
    const line = (label, value) => {
      ctx.text(label, tx, ty, { size: 5.1, gray: 0.32 });
      ctx.text(ctx.truncate(String(value), panel.w - 146, 5.8, 'bold'), tx, ty + 8.2, { size: 5.8, font: 'bold' });
      ty += 20;
    };
    line('ELEMEN', item.element_id);
    line('PENAMPANG', formatSectionMm(item));
    line('MUTU', formatMaterial(item));
    line('TULANGAN', formatReinforcement(item));
    const cover = item.reinforcement?.cover_m;
    line('SELIMUT', cover != null ? `${fmt(cover * 1000, 0)} mm` : 'DATA BELUM TERSEDIA');
    if (item.utilization != null) line('UTILISASI', `${fmt(item.utilization * 100, 1)}%`);
  });
  ctx.text(
    `Status: ${model.validation?.document_status || '—'} · nilai null/tidak tersedia tidak digambar sebagai angka contoh.`,
    DRAW.x + 10, 514, { size: 5.4, font: 'bold', gray: 0.18 },
  );
  drawBottomTitle(ctx, title, null);
}

function drawValidationPage(ctx, frame, model) {
  const { validation, meta } = model;
  const title = 'VALIDASI MODEL & KONSISTENSI';
  drawSheet(ctx, { ...frame, title, subtitle: 'Error / peringatan / informasi ketidaklengkapan', scale: '—' });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · status: ${validation.document_status}`);
  const issues = validation.issues || [];
  // Ringkasan status.
  const boxes = [
    ['ERROR', validation.counts.error, 'geometri harus diperbaiki'],
    ['PERINGATAN', validation.counts.warning, 'perlu ditinjau / dilengkapi'],
    ['INFORMASI', validation.counts.info, 'batas & asumsi'],
  ];
  boxes.forEach(([label, count, note], idx) => {
    const x = DRAW.x + 8 + idx * 196;
    ctx.rect(x, 86, 184, 34, { fill: count > 0 && idx === 0 ? 0.94 : 0.98, stroke: 0.3, width: 0.45 });
    ctx.text(label, x + 7, 98, { size: 6.2, font: 'bold', gray: 0.25 });
    ctx.text(String(count), x + 176, 100, { size: 13, font: 'bold', align: 'right', gray: 0.1 });
    ctx.text(note, x + 7, 110, { size: 5.0, gray: 0.4 });
  });
  ctx.rect(DRAW.x + 8, 126, DRAW.w - 16, 26, { fill: 0.93, stroke: 0.15, width: 0.5 });
  ctx.text(`STATUS DOKUMEN: ${validation.document_status}`, DRAW.x + 16, 137, { size: 7.2, font: 'bold', gray: 0.08 });
  ctx.text(validation.note, DRAW.x + 16, 147, { size: 5.2, gray: 0.25 });

  // Tabel isu.
  let y = 162;
  const cols = [
    { x: DRAW.x + 10, w: 44, label: 'JENIS' },
    { x: DRAW.x + 56, w: 112, label: 'KODE' },
    { x: DRAW.x + 170, w: 56, label: 'LOKASI' },
    { x: DRAW.x + 228, w: DRAW.w - 248, label: 'KETERANGAN' },
  ];
  ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 15, { fill: 0.9, stroke: 0.25, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x + 2, y + 10, { size: 5.3, font: 'bold' }));
  y += 15;
  const maxIssues = Math.max(1, Math.floor((498 - y) / 15));
  const shown = issues.slice(0, maxIssues);
  shown.forEach((issue, idx) => {
    const rowH = 15;
    if (idx % 2) ctx.rect(DRAW.x + 6, y, DRAW.w - 12, rowH, { fill: 0.975 });
    const kind = issue.severity === 'error' ? 'ERROR' : issue.severity === 'warning' ? 'PERINGATAN' : 'INFO';
    const loc = issue.floor ? `Lantai ${issue.floor}` : (issue.room || '—');
    ctx.text(kind, cols[0].x + 2, y + 10, { size: 5.2, font: 'bold', gray: issue.severity === 'warning' ? 0.2 : 0.1 });
    ctx.text(ctx.truncate(issue.code, cols[1].w - 4, 5.2), cols[1].x + 2, y + 10, { size: 5.2 });
    ctx.text(ctx.truncate(loc, cols[2].w - 4, 5.2), cols[2].x + 2, y + 10, { size: 5.2, gray: 0.3 });
    ctx.text(ctx.truncate(issue.message, cols[3].w - 4, 5.2), cols[3].x + 2, y + 10, { size: 5.2, gray: 0.2 });
    ctx.line(DRAW.x + 6, y + rowH, DRAW.x + DRAW.w - 6, y + rowH, { width: 0.18, gray: 0.7 });
    y += rowH;
  });
  if (issues.length > shown.length) {
    ctx.text(`… ${issues.length - shown.length} isu lain tidak ditampilkan pada lembar ini.`, cols[0].x, y + 11, { size: 5.2, gray: 0.35 });
  }
  const basis = validation.geometry_basis;
  ctx.line(DRAW.x + 6, 503, DRAW.x + DRAW.w - 6, 503, { width: 0.4, gray: 0.4 });
  ctx.text(
    `Basis geometri: ${basis.source} · tapak ${basis.footprint ? `${fmt(basis.footprint.width)} × ${fmt(basis.footprint.depth)} m` : '—'} · `
    + `${basis.floor_count} lantai · ${basis.rooms} ruang · ${basis.doors} pintu · ${basis.windows} jendela · luas total ${fmt(basis.total_area_m2)} m²`,
    DRAW.x + 10, 515, { size: 5.2, gray: 0.3 },
  );
  ctx.text('Dokumen ini BUKAN DED TERVALIDASI sampai analisis & detail struktur/arsitektur dilengkapi engineer.', DRAW.x + 10, 525, {
    size: 5.2, font: 'bold', gray: 0.15,
  });
  drawBottomTitle(ctx, title, null);
}

/* --------------------------------- Notes --------------------------------- */

function drawNotesPage(ctx, frame, model) {
  const { project, analysis, meta } = model;
  drawSheet(ctx, {
    ...frame,
    title: 'CATATAN & ASUMSI',
    subtitle: 'Baca sebelum menggunakan gambar kerja',
    scale: '—',
  });
  drawAreaHeading(ctx, 'CATATAN & ASUMSI', project?.name || '');

  const leftX = DRAW.x + 6;
  const leftW = 286;
  const rightX = DRAW.x + 316;
  const rightW = DRAW.w - 322;

  const notes = [
    'Gambar kerja dihasilkan otomatis dari data proyek dan denah 2D tersimpan; seluruh gambar bersifat skematik.',
    'Gambar kerja hanya memuat gambar teknis (denah, tampak, potongan, atap, catatan). Volume, harga, dan rekapitulasi biaya ada di PDF RAB.',
    'Dinding, bukaan pintu/jendela, dimensi, dan denah ruang mengikuti data tata letak ruang yang tersedia; bukan hasil gambar arsitek detail.',
    'Rencana pondasi, sloof, kolom, balok, pelat, rangka atap, dan detail konstruksi hanya SKEMATIK: ukuran penampang/tulangan belum dihitung dan ditandai belum tervalidasi.',
    'Tidak memuat detail tulangan, kusen detail, sanitasi, listrik, atau MEP yang belum dihitung.',
    'Sebelum dipakai membangun, gambar wajib diperiksa, dilengkapi, dan ditandatangani arsitek/engineer berwenang.',
    meta.note,
    meta.land_area ? `Luas lahan tercatat: ${fmt(meta.land_area, 2)} m².` : 'Luas lahan belum tercatat.',
    meta.footprint
      ? `Tapak denah yang digambar: ${fmt(meta.footprint.width, 2)} × ${fmt(meta.footprint.depth, 2)} m (lahan × KDB).`
      : 'Tapak denah belum tersedia.',
  ];

  let y = DRAW.y + 34;
  ctx.text('CATATAN UMUM', leftX, y, { size: 8, font: 'bold' });
  y += 8;
  ctx.line(leftX, y, leftX + leftW, y, { width: 0.55 });
  y += 12;
  notes.forEach((note, index) => {
    ctx.text(`${index + 1}.`, leftX, y, { size: 6.4, font: 'bold' });
    y = ctx.paragraph(note, leftX + 12, y, leftW - 12, { size: 6.4, lineHeight: 8.2, gray: 0.12 });
    y += 5;
  });

  let ry = DRAW.y + 34;
  ctx.text('ASUMSI PERHITUNGAN', rightX, ry, { size: 8, font: 'bold' });
  ry += 8;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.55 });
  ry += 12;
  const rab = analysis?.rab_estimate || {};
  const assumptions = Array.isArray(rab.assumptions) ? rab.assumptions : [];
  if (assumptions.length) {
    assumptions.slice(0, 7).forEach((item) => {
      ctx.text('•', rightX, ry, { size: 6.2, font: 'bold' });
      ry = ctx.paragraph(String(item), rightX + 8, ry, rightW - 8, { size: 6.1, lineHeight: 7.8, gray: 0.15 });
      ry += 4;
    });
  } else {
    ry = ctx.paragraph('Tidak ada asumsi tambahan yang tercatat pada analisis terakhir.', rightX, ry, rightW, { size: 6.1, lineHeight: 8, gray: 0.35 });
  }

  ry += 12;
  ctx.text('PERINGATAN PERHITUNGAN', rightX, ry, { size: 8, font: 'bold' });
  ry += 8;
  ctx.line(rightX, ry, rightX + rightW, ry, { width: 0.55 });
  ry += 12;
  const warnings = Array.isArray(rab.warnings) ? rab.warnings : [];
  if (warnings.length) {
    warnings.slice(0, 7).forEach((item) => {
      ctx.text('•', rightX, ry, { size: 6.2, font: 'bold' });
      ry = ctx.paragraph(String(item), rightX + 8, ry, rightW - 8, { size: 6.1, lineHeight: 8, gray: 0.15 });
      ry += 4;
    });
  } else {
    ry = ctx.paragraph('Tidak ada peringatan perhitungan yang tercatat.', rightX, ry, rightW, { size: 6.1, lineHeight: 8, gray: 0.35 });
  }

  // Sumber data & status di bagian bawah
  const boxY = Math.min(Math.max(y, ry) + 12, 420);
  const boxH = Math.min(118, 526 - boxY);
  if (boxH > 55) {
    ctx.rect(leftX, boxY, DRAW.w - 12, boxH, { stroke: 0.35, width: 0.45, fill: 0.985 });
    ctx.text('SUMBER DATA & STATUS DOKUMEN', leftX + 8, boxY + 13, { size: 7, font: 'bold' });
    const rows = [
      ['Proyek', project?.name || '—'],
      ['Analisis', analysis ? `#${analysis.id} · ${dateLabel(analysis.completed_at || analysis.created_at)}` : 'belum ada'],
      ['Jumlah lembar', `${meta.sheet_count ?? '—'} lembar A4 landscape`],
      ['Lingkup gambar', 'Denah, tampak, potongan, atap, struktur skematik, validasi, catatan'],
      ['Status dokumen', model.validation?.document_status || 'SKEMATIK — BUKAN DED TERVALIDASI'],
    ];
    rows.forEach(([key, value], index) => {
      const rowY = boxY + 27 + index * 14;
      if (rowY + 6 > boxY + boxH) return;
      ctx.text(key, leftX + 10, rowY, { size: 6.2, gray: 0.3 });
      ctx.text(ctx.truncate(String(value), DRAW.w - 194, 6.4, index === rows.length - 1 ? 'bold' : 'regular'), leftX + 112, rowY, {
        size: 6.4, font: index === rows.length - 1 ? 'bold' : 'regular',
      });
      ctx.line(leftX + 6, rowY + 4.5, leftX + DRAW.w - 18, rowY + 4.5, { width: 0.2, gray: 0.65 });
    });
  }

  drawBottomTitle(ctx, 'CATATAN & ASUMSI', null);
}

/* -------------------------------- Model ---------------------------------- */

function computeModel(input) {
  return buildBuildingModel(input);
}

function sheetMetadata(model) {
  const { floors, meta } = model;
  const sheets = [
    { id: 'cover', type: 'cover', title: 'Daftar gambar & informasi proyek', description: 'Identitas proyek, daftar lembar gambar, status validasi, dan legenda simbol.' },
  ];
  floors.forEach((floor) => {
    sheets.push({
      id: `denah-lantai-${floor.floor_index}`,
      type: 'plan',
      floor_index: floor.floor_index,
      title: `Denah lantai ${floor.floor_index}`,
      description: `Tata letak ruang lantai ${floor.floor_index} (${fmt(floor.width_m)} × ${fmt(floor.depth_m)} m) dari model bangunan yang sama dengan tampak/potongan/struktur.`,
    });
  });
  if (floors.length) {
    [
      ['tampak-depan', 'Tampak depan', 'Tampak depan dari model yang sama: bukaan fasad, level, dan bentuk atap.'],
      ['tampak-belakang', 'Tampak belakang', 'Tampak belakang dari model yang sama.'],
      ['tampak-kiri', 'Tampak samping kiri', 'Tampak samping kiri dari model yang sama.'],
      ['tampak-kanan', 'Tampak samping kanan', 'Tampak samping kanan dari model yang sama.'],
      ['potongan-aa', 'Potongan A - A', 'Potongan memanjang: level, pelat, kolom/balok skematik, pondasi, dan rangka atap.'],
      ['potongan-bb', 'Potongan B - B', 'Potongan melintang: level, pelat, kolom/balok skematik, pondasi, dan rangka atap.'],
      ['rencana-atap', 'Rencana atap', 'Rencana atap dari footprint dan arah ridge yang sama dengan tampak/potongan.'],
      ['rencana-pondasi', 'Rencana pondasi & sloof', 'Denah pondasi telapak dan sloof skematik pada grid struktur (dimensi belum dihitung).'],
    ].forEach(([id, title, description]) => sheets.push({ id, type: id.split('-')[0], title, description }));
    floors.forEach((floor) => {
      sheets.push({
        id: `rencana-struktur-lantai-${floor.floor_index}`,
        type: 'structure',
        floor_index: floor.floor_index,
        title: `Rencana struktur lantai ${floor.floor_index}`,
        description: `Kolom, balok, dan pelat lantai ${floor.floor_index} pada grid yang sama; ukuran penampang belum dihitung.`,
      });
    });
    sheets.push({
      id: 'rencana-rangka-atap',
      type: 'roof-frame',
      title: 'Rencana rangka atap',
      description: 'Grid rangka atap skematik; jenis profil/jarak kuda-kuda belum dihitung.',
    });
    sheets.push({
      id: 'detail-konstruksi',
      type: 'detail',
      title: 'Detail konstruksi skematik',
      description: 'Detail tipikal pondasi, sambungan kolom-balok-pelat, dan rangka atap; dimensi/tulangan belum tervalidasi.',
    });
  }
  if (model.validation?.engineering_record?.present) {
    sheets.push({
      id: 'jadwal-struktur',
      type: 'schedule',
      title: 'Jadwal elemen struktur',
      description: 'Jadwal kolom, balok, pelat, dan pondasi dari record engineering (dimensi/tulangan hanya dari desain calculated).',
    });
    sheets.push({
      id: 'detail-pembesian',
      type: 'reinforcement-detail',
      title: 'Detail pembesian dari desain',
      description: 'Ringkasan tulangan dari hasil desain calculated per jenis elemen; komponen tidak tersedia ditandai DATA BELUM TERSEDIA.',
    });
  }
  sheets.push({
    id: 'validasi',
    type: 'validation',
    title: 'Validasi model & konsistensi',
    description: 'Daftar error, peringatan, dan informasi ketidaklengkapan model/struktur.',
  });
  sheets.push({
    id: 'catatan',
    type: 'notes',
    title: 'Catatan & asumsi',
    description: 'Batas penggunaan gambar, asumsi perhitungan, dan status dokumen.',
  });
  return sheets.map((sheet, index) => ({ ...sheet, sheet_no: `A-${String(index + 1).padStart(2, '0')}`, floors: meta.floors }));
}

export function buildDrawingSheets(input) {
  const model = computeModel(input);
  model.meta.sheet_count = sheetMetadata(model).length;
  const engineeringRecord = model.validation?.engineering_record?.present
    ? model.validation.engineering_record
    : null;
  return {
    project_id: model.project?.id ?? null,
    project_name: model.project?.name || null,
    generated_at: model.meta.generated_at,
    meta: {
      ...model.meta,
      architecture: {
        footprint: model.architecture.footprint,
        levels: model.architecture.levels,
        total_height: model.architecture.total_height,
        roof: model.architecture.roof,
        structure_summary: model.architecture.structure?.summary || null,
        engineering: model.architecture.structure?.engineering
          ? {
            revision: model.validation?.engineering_record?.revision ?? null,
            status: model.validation?.engineering_record?.status ?? null,
            stale: false,
            counts: model.architecture.structure.engineering.counts || null,
          }
          : null,
      },
      engineering_record: engineeringRecord,
      drawing_basis: engineeringRecord
        ? {
          type: engineeringRecord.applied ? 'engineering_record' : 'schematic',
          revision: engineeringRecord.revision,
          stale: engineeringRecord.stale,
          applied: engineeringRecord.applied,
          document_status: model.validation.document_status,
        }
        : {
          type: 'schematic',
          revision: null,
          stale: null,
          applied: false,
          document_status: model.validation.document_status,
        },
      validation: model.validation,
      geometry_consistency: {
        source: 'project_floors',
        footprint_m: model.meta.footprint,
        total_floor_area_m2: model.meta.geometry_area,
        floor_count: model.floors.length,
        opening_counts: {
          doors: model.floors.reduce((sum, floor) => sum + floor.doors.length, 0),
          windows: model.floors.reduce((sum, floor) => sum + floor.windows.length, 0),
        },
      },
    },
    engineering_record: engineeringRecord,
    drawing_basis: {
      type: engineeringRecord ? (engineeringRecord.applied ? 'engineering_record' : 'schematic') : 'schematic',
      revision: engineeringRecord?.revision ?? null,
      stale: engineeringRecord?.stale ?? null,
      applied: Boolean(engineeringRecord?.applied),
      document_status: model.validation.document_status,
    },
    validation: model.validation,
    sheets: sheetMetadata(model),
  };
}

function buildPageDescriptors(model) {
  const { floors } = model;
  const descriptors = [];
  descriptors.push({ kind: 'cover', title: 'Daftar gambar & informasi proyek', subtitle: 'Cover', scale: '—' });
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
    descriptors.push({ kind: 'roof', title: 'Rencana atap', subtitle: 'Bentuk atap dari model bangunan', scale: null });
    descriptors.push({ kind: 'foundation', title: 'Rencana pondasi & sloof', subtitle: 'Skematik · dimensi belum dihitung', scale: null });
    floors.forEach((floor) => {
      descriptors.push({
        kind: 'structure',
        floor,
        title: `Rencana struktur lantai ${floor.floor_index}`,
        subtitle: 'Kolom, balok & pelat skematik · belum tervalidasi',
        scale: null,
      });
    });
    descriptors.push({ kind: 'roof-frame', title: 'Rencana rangka atap', subtitle: 'Skematik · belum tervalidasi', scale: null });
    descriptors.push({ kind: 'detail', title: 'Detail konstruksi skematik', subtitle: 'Dimensi & tulangan belum dihitung', scale: null });
  }
  if (model.validation?.engineering_record?.present) {
    descriptors.push({ kind: 'schedule', title: 'Jadwal elemen struktur', subtitle: 'Dari record engineering', scale: '—' });
    descriptors.push({ kind: 'reinforcement-detail', title: 'Detail pembesian dari desain', subtitle: 'Hanya nilai desain calculated', scale: '—' });
  }
  descriptors.push({ kind: 'validation', title: 'Validasi model & konsistensi', subtitle: 'Error / peringatan / informasi', scale: '—' });
  descriptors.push({ kind: 'notes', title: 'Catatan & asumsi', subtitle: 'Batas penggunaan gambar', scale: '—' });
  return descriptors;
}

/** Render gambar kerja langsung sebagai berkas PDF vektor (tanpa HTML). */
export function renderDrawingsPdf(input) {
  const model = computeModel(input);
  const descriptors = buildPageDescriptors(model);
  const pageCount = descriptors.length;
  model.meta.sheet_count = pageCount;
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
      } else if (desc.kind === 'foundation') {
        drawFoundationPlan(ctx, frame, model);
      } else if (desc.kind === 'structure') {
        drawFloorStructure(ctx, frame, model, desc.floor);
      } else if (desc.kind === 'roof-frame') {
        drawRoofFramePlan(ctx, frame, model);
      } else if (desc.kind === 'detail') {
        drawDetailSheet(ctx, frame, model);
      } else if (desc.kind === 'schedule') {
        drawSchedulePage(ctx, frame, model);
      } else if (desc.kind === 'reinforcement-detail') {
        drawReinforcementDetailPage(ctx, frame, model);
      } else if (desc.kind === 'validation') {
        drawValidationPage(ctx, frame, model);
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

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
import { GLOSSARY } from './glossary.js';

const DRAWING_GLOSSARY_TERMS = new Set(['RAB', 'KDB', 'MEP', 'DED']);
const DRAWING_GLOSSARY_NOTE = `Singkatan bertanda *: ${GLOSSARY
  .filter((item) => DRAWING_GLOSSARY_TERMS.has(item.term))
  .map((item) => `${item.term} = ${item.meaning.split(' — ')[0]}`)
  .join('; ')}.`;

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
  project, meta, pageNumber, pageCount, title, subtitle, scale, notes = null, model = null,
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
  const state = model ? recordState(model) : { state: 'schematic' };
  const applied = state.state === 'applied';
  const stale = state.state === 'stale';
  const sheetClass = applied
    ? 'BERBASIS DESAIN — PERLU TINJAUAN ENGINEER'
    : (stale ? 'RECORD STALE — SKEMATIK · BUKAN DED' : 'SKEMATIK — BUKAN DED TERVALIDASI');

  // 1. Header
  ctx.text('GAMBAR KERJA', x0 + TB.w / 2, 48, { size: 14.5, font: 'bold', align: 'center' });
  ctx.text(sheetClass, x0 + TB.w / 2, 61, { size: 5.2, align: 'center', gray: 0.35 });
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

  // 5. Ruang tanda tangan (tanpa daftar catatan; lembar hanya berisi gambar)
  // 6. Tanda tangan
  hline(330, 0.8);
  ['DIGAMBAR', 'DIPERIKSA', 'DISETUJUI'].forEach((role, index) => {
    const y = 330 + index * 26;
    if (index > 0) hline(y, 0.25);
    label(role, colL, y + 11);
    const roleWidth = measureTextWidth(role, 5, 'bold');
    ctx.line(colL + roleWidth + 6, y + 14, x1 - pad, y + 14, { width: 0.3, gray: 0.55 });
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
  ctx.text('SATUAN: METER', DRAW.x + DRAW.w - 4, 532, {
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
  // Desain jendela yang sama dengan 3D Pameran: kusen luar, kaca, mullion
  // vertikal sesuai jumlah kolom (panes), dan transom horizontal (rows).
  ctx.rect(x, y, w, h, { fill: 1, stroke: 0.08, width: 0.8 });
  const innerX = x + 2.2;
  const innerY = y + 2.2;
  const innerW = Math.max(w - 4.4, 1);
  const innerH = Math.max(h - 4.4, 1);
  ctx.rect(innerX, innerY, innerW, innerH, { stroke: 0.18, width: 0.4 });
  for (let index = 1; index < panes; index += 1) {
    const px = innerX + (innerW * index) / panes;
    ctx.line(px, y + 2, px, y + h - 2, { width: 0.42, gray: 0.15 });
  }
  for (let index = 1; index <= rows; index += 1) {
    const py = innerY + (innerH * index) / (rows + 1);
    ctx.line(x + 2, py, x + w - 2, py, { width: 0.35, gray: 0.2 });
  }
  // Ambang & lis atas.
  ctx.line(x - 2.5, y + h + 1, x + w + 2.5, y + h + 1, { width: 0.55, gray: 0.1 });
  ctx.line(x - 2, y - 1.2, x + w + 2, y - 1.2, { width: 0.45, gray: 0.15 });
}

function drawDoorSymbol(ctx, x, y, w, h, { design = 'panel' } = {}) {
  ctx.rect(x, y, w, h, { fill: 1, stroke: 0.08, width: 0.85 });
  const frame = Math.max(2.2, Math.min(w * 0.07, 3.2));
  if (design === 'panel-slit') {
    // Pintu panel kayu dengan kaca vertikal di sisi kanan + gagang di kiri
    // (sama dengan daun pintu 3D Pameran).
    const lx = x + frame;
    const ly = y + frame;
    const lw = Math.max(w - frame * 2, 1);
    const lh = Math.max(h - frame, 1);
    ctx.rect(lx, ly, lw, lh, { stroke: 0.25, width: 0.4 });
    // Proporsi relatif terhadap daun pintu, sama dengan BoxGeometry 3D:
    // kaca x = +0,22 W (lebar 0,22 W, tinggi 0,52 H, pusat y = +0,10 H) dan
    // gagang di x = -0,28 W (gambar: sumbu y ke bawah, jadi pusat kaca di atas
    // titik tengah).
    const sw = Math.max(w * 0.22, 1.1);
    const sh = h * 0.52;
    const sx = x + w * 0.5 + w * 0.22 - sw / 2;
    const sy = y + h * 0.5 - h * 0.10 - sh / 2;
    ctx.rect(sx, sy, sw, sh, { fill: 0.9, stroke: 0.15, width: 0.4 });
    ctx.line(sx + sw / 2, sy, sx + sw / 2, sy + sh, { width: 0.25, gray: 0.35 });
    ctx.circle(x + w * 0.22, y + h * 0.5, Math.max(1.1, Math.min(w, h) * 0.03), { fill: 0.12, stroke: 0, width: 0.2 });
  } else if (design === 'glass-double' || design === 'glass-portal') {
    // Pintu kaca dua daun dengan kusen & ambang transom (gedung/hall).
    const gx = x + frame;
    const gy = y + frame;
    const gw = Math.max(w - frame * 2, 1);
    const gh = Math.max(h - frame, 1);
    ctx.rect(gx, gy, gw, gh, { fill: 0.94, stroke: 0.18, width: 0.45 });
    ctx.line(x + w / 2, y + 1, x + w / 2, y + h - 1, { width: design === 'glass-portal' ? 0.95 : 0.62, gray: 0.12 });
    ctx.line(gx, gy + gh * 0.5, gx + gw, gy + gh * 0.5, { width: 0.3, gray: 0.35 });
    const r = Math.max(0.9, Math.min(w, h) * 0.025);
    ctx.circle(x + w * 0.5 - r * 2.2, y + h * 0.52, r, { fill: 0.12, stroke: 0, width: 0.2 });
    ctx.circle(x + w * 0.5 + r * 2.2, y + h * 0.52, r, { fill: 0.12, stroke: 0, width: 0.2 });
    if (design === 'glass-portal') {
      ctx.rect(x - 1.8, y - 1.8, w + 3.6, h + 3.6, { stroke: 0.06, width: 1.5 });
      ctx.line(gx + gw * 0.25, gy, gx + gw * 0.25, gy + gh, { width: 0.35, gray: 0.25 });
      ctx.line(gx + gw * 0.75, gy, gx + gw * 0.75, gy + gh, { width: 0.35, gray: 0.25 });
    }
  } else {
    // Pintu panel standar (pintu internal/umum).
    ctx.rect(x + 2.4, y + 2.4, Math.max(w - 4.8, 1), h - 4.8, { stroke: 0.2, width: 0.4 });
    const panelH = (h - 8) / 2;
    ctx.rect(x + 4, y + 4, w - 8, panelH - 1, { stroke: 0.3, width: 0.3 });
    ctx.rect(x + 4, y + 4 + panelH + 2, w - 8, panelH - 2, { stroke: 0.3, width: 0.3 });
    ctx.circle(x + w - 5.5, y + h * 0.52, 1.2, { fill: 0.15, stroke: 0, width: 0.2 });
  }
  // Ambang bawah
  ctx.line(x - 2, y + h + 1.2, x + w + 2, y + h + 1.2, { width: 0.6 });
}

const ROOF_LABEL = {
  gable: 'Atap miring pelana (gable)',
  flat: 'Atap cor datar (flat)',
  arch: 'Atap lengkung (hall)',
};

function roofInfoOf(model) {
  const roof = model?.architecture?.roof || {};
  const type = roof.type || 'gable';
  return {
    type,
    label: roof.label || ROOF_LABEL[type] || type,
    height: Number(model?.meta?.roof_height ?? roof.height_m) || 0,
  };
}

/** Poligon atap lengkung (setengah elips) dari eave kiri ke kanan. */
function archPolygon(left, right, baseY, height, segments = 24) {
  const cx = (left + right) / 2;
  const radius = (right - left) / 2;
  const points = [[left, baseY]];
  for (let index = 1; index < segments; index += 1) {
    const angle = Math.PI - (index / segments) * Math.PI;
    points.push([
      cx + radius * Math.cos(angle),
      baseY - height * Math.sin(angle),
    ]);
  }
  points.push([right, baseY]);
  return points;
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
  const roofInfo = roofInfoOf(model);
  const roofH = roofInfo.height || 1.5;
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
    subtitle: `${floors.length} lantai · tinggi plafon ${fmt(baseFloor.ceiling_height_m || meta.ceiling_height || 3)} m · ${roofInfo.label}`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${horizontal ? `lebar ${fmt(width)} m` : `kedalaman ${fmt(depth)} m`} · atap ${roofInfo.label.toLowerCase()}`);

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

  const showcase = meta.building_showcase || architecture.roof?.showcase || 'house';

  // Bukaan fasad: diambil dari model pintu/jendela denah yang sama dengan
  // 3D Pameran (posisi, jumlah, ukuran, dan desain dari enrichOpenings).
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
        const doorH = Number(opening.height_m)
          ? Number(opening.height_m) * pt
          : Math.min(floorHeight * 0.68, (isEntry ? 2.15 : 2.05) * pt);
        const x = cx - ow / 2;
        drawDoorSymbol(ctx, x, bottom - doorH, ow, doorH, { design: opening.design || 'panel' });
        if (isEntry && floorIdx === 0) {
          // Tangga masuk skematik di depan pintu.
          for (let step = 0; step < 3; step += 1) {
            const sy = groundY + 1.5 + step * 3.0;
            const sw = ow + 8 + step * 4;
            ctx.rect(cx - sw / 2, sy, sw, 3.0, { fill: 1, stroke: 0.18, width: 0.4 });
          }
        }
      } else {
        const winH = Number(opening.height_m)
          ? Number(opening.height_m) * pt
          : Math.min(floorHeight * 0.42, 1.35 * pt);
        const sill = Number(opening.sill_m)
          ? Number(opening.sill_m) * pt
          : Math.min(floorHeight * 0.26, 0.9 * pt);
        const winY = bottom - sill - winH;
        const panes = Number(opening.panes) >= 1
          ? Number(opening.panes)
          : (opening.width >= 1.5 ? 3 : opening.width >= 0.9 ? 2 : 1);
        const rows = opening.rows != null ? Number(opening.rows) : 1;
        drawWindowSymbol(ctx, cx - ow / 2, winY, ow, winH, { panes, rows });
      }
    });
    // Label lantai tipis di tepi kiri dinding.
    ctx.text(`LT.${floor.floor_index}`, ox - 3, bottom - floorHeight * 0.55, { size: 4.8, align: 'right', gray: 0.4 });
  });

  // Elemen fasad khas gaya bangunan yang juga tampil di 3D Pameran.
  // Posisi & ukuran memakai rumus meter yang sama dengan building-showcase.ts.
  const wallLocalBottom = 0.24; // tebal pelat lantai 3D
  if (showcase === 'house') {
    levels.forEach((level, floorIdx) => {
      if (!level) return;
      const bottom = groundY - level.base * pt;
      const floorWallsPx = (Math.max(2.2, Number(level.ceiling_height_m) || 3) - wallLocalBottom) * pt;
      if (view === 'front') {
        const slatW = Math.min(0.9, width * 0.08) * pt;
        const slatSide = floorIdx % 2 === 0 ? 1 : -1;
        const slatCenterX = width / 2 + slatSide * (width / 2 - 0.65);
        const sx = ox + slatCenterX * pt - slatW / 2;
        const panelH = Math.max(3, floorWallsPx - 0.14 * pt);
        const sy = bottom - 0.07 * pt - panelH;
        const sn = slatW > 4 ? 4 : 2;
        ctx.rect(sx, sy, slatW, panelH, { fill: 0.9, stroke: 0.2, width: 0.45 });
        for (let k = 1; k < sn; k += 1) {
          const lx = sx + (slatW * k) / sn;
          ctx.line(lx, sy + 1, lx, sy + panelH - 1, { width: 0.28, gray: 0.4 });
        }
        if (floorIdx > 0) {
          // Aksen tepi pelat di fasad depan lantai atas.
          ctx.rect(ox - 0.15 * pt, bottom - 0.04 * pt, drawW + 0.3 * pt, 0.08 * pt, { fill: 0.75, stroke: 0.25, width: 0.25 });
        }
      }
    });
    // Balkon lantai 2 (3D: lebar min(5,6 m; 0,56 W), dalam 1,5 m, pagar 1,05 m).
    if (floors.length > 1 && levels[1]) {
      const baseBal = groundY - levels[1].base * pt;
      const balW = Math.min(5.6, width * 0.56) * pt;
      const railTop = baseBal - 1.08 * pt;
      const railMid = baseBal - 0.3 * pt;
      if (view === 'front' || view === 'back') {
        const cx = ox + drawW / 2;
        const x0 = cx - balW / 2;
        ctx.rect(x0, baseBal - 0.17 * pt, balW, 0.17 * pt, { fill: 0.96, stroke: 0.12, width: 0.6 });
        ctx.line(x0, railTop, x0 + balW, railTop, { width: 0.85 });
        ctx.line(x0, railMid, x0 + balW, railMid, { width: 0.45, gray: 0.25 });
        const posts = Math.max(4, Math.round(balW / Math.max(pt, 0.01) / 0.9));
        for (let p = 0; p <= posts; p += 1) {
          const px = x0 + 0.06 * pt + (p * (balW - 0.12 * pt)) / posts;
          ctx.line(px, baseBal - 1.075 * pt, px, baseBal - 0.125 * pt, { width: 0.32, gray: 0.2 });
        }
      } else {
        const dir = view === 'left' ? 1 : -1;
        const edge = view === 'left' ? ox + drawW : ox;
        const proj = 1.5 * pt;
        const x0 = dir > 0 ? edge : edge - proj;
        ctx.rect(x0, baseBal - 0.17 * pt, proj, 0.17 * pt, { fill: 0.96, stroke: 0.12, width: 0.6 });
        const outerX = dir > 0 ? edge + 1.55 * pt : edge - 1.55 * pt;
        ctx.line(edge, railTop, outerX, railTop, { width: 0.85 });
        ctx.line(edge, railMid, outerX, railMid, { width: 0.45, gray: 0.25 });
        ctx.line(outerX, railTop, outerX, baseBal - 0.125 * pt, { width: 0.34, gray: 0.2 });
      }
    }
  } else if (showcase === 'building') {
    // Kanopi pintu masuk + tiang (depan & samping).
    const canopyH = 2.95;
    const canopyW = Math.min(4.8, width * 0.5);
    const canopyY = groundY - canopyH * pt;
    if (view === 'front') {
      const x0 = ox + (width / 2 - canopyW / 2) * pt;
      const postX = Math.min(2.0, width * 0.21);
      for (const side of [-1, 1]) {
        const px = ox + (width / 2 + side * postX) * pt;
        ctx.rect(px - 0.07 * pt, canopyY, 0.14 * pt, canopyH * pt, { fill: 0.85, stroke: 0.15, width: 0.4 });
      }
      ctx.rect(x0, canopyY - 0.085 * pt, canopyW * pt, 0.17 * pt, { fill: 0.96, stroke: 0.08, width: 0.7 });
      ctx.line(x0, canopyY + 0.085 * pt, x0 + canopyW * pt, canopyY + 0.085 * pt, { width: 0.5, gray: 0.2 });
    } else {
      const dir = view === 'left' ? 1 : -1;
      const edge = view === 'left' ? ox + drawW : ox;
      const proj = 2.05 * pt;
      const x0 = dir > 0 ? edge : edge - proj;
      ctx.rect(x0, canopyY - 0.085 * pt, proj, 0.17 * pt, { fill: 0.96, stroke: 0.08, width: 0.7 });
      const postOut = dir > 0 ? edge + 1.85 * pt : edge - 1.85 * pt;
      ctx.rect(postOut - 0.07 * pt, canopyY, 0.14 * pt, canopyH * pt, { fill: 0.85, stroke: 0.15, width: 0.4 });
    }
  } else if (showcase === 'hall') {
    // Panel kayu vertikal di fasad depan (3D: x = ±0,36 W, lebar 0,9 W × 0,12).
    if (view === 'front') {
      const panelW = Math.min(1.1, width * 0.9 * 0.12) * pt;
      levels.forEach((level) => {
        if (!level) return;
        const bottom = groundY - level.base * pt;
        const wallsPx = (Math.max(2.2, Number(level.ceiling_height_m) || 3) - 0.28) * pt;
        for (const side of [-1, 1]) {
          const cx = ox + (width / 2 + side * width * 0.36) * pt;
          const x0 = cx - panelW / 2;
          const panelH = Math.max(4, wallsPx - 0.14 * pt);
          const y0 = bottom - 0.07 * pt - panelH;
          ctx.rect(x0, y0, panelW, panelH, { fill: 0.9, stroke: 0.2, width: 0.45 });
          for (let k = 1; k < 4; k += 1) {
            const lx = x0 + (panelW * k) / 4;
            ctx.line(lx, y0 + 1, lx, y0 + panelH - 1, { width: 0.28, gray: 0.4 });
          }
        }
      });
    }
  }

  // Atap: bentuk mengikuti tipe bangunan (gable / flat / arch) dan konsisten
  // dengan rencana atap, potongan, serta 3D Pameran.
  const roofBaseY = topY;
  const rx = ox - overhangPx;
  const rw = drawW + overhangPx * 2;
  const roofTop = roofBaseY - roofPx;
  if (roofInfo.type === 'flat') {
    const slabT = Math.max(3.4, 0.3 * pt);
    const parapetT = Math.max(2.8, 0.2 * pt);
    ctx.rect(rx, roofBaseY - slabT, rw, slabT, { fill: 0.95, stroke: 0.08, width: 1.0 });
    ctx.hatchRect(rx + 1, roofBaseY - slabT, rw - 2, slabT, { spacing: 3.2, gray: 0.35, width: 0.18 });
    ctx.rect(rx, roofTop, parapetT, roofPx, { fill: 0.9, stroke: 0.08, width: 0.9 });
    ctx.rect(rx + rw - parapetT, roofTop, parapetT, roofPx, { fill: 0.9, stroke: 0.08, width: 0.9 });
    ctx.line(rx - 2, roofTop, rx + parapetT + 2, roofTop, { width: 1.25 });
    ctx.line(rx + rw - parapetT - 2, roofTop, rx + rw + 2, roofTop, { width: 1.25 });
    ctx.text('ATAP COR DATAR + PARAPET', ox + drawW / 2, roofTop - 4, { size: 4.8, align: 'center', gray: 0.35 });
  } else if (roofInfo.type === 'arch') {
    if (profile.kind === 'arch') {
      const arch = archPolygon(rx, rx + rw, roofBaseY, roofPx);
      ctx.polygon(arch, { fill: 0.975, stroke: 0, width: 0.8 });
      for (let k = 0; k < 3; k += 1) {
        const level = 0.35 + k * 0.25;
        const cx = rx + rw / 2;
        const halfR = rw / 2;
        const pts = [];
        for (let i = 0; i <= 24; i += 1) {
          const angle = Math.PI - (i / 24) * Math.PI;
          pts.push([cx + halfR * Math.cos(angle), roofBaseY - roofPx * level * Math.sin(angle)]);
        }
        ctx.polyline(pts, { width: 0.25, gray: k === 0 ? 0.35 : 0.55, dash: [4, 2] });
      }
      ctx.polygon(arch, { stroke: 0.08, width: 1.0 });
    } else {
      const arch = [[rx, roofBaseY], [ox, roofTop], [ox + drawW, roofTop], [rx + rw, roofBaseY]];
      ctx.polygon(arch, { fill: 0.975, stroke: 0, width: 0.8 });
      for (let row = 1; row <= 4; row += 1) {
        const y = roofBaseY - (roofPx * row) / 5;
        ctx.line(rx + 2, y, rx + rw - 2, y, { width: 0.24, gray: 0.55, dash: [5, 2] });
      }
      ctx.polygon(arch, { stroke: 0.08, width: 1.0 });
    }
  } else {
    let roofPoly;
    if (profile.kind === 'trapezoid') {
      // Atap pelana: ridge sejajar tampak → bidang miring tampak sebagai pita
      // persegi selebar bangunan (bukan trapesium limas).
      roofPoly = [[rx, roofBaseY], [rx, roofTop], [rx + rw, roofTop], [rx + rw, roofBaseY]];
    } else {
      const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
      roofPoly = [[rx, roofBaseY], [apexX, roofTop], [rx + rw, roofBaseY]];
    }
    ctx.polygon(roofPoly, { fill: 0.978, stroke: 0, width: 0.8 });
    if (profile.kind === 'trapezoid') {
      drawTileHatchTrapezoid(ctx, roofPoly[0], roofPoly[1], roofPoly[2], roofPoly[3]);
    } else {
      for (let row = 1; row <= Math.max(2, Math.floor(roofPx / 7)); row += 1) {
        const y = roofBaseY - (roofPx * row) / (Math.floor(roofPx / 7) + 1);
        const ratio = (roofBaseY - y) / Math.max(roofPx, 1);
        const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
        const dx = (rw / 2) * (1 - ratio);
        const xa = apexX - dx;
        const xb = apexX + dx;
        if (xb - xa > 4) ctx.line(xa + 1.5, y, xb - 1.5, y, { width: 0.28, gray: 0.62, dash: [5, 2] });
      }
    }
    ctx.polygon(roofPoly, { stroke: 0.08, width: 1.0 });
    if (profile.kind === 'trapezoid') {
      ctx.line(rx, roofTop, rx + rw, roofTop, { width: 1.35 });
    } else {
      ctx.text('ATAP MIRING PELANA', ox + drawW / 2, roofTop - 4, { size: 4.8, align: 'center', gray: 0.35 });
    }
  }
  ctx.line(rx - 2, roofBaseY + 1, rx + rw + 2, roofBaseY + 1, { width: 1.5 });
  ctx.line(rx - 2, roofBaseY + 4.0, rx + rw + 2, roofBaseY + 4.0, { width: 0.45, gray: 0.3 });
  ctx.line(ox + drawW - 4, roofBaseY + 4, ox + drawW - 4, groundY - 2, { width: 0.65, gray: 0.28 });

  // Perangkat atap gedung (bulkhead, tandon, AC) — sama dengan 3D Pameran.
  if (roofInfo.type === 'flat' && showcase === 'building') {
    const equipBaseY = roofBaseY - 0.3 * pt;
    const spanAxis = horizontal ? width : depth;
    const alongPx = (a, b) => {
      if (view === 'front' || view === 'left') return [ox + a * pt, ox + b * pt];
      return [ox + (spanAxis - b) * pt, ox + (spanAxis - a) * pt];
    };
    const drawEquipBox = (a, b, bottom, top, { fill = 0.94, hatch = true } = {}) => {
      const [x0, x1] = alongPx(a, b);
      const yTop = equipBaseY - top * pt;
      const hPx = Math.max(2, (top - bottom) * pt);
      ctx.rect(x0, yTop, Math.max(2, x1 - x0), hPx, { fill, stroke: 0.1, width: 0.55 });
      if (hatch) ctx.line(x0 + 1.2, yTop + 1.4, x1 - 1.2, yTop + 1.4, { width: 0.28, gray: 0.4 });
    };
    const bx = view === 'front' || view === 'back'
      ? [0.24 * width - 1.35, 0.24 * width + 1.35]
      : [0.28 * depth - 1.15, 0.28 * depth + 1.15];
    drawEquipBox(bx[0], bx[1], 0, 2.15);
    // Tandon (silinder) di sisi kiri belakang.
    const tankX = view === 'front' || view === 'back'
      ? [0.24 * width - 0.55, 0.24 * width + 0.55]
      : [0.25 * depth - 0.55, 0.25 * depth + 0.55];
    drawEquipBox(tankX[0], tankX[1], 0.375, 1.525, { fill: 0.97, hatch: false });
    ctx.line(tankX[0] + 0.08 * pt, equipBaseY - 1.525 * pt, tankX[1] - 0.08 * pt, equipBaseY - 1.525 * pt, { width: 0.35, gray: 0.25 });
    // Dua unit AC di sisi belakang.
    for (let a = 0; a < 2; a += 1) {
      const centerX = 0.44 * width + a * 1.2;
      const centerY = 0.76 * depth;
      const ac = view === 'front' || view === 'back'
        ? [centerX - 0.5, centerX + 0.5]
        : [centerY - 0.23, centerY + 0.23];
      drawEquipBox(ac[0], ac[1], 0.03, 0.65, { fill: 0.93, hatch: false });
    }
  }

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
  const roofInfo = roofInfoOf(model);
  const roofH = roofInfo.height || 1.5;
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
    subtitle: `${longitudinal ? 'Potongan memanjang' : 'Potongan melintang'} · ${floors.length} lantai · ${roofInfo.label}`,
    scale: `1 : ${scale}`,
  });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${longitudinal ? `bentang ${fmt(width)} m` : `bentang ${fmt(depth)} m`} · ${roofInfo.label.toLowerCase()}`);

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

  // Atap: bentuk mengikuti tipe bangunan (gable / flat / arch) dan konsisten
  // dengan tampak serta rencana atap.
  const eave = 0.5 * pt;
  const roofTop = topY - roofPx;
  const rx = ox - eave;
  const rw = drawW + eave * 2;
  if (roofInfo.type === 'flat') {
    const slabT = Math.max(4, 0.3 * pt);
    const parapetT = Math.max(4, 0.22 * pt);
    drawConcreteHatch(ctx, rx, topY - slabT, rw, slabT, { spacing: 4 });
    ctx.rect(rx, roofTop, parapetT, Math.max(2, roofPx - slabT), { fill: 0.82, stroke: 0.1, width: 0.5 });
    ctx.rect(rx + rw - parapetT, roofTop, parapetT, Math.max(2, roofPx - slabT), { fill: 0.82, stroke: 0.1, width: 0.5 });
    ctx.line(rx - 2, roofTop, rx + parapetT + 2, roofTop, { width: 1.0 });
    ctx.line(rx + rw - parapetT - 2, roofTop, rx + rw + 2, roofTop, { width: 1.0 });
    ctx.text('ATAP COR DATAR + PARAPET', ox + drawW / 2, roofTop - 4, { size: 4.8, align: 'center', gray: 0.35 });
  } else if (roofInfo.type === 'arch') {
    const shellT = Math.max(3.5, 0.2 * pt);
    if (profile.kind === 'arch') {
      const outer = archPolygon(rx, rx + rw, topY, roofPx);
      ctx.polygon(outer, { fill: 0.88, stroke: 0.08, width: 0.9 });
      const inner = archPolygon(rx + shellT, rx + rw - shellT, topY, Math.max(1, roofPx - shellT));
      ctx.polygon(inner, { fill: 1, stroke: 0.25, width: 0.5 });
      for (let k = 1; k <= 2; k += 1) {
        const pts = [];
        const cx = rx + rw / 2;
        const halfR = rw / 2;
        for (let i = 0; i <= 20; i += 1) {
          const angle = Math.PI - (i / 20) * Math.PI;
          pts.push([cx + halfR * Math.cos(angle), topY - roofPx * (k / 3) * Math.sin(angle)]);
        }
        ctx.polyline(pts, { width: 0.25, gray: 0.55, dash: [4, 2] });
      }
      ctx.text('ATAP LENGKUNG', ox + drawW / 2, roofTop - 4, { size: 4.8, align: 'center', gray: 0.35 });
    } else {
      // Potongan sejajar ridge: shell vault tampak sebagai pelat tipis di puncak.
      drawConcreteHatch(ctx, rx, roofTop, rw, shellT, { spacing: 4 });
      ctx.line(rx - 2, roofTop, rx + rw + 2, roofTop, { width: 0.9 });
      ctx.text('APEX ATAP LENGKUNG', ox + drawW / 2, roofTop - 4, { size: 4.8, align: 'center', gray: 0.35 });
    }
  } else {
    let roofPoly;
    if (profile.kind === 'trapezoid') {
      const r1x = ox + profile.ridgeStart * pt;
      const r2x = ox + profile.ridgeEnd * pt;
      roofPoly = [[rx, topY], [r1x, roofTop], [r2x, roofTop], [rx + rw, topY]];
    } else {
      const apexX = ox + ((profile.ridgeStart + profile.ridgeEnd) / 2) * pt;
      roofPoly = [[rx, topY], [apexX, roofTop], [rx + rw, topY]];
    }
    ctx.polygon(roofPoly, { fill: 0.985, stroke: 0.08, width: 0.9 });
    // Rangka atap skematik di dalam profil (bukan hasil hitung engineer).
    const chordY = topY + 1.5;
    if (profile.kind === 'trapezoid') {
      const r1x = ox + profile.ridgeStart * pt;
      const r2x = ox + profile.ridgeEnd * pt;
      ctx.line(rx + 2, chordY, rx + rw - 2, chordY, { width: 0.7 });
      const topChordY = roofTop + 2;
      ctx.line(r1x, topChordY, r2x, topChordY, { width: 0.7 });
      const trussCount = Math.max(3, Math.round(span / 1.5));
      for (let index = 0; index <= trussCount; index += 1) {
        const x = ox + drawW * (index / trussCount);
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
      ctx.line(rx + 2, chordY, rx + rw - 2, chordY, { width: 0.7 });
      const trussCount = Math.max(2, Math.round(span / 1.8));
      for (let index = 0; index <= trussCount; index += 1) {
        const x = ox + (drawW * index) / trussCount;
        const roofY = roofBaseAt(roofPoly, x);
        ctx.line(x, chordY, x, Math.min(roofY + 2, topY - 1), { width: 0.3, gray: 0.45 });
      }
      ctx.line(rx + 2, chordY, apexX, roofTop + 2, { width: 0.35, gray: 0.4 });
      ctx.line(rx + rw - 2, chordY, apexX, roofTop + 2, { width: 0.35, gray: 0.4 });
    }
    ctx.polygon(roofPoly, { stroke: 0.08, width: 0.95 });
  }
  ctx.line(rx - 2, topY, rx + rw + 2, topY, { width: 0.95 });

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

  drawSheet(ctx, { ...frame, title, subtitle: `${roof.label || ROOF_LABEL[roof.type] || roof.type} · ${fmt(width)} × ${fmt(depth)} m`, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · rencana atap dari model yang sama dengan denah, tampak, dan potongan`);

  // Dinding di bawah atap (garis putus) & bidang atap dengan overstek.
  ctx.rect(ox, oy, w, d, { stroke: 0.45, width: 0.5, dash: [4, 2] });
  const rx = ox - overhang;
  const ry = oy - overhang;
  const rw = w + overhang * 2;
  const rd = d + overhang * 2;
  const roofType = roof.type || 'gable';
  const roofLabel = roof.label || ROOF_LABEL[roofType] || roofType;
  const roofH = Number(model.meta.roof_height ?? roof.height_m) || 0;
  ctx.rect(rx, ry, rw, rd, { fill: 0.982, stroke: 0.1, width: 1.1 });

  if (roofType === 'flat') {
    // Atap cor datar: pelat atas + parapet keliling.
    const inset = Math.max(2.8, Math.min(6, 0.22 * pt));
    ctx.rect(rx + inset, ry + inset, rw - inset * 2, rd - inset * 2, { stroke: 0.05, width: 1.15 });
    ctx.rect(rx + inset + 2, ry + inset + 2, rw - inset * 2 - 4, rd - inset * 2 - 4, { stroke: 0.35, width: 0.35 });
    for (let xx = rx + 8; xx < rx + rw - 4; xx += 12) {
      ctx.line(xx, ry + inset + 3, xx, ry + rd - inset - 3, { width: 0.15, gray: 0.78 });
    }
    for (let yy = ry + 8; yy < ry + rd - 4; yy += 12) {
      ctx.line(rx + inset + 3, yy, rx + rw - inset - 3, yy, { width: 0.15, gray: 0.78 });
    }
    // Arah kemiringan tipis ke drainase (skematik).
    [0.25, 0.5, 0.75].forEach((frac) => {
      const px = rx + inset + (rw - inset * 2) * frac;
      ctx.line(px, oy + d / 2, px, ry + rd - inset - 4, { width: 0.3, gray: 0.35 });
      ctx.polygon([[px, ry + rd - inset - 1], [px - 2.4, ry + rd - inset - 6], [px + 2.4, ry + rd - inset - 6]], { fill: 0.3, stroke: 0, width: 0.2 });
      ctx.line(px, oy + d / 2, px, ry + inset + 4, { width: 0.3, gray: 0.35 });
      ctx.polygon([[px, ry + inset + 1], [px - 2.4, ry + inset + 6], [px + 2.4, ry + inset + 6]], { fill: 0.3, stroke: 0, width: 0.2 });
    });
    ctx.text(`ATAP COR DATAR + PARAPET · TINGGI PARAPET ${fmt(roofH, 2)} m (SKEMATIK)`, ox + w / 2, oy + d / 2, { size: 5.4, font: 'bold', align: 'center', gray: 0.3 });
  } else if (roofType === 'arch') {
    // Atap lengkung (hall): apex sejajar sumbu X, bidang melengkung ke depan/belakang.
    const cy = oy + d / 2;
    for (let k = 1; k <= 3; k += 1) {
      const yy = ry + (rd * k) / 4;
      ctx.line(rx + 2, yy, rx + rw - 2, yy, { width: 0.18, gray: 0.62, dash: [5, 2] });
    }
    ctx.line(rx, cy, rx + rw, cy, { width: 1.5 });
    ctx.line(rx, cy - 2.4, rx + rw, cy - 2.4, { width: 0.4, gray: 0.35 });
    [0.25, 0.75].forEach((frac) => {
      const x = rx + rw * frac;
      ctx.line(x, cy, x, ry + rd - 8, { width: 0.32, gray: 0.35 });
      ctx.polygon([[x, ry + rd - 3], [x - 3, ry + rd - 9], [x + 3, ry + rd - 9]], { fill: 0.3, stroke: 0, width: 0.2 });
      ctx.line(x, cy, x, ry + 8, { width: 0.32, gray: 0.35 });
      ctx.polygon([[x, ry + 3], [x - 3, ry + 9], [x + 3, ry + 9]], { fill: 0.3, stroke: 0, width: 0.2 });
    });
    ctx.text(`ATAP LENGKUNG (HALL) · APEX SEJAJAR SUMBU X · TINGGI ${fmt(roofH, 2)} m (SKEMATIK)`, ox + w / 2, oy + d / 2 + 15, { size: 5.4, font: 'bold', align: 'center', gray: 0.3 });
  } else {
    // Atap miring pelana: ridge penuh sepanjang bangunan, dua bidang miring.
    for (let yy = ry + 4; yy < ry + rd - 1; yy += 6) {
      ctx.line(rx + 2, yy, rx + rw - 2, yy, { width: 0.18, gray: 0.72, dash: [5, 2] });
    }
    const ridge = roof.ridge || { axis: 'x', a: [0, depth / 2], b: [width, depth / 2] };
    const alongX = ridge.axis !== 'y';
    if (alongX) {
      const cy = oy + depth / 2;
      ctx.line(rx, cy, rx + rw, cy, { width: 1.5 });
      ctx.line(rx, cy - 2.4, rx + rw, cy - 2.4, { width: 0.4, gray: 0.35 });
      // Garis gable di kedua ujung (bidang segitiga tegak).
      ctx.line(ox, ry, ox, ry + rd, { width: 0.45, gray: 0.3 });
      ctx.line(ox + w, ry, ox + w, ry + rd, { width: 0.45, gray: 0.3 });
      [0.25, 0.75].forEach((frac) => {
        const x = rx + rw * frac;
        ctx.line(x, cy, x, ry + rd - 8, { width: 0.32, gray: 0.35 });
        ctx.polygon([[x, ry + rd - 3], [x - 3, ry + rd - 9], [x + 3, ry + rd - 9]], { fill: 0.3, stroke: 0, width: 0.2 });
        ctx.line(x, cy, x, ry + 8, { width: 0.32, gray: 0.35 });
        ctx.polygon([[x, ry + 3], [x - 3, ry + 9], [x + 3, ry + 9]], { fill: 0.3, stroke: 0, width: 0.2 });
      });
      ctx.text(`ATAP MIRING PELANA · RIDGE X · TINGGI ${fmt(roofH, 2)} m (SKEMATIK)`, ox + w / 2, cy + 15, { size: 5.4, font: 'bold', align: 'center', gray: 0.3 });
    } else {
      const cx = ox + width / 2;
      ctx.line(cx, ry, cx, ry + rd, { width: 1.5 });
      ctx.line(cx - 2.4, ry, cx - 2.4, ry + rd, { width: 0.4, gray: 0.35 });
      [0.25, 0.75].forEach((frac) => {
        const y = ry + rd * frac;
        ctx.line(cx, y, rx + 8, y, { width: 0.32, gray: 0.35 });
        ctx.polygon([[rx + 3, y], [rx + 9, y - 3], [rx + 9, y + 3]], { fill: 0.3, stroke: 0, width: 0.2 });
        ctx.line(cx, y, rx + rw - 8, y, { width: 0.32, gray: 0.35 });
        ctx.polygon([[rx + rw - 3, y], [rx + rw - 9, y - 3], [rx + rw - 9, y + 3]], { fill: 0.3, stroke: 0, width: 0.2 });
      });
      ctx.text(`ATAP MIRING PELANA · RIDGE Y · TINGGI ${fmt(roofH, 2)} m (SKEMATIK)`, ox + w / 2, oy + d / 2 + 15, { size: 5.4, font: 'bold', align: 'center', gray: 0.3 });
    }
  }
  ctx.rect(rx, ry, rw, rd, { stroke: 0.08, width: 1.15 });
  ctx.rect(rx + 3.5, ry + 3.5, rw - 7, rd - 7, { stroke: 0.3, width: 0.4 });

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
  drawBottomTitle(ctx, title, scale);
}

/* ------------------- Engineering drawing index & helpers ------------------ */

const STRUCTURE_KINDS = ['columns', 'beams', 'slabs', 'foundations', 'sloof'];
const KIND_PREFIX = { columns: 'K', beams: 'B', slabs: 'S', foundations: 'F', sloof: 'SL', stairs: 'ST' };
const KIND_LABEL = { columns: 'KOLOM', beams: 'BALOK', slabs: 'PELAT', foundations: 'PONDASI', sloof: 'SLOOF', stairs: 'TANGGA' };
const KIND_DETAIL = { columns: 'D-01', beams: 'D-02', slabs: 'D-03', foundations: 'D-04', sloof: 'D-05', stairs: 'D-09' };

/**
 * Jenis elemen yang hadir pada record. Tangga hanya ditambahkan bila ada
 * elemen eksplisit rc_stair agar proyek tanpa tangga tidak menampilkan baris
 * kosong.
 */
function structureKinds(bridge) {
  const base = [...STRUCTURE_KINDS];
  const hasStairs = (bridge?.elements?.stairs || []).length > 0 || (bridge?.schedules?.stairs || []).length > 0;
  return hasStairs ? [...base, 'stairs'] : base;
}

function padCode(value) {
  return String(value).padStart(2, '0');
}

/**
 * Indeks gambar deterministik: setiap tipe hasil desain mendapat MARK (K-01,
 * B-01, ...) yang dipakai pada denah, jadwal, dan detail. Elemen yang belum
 * dihitung tetap mendapat mark status (mis. K-BD) agar tidak tertukar dengan
 * tipe yang sudah dihitung.
 */
function buildDrawingIndex(bridge) {
  const index = {
    available: Boolean(bridge),
    groups: { columns: [], beams: [], slabs: [], foundations: [], sloof: [], stairs: [] },
    elementMark: new Map(),
    elementGroups: new Map(),
    detailRef: { ...KIND_DETAIL },
  };
  if (!bridge) return index;
  for (const kind of structureKinds(bridge)) {
    const prefix = KIND_PREFIX[kind];
    const list = bridge.schedules?.[kind] || [];
    list.forEach((group, groupIndex) => {
      const mark = `${prefix}-${padCode(groupIndex + 1)}`;
      const row = {
        kind,
        mark,
        detail: KIND_DETAIL[kind],
        calculated: true,
        count: group.count,
        tags: group.tags,
        group,
      };
      index.groups[kind].push(row);
      for (const tag of group.tags || []) {
        index.elementMark.set(tag, mark);
        index.elementGroups.set(tag, row);
      }
    });
    const pending = list.uncalculated || [];
    if (pending.length) {
      const mark = `${prefix}-BD`;
      const statuses = {};
      pending.forEach((entry) => {
        statuses[entry.status] = (statuses[entry.status] || 0) + 1;
        index.elementMark.set(entry.element_id, mark);
      });
      index.groups[kind].push({
        kind,
        mark,
        detail: KIND_DETAIL[kind],
        calculated: false,
        count: pending.length,
        tags: pending.map((entry) => entry.element_id),
        entries: pending,
        statuses,
      });
    }
  }
  return index;
}

function markFor(index, elementId) {
  return index?.elementMark?.get(elementId) || '?';
}

function recordState(model) {
  const record = model.validation?.engineering_record || {};
  const bridge = appliedEngineeringBridge(model);
  if (bridge) {
    return {
      state: 'applied',
      bridge,
      record,
      label: `BERBASIS DESAIN · revisi ${record.revision ?? '—'} · ${bridge.counts?.calculated ?? 0}/${bridge.counts?.total ?? 0} elemen terhitung`,
    };
  }
  if (record.present && record.stale) {
    return {
      state: 'stale',
      bridge: null,
      record,
      label: `RECORD STALE · revisi ${record.revision ?? '—'} tidak diterapkan; jalankan ulang pipeline`,
    };
  }
  if (record.present) {
    return {
      state: 'not_applied',
      bridge: null,
      record,
      label: `Record revisi ${record.revision ?? '—'} ada, tetapi belum ada elemen terhitung yang diterapkan`,
    };
  }
  return { state: 'schematic', bridge: null, record, label: 'Belum ada record engineering — gambar skematik' };
}

function gridAxes(model) {
  const grid = model.architecture?.grid;
  const x = grid?.x?.length ? grid.x : [{ coord: 0, label: 'A' }, { coord: model.meta.footprint?.width || 10, label: 'B' }];
  const y = grid?.y?.length ? grid.y : [{ coord: 0, label: '1' }, { coord: model.meta.footprint?.depth || 8, label: '2' }];
  return { x, y };
}

function axisCoord(axes, axis, label) {
  const list = axis === 'x' ? axes.x : axes.y;
  const found = list.find((item) => String(item.label) === String(label));
  return found ? Number(found.coord) : null;
}

function elementUsable(item) {
  return Boolean(item?.calculated && item?.section_m);
}

function sectionSizeLabel(item) {
  const section = item?.section_m;
  if (!section) return 'BELUM ADA NILAI';
  if (item.kind === 'column' || item.kind === 'beam' || item.kind === 'sloof') {
    if (section.b_m == null || section.h_m == null) return 'BELUM ADA NILAI';
    return `${fmt(section.b_m * 1000, 0)}×${fmt(section.h_m * 1000, 0)} mm`;
  }
  if (item.kind === 'slab') {
    if (section.thickness_m == null) return 'BELUM ADA NILAI';
    return `t=${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  if (item.kind === 'foundation') {
    if (section.width_m == null || section.length_m == null || section.thickness_m == null) return 'BELUM ADA NILAI';
    return `${fmt(section.width_m * 1000, 0)}×${fmt(section.length_m * 1000, 0)}×${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  if (item.kind === 'stair') {
    if (section.thickness_m == null) return 'BELUM ADA NILAI';
    return `t waist=${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  return 'BELUM ADA NILAI';
}

function reinforcementSummary(item) {
  if (!elementUsable(item) || !item.reinforcement) return 'BELUM ADA NILAI';
  const rebar = item.reinforcement;
  if (item.kind === 'column') {
    const main = rebar.longitudinal;
    const tie = rebar.tie;
    const mainText = main?.bars_count != null && main?.bar_diameter_mm != null
      ? `${fmt(main.bars_count, 0)}Ø${fmt(main.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
    const tieText = tie?.diameter_mm != null && tie?.spacing_mm != null
      ? `Ø${fmt(tie.diameter_mm, 0)}@${fmt(tie.spacing_mm, 0)}`
      : 'BELUM ADA NILAI';
    return `TUL. UTAMA ${mainText} · SENGKANG ${tieText}`;
  }
  if (item.kind === 'beam' || item.kind === 'sloof') {
    const flex = rebar.flexure;
    const stirrup = rebar.stirrup;
    const mainText = flex?.bars_count != null && flex?.bar_diameter_mm != null
      ? `${fmt(flex.bars_count, 0)}Ø${fmt(flex.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
    const shearText = stirrup?.diameter_mm != null && stirrup?.spacing_mm != null
      ? `Ø${fmt(stirrup.diameter_mm, 0)}@${fmt(stirrup.spacing_mm, 0)}`
      : 'BELUM ADA NILAI';
    return `TUL. LENTUR ${mainText} · SENGKANG ${shearText}`;
  }
  if (item.kind === 'slab' || item.kind === 'foundation' || item.kind === 'stair') {
    const flex = rebar.flexure;
    if (flex?.bar_diameter_mm == null || flex?.spacing_mm == null) return 'BELUM ADA NILAI';
    return `TUL. LENTUR Ø${fmt(flex.bar_diameter_mm, 0)}@${fmt(flex.spacing_mm, 0)} mm`;
  }
  return 'BELUM ADA NILAI';
}

function formatBars(item) {
  if (!elementUsable(item) || !item.reinforcement) return 'BELUM ADA NILAI';
  const rebar = item.reinforcement;
  if (item.kind === 'column') {
    const bars = rebar.longitudinal || {};
    return bars.bars_count != null && bars.bar_diameter_mm != null
      ? `${fmt(bars.bars_count, 0)}Ø${fmt(bars.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
  }
  if (item.kind === 'beam' || item.kind === 'sloof') {
    const bars = rebar.flexure || {};
    return bars.bars_count != null && bars.bar_diameter_mm != null
      ? `${fmt(bars.bars_count, 0)}Ø${fmt(bars.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
  }
  const bars = rebar.flexure || {};
  if (bars.bar_diameter_mm == null || bars.spacing_mm == null) return 'BELUM ADA NILAI';
  return `Ø${fmt(bars.bar_diameter_mm, 0)}@${fmt(bars.spacing_mm, 0)} mm`;
}

function formatStirrup(item) {
  if (!elementUsable(item) || !item.reinforcement) return 'BELUM ADA NILAI';
  const rebar = item.reinforcement;
  if (item.kind === 'column') {
    const tie = rebar.tie || {};
    if (tie.diameter_mm == null || tie.spacing_mm == null) return 'BELUM ADA NILAI';
    return `Ø${fmt(tie.diameter_mm, 0)}@${fmt(tie.spacing_mm, 0)} mm${tie.legs != null ? ` · ${fmt(tie.legs, 0)} kaki` : ''}`;
  }
  if (item.kind === 'beam' || item.kind === 'sloof') {
    const stirrup = rebar.stirrup || {};
    if (stirrup.diameter_mm == null || stirrup.spacing_mm == null) return 'BELUM ADA NILAI';
    return `Ø${fmt(stirrup.diameter_mm, 0)}@${fmt(stirrup.spacing_mm, 0)} mm${stirrup.legs != null ? ` · ${fmt(stirrup.legs, 0)} kaki` : ''}`;
  }
  return 'TIDAK RELEVAN';
}

function coverLabel(item) {
  const cover = item?.reinforcement?.cover_m;
  return cover != null ? `${fmt(cover * 1000, 0)} mm` : 'BELUM ADA NILAI';
}

function buildConsistency(model, index, state) {
  const bridge = state.bridge;
  const kinds = structureKinds(bridge);
  const checks = [];
  if (!bridge && state.state === 'stale') {
    checks.push({
      id: 'record_stale',
      label: 'Record engineering tidak stale',
      status: 'fail',
      detail: `Record revisi ${state.record.revision ?? '—'} lebih lama dari geometri denah; tidak diterapkan ke denah, detail, maupun jadwal.`,
    });
  } else if (!bridge) {
    checks.push({
      id: 'record_applied',
      label: 'Record engineering diterapkan',
      status: 'warn',
      detail: state.state === 'not_applied'
        ? 'Record tersimpan tetapi tidak ada elemen terhitung; seluruh gambar struktur tetap skematik.'
        : 'Belum ada record engineering; gambar struktur tetap skematik tanpa dimensi/tulangan.',
    });
  } else {
    const elements = bridge.elements || {};
    let calculatedMapped = 0;
    let calculatedTotal = 0;
    for (const kind of kinds) {
      for (const item of elements[kind] || []) {
        if (!item.calculated) continue;
        calculatedTotal += 1;
        if (index.elementMark.has(item.element_id)) calculatedMapped += 1;
      }
    }
    const scheduleCounts = {};
    for (const kind of kinds) {
      scheduleCounts[kind] = (index.groups[kind] || []).reduce((sum, row) => sum + (row.calculated ? row.count : 0), 0);
    }
    checks.push({
      id: 'schedule_plan',
      label: 'Jadwal vs denah (mark tipe)',
      status: calculatedMapped === calculatedTotal ? 'pass' : 'fail',
      detail: `${calculatedMapped}/${calculatedTotal} elemen terhitung terpetakan ke mark tipe pada denah/jadwal; jumlah per jenis: `
        + kinds.map((kind) => `${KIND_LABEL[kind]} ${scheduleCounts[kind]}`).join(' · ') + '.',
    });
    const totalMismatch = [];
    for (const kind of kinds) {
      const elementTotal = (elements[kind] || []).filter((item) => item.calculated).length;
      const groups = bridge.schedules?.[kind] || [];
      const scheduleTotal = groups.reduce((sum, group) => sum + Number(group.count || 0), 0);
      if (elementTotal !== scheduleTotal) totalMismatch.push(`${KIND_LABEL[kind]} elemen ${elementTotal} vs jadwal ${scheduleTotal}`);
      if (groups.some((group) => !Array.isArray(group.tags) || group.tags.length !== Number(group.count))) {
        totalMismatch.push(`${KIND_LABEL[kind]} tags jadwal tidak cocok dengan jumlah`);
      }
    }
    checks.push({
      id: 'schedule_totals',
      label: 'Jumlah elemen = baris jadwal',
      status: totalMismatch.length ? 'fail' : 'pass',
      detail: totalMismatch.length
        ? totalMismatch.join(' · ')
        : 'Jumlah elemen terhitung per jenis sama dengan total count jadwal dan panjang daftar tag setiap baris.',
    });
    checks.push({
      id: 'schedule_detail',
      label: 'Jadwal vs detail gambar',
      status: 'pass',
      detail: `Setiap mark tipe merujuk detail: ${kinds.map((kind) => `${KIND_PREFIX[kind]}=${KIND_DETAIL[kind]}`).join(' · ')}.`,
    });
    const incomplete = kinds.map((kind) => {
      const list = (bridge.elements?.[kind] || []).filter((item) => !item.calculated);
      return { kind, count: list.length, tags: list.map((item) => item.element_id) };
    }).filter((entry) => entry.count > 0);
    const incompleteTotal = incomplete.reduce((sum, entry) => sum + entry.count, 0);
    checks.push({
      id: 'incomplete_elements',
      label: 'Elemen tanpa desain lengkap',
      status: incompleteTotal ? 'warn' : 'pass',
      detail: incompleteTotal
        ? `${incompleteTotal} elemen belum calculated: ${incomplete.map((entry) => `${KIND_LABEL[entry.kind]} ${entry.count} (${entry.tags.slice(0, 3).join(', ')}${entry.tags.length > 3 ? ', …' : ''})`).join(' · ')}. Tidak digambar sebagai penampang/tulangan terhitung.`
        : 'Semua elemen model berstatus terhitung; tetap bukan DED tervalidasi.',
    });
    if (bridge.stale) {
      checks.push({
        id: 'bridge_stale',
        label: 'Bridge tidak stale',
        status: 'fail',
        detail: 'Bridge melaporkan stale; hasil desain tidak boleh dipakai.',
      });
    }
  }
  return {
    document_status: model.validation?.document_status || null,
    engineering_validated: false,
    checks,
    incomplete: bridge
      ? kinds.map((kind) => ({
        kind,
        count: (bridge.elements?.[kind] || []).filter((item) => !item.calculated).length,
        tags: (bridge.elements?.[kind] || []).filter((item) => !item.calculated).map((item) => item.element_id),
      })).filter((entry) => entry.count > 0)
      : [],
  };
}

function labelWithClearBg(ctx, text, x, y, {
  size = 4.0, font = 'bold', align = 'center', gray = 0.15,
} = {}) {
  const value = String(text ?? '');
  if (!value) return;
  const tw = measureTextWidth(value, size, font);
  const left = align === 'center' ? x - tw / 2 : (align === 'right' ? x - tw : x);
  ctx.rect(left - 1.1, y - size * 0.95, tw + 2.2, size * 1.32, { fill: 1, stroke: null });
  ctx.text(value, x, y, { size, font, align, gray });
}

/* ----------------------------- Struktur ---------------------------------- */

function drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, path, pad = 0) {
  const grid = model.architecture.grid;
  if (!grid) return;
  const extra = Math.max(0, pad);
  grid.x.forEach((axis) => {
    const x = ox + axis.coord * pt;
    ctx.line(x, oy - 26 - extra, x, oy + depth * pt + 8 + extra, { width: 0.28, gray: 0.42, dash: [7, 2, 1.4, 2] });
    drawAxisBubble(ctx, x, oy - 34 - extra, axis.label);
  });
  grid.y.forEach((axis) => {
    const y = oy + axis.coord * pt;
    ctx.line(ox - 34 - extra, y, ox + width * pt + 6 + extra, y, { width: 0.28, gray: 0.42, dash: [7, 2, 1.4, 2] });
    drawAxisBubble(ctx, ox - 42 - extra, y, axis.label);
  });
  void path;
}

function drawFootingSymbol(ctx, x, y, size) {
  ctx.rect(x - size / 2, y - size / 2, size, size, { fill: 0.92, stroke: 0.1, width: 0.5 });
  ctx.hatchRect(x - size / 2, y - size / 2, size, size, { spacing: 3, gray: 0.4, width: 0.18, slope: 1 });
  ctx.line(x - size / 2, y - size / 2, x + size / 2, y + size / 2, { width: 0.35, gray: 0.15 });
  ctx.line(x + size / 2, y - size / 2, x - size / 2, y + size / 2, { width: 0.35, gray: 0.15 });
}

function drawFoundationPlan(ctx, frame, model, part = 'foundation') {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || 10;
  const depth = meta.footprint?.depth || 8;
  const structure = architecture.structure;
  const isSloof = part === 'sloof';
  const title = isSloof ? 'RENCANA SLOOF' : 'RENCANA PONDASI';
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const axes = gridAxes(model);
  const usablePartCount = isSloof
    ? (bridge?.elements?.sloof || []).filter(elementUsable).length
    : (bridge?.elements?.foundations || []).filter(elementUsable).length;
  const subtitle = bridge
    ? (state.record.stale
      ? `Record stale — skematik · revisi ${state.record.revision ?? '—'}`
      : (usablePartCount > 0
        ? `Dimensi & tulangan dari hasil desain · revisi ${state.record.revision ?? '—'}`
        : `BELUM ADA NILAI — belum ada ${isSloof ? 'sloof' : 'pondasi'} terhitung · revisi ${state.record.revision ?? '—'}`))
    : (state.state === 'stale' ? 'Record stale — tidak diterapkan · skematik' : 'Skematik · dimensi belum dihitung');
  const foundationEntries = isSloof ? [] : (bridge?.elements?.foundations || []);
  const maxHalfM = Math.max(0.75, ...foundationEntries.filter(elementUsable).map((entry) => Math.max(
    Number(entry.section_m?.width_m) || 0,
    Number(entry.section_m?.length_m) || 0,
  ) / 2));
  const bounds = { x1: 108, x2: 600, y1: 88, y2: 428 };
  const scale = chooseScale({
    spanWidth: width + 2 * maxHalfM + 2.4,
    spanHeight: depth + 2 * maxHalfM + 2.4,
    maxWidth: bounds.x2 - bounds.x1,
    maxHeight: bounds.y2 - bounds.y1,
  });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const over = maxHalfM * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  drawSheet(ctx, { ...frame, title, subtitle, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · grid ${axes.x.length} × ${axes.y.length}`);

  ctx.rect(ox, oy, planW, planD, { fill: 0.998, stroke: 0.15, width: 0.5, dash: [4, 2] });
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, isSloof ? 'sloof' : 'foundation', over);

  if (isSloof) {
    // Sloof digambar pada garis grid; penampang dan mark hanya dari record calculated.
    const sloofItems = (bridge?.elements?.sloof || []).filter(elementUsable);
    const sloofRows = index.groups.sloof || [];
    const hasSloof = sloofItems.length > 0;
    if (structure) {
      structure.sloof.forEach((beam) => {
        const styling = hasSloof
          ? { width: 1.8, gray: 0.14 }
          : { width: 0.9, gray: 0.45, dash: [4, 2.5] };
        if (beam.orient === 'h') {
          ctx.line(ox + beam.a * pt, oy + beam.coord * pt, ox + beam.b * pt, oy + beam.coord * pt, styling);
        } else {
          ctx.line(ox + beam.coord * pt, oy + beam.a * pt, ox + beam.coord * pt, oy + beam.b * pt, styling);
        }
      });
      // Pertegas titik kolom sebagai tumpuan sloof.
      structure.columns?.forEach((col) => {
        const x = ox + col.x * pt;
        const y = oy + col.y * pt;
        ctx.rect(x - 1.8, y - 1.8, 3.6, 3.6, { fill: 0.2, stroke: null });
      });
      const byLongest = (orient) => structure.sloof
        .filter((beam) => beam.orient === orient)
        .sort((a, b) => Math.abs(b.b - b.a) - Math.abs(a.b - a.a) || a.coord - b.coord)[0];
      const firstH = byLongest('h');
      const firstV = byLongest('v');
      const markLabels = hasSloof
        ? sloofRows.filter((row) => row.calculated).map((row) => row.mark)
        : [(sloofRows.find((row) => !row.calculated)?.mark) || 'SL-01'];
      const label = hasSloof ? markLabels[0] : `${markLabels[0]} · BELUM ADA DATA`;
      if (firstH) {
        labelWithClearBg(ctx, label, ox + ((firstH.a + firstH.b) / 2) * pt, oy + firstH.coord * pt - 4, {
          size: 4.2, align: 'center', gray: hasSloof ? 0.12 : 0.35,
        });
      }
      if (firstV) {
        labelWithClearBg(ctx, label, ox + firstV.coord * pt + 4, oy + ((firstV.a + firstV.b) / 2) * pt, {
          size: 4.2, align: 'left', gray: hasSloof ? 0.12 : 0.35,
        });
      }
    }
  } else {
    // Pondasi: penampang aktual per titik grid bila record calculated tersedia.
    const footingByGrid = new Map(foundationEntries.map((entry) => [`${entry.grid_x}|${entry.grid_y}`, entry]));
    const drawnFootings = new Set();
    if (bridge && foundationEntries.length && structure) {
      structure.footings.forEach((footing, idx) => {
        const gx = axes.x.find((axis) => Math.abs(axis.coord - footing.x) < 0.06);
        const gy = axes.y.find((axis) => Math.abs(axis.coord - footing.y) < 0.06);
        const entry = (gx && gy ? footingByGrid.get(`${gx.label}|${gy.label}`) : null) || foundationEntries[idx];
        if (!entry) return;
        drawnFootings.add(entry.element_id);
        const x = ox + footing.x * pt;
        const y = oy + footing.y * pt;
        const mark = markFor(index, entry.element_id);
        if (elementUsable(entry)) {
          const w = Math.max(9, entry.section_m.width_m * pt);
          const l = Math.max(9, entry.section_m.length_m * pt);
          ctx.rect(x - w / 2, y - l / 2, w, l, { fill: 0.94, stroke: 0.08, width: 0.55 });
          ctx.hatchRect(x - w / 2, y - l / 2, w, l, { spacing: 3.6, gray: 0.42, width: 0.16, slope: 1 });
          ctx.rect(x - 2.2, y - 2.2, 4.4, 4.4, { fill: 0.18, stroke: 0.05, width: 0.35 });
          labelWithClearBg(ctx, mark, x, y - 0.7, { size: 4.2, font: 'bold', align: 'center', gray: 0.1 });
        } else {
          const s = 11;
          ctx.rect(x - s / 2, y - s / 2, s, s, { fill: 0.992, stroke: 0.42, width: 0.5, dash: [2.4, 1.6] });
          ctx.line(x - s / 2, y - s / 2, x + s / 2, y + s / 2, { width: 0.25, gray: 0.5, dash: [1.8, 1.4] });
          ctx.text(mark, x, y + s / 2 + 6.5, { size: 3.9, font: 'bold', align: 'center', gray: 0.3 });
        }
      });
      foundationEntries.filter((entry) => !drawnFootings.has(entry.element_id)).slice(0, 6).forEach((entry) => {
        ctx.text(`${markFor(index, entry.element_id)} ${entry.element_id}: ${sectionSizeLabel(entry)}`, ox, oy - 12, { size: 4.4, gray: 0.3 });
      });
    } else if (structure) {
      structure.footings.forEach((footing) => {
        const x = ox + footing.x * pt;
        const y = oy + footing.y * pt;
        const size = Math.max(8, Math.min(15, 0.75 * pt));
        drawFootingSymbol(ctx, x, y, size);
        if (size >= 10) ctx.text(footing.tag, x, y + size / 2 + 6, { size: 4.6, align: 'center', gray: 0.35 });
      });
    }
  }

  const gridX = axes.x;
  const gridY = axes.y;
  for (let i = 1; i < gridX.length; i += 1) {
    const a = ox + gridX[i - 1].coord * pt;
    const b = ox + gridX[i].coord * pt;
    if (b - a > 9) drawDimensionHorizontal(ctx, a, b, oy + planD + over + 14, fmt(gridX[i].coord - gridX[i - 1].coord, 2));
  }
  drawDimensionHorizontal(ctx, ox, ox + planW, oy + planD + over + 30, `${fmt(width, 2)} m`, { size: 6 });
  for (let i = 1; i < gridY.length; i += 1) {
    const a = oy + gridY[i - 1].coord * pt;
    const b = oy + gridY[i].coord * pt;
    if (b - a > 9) drawDimensionVertical(ctx, ox - over - 12, a, b, fmt(gridY[i].coord - gridY[i - 1].coord, 2));
  }
  drawDimensionVertical(ctx, ox - over - 27, oy, oy + planD, `${fmt(depth, 2)} m`, { size: 6 });

  drawScaleBar(ctx, DRAW.x + 8, 520, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 496, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawFloorStructure(ctx, frame, model, floor, part = 'all') {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || floor.width_m || 10;
  const depth = meta.footprint?.depth || floor.depth_m || 8;
  const structure = architecture.structure;
  const showColumns = part === 'all' || part === 'columns';
  const showBeams = part === 'all' || part === 'beams';
  const showSlabs = part === 'all' || part === 'slabs';
  const partTitle = part === 'columns' ? 'KOLOM' : part === 'beams' ? 'BALOK' : part === 'slabs' ? 'PELAT' : 'STRUKTUR';
  const title = `RENCANA ${partTitle} LANTAI ${floor.floor_index}`;
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const axes = gridAxes(model);
  const bounds = { x1: 112, x2: 574, y1: 96, y2: 420 };
  const scale = chooseScale({ spanWidth: width + 2, spanHeight: depth + 2, maxWidth: bounds.x2 - bounds.x1, maxHeight: bounds.y2 - bounds.y1 });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  const columns = bridge
    ? (bridge.elements.columns || []).filter((item) => item.floor_index === floor.floor_index)
    : [];
  const beams = bridge
    ? (bridge.elements.beams || []).filter((item) => item.floor_index === floor.floor_index
      && (!item.level_id || item.level_id === `L${floor.floor_index}`))
    : [];
  const slab = bridge
    ? (bridge.elements.slabs || []).find((item) => item.floor_index === floor.floor_index) || null
    : null;
  const partCount = part === 'columns' ? `${columns.length} kolom`
    : (part === 'beams' ? `${beams.length} balok` : (part === 'slabs' ? (slab ? '1 pelat' : '0 pelat') : `${columns.length} kolom, ${beams.length} balok`));
  const subtitle = bridge
    ? `${partCount} · revisi ${state.record.revision ?? '—'} · dimensi dari hasil desain`
    : (state.state === 'stale' ? 'Record stale — tidak diterapkan · skematik' : 'Skematik · belum dihitung');
  drawSheet(ctx, { ...frame, title, subtitle, scale: `1 : ${scale}` });
  drawAreaHeading(
    ctx,
    title,
    `${project?.name || ''} · ${bridge ? 'dimensi penampang dari record perhitungan' : 'tebal, dimensi & tulangan belum dihitung'}`,
  );

  ctx.rect(ox, oy, planW, planD, { fill: 0.998, stroke: 0.15, width: 0.55 });
  if (showSlabs) {
    ctx.hatchRect(ox + 1, oy + 1, planW - 2, planD - 2, { spacing: 8, gray: 0.84, width: 0.16, slope: 1 });
  }
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, 'structure');

  if (bridge && showSlabs) {
    const slabMark = slab ? markFor(index, slab.element_id) : null;
    const slabUsable = elementUsable(slab);
    const xs = [...new Set(axes.x.map((axis) => axis.coord))].sort((a, b) => a - b);
    const ys = [...new Set(axes.y.map((axis) => axis.coord))].sort((a, b) => a - b);
    let bay = { x: ox + planW / 2, y: oy + planD / 2 };
    let bestArea = 0;
    for (let i = 1; i < xs.length; i += 1) {
      for (let j = 1; j < ys.length; j += 1) {
        const area = (xs[i] - xs[i - 1]) * (ys[j] - ys[j - 1]);
        if (area > bestArea) {
          bestArea = area;
          bay = {
            x: ox + ((xs[i] + xs[i - 1]) / 2) * pt,
            y: oy + (ys[j - 1] + (ys[j] - ys[j - 1]) * 0.3) * pt,
          };
        }
      }
    }
    const label = slab
      ? (slabUsable
        ? `PELAT ${slabMark} · ${sectionSizeLabel(slab)}`
        : `PELAT ${slabMark} · BELUM ADA NILAI`)
      : 'PELAT · BELUM ADA NILAI';
    const size = 4.2;
    const tw = measureTextWidth(label, size, 'bold');
    ctx.rect(bay.x - tw / 2 - 3, bay.y - 4.5, tw + 6, 8.5, { fill: 1, stroke: 0.35, width: 0.3 });
    ctx.text(label, bay.x, bay.y + 1.5, { size, font: 'bold', align: 'center', gray: slabUsable ? 0.15 : 0.3 });
  }

  if (bridge) {
    if (showBeams) {
      beams.forEach((beam) => {
        const mark = markFor(index, beam.element_id);
        const usable = elementUsable(beam);
        const a = axisCoord(axes, beam.orient === 'x' ? 'x' : 'y', beam.grid_a);
        const b = axisCoord(axes, beam.orient === 'x' ? 'x' : 'y', beam.grid_b);
        const f = axisCoord(axes, beam.orient === 'x' ? 'y' : 'x', beam.fixed_grid);
        if (a == null || b == null || f == null) return;
        const x1 = beam.orient === 'x' ? ox + a * pt : ox + f * pt;
        const y1 = beam.orient === 'x' ? oy + f * pt : oy + a * pt;
        const x2 = beam.orient === 'x' ? ox + b * pt : ox + f * pt;
        const y2 = beam.orient === 'x' ? oy + f * pt : oy + b * pt;
        const widthPx = usable ? Math.max(1.4, beam.section_m.b_m * pt) : 0.9;
        ctx.line(x1, y1, x2, y2, usable
          ? { width: widthPx, gray: 0.14 }
          : { width: widthPx, gray: 0.45, dash: [4, 2.5] });
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        const label = usable ? mark : `${mark} BLM`;
        if (beam.orient === 'x') {
          labelWithClearBg(ctx, label, mx, my - 4.8, { size: 3.9, align: 'center', gray: usable ? 0.15 : 0.35 });
        } else {
          labelWithClearBg(ctx, label, mx + 5, my, { size: 3.9, align: 'left', gray: usable ? 0.15 : 0.35 });
        }
      });
    }
    if (showColumns) {
      columns.forEach((col) => {
        const xCoord = axisCoord(axes, 'x', col.grid_x);
        const yCoord = axisCoord(axes, 'y', col.grid_y);
        if (xCoord == null || yCoord == null) return;
        const x = ox + xCoord * pt;
        const y = oy + yCoord * pt;
        const usable = elementUsable(col);
        const bPx = usable ? Math.max(4, col.section_m.b_m * pt) : 4.5;
        const hPx = usable ? Math.max(4, col.section_m.h_m * pt) : 4.5;
        if (usable) {
          ctx.rect(x - bPx / 2, y - hPx / 2, bPx, hPx, { fill: 0.16, stroke: 0.05, width: 0.4 });
        } else {
          ctx.rect(x - bPx / 2, y - hPx / 2, bPx, hPx, { fill: 1, stroke: 0.4, width: 0.45, dash: [1.8, 1.3] });
        }
        const mark = markFor(index, col.element_id);
        labelWithClearBg(ctx, mark, x - bPx / 2 - 1.5, y - hPx / 2 - 1.5, {
          size: 3.8, align: 'right', gray: usable ? 0.2 : 0.4,
        });
      });
    }
  } else if (structure) {
    if (showBeams) {
      structure.beams.forEach((beam) => {
        if (beam.orient === 'h') {
          ctx.line(ox + beam.a * pt, oy + beam.coord * pt, ox + beam.b * pt, oy + beam.coord * pt, { width: 1.0, gray: 0.12 });
          ctx.text(beam.tag, ox + ((beam.a + beam.b) / 2) * pt, oy + beam.coord * pt - 3, { size: 4.5, align: 'center', gray: 0.35 });
        } else {
          ctx.line(ox + beam.coord * pt, oy + beam.a * pt, ox + beam.coord * pt, oy + beam.b * pt, { width: 1.0, gray: 0.12 });
          ctx.text(beam.tag, ox + beam.coord * pt + 5, oy + ((beam.a + beam.b) / 2) * pt, { size: 4.5, align: 'center', gray: 0.35 });
        }
      });
    }
    if (showColumns) {
      structure.columns.forEach((col) => {
        const x = ox + col.x * pt;
        const y = oy + col.y * pt;
        const s = Math.max(4, Math.min(8, 0.24 * pt));
        ctx.rect(x - s / 2, y - s / 2, s, s, { fill: 0.3, stroke: 0.05, width: 0.4 });
      });
    }
  }
  const gridX = axes.x;
  const gridY = axes.y;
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

  drawScaleBar(ctx, DRAW.x + 8, 520, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 496, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawRoofFramePlan(ctx, frame, model) {
  const { project, meta, architecture } = model;
  const width = meta.footprint?.width || 10;
  const depth = meta.footprint?.depth || 8;
  const roof = architecture.roof;
  const title = 'RENCANA RANGKA ATAP';
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const axes = gridAxes(model);
  const roofBeams = bridge
    ? (bridge.elements.beams || []).filter((item) => item.level_id === 'LR')
    : [];
  const bounds = { x1: 112, x2: 574, y1: 96, y2: 420 };
  const scale = chooseScale({ spanWidth: width + 2.2, spanHeight: depth + 2.2, maxWidth: bounds.x2 - bounds.x1, maxHeight: bounds.y2 - bounds.y1 });
  const pt = ptPerMeter(scale);
  const planW = width * pt;
  const planD = depth * pt;
  const ox = bounds.x1 + (bounds.x2 - bounds.x1 - planW) / 2;
  const oy = bounds.y1 + (bounds.y2 - bounds.y1 - planD) / 2;

  const roofType = roof.type || 'gable';
  const roofLabel = roof.label || ROOF_LABEL[roofType] || roofType;
  const frameSubtitle = roofType === 'flat'
    ? 'Rangka atap datar (balok & pelat) skematik · tulangan & tebal pelat belum dihitung'
    : roofType === 'arch'
      ? 'Rangka atap lengkung (rib & purlin) skematik · profil & sambungan belum dihitung'
      : 'Rangka atap pelana (kuda-kuda & gording) skematik · jarak, profil & sambungan belum dihitung';
  drawSheet(ctx, { ...frame, title, subtitle: frameSubtitle, scale: `1 : ${scale}` });
  drawAreaHeading(ctx, title, `${project?.name || ''} · ${roofLabel} · bentang pendek ${fmt(Math.min(width, depth), 2)} m`);

  ctx.rect(ox, oy, planW, planD, { fill: 0.997, stroke: 0.15, width: 0.55 });
  drawStructuralGrid(ctx, model, ox, oy, pt, width, depth, 'roof-frame');

  if (roofType === 'flat') {
    // Balok rangka atap datar dua arah (skematik).
    const nx = Math.max(2, Math.round(width / 3));
    const ny = Math.max(2, Math.round(depth / 3));
    for (let i = 1; i < nx; i += 1) {
      const x = ox + (planW * i) / nx;
      ctx.line(x, oy + 2, x, oy + planD - 2, { width: 0.75, gray: 0.25 });
    }
    for (let j = 1; j < ny; j += 1) {
      const y = oy + (planD * j) / ny;
      ctx.line(ox + 2, y, ox + planW - 2, y, { width: 0.75, gray: 0.25 });
    }
    ctx.line(ox, oy, ox + planW, oy, { width: 1.2 });
    ctx.line(ox, oy + planD, ox + planW, oy + planD, { width: 1.2 });
    ctx.line(ox, oy, ox, oy + planD, { width: 1.2 });
    ctx.line(ox + planW, oy, ox + planW, oy + planD, { width: 1.2 });
    ctx.text('BALOK & PELAT ATAP DATAR (SKEMATIK)', ox + planW / 2, oy + planD / 2, { size: 5.2, font: 'bold', align: 'center', gray: 0.3 });
  } else if (roofType === 'arch') {
    // Rib lengkung melintang bentang + purlin memanjang (skematik).
    const a = roof.ridge.a;
    const b = roof.ridge.b;
    const alongX = roof.ridge.axis !== 'y';
    ctx.line(ox + a[0] * pt, oy + a[1] * pt, ox + b[0] * pt, oy + b[1] * pt, { width: 1.3 });
    if (alongX) {
      const ribCount = Math.max(2, Math.round(width / 3));
      for (let i = 0; i <= ribCount; i += 1) {
        const x = ox + (planW * i) / ribCount;
        ctx.line(x, oy, x, oy + planD, { width: 0.8, gray: 0.2 });
      }
      for (let j = 1; j < 4; j += 1) {
        const y = oy + (planD * j) / 4;
        ctx.line(ox, y, ox + planW, y, { width: 0.35, gray: 0.45 });
      }
    } else {
      const ribCount = Math.max(2, Math.round(depth / 3));
      for (let j = 0; j <= ribCount; j += 1) {
        const y = oy + (planD * j) / ribCount;
        ctx.line(ox, y, ox + planW, y, { width: 0.8, gray: 0.2 });
      }
      for (let i = 1; i < 4; i += 1) {
        const x = ox + (planW * i) / 4;
        ctx.line(x, oy, x, oy + planD, { width: 0.35, gray: 0.45 });
      }
    }
    ctx.text('RIB LENGKUNG + PURLIN (SKEMATIK)', ox + planW / 2, oy + planD / 2 - 8, { size: 5.2, font: 'bold', align: 'center', gray: 0.3 });
  } else {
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
        ctx.line(x, oy, x, oy + planD, { width: 0.55, gray: 0.35, dash: [5, 2] });
        // Bracing diagonal tipikal (skematik).
        if (i > 0) {
          const px = ox + ((spanLen * (i - 1)) / trussCount) * pt;
          ctx.line(px, oy + planD, x, oy, { width: 0.28, gray: 0.55, dash: [3, 2] });
        }
      } else {
        const y = oy + coord * pt;
        ctx.line(ox, y, ox + planW, y, { width: 0.55, gray: 0.35, dash: [5, 2] });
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
  }
  // Balok level atap (LR) dari Engineering Record bila tersedia.
  if (bridge && roofBeams.length) {
    roofBeams.forEach((beam) => {
      const usable = elementUsable(beam);
      const p1 = axisCoord(axes, beam.orient === 'x' ? 'x' : 'y', beam.grid_a);
      const p2 = axisCoord(axes, beam.orient === 'x' ? 'x' : 'y', beam.grid_b);
      const fixed = axisCoord(axes, beam.orient === 'x' ? 'y' : 'x', beam.fixed_grid);
      if (p1 == null || p2 == null || fixed == null) return;
      const x1 = beam.orient === 'x' ? ox + p1 * pt : ox + fixed * pt;
      const y1 = beam.orient === 'x' ? oy + fixed * pt : oy + p1 * pt;
      const x2 = beam.orient === 'x' ? ox + p2 * pt : ox + fixed * pt;
      const y2 = beam.orient === 'x' ? oy + fixed * pt : oy + p2 * pt;
      ctx.line(x1, y1, x2, y2, usable
        ? { width: Math.max(1.3, beam.section_m.b_m * pt), gray: 0.1 }
        : { width: 0.9, gray: 0.45, dash: [4, 2.5] });
      const mark = markFor(index, beam.element_id);
      const label = usable ? `${mark} ${fmt(beam.section_m.b_m * 1000, 0)}×${fmt(beam.section_m.h_m * 1000, 0)}` : `${mark} BLM`;
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      if (beam.orient === 'x') {
        labelWithClearBg(ctx, label, mx, my - 4.8, {
          size: 3.7, align: 'center', gray: usable ? 0.15 : 0.35,
        });
      } else {
        labelWithClearBg(ctx, label, mx + 5, my, {
          size: 3.7, align: 'left', gray: usable ? 0.15 : 0.35,
        });
      }
    });
  }
  const gridX = axes.x;
  const gridY = axes.y;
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

  drawScaleBar(ctx, DRAW.x + 8, 514, scale);
  drawNorthArrow(ctx, DRAW.x + DRAW.w - 20, 492, 10);
  drawBottomTitle(ctx, title, scale);
}

function drawRebarDot(ctx, cx, cy, r = 1.5) {
  ctx.circle(cx, cy, r, { fill: 0.08, stroke: 0, width: 0.15 });
}

function perimeterPoints(x, y, w, h, count) {
  const total = 2 * (w + h);
  const points = [];
  const edges = [
    { len: w, at: (d) => [x + d, y] },
    { len: h, at: (d) => [x + w, y + d] },
    { len: w, at: (d) => [x + w - d, y + h] },
    { len: h, at: (d) => [x, y + h - d] },
  ];
  for (let index = 0; index < count; index += 1) {
    let distance = (total * index) / count;
    for (const edge of edges) {
      if (distance <= edge.len + 1e-6) {
        points.push(edge.at(Math.max(0, Math.min(edge.len, distance))));
        break;
      }
      distance -= edge.len;
    }
  }
  return points;
}

/** Potongan beton bertulang dari data desain calculated. Tidak menggambar angka karangan. */
function drawRebarCrossSection(ctx, item, {
  x, y, w, h, column = null, compact = false,
}) {
  if (!elementUsable(item)) return null;
  const section = item.section_m;
  const kind = item.kind;
  if (kind === 'column' || kind === 'beam' || kind === 'sloof') {
    const b = Number(section.b_m);
    const hDim = Number(section.h_m);
    if (!(b > 0) || !(hDim > 0)) return null;
    const ratio = b / hDim;
    let rw = w * 0.62;
    let rh = rw / ratio;
    if (rh > h * 0.72) { rh = h * 0.72; rw = rh * ratio; }
    if (rw > w * 0.86) { rw = w * 0.86; rh = rw / ratio; }
    const rx = x + (w - rw) / 2;
    const ry = y + (h - rh) / 2 - 5;
    ctx.rect(rx, ry, rw, rh, { fill: 0.92, stroke: 0.08, width: 0.6 });
    ctx.hatchRect(rx, ry, rw, rh, { spacing: compact ? 3.4 : 4.2, gray: 0.56, width: 0.14, slope: 1 });
    const inset = Math.max(2, Math.min(rw, rh) * 0.12);
    ctx.rect(rx + inset, ry + inset, rw - 2 * inset, rh - 2 * inset, { stroke: 0.12, width: 0.42 });
    if (kind === 'column') {
      const bars = item.reinforcement?.longitudinal || {};
      const count = Math.min(24, Math.max(0, Math.round(Number(bars.bars_count) || 0)));
      if (count > 0) {
        perimeterPoints(rx + inset + 1.8, ry + inset + 1.8, rw - 2 * inset - 3.6, rh - 2 * inset - 3.6, count)
          .forEach(([px, py]) => drawRebarDot(ctx, px, py, 1.5));
      }
    } else {
      const bars = item.reinforcement?.flexure || {};
      const count = Math.min(12, Math.max(0, Math.round(Number(bars.bars_count) || 0)));
      const yBar = ry + rh - inset - 1.6;
      for (let i = 0; i < count; i += 1) {
        const px = rx + inset + 2 + (i * (rw - 2 * inset - 4)) / Math.max(1, count - 1);
        drawRebarDot(ctx, px, yBar, 1.5);
      }
    }
    ctx.text(
      `${fmt(b * 1000, 0)} × ${fmt(hDim * 1000, 0)} mm`,
      rx + rw / 2, ry + rh + (compact ? 7.4 : 8.2),
      { size: compact ? 4.6 : 5.0, align: 'center', gray: 0.25 },
    );
    return { rx, ry, rw, rh };
  }
  if (kind === 'slab') {
    const t = Number(section.thickness_m);
    if (!(t > 0)) return null;
    const rw = w * 0.9;
    const rh = Math.max(11, Math.min(h * 0.34, 34));
    const rx = x + (w - rw) / 2;
    const ry = y + (h - rh) / 2 - 7;
    ctx.rect(rx, ry, rw, rh, { fill: 0.92, stroke: 0.08, width: 0.6 });
    ctx.hatchRect(rx, ry, rw, rh, { spacing: 4, gray: 0.56, width: 0.14, slope: 1 });
    const bars = item.reinforcement?.flexure || {};
    const spacing = Number(bars.spacing_mm);
    const count = spacing > 0 ? Math.max(2, Math.min(10, Math.round((1.0 / spacing) * 1000))) : 4;
    for (let i = 0; i < count; i += 1) {
      const px = rx + 6 + (i * (rw - 12)) / Math.max(1, count - 1);
      drawRebarDot(ctx, px, ry + rh - 4.4, 1.4);
    }
    ctx.text(
      `t = ${fmt(t * 1000, 0)} mm (tebal skematik)`,
      rx + rw / 2, ry + rh + 8.2,
      { size: compact ? 4.4 : 4.8, align: 'center', gray: 0.25 },
    );
    return { rx, ry, rw, rh };
  }
  if (kind === 'foundation') {
    const B = Number(section.width_m);
    const H = Number(section.thickness_m);
    if (!(B > 0) || !(H > 0)) return null;
    const rw = w * 0.9;
    const rh = Math.max(13, Math.min(h * 0.34, Math.max(14, rw * (H / B))));
    const rx = x + (w - rw) / 2;
    const ry = y + (h - rh) / 2;
    ctx.rect(rx, ry, rw, rh, { fill: 0.92, stroke: 0.08, width: 0.6 });
    ctx.hatchRect(rx, ry, rw, rh, { spacing: 4, gray: 0.56, width: 0.14, slope: 1 });
    const cb = Number(column?.section_m?.b_m);
    if (cb > 0) {
      const cw = Math.max(6, Math.min(rw * 0.32, rw * (cb / B)));
      for (const frac of [0.12, 0.88]) {
        const cx = rx + rw * frac - cw / 2;
        ctx.rect(cx, ry - 17, cw, 17, { fill: 0.9, stroke: 0.15, width: 0.45, dash: [2, 1.4] });
      }
    }
    for (let i = 0; i < 9; i += 1) {
      drawRebarDot(ctx, rx + 7 + (i * (rw - 14)) / 8, ry + rh - 4.4, 1.4);
    }
    ctx.text(
      `${fmt(B * 1000, 0)} × ${fmt(Number(section.length_m) * 1000, 0)} × ${fmt(H * 1000, 0)} mm`,
      rx + rw / 2, ry + rh + 8.2,
      { size: compact ? 4.4 : 4.7, align: 'center', gray: 0.25 },
    );
    return { rx, ry, rw, rh };
  }
  return null;
}

function drawDimensionMiniHorizontal(ctx, x1, x2, y, label, size = 4.6) {
  if (x2 - x1 < 8) return;
  ctx.line(x1, y - 3, x1, y + 2, { width: 0.25, gray: 0.25 });
  ctx.line(x2, y - 3, x2, y + 2, { width: 0.25, gray: 0.25 });
  ctx.line(x1, y, x2, y, { width: 0.3, gray: 0.25 });
  const text = String(label);
  const tw = measureTextWidth(text, size, 'regular');
  const mx = (x1 + x2) / 2;
  ctx.rect(mx - tw / 2 - 1, y - size - 0.5, tw + 2, size + 0.8, { fill: 1 });
  ctx.text(text, mx, y - 1, { size, align: 'center', gray: 0.2 });
}

function representativeItem(bridge, kind) {
  return (bridge?.elements?.[kind] || []).find((item) => elementUsable(item)) || null;
}

function componentStatusLine(bridge, kind) {
  const list = bridge?.elements?.[kind] || [];
  const calculated = list.filter((item) => item.calculated).length;
  if (!list.length) return { status: 'BELUM ADA DATA', note: `belum ada elemen ${KIND_LABEL[kind].toLowerCase()} pada record` };
  return {
    status: calculated === list.length ? `${calculated}/${list.length} CALCULATED` : `${calculated}/${list.length} CALCULATED`,
    note: calculated === list.length ? 'dimensi & tulangan tersedia di detail' : `${list.length - calculated} elemen BELUM ADA NILAI`,
  };
}

function drawDetailSheet(ctx, frame, model) {
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const title = bridge ? 'DETAIL KONSTRUKSI' : 'DETAIL KONSTRUKSI SKEMATIK';
  const subtitle = bridge
    ? `Record revisi ${state.record.revision ?? '—'} · detail tipikal tidak berskala`
    : (state.state === 'stale'
      ? 'Record stale — tidak diterapkan · kerangka skematik'
      : 'Tipikal detail — dimensi & tulangan belum dihitung');
  drawSheet(ctx, { ...frame, title, subtitle, scale: '—' });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · ${bridge ? 'nilai dari Engineering Record; detail tipikal tidak berskala' : 'hanya kerangka gambar; bukan detail pelaksanaan'}`);
  const panels = [
    { x: 38, y: 82, w: 188, h: 430, title: bridge ? 'D-06 — PONDASI–SLOOF–KOLOM' : 'DETAIL 1 — PONDASI TELAPAK & SLOOF' },
    { x: 234, y: 82, w: 188, h: 430, title: bridge ? 'D-07 — KOLOM–BALOK–PELAT' : 'DETAIL 2 — KOLOM, BALOK & PELAT' },
    { x: 430, y: 82, w: 200, h: 430, title: bridge ? 'D-08 — RANGKA ATAP' : 'DETAIL 3 — SAMBUNGAN RANGKA ATAP' },
  ];
  panels.forEach((panel) => {
    ctx.rect(panel.x, panel.y, panel.w, panel.h, { fill: 0.996, stroke: 0.2, width: 0.55 });
    ctx.rect(panel.x, panel.y, panel.w, 16, { fill: 0.93, stroke: 0.2, width: 0.35 });
    ctx.text(panel.title, panel.x + 6, panel.y + 10.5, { size: 5.4, font: 'bold' });
  });

  if (bridge) {
    const column = representativeItem(bridge, 'columns');
    const beam = representativeItem(bridge, 'beams');
    const slab = representativeItem(bridge, 'slabs');
    const foundation = representativeItem(bridge, 'foundations');
    const sloof = representativeItem(bridge, 'sloof');
    // Panel 1: pondasi - sloof - kolom.
    {
      const { x, y, w, h } = panels[0];
      const cx = x + w * 0.4;
      const baseY = y + 268;
      const fW = foundation ? Math.max(44, Math.min(104, w * (foundation.section_m.width_m || 1) / 1.6)) : 70;
      const fH = foundation ? Math.max(18, Math.min(36, fW * ((foundation.section_m.thickness_m || 0.3) / (foundation.section_m.width_m || 1.2)))) : 26;
      const fx = cx - fW / 2;
      if (foundation) {
        ctx.rect(fx, baseY, fW, fH, { fill: 0.92, stroke: 0.08, width: 0.55 });
        ctx.hatchRect(fx, baseY, fW, fH, { spacing: 4, gray: 0.5, width: 0.15, slope: 1 });
        ctx.text(`PONDASI ${markFor(index, foundation.element_id)}`, cx, baseY + fH + 9, { size: 4.6, align: 'center', font: 'bold' });
        ctx.text(sectionSizeLabel(foundation), cx, baseY + fH + 15.5, { size: 4.1, align: 'center', gray: 0.28 });
      } else {
        ctx.rect(fx, baseY, fW, fH, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('PONDASI BELUM ADA NILAI', cx, baseY + fH / 2 + 1.5, { size: 4.1, align: 'center', gray: 0.35, font: 'bold' });
      }
      // Kolom di atas pondasi.
      const colW = column ? Math.max(18, Math.min(34, (column.section_m.b_m || 0.3) * 55)) : 24;
      const colH = 130;
      if (column) {
        ctx.rect(cx - colW / 2, baseY - colH, colW, colH, { fill: 0.9, stroke: 0.08, width: 0.55 });
        ctx.hatchRect(cx - colW / 2, baseY - colH, colW, colH, { spacing: 4, gray: 0.5, width: 0.15, slope: 1 });
        const bars = column.reinforcement?.longitudinal || {};
        const barCount = Math.min(8, Math.max(2, Math.round(Number(bars.bars_count) || 4)));
        for (let i = 0; i < barCount; i += 1) {
          const bx = cx - colW / 2 + 3 + (i % 2) * (colW - 6);
          const by = baseY - colH + 5 + Math.floor(i / 2) * Math.max(4, (colH - 10) / Math.max(1, Math.ceil(barCount / 2) - 1));
          ctx.line(bx, by, bx, baseY - 3, { width: 0.28, gray: 0.4, dash: [2, 1.5] });
        }
        ctx.text(`KOLOM ${markFor(index, column.element_id)} · ${sectionSizeLabel(column)}`, cx, baseY - colH - 7, { size: 4.5, align: 'center', font: 'bold' });
        ctx.text(`${formatBars(column)} · ${formatStirrup(column)}`, cx, baseY - colH - 13, { size: 4.0, align: 'center', gray: 0.25 });
      } else {
        ctx.rect(cx - colW / 2, baseY - colH, colW, colH, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('KOLOM BELUM ADA NILAI', cx, baseY - colH - 7, { size: 4.3, align: 'center', gray: 0.35, font: 'bold' });
      }
      // Sloof menyamping dari kolom.
      if (sloof) {
        const sh = Math.max(10, Math.min(22, (sloof.section_m.h_m || 0.4) * 38));
        const sx = cx + colW / 2;
        const sw = Math.min(w * 0.34, x + w - 14 - sx);
        ctx.rect(sx, baseY - sh, sw, sh, { fill: 0.9, stroke: 0.08, width: 0.5 });
        ctx.hatchRect(sx, baseY - sh, sw, sh, { spacing: 3.8, gray: 0.5, width: 0.14, slope: 1 });
        ctx.text(`SLOOF ${markFor(index, sloof.element_id)}`, sx + sw / 2, baseY - sh - 6, { size: 4.4, align: 'center', font: 'bold' });
        ctx.text(sectionSizeLabel(sloof), sx + sw / 2, baseY - sh - 12, { size: 4.0, align: 'center', gray: 0.28 });
      } else {
        const sx = cx + colW / 2;
        const sw = Math.min(w * 0.32, x + w - 14 - sx);
        ctx.rect(sx, baseY - 14, sw, 14, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('SLOOF: BELUM ADA NILAI', sx + sw / 2, baseY - 5, { size: 4.1, align: 'center', gray: 0.35, font: 'bold' });
      }
    }
    // Panel 2: kolom - balok - pelat.
    {
      const { x, y, w, h } = panels[1];
      const cx = x + 44;
      const colW = column ? Math.max(16, Math.min(30, (column.section_m.b_m || 0.3) * 48)) : 22;
      const topY = y + 96;
      const colH = h - 190;
      if (column) {
        ctx.rect(cx - colW / 2, topY, colW, colH, { fill: 0.9, stroke: 0.08, width: 0.55 });
        ctx.hatchRect(cx - colW / 2, topY, colW, colH, { spacing: 4, gray: 0.5, width: 0.15, slope: 1 });
        ctx.text(`KOLOM ${markFor(index, column.element_id)}`, cx, topY + colH + 12, { size: 4.4, align: 'center', font: 'bold', gray: 0.15 });
        ctx.text(sectionSizeLabel(column), cx, topY + colH + 18, { size: 3.9, align: 'center', gray: 0.3 });
      } else {
        ctx.rect(cx - colW / 2, topY, colW, colH, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('KOLOM BELUM ADA NILAI', cx, topY + colH / 2, { size: 4.2, align: 'center', gray: 0.35, font: 'bold' });
      }
      const beamX = cx + colW / 2;
      const beamW = w - (beamX - x) - 12;
      const beamH = beam ? Math.max(18, Math.min(34, (beam.section_m.h_m || 0.5) * 50)) : 24;
      if (beam) {
        ctx.rect(beamX, topY, beamW, beamH, { fill: 0.9, stroke: 0.08, width: 0.55 });
        ctx.hatchRect(beamX, topY, beamW, beamH, { spacing: 4, gray: 0.5, width: 0.15, slope: 1 });
        const bars = beam.reinforcement?.flexure || {};
        const n = Math.min(8, Math.max(2, Math.round(Number(bars.bars_count) || 3)));
        for (let i = 0; i < n; i += 1) {
          drawRebarDot(ctx, beamX + 7 + (i * (beamW - 14)) / Math.max(1, n - 1), topY + beamH - 4.5, 1.35);
        }
        ctx.text(`BALOK ${markFor(index, beam.element_id)} · ${sectionSizeLabel(beam)}`, beamX + beamW / 2, topY + beamH + 9, { size: 4.4, align: 'center', font: 'bold' });
        ctx.text(`${formatBars(beam)} · ${formatStirrup(beam)}`, beamX + beamW / 2, topY + beamH + 15.5, { size: 3.9, align: 'center', gray: 0.28 });
      } else {
        ctx.rect(beamX, topY, beamW, beamH, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('BALOK BELUM ADA NILAI', beamX + beamW / 2, topY + beamH / 2 + 1.5, { size: 4.1, align: 'center', gray: 0.35, font: 'bold' });
      }
      const slabY = topY - 12;
      if (slab) {
        const slabH = Math.max(8, Math.min(14, (slab.section_m.thickness_m || 0.12) * 75));
        ctx.rect(cx - colW / 2, slabY, w - (cx - colW / 2 - x) - 12, slabH, { fill: 0.94, stroke: 0.08, width: 0.5 });
        ctx.hatchRect(cx - colW / 2, slabY, w - (cx - colW / 2 - x) - 12, slabH, { spacing: 4, gray: 0.52, width: 0.13, slope: 1 });
        ctx.text(`PELAT ${markFor(index, slab.element_id)} · ${sectionSizeLabel(slab)} · ${formatBars(slab)}`, cx - colW / 2 + (w - (cx - colW / 2 - x) - 12) / 2, slabY - 5, { size: 4.2, align: 'center', font: 'bold' });
      } else {
        ctx.rect(cx - colW / 2, slabY, w - (cx - colW / 2 - x) - 12, 10, { fill: 0.99, stroke: 0.4, width: 0.45, dash: [3, 2] });
        ctx.text('PELAT: BELUM ADA NILAI', cx + w * 0.2, slabY - 3, { size: 4.1, align: 'center', gray: 0.35, font: 'bold' });
      }
    }
    // Panel 3: rangka atap (skematik).
    {
      const { x, y, w, h } = panels[2];
      const baseY = y + h - 140;
      const left = [x + 22, baseY];
      const right = [x + w - 22, baseY];
      const apex = [x + w / 2, y + 90];
      ctx.line(left[0], left[1], apex[0], apex[1], { width: 1.0, gray: 0.35, dash: [5, 2] });
      ctx.line(right[0], right[1], apex[0], apex[1], { width: 1.0, gray: 0.35, dash: [5, 2] });
      ctx.line(left[0], left[1], right[0], right[1], { width: 1.0, gray: 0.35, dash: [5, 2] });
      ctx.line(x + w / 2, baseY, apex[0], apex[1], { width: 0.5, gray: 0.4, dash: [4, 2] });
      ctx.text('RANGKA ATAP SKEMATIK', x + w / 2, y + 82, { size: 4.8, align: 'center', gray: 0.3, font: 'bold' });
      ctx.text('Profil, jarak & sambungan: BELUM ADA NILAI', x + w / 2, baseY + 22, { size: 4.2, align: 'center', gray: 0.35 });
      const roofBeams = (bridge.elements.beams || []).filter((item) => item.level_id === 'LR');
      ctx.text(
        roofBeams.length
          ? `Balok level atap LR: ${roofBeams.filter(elementUsable).length}/${roofBeams.length} terhitung`
          : 'Belum ada balok atap terhitung pada record.',
        x + w / 2, baseY + 34, { size: 4.2, align: 'center', gray: 0.32 },
      );
    }
    drawBottomTitle(ctx, title, null);
    return;
  }

  // Jalur skematik (belum ada record / stale): tidak ada angka desain.
  {
    const { x, y, w, h } = panels[0];
    const cx = x + w / 2;
    const gy = y + h - 110;
    drawSoilHatch(ctx, x + 12, gy + 16, w - 24, 32);
    ctx.line(x + 10, gy + 16, x + w - 10, gy + 16, { width: 1.2 });
    drawFootingSymbol(ctx, cx, gy + 24, 40);
    ctx.rect(cx - 9, gy - 16, 18, 43, { fill: 0.82, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 9, gy - 16, 18, 43, { spacing: 3.4, gray: 0.35, width: 0.2 });
    ctx.rect(x + 28, gy - 2, w - 56, 11, { fill: 0.86, stroke: 0.1, width: 0.5 });
    ctx.hatchRect(x + 28, gy - 2, w - 56, 11, { spacing: 4, gray: 0.35, width: 0.18 });
    ctx.text('SLOOF S1 (SKEMATIK)', x + w - 76, gy - 12, { size: 4.6, gray: 0.25 });
    ctx.text('KOLOM K1 (SKEMATIK)', cx + 13, gy - 22, { size: 4.6, gray: 0.25 });
    ctx.text('PONDASI TELAPAK F1', cx, y + h - 7, { size: 4.8, align: 'center', gray: 0.25 });
  }
  {
    const { x, y, w, h } = panels[1];
    const cx = x + 74;
    ctx.rect(cx - 11, y + 70, 22, h - 140, { fill: 0.82, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 70, 22, h - 140, { spacing: 4, gray: 0.32, width: 0.2 });
    ctx.rect(cx - 11, y + 34, w - 70, 20, { fill: 0.86, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 34, w - 70, 20, { spacing: 4, gray: 0.32, width: 0.2 });
    ctx.rect(cx - 11, y + 22, w - 70, 12, { fill: 0.94, stroke: 0.1, width: 0.55 });
    ctx.hatchRect(cx - 11, y + 22, w - 70, 12, { spacing: 3.6, gray: 0.4, width: 0.16 });
    ctx.text('PELAT S1 (SKEMATIK)', x + w - 84, y + 46, { size: 4.6, gray: 0.25 });
    ctx.text('BALOK B1 (SKEMATIK)', x + w - 84, y + 60, { size: 4.6, gray: 0.25 });
    ctx.text('KOLOM K1 (SKEMATIK)', cx + 18, y + 112, { size: 4.6, gray: 0.25 });
  }
  {
    const { x, y, w, h } = panels[2];
    const baseY = y + h - 110;
    const left = [x + 22, baseY];
    const right = [x + w - 22, baseY];
    const apex = [x + w / 2, y + 84];
    ctx.line(left[0], left[1], apex[0], apex[1], { width: 1.1 });
    ctx.line(right[0], right[1], apex[0], apex[1], { width: 1.1 });
    ctx.line(left[0], left[1], right[0], right[1], { width: 1.1 });
    ctx.line(x + 36, baseY - 2, x + w - 36, baseY - 2, { width: 0.7 });
    ctx.line(x + w / 2, baseY, apex[0], apex[1], { width: 0.55 });
    ctx.line(x + 56, baseY, x + w / 2 - 12, apex[1] + 32, { width: 0.45, gray: 0.3 });
    ctx.line(x + w - 56, baseY, x + w / 2 + 12, apex[1] + 32, { width: 0.45, gray: 0.3 });
    ctx.text('GORDING', x + w / 2, y + 76, { size: 4.8, align: 'center', gray: 0.25 });
    ctx.text('KUDA-KUDA', x + w / 2, baseY - 12, { size: 4.8, align: 'center', gray: 0.25 });
    ctx.text('IKATAN ANGIN', x + w / 2, baseY + 20, { size: 4.8, align: 'center', gray: 0.25 });
  }
  drawBottomTitle(ctx, title, null);
}

/* ------------------------- Engineering record sheets ---------------------- */

function appliedEngineeringBridge(model) {
  return model.architecture?.structure?.engineering || null;
}

function formatSectionMm(item) {
  const section = item?.section_m;
  if (!section) return 'BELUM ADA NILAI';
  if (item.kind === 'column' || item.kind === 'beam' || item.kind === 'sloof') {
    if (section.b_m == null || section.h_m == null) return 'BELUM ADA NILAI';
    return `${fmt(section.b_m * 1000, 0)} × ${fmt(section.h_m * 1000, 0)} mm (b × h)`;
  }
  if (item.kind === 'slab') {
    if (section.thickness_m == null) return 'BELUM ADA NILAI';
    return `t = ${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  if (item.kind === 'foundation') {
    const parts = [section.width_m, section.length_m, section.thickness_m];
    if (parts.some((value) => value == null)) return 'BELUM ADA NILAI';
    return `${fmt(section.width_m * 1000, 0)} × ${fmt(section.length_m * 1000, 0)} × ${fmt(section.thickness_m * 1000, 0)} mm`;
  }
  if (item.kind === 'stair') {
    if (section.thickness_m == null) return 'BELUM ADA NILAI';
    return `t waist = ${fmt(section.thickness_m * 1000, 0)} mm${section.width_m != null ? ` · lebar ${fmt(section.width_m * 1000, 0)} mm` : ''}${section.flight_inclined_m != null ? ` · miring ${fmt(section.flight_inclined_m, 2)} m` : ''}`;
  }
  return 'BELUM ADA NILAI';
}

function detailingLines(item) {
  const d = item?.detailing;
  if (!d) return {
    available: false, line1: '', line2: '', anchorLine: '', hookLine: '', cutLine: '', partial: false,
  };
  const first = [];
  if (d.development_length_tension_mm != null) first.push(`ld=${fmt(d.development_length_tension_mm, 0)} mm`);
  if (d.development_length_compression_mm != null) first.push(`ld'=${fmt(d.development_length_compression_mm, 0)} mm`);
  if (d.lap_splice_tension?.selected_mm != null) {
    first.push(`lewatan ${d.lap_splice_tension.selected_class || '—'}=${fmt(d.lap_splice_tension.selected_mm, 0)} mm`);
  } else if (d.lap_splice_compression_mm != null) {
    first.push(`lewatan tekan=${fmt(d.lap_splice_compression_mm, 0)} mm`);
  }
  const hooks = [];
  const hookValues = d.hooks || {};
  if (hookValues.standard_90_extension_mm != null) hooks.push(`90°=${fmt(hookValues.standard_90_extension_mm, 0)} mm`);
  if (hookValues.tie_135_extension_mm != null) hooks.push(`sengkang 135°=${fmt(hookValues.tie_135_extension_mm, 0)} mm`);
  const cuts = [];
  const cut = d.cut_length || {};
  const labels = {
    main_bar_straight_m: 'utama',
    main_bar_m: 'utama',
    main_bar_story_m: 'kolom',
    main_bar_x_straight_m: 'X',
    main_bar_y_straight_m: 'Y',
    distribution_bar_m: 'bagi',
    stirrup_length_mm: 'sengkang',
  };
  for (const [key, label] of Object.entries(labels)) {
    if (typeof cut[key] === 'number' && Number.isFinite(cut[key])) {
      cuts.push(`${label}=${fmt(cut[key], key.endsWith('_mm') ? 0 : 3)} ${key.endsWith('_mm') ? 'mm' : 'm'}`);
    }
  }
  const second = [...hooks.map((value) => `kait ${value}`), ...cuts.map((value) => `potong ${value}`)];
  return {
    available: first.length > 0 || second.length > 0,
    line1: first.join(' · '),
    line2: second.join(' · '),
    anchorLine: first.length ? `PENYALURAN/KAIT: ${first.join(' · ')}` : '',
    hookLine: hooks.length ? `KAIT: ${hooks.join(' · ')}` : '',
    cutLine: cuts.length ? `POTONG: ${cuts.join(' · ')}` : '',
    partial: d.status === 'partial' || (Array.isArray(d.required_data) && d.required_data.length > 0),
  };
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
  if (!item?.calculated || !item.reinforcement) return 'BELUM ADA NILAI';
  const rebar = item.reinforcement;
  if (item.kind === 'column') {
    const bars = rebar.longitudinal || {};
    const tie = rebar.tie || {};
    const main = bars.bars_count != null && bars.bar_diameter_mm != null
      ? `${fmt(bars.bars_count, 0)}Ø${fmt(bars.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
    const stirrup = tie.diameter_mm != null && tie.spacing_mm != null
      ? `sengkang Ø${fmt(tie.diameter_mm, 0)}@${fmt(tie.spacing_mm, 0)} mm`
      : 'sengkang BELUM ADA NILAI';
    return `${main} · ${stirrup}`;
  }
  if (item.kind === 'beam' || item.kind === 'sloof') {
    const flex = rebar.flexure || {};
    const stirrup = rebar.stirrup || {};
    const main = flex.bars_count != null && flex.bar_diameter_mm != null
      ? `${fmt(flex.bars_count, 0)}Ø${fmt(flex.bar_diameter_mm, 0)}`
      : 'BELUM ADA NILAI';
    const shear = stirrup.diameter_mm != null && stirrup.spacing_mm != null
      ? `sengkang Ø${fmt(stirrup.diameter_mm, 0)}@${fmt(stirrup.spacing_mm, 0)} mm`
      : 'sengkang BELUM ADA NILAI';
    return `${main} · ${shear}`;
  }
  if (item.kind === 'slab' || item.kind === 'foundation' || item.kind === 'stair') {
    const flex = rebar.flexure || {};
    if (flex.bar_diameter_mm == null || flex.spacing_mm == null) return 'BELUM ADA NILAI';
    return `Ø${fmt(flex.bar_diameter_mm, 0)}@${fmt(flex.spacing_mm, 0)} mm`;
  }
  return 'BELUM ADA NILAI';
}

function detailRefLabel(kind, groupIndex = 0) {
  return groupIndex === 0 ? KIND_DETAIL[kind] : `${KIND_DETAIL[kind]}.${groupIndex + 1}`;
}

function drawSchedulePage(ctx, frame, model) {
  const title = 'JADWAL ELEMEN STRUKTUR';
  const record = model.validation?.engineering_record || {};
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const subtitle = record.revision != null
    ? `Record revisi ${record.revision} · ${record.stale ? 'STALE — tidak diterapkan' : (record.applied ? 'diterapkan' : 'tidak diterapkan')}`
    : 'Belum ada record engineering';
  drawSheet(ctx, { ...frame, title, subtitle, scale: '—' });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · nilai disalin dari Engineering Record; dimensi & tulangan tidak dihitung ulang oleh gambar`);

  if (!bridge) {
    ctx.rect(DRAW.x + 12, 108, DRAW.w - 24, 96, { fill: 0.99, stroke: 0.25, width: 0.5 });
    ctx.text('BELUM ADA NILAI', DRAW.x + DRAW.w / 2, 142, { size: 13, font: 'bold', align: 'center' });
    const reason = record.present
      ? (record.stale
        ? 'Record engineering lebih lama dari geometri denah (stale); hasil desain tidak dipakai. Jalankan ulang pipeline agar jadwal terisi.'
        : 'Record engineering ada tetapi belum ada elemen terhitung yang diterapkan ke gambar.')
      : 'Belum ada record engineering yang tersimpan untuk proyek ini.';
    ctx.paragraph(reason, DRAW.x + 30, 162, DRAW.w - 60, { size: 6.4, lineHeight: 8.4, gray: 0.2 });
    drawBottomTitle(ctx, title, null);
    return;
  }

  const counts = bridge.counts || {};
  const summary = [
    ['TOTAL', counts.total, 'elemen model'],
    ['TERHITUNG', counts.calculated, 'calculated'],
    ['PERLU DATA', counts.requires_data, 'perlu data'],
    ['GAGAL', (Number(counts.design_check_failed) || 0) + (Number(counts.section_insufficient) || 0), 'gagal cek desain'],
    ['BELUM DIDESAIN', counts.not_designed, 'belum didesain'],
  ];
  summary.forEach(([label, value, note], idx) => {
    const x = DRAW.x + 8 + idx * 119;
    ctx.rect(x, 78, 112, 34, { fill: idx === 0 ? 0.96 : 0.985, stroke: 0.3, width: 0.4 });
    ctx.text(label, x + 6, 90, { size: 5.4, font: 'bold', gray: 0.3 });
    ctx.text(String(value ?? 0), x + 105, 92, { size: 12, font: 'bold', align: 'right' });
    ctx.text(note, x + 6, 102, { size: 4.8, gray: 0.4 });
  });

  const cols = [
    { x: DRAW.x + 6, w: 42, label: 'JENIS' },
    { x: DRAW.x + 48, w: 30, label: 'MARK' },
    { x: DRAW.x + 78, w: 118, label: 'ELEMEN / TAG' },
    { x: DRAW.x + 196, w: 104, label: 'DIMENSI PENAMPANG' },
    { x: DRAW.x + 300, w: 76, label: 'MUTU' },
    { x: DRAW.x + 376, w: 114, label: 'TULANGAN' },
    { x: DRAW.x + 490, w: 22, label: 'JLH' },
    { x: DRAW.x + 512, w: 40, label: 'STATUS' },
    { x: DRAW.x + 552, w: 48, label: 'DETAIL' },
  ];
  let y = 120;
  ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 15, { fill: 0.9, stroke: 0.25, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x + 2, y + 10, { size: 4.7, font: 'bold' }));
  y += 15;

  const kindLabel = { columns: 'KOLOM', beams: 'BALOK', slabs: 'PELAT', foundations: 'PONDASI', sloof: 'SLOOF', stairs: 'TANGGA' };
  const rows = [];
  for (const kind of structureKinds(bridge)) {
    const rowsByKind = index.groups[kind].filter((row) => row.calculated);
    rowsByKind.forEach((row, groupIndex) => {
      const item = (bridge.elements?.[kind] || []).find((entry) => entry.element_id === row.tags[0])
        || { kind: kind.slice(0, -1) };
      const tags = row.tags.length > 2
        ? `${row.tags[0]} s/d ${row.tags[row.tags.length - 1]} (${row.tags.length})`
        : row.tags.join(', ');
      rows.push([
        kindLabel[kind],
        row.mark,
        tags || '—',
        formatSectionMm(item),
        formatMaterial(item),
        formatReinforcement(item),
        String(row.count),
        'CALCULATED',
        detailRefLabel(kind, groupIndex),
      ]);
    });
    const pending = index.groups[kind].find((row) => !row.calculated);
    if (!rowsByKind.length && !pending) {
      rows.push([
        kindLabel[kind],
        `${KIND_PREFIX[kind]}-BD`,
        '—',
        'BELUM ADA NILAI',
        '—',
        'BELUM ADA NILAI',
        '0',
        'belum ada data',
        detailRefLabel(kind, 0),
      ]);
    }
    if (pending) {
      const statusText = Object.entries(pending.statuses || {})
        .map(([key, value]) => `${key}:${value}`).join(' ');
      const pendingTags = pending.tags.length > 2
        ? `${pending.tags[0]} s/d ${pending.tags[pending.tags.length - 1]} (${pending.tags.length})`
        : pending.tags.join(', ');
      rows.push([
        kindLabel[kind],
        pending.mark,
        pendingTags,
        'BELUM ADA NILAI',
        '—',
        'BELUM ADA NILAI',
        String(pending.count),
        statusText || 'not_calculated',
        detailRefLabel(kind, 0),
      ]);
    }
  }
  if (!rows.length) {
    rows.push(['—', '—', '—', 'BELUM ADA NILAI', '—', 'BELUM ADA NILAI', '0', 'KOSONG', '—']);
  }
  const maxRows = Math.max(1, Math.floor((492 - y) / 16));
  const shown = rows.slice(0, maxRows);
  shown.forEach((row, idx) => {
    if (idx % 2) ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 16, { fill: 0.975 });
    cols.forEach((col, cidx) => {
      ctx.text(ctx.truncate(String(row[cidx] ?? '—'), col.w - 4, 4.7), col.x + 2, y + 10.4, {
        size: 4.7,
        font: cidx === 0 || cidx === 1 || cidx === 7 ? 'bold' : 'regular',
        gray: cidx === 7 && row[7] !== 'CALCULATED' ? 0.3 : 0.12,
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
    'Mark tipe pada denah = MARK pada jadwal ini. DETAIL merujuk lembar DETAIL KONSTRUKSI / DETAIL PEMBESIAN. '
    + 'Elemen berstatus selain CALCULATED tidak digambar penampang/tulangannya.',
    DRAW.x + 10, 504, { size: 4.8, gray: 0.32 },
  );
  ctx.text(
    `Status dokumen: ${model.validation?.document_status || '—'} · ${bridge.note || ''}`,
    DRAW.x + 10, 516, { size: 5.0, gray: 0.28 },
  );
  drawBottomTitle(ctx, title, null);
}

function pickCalculated(bridge, kind) {
  return (bridge?.elements?.[kind] || []).find((item) => item.calculated) || null;
}

function drawStairDetailPage(ctx, frame, model) {
  const title = 'DETAIL TANGGA';
  const record = model.validation?.engineering_record || {};
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  const stairs = (bridge?.elements?.stairs || []).filter((item) => item.calculated);
  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: record.revision != null
      ? `Revisi ${record.revision} · hanya elemen tangga terhitung`
      : 'Belum ada record',
    scale: '—',
  });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · ukuran dan tulangan dari hasil desain`);
  if (!stairs.length) {
    ctx.rect(DRAW.x + 60, 170, DRAW.w - 120, 90, { fill: 0.99, stroke: 0.25, width: 0.5 });
    ctx.text('BELUM ADA NILAI', DRAW.x + DRAW.w / 2, 210, { size: 13, font: 'bold', align: 'center' });
    ctx.paragraph(
      record.stale
        ? 'Record perhitungan stale terhadap denah atau parameter input; hasil desain tangga tidak diterapkan.'
        : 'Belum ada elemen tangga beton bertulang berstatus calculated pada record perhitungan.',
      DRAW.x + 80, 228, DRAW.w - 160, { size: 6.2, lineHeight: 8, gray: 0.25, maxLines: 3 },
    );
    drawBottomTitle(ctx, title, null);
    return;
  }

  const twoCols = stairs.length > 1;
  const panelW = twoCols ? 294 : 596;
  const panelH = 388;
  stairs.slice(0, twoCols ? 2 : 1).forEach((item, idx) => {
    const row = index.groups.stairs.find((group) => group.tags.includes(item.element_id));
    const mark = row?.mark || 'ST-01';
    const px = DRAW.x + 8 + idx * (panelW + 8);
    const py = 80;
    ctx.rect(px, py, panelW, panelH, { fill: 0.997, stroke: 0.25, width: 0.55 });
    ctx.rect(px, py, panelW, 17, { fill: 0.93, stroke: 0.25, width: 0.35 });
    ctx.text(`DETAIL TANGGA ${mark} — ${item.element_id}`, px + 7, py + 11.2, { size: 5.6, font: 'bold' });

    // Sketsa penampang: bordes bawah - anak tangga - bordes atas.
    const gx = px + 34;
    const gy = py + 152;
    const runW = panelW - 84;
    const riseH = 96;
    const flights = Math.max(3, Math.min(16, Math.round(Number(item.geometry?.steps) || 8)));
    const treadM = Number(item.geometry?.tread_m) || null;
    const riserM = Number(item.geometry?.actual_riser_m) || null;
    const stepW = runW / flights;
    const stepH = riseH / flights;
    // garis tanah / bordes bawah
    ctx.line(gx - 14, gy + 12, gx + runW + 30, gy + 12, { width: 0.5, gray: 0.3 });
    ctx.rect(gx - 14, gy + 12, 28, 9, { fill: 0.93, stroke: 0.2, width: 0.35 });
    let sx = gx;
    let sy = gy;
    for (let i = 0; i < flights; i += 1) {
      ctx.line(sx, sy, sx + stepW, sy, { width: 0.5, gray: 0.12 });
      ctx.line(sx + stepW, sy, sx + stepW, sy - stepH, { width: 0.5, gray: 0.12 });
      sx += stepW;
      sy -= stepH;
    }
    // pelat miring (waist)
    const waistPx = Math.max(4, (Number(item.section_m?.thickness_m) || 0.15) * 34);
    ctx.line(gx, gy + waistPx, gx + runW, gy - riseH + waistPx, { width: 0.5, gray: 0.2 });
    // bordes atas
    const landingW = Math.min(70, panelW * 0.18);
    ctx.rect(gx + runW, gy - riseH, landingW, waistPx + 4, { fill: 0.93, stroke: 0.2, width: 0.4 });
    // dimensi tinggi lantai
    ctx.line(gx - 14, gy, gx - 14, gy - riseH, { width: 0.3, gray: 0.25 });
    ctx.line(gx - 18, gy, gx - 10, gy, { width: 0.3, gray: 0.25 });
    ctx.line(gx - 18, gy - riseH, gx - 10, gy - riseH, { width: 0.3, gray: 0.25 });
    ctx.text(`h=${fmt(item.section_m?.floor_height_m ?? item.geometry?.floor_height_m, 2)} m`, gx - 20, gy - riseH / 2, { size: 4.5, align: 'right', gray: 0.25 });
    ctx.text(`anak tangga ${flights} × ${fmt(riserM, 3)} m`, gx + runW / 2, gy + 25, { size: 4.7, align: 'center', gray: 0.25 });
    ctx.text(`antrede ${fmt(treadM, 3)} m`, gx + runW / 2, gy + 33, { size: 4.7, align: 'center', gray: 0.25 });
    ctx.text(`L miring ${fmt(item.section_m?.flight_inclined_m, 2)} m · tebal waist ${fmt((Number(item.section_m?.thickness_m) || 0) * 1000, 0)} mm`, gx, gy - riseH - 12, { size: 4.6, gray: 0.25 });

    // Keterangan tulangan & detailing, disusun sebagai catatan gambar.
    const det = item.detailing || {};
    const flight = item.reinforcement?.flexure || {};
    const landing = item.reinforcement?.landing || {};
    let ty = py + 196;
    const line = (label, value) => {
      ctx.text(label, px + 10, ty, { size: 4.4, font: 'bold', gray: 0.35 });
      const wrapped = ctx.wrapLines(String(value), panelW - 20, 4.9).slice(0, 2);
      wrapped.forEach((textLine, lineIdx) => {
        ctx.text(textLine, px + 10, ty + 7 + lineIdx * 5.8, { size: 4.9, gray: 0.12 });
      });
      ty += 7 + wrapped.length * 5.8 + 5;
    };
    line('TULANGAN FLIGHT', flight.bar_diameter_mm != null && flight.spacing_mm != null
      ? `Ø${fmt(flight.bar_diameter_mm, 0)} @ ${fmt(flight.spacing_mm, 0)} mm` : 'BELUM ADA NILAI');
    line('TULANGAN BORDES', landing.bar_diameter_mm != null && landing.spacing_mm != null
      ? `Ø${fmt(landing.bar_diameter_mm, 0)} @ ${fmt(landing.spacing_mm, 0)} mm` : 'BELUM ADA NILAI');
    const detailBlock = (label, ds) => {
      if (!ds) { line(label, 'BELUM ADA NILAI'); return; }
      const detLines = detailingLines({ detailing: ds });
      const parts = [
        `ld ${fmt(ds.development_length_tension_mm, 0)} / ${fmt(ds.development_length_compression_mm, 0)} mm`,
        ds.lap_splice_tension?.selected_mm != null ? `lewatan ${ds.lap_splice_tension.selected_class || ''} ${fmt(ds.lap_splice_tension.selected_mm, 0)} mm` : 'lewatan BELUM ADA NILAI',
        `kait 90° ${fmt(ds.hooks?.standard_90_extension_mm, 0)} mm`,
        detLines.cutLine || 'potong BELUM ADA NILAI',
      ];
      line(label, parts.join(' · '));
    };
    detailBlock('DETAIL FLIGHT', det.flight || null);
    detailBlock('DETAIL BORDES', det.landing || null);
  });
  drawBottomTitle(ctx, title, null);
}

function drawReinforcementDetailPage(ctx, frame, model) {
  const title = 'DETAIL PEMBESIAN';
  const record = model.validation?.engineering_record || {};
  const state = recordState(model);
  const bridge = state.bridge;
  const index = buildDrawingIndex(bridge);
  drawSheet(ctx, {
    ...frame,
    title,
    subtitle: record.revision != null
      ? `Record revisi ${record.revision} · ${record.stale ? 'STALE — tidak diterapkan' : 'hanya elemen terhitung'}`
      : 'Belum ada record',
    scale: '—',
  });
  drawAreaHeading(ctx, title, `${model.project?.name || ''} · ukuran penulangan dan panjang penyaluran dari hasil desain`);
  const panels = [
    { kind: 'columns', title: 'D-01 · PEMBESIAN KOLOM', x: 32, y: 80, w: 196, h: 202 },
    { kind: 'beams', title: 'D-02 · PEMBESIAN BALOK', x: 234, y: 80, w: 196, h: 202 },
    { kind: 'sloof', title: 'D-05 · PEMBESIAN SLOOF', x: 436, y: 80, w: 196, h: 202 },
    { kind: 'slabs', title: 'D-03 · PEMBESIAN PELAT', x: 32, y: 288, w: 196, h: 202 },
    { kind: 'foundations', title: 'D-04 · PEMBESIAN PONDASI', x: 234, y: 288, w: 196, h: 202 },
    { kind: 'hook-detail', title: 'D-06 · DETAIL KAIT & PENYALURAN', x: 436, y: 288, w: 196, h: 202 },
  ];
  panels.forEach((panel) => {
    ctx.rect(panel.x, panel.y, panel.w, panel.h, { fill: 0.996, stroke: 0.2, width: 0.55 });
    ctx.rect(panel.x, panel.y, panel.w, 16, { fill: 0.93, stroke: 0.2, width: 0.35 });
    ctx.text(panel.title, panel.x + 6, panel.y + 10.5, { size: 5.5, font: 'bold' });
    if (panel.kind === 'hook-detail') return;
    const item = pickCalculated(bridge, panel.kind);
    if (!item) {
      ctx.rect(panel.x + 14, panel.y + 44, panel.w - 28, 54, { fill: 0.97, stroke: 0.35, width: 0.45 });
      ctx.text('BELUM ADA NILAI', panel.x + panel.w / 2, panel.y + 68, { size: 7.6, font: 'bold', align: 'center' });
      ctx.paragraph(
        record.stale
          ? 'Record engineering stale terhadap geometri denah; hasil desain tidak diterapkan.'
          : `Belum ada elemen ${KIND_LABEL[panel.kind].toLowerCase()} calculated pada record engineering.`,
        panel.x + 20, panel.y + 84, panel.w - 40, { size: 4.8, lineHeight: 6.2, gray: 0.3, maxLines: 3 },
      );
      return;
    }
    const mark = markFor(index, item.element_id);
    ctx.text(`${mark} · ${item.element_id}`, panel.x + panel.w - 6, panel.y + 27, { size: 4.2, align: 'right', gray: 0.3 });
    const shape = drawRebarCrossSection(ctx, item, {
      x: panel.x + 8, y: panel.y + 20, w: panel.w - 16, h: 74, compact: true,
    });
    const infoX = panel.x + 8;
    const infoW = panel.w - 16;
    let ty = panel.y + (shape ? 112 : 40);
    const line = (label, value) => {
      ctx.text(label, infoX, ty, { size: 4.3, gray: 0.38 });
      ctx.text(ctx.truncate(String(value), infoW, 4.9, 'bold'), infoX, ty + 6.4, { size: 4.9, font: 'bold', gray: 0.12 });
      ty += 13.4;
    };
    if (!shape) line('ELEMEN', `${mark} · ${item.element_id}`);
    if (panel.kind === 'columns') {
      line('TULANGAN UTAMA', formatBars(item));
      line('SENGKANG', formatStirrup(item));
    } else if (panel.kind === 'beams' || panel.kind === 'sloof') {
      line('TULANGAN LENTUR', formatBars(item));
      line('SENGKANG', formatStirrup(item));
    } else {
      line('TULANGAN LENTUR', formatBars(item));
      line('MUTU', formatMaterial(item));
    }
    line('SELIMUT BETON', coverLabel(item));
    if (item.utilization != null) line('UTILISASI', `${fmt(item.utilization * 100, 1)}%`);
    const det = detailingLines(item);
    const detailTexts = det.available
      ? [
        det.anchorLine,
        det.hookLine,
        det.cutLine ? `${det.cutLine}${det.partial ? ' (sebagian data belum ada)' : ''}` : 'POTONG: BELUM ADA NILAI',
      ].filter(Boolean)
      : ['PENYALURAN / KAIT: BELUM ADA NILAI'];
    // Bungkus teks ke baris berikutnya, bukan dipotong, agar ld, lewatan,
    // kait, dan panjang potong tetap terbaca lengkap pada lembar A4.
    const detailWrapped = detailTexts.flatMap((line) => ctx.wrapLines(line, infoW, 3.7, 'bold').slice(0, 2));
    const detailLineHeight = 4.6;
    let detailY = panel.y + panel.h - 8 - Math.max(0, detailWrapped.length - 1) * detailLineHeight;
    detailWrapped.forEach((line) => {
      ctx.text(line, panel.x + 8, detailY, { size: 3.7, font: 'bold', gray: det.available ? 0.18 : 0.35 });
      detailY += detailLineHeight;
    });
  });
  // Panel detail kait & penyaluran: gambar batang dengan anotasi dimensi.
  {
    const { x, y, w, h } = panels[5];
    const beam = pickCalculated(bridge, 'beams') || pickCalculated(bridge, 'sloof');
    const det = beam ? detailingLines(beam) : null;
    const ld = beam?.detailing?.development_length_tension_mm ?? null;
    const hook = beam?.detailing?.hooks?.standard_90_extension_mm ?? null;
    const lap = beam?.detailing?.lap_splice_tension?.selected_mm ?? null;
    const cut = det?.available ? (det.cutLine || null) : null;
    const sx = x + 18;
    const sy = y + 66;
    ctx.line(sx, sy, sx + 100, sy, { width: 1.6, gray: 0.1 });
    ctx.line(sx + 100, sy, sx + 100, sy - 34, { width: 1.6, gray: 0.1 });
    ctx.arc(sx + 100, sy, 14, -Math.PI / 2, 0, { width: 0.3, gray: 0.45 });
    ctx.line(sx, sy + 12, sx + 100, sy + 12, { width: 0.3, gray: 0.25 });
    ctx.line(sx, sy + 7, sx, sy + 17, { width: 0.3, gray: 0.25 });
    ctx.line(sx + 100, sy + 7, sx + 100, sy + 17, { width: 0.3, gray: 0.25 });
    ctx.text(ld != null ? `ld = ${fmt(ld, 0)} mm` : 'ld = BELUM ADA NILAI', sx + 50, sy + 22, {
      size: 4.6, align: 'center', font: 'bold', gray: ld != null ? 0.12 : 0.35,
    });
    ctx.text(hook != null ? `kait 90° = ${fmt(hook, 0)} mm` : 'kait 90° = BELUM ADA NILAI', sx + 54, sy - 40, {
      size: 4.4, align: 'left', font: 'bold', gray: hook != null ? 0.12 : 0.35,
    });
    const ly = y + 142;
    ctx.line(x + 18, ly, x + 82, ly, { width: 1.5, gray: 0.1 });
    ctx.line(x + 50, ly + 5, x + 114, ly + 5, { width: 1.5, gray: 0.1 });
    ctx.line(x + 50, ly - 5, x + 82, ly - 5, { width: 0.3, gray: 0.3, dash: [2, 1.5] });
    ctx.text(lap != null ? `lewatan = ${fmt(lap, 0)} mm` : 'lewatan = BELUM ADA NILAI', x + w / 2, ly + 16, {
      size: 4.4, align: 'center', font: 'bold', gray: lap != null ? 0.12 : 0.35,
    });
    ctx.text(cut ? String(cut) : 'POTONG: BELUM ADA NILAI', x + 8, y + h - 10, {
      size: 4.0, gray: cut ? 0.18 : 0.35,
    });
  }
  drawBottomTitle(ctx, title, null);
}

function drawValidationPage(ctx, frame, model) {
  const { validation } = model;
  const title = 'VALIDASI MODEL & KONSISTENSI';
  const state = recordState(model);
  const index = buildDrawingIndex(state.bridge);
  const consistency = buildConsistency(model, index, state);
  drawSheet(ctx, { ...frame, title, subtitle: 'Error / peringatan / konsistensi gambar', scale: '—' });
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
    ctx.rect(x, 80, 184, 32, { fill: count > 0 && idx === 0 ? 0.94 : 0.98, stroke: 0.3, width: 0.45 });
    ctx.text(label, x + 7, 91, { size: 6.0, font: 'bold', gray: 0.25 });
    ctx.text(String(count), x + 176, 92, { size: 12, font: 'bold', align: 'right', gray: 0.1 });
    ctx.text(note, x + 7, 103, { size: 4.8, gray: 0.4 });
  });
  ctx.rect(DRAW.x + 8, 116, DRAW.w - 16, 24, { fill: 0.93, stroke: 0.15, width: 0.5 });
  ctx.text(`STATUS DOKUMEN: ${validation.document_status}`, DRAW.x + 16, 127, { size: 6.8, font: 'bold', gray: 0.08 });
  ctx.text(validation.note, DRAW.x + 16, 136, { size: 4.9, gray: 0.25 });

  // Blok konsistensi gambar (denah - detail - jadwal).
  const checks = consistency.checks || [];
  let y = 144;
  const blockH = 18 + Math.max(1, checks.length) * 11.5 + 4;
  ctx.rect(DRAW.x + 6, y, DRAW.w - 12, blockH, { fill: 0.992, stroke: 0.25, width: 0.4 });
  ctx.text('KONSISTENSI GAMBAR (DENAH - DETAIL - JADWAL)', DRAW.x + 12, y + 10.5, { size: 5.3, font: 'bold' });
  ctx.text(`Basis: ${state.label}`, DRAW.x + DRAW.w - 12, y + 10.5, { size: 4.6, align: 'right', gray: 0.4 });
  checks.forEach((check, idx) => {
    const ry = y + 22 + idx * 11.5;
    const bad = check.status === 'fail';
    const warn = check.status === 'warn';
    const tag = bad ? 'GAGAL' : (warn ? 'PERHATIKAN' : 'OK');
    ctx.text(tag, DRAW.x + 12, ry, { size: 4.5, font: 'bold', gray: bad ? 0.08 : (warn ? 0.25 : 0.3) });
    ctx.text(ctx.truncate(check.label, 150, 4.7, 'bold'), DRAW.x + 52, ry, { size: 4.7, font: 'bold', gray: 0.12 });
    ctx.text(ctx.truncate(check.detail, DRAW.w - 214, 4.5), DRAW.x + 204, ry, { size: 4.5, gray: 0.28 });
  });
  y += blockH + 6;

  // Tabel isu.
  const cols = [
    { x: DRAW.x + 10, w: 48, label: 'JENIS' },
    { x: DRAW.x + 60, w: 116, label: 'KODE' },
    { x: DRAW.x + 178, w: 52, label: 'LOKASI' },
    { x: DRAW.x + 232, w: DRAW.w - 252, label: 'KETERANGAN' },
  ];
  ctx.rect(DRAW.x + 6, y, DRAW.w - 12, 14, { fill: 0.9, stroke: 0.25, width: 0.35 });
  cols.forEach((col) => ctx.text(col.label, col.x + 2, y + 9.5, { size: 5.0, font: 'bold' }));
  y += 14;
  const maxIssues = Math.max(1, Math.floor((496 - y) / 14));
  const shown = issues.slice(0, maxIssues);
  shown.forEach((issue, idx) => {
    const rowH = 14;
    if (idx % 2) ctx.rect(DRAW.x + 6, y, DRAW.w - 12, rowH, { fill: 0.975 });
    const kind = issue.severity === 'error' ? 'ERROR' : issue.severity === 'warning' ? 'PERINGATAN' : 'INFO';
    const loc = issue.floor ? `Lantai ${issue.floor}` : (issue.room || '—');
    ctx.text(kind, cols[0].x + 2, y + 9.5, { size: 4.9, font: 'bold', gray: issue.severity === 'warning' ? 0.2 : 0.1 });
    ctx.text(ctx.truncate(issue.code, cols[1].w - 4, 4.9), cols[1].x + 2, y + 9.5, { size: 4.9 });
    ctx.text(ctx.truncate(loc, cols[2].w - 4, 4.9), cols[2].x + 2, y + 9.5, { size: 4.9, gray: 0.3 });
    ctx.text(ctx.truncate(issue.message, cols[3].w - 4, 4.9), cols[3].x + 2, y + 9.5, { size: 4.9, gray: 0.2 });
    ctx.line(DRAW.x + 6, y + rowH, DRAW.x + DRAW.w - 6, y + rowH, { width: 0.18, gray: 0.7 });
    y += rowH;
  });
  if (issues.length > shown.length) {
    ctx.text(`… ${issues.length - shown.length} isu lain tidak ditampilkan pada lembar ini.`, cols[0].x, y + 10, { size: 4.8, gray: 0.35 });
  }
  const basis = validation.geometry_basis;
  ctx.line(DRAW.x + 6, 502, DRAW.x + DRAW.w - 6, 502, { width: 0.4, gray: 0.4 });
  ctx.text(
    `Basis geometri: ${basis.source} · tapak ${basis.footprint ? `${fmt(basis.footprint.width)} × ${fmt(basis.footprint.depth)} m` : '—'} · `
    + `${basis.floor_count} lantai · ${basis.rooms} ruang · ${basis.doors} pintu · ${basis.windows} jendela · luas total ${fmt(basis.total_area_m2)} m²`,
    DRAW.x + 10, 513, { size: 5.0, gray: 0.3 },
  );
  ctx.text('Dokumen ini BUKAN DED TERVALIDASI sampai analisis & detail struktur/arsitektur dilengkapi engineer.', DRAW.x + 10, 523, {
    size: 5.0, font: 'bold', gray: 0.15,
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
  const state = recordState(model);
  const applied = state.state === 'applied';
  const stale = state.state === 'stale';
  const structureNote = applied
    ? `Denah struktur, detail konstruksi, dan jadwal memakai record engineering revisi ${state.record.revision ?? '—'} (${state.bridge.counts?.calculated ?? 0}/${state.bridge.counts?.total ?? 0} elemen terhitung). Elemen belum lengkap ditandai BELUM ADA NILAI; panjang penyaluran & kait tidak dihitung. Tetap bukan DED tervalidasi.`
    : (stale
      ? `Record engineering revisi ${state.record.revision ?? '—'} STALE terhadap denah saat ini sehingga tidak diterapkan. Rencana struktur, detail, dan jadwal tetap skematik/BELUM ADA NILAI sampai pipeline dijalankan ulang.`
      : 'Rencana pondasi, sloof, kolom, balok, pelat, rangka atap, dan detail konstruksi hanya SKEMATIK: ukuran penampang/tulangan belum dihitung dan ditandai belum tervalidasi.');

  const notes = [
    'Gambar kerja dihasilkan otomatis dari data proyek dan denah 2D tersimpan; gambar arsitektur bersifat skematik.',
    'Gambar kerja hanya memuat gambar teknis (denah, tampak, potongan, atap, catatan). Volume, harga, dan rekapitulasi biaya ada di ekspor RAB* (Excel).',
    'Dinding, bukaan pintu/jendela, dimensi, dan denah ruang mengikuti data tata letak ruang yang tersedia; bukan hasil gambar arsitek detail.',
    structureNote,
    'Tidak memuat detail tulangan sambungan, kusen detail, sanitasi, listrik, atau MEP* yang belum dihitung.',
    'Sebelum dipakai membangun, gambar wajib diperiksa, dilengkapi, dan ditandatangani arsitek/engineer berwenang.',
    meta.note,
    meta.land_area ? `Luas lahan tercatat: ${fmt(meta.land_area, 2)} m².` : 'Luas lahan belum tercatat.',
    meta.footprint
      ? `Tapak denah yang digambar: ${fmt(meta.footprint.width, 2)} × ${fmt(meta.footprint.depth, 2)} m (lahan × KDB*).`
      : 'Tapak denah belum tersedia.',
    DRAWING_GLOSSARY_NOTE,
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
  const state = recordState(model);
  const applied = state.state === 'applied';
  const stale = state.state === 'stale';
  const bridge = state.bridge;
  const basisText = applied
    ? `nilai dimensi/tulangan dari record revisi ${state.record.revision ?? '—'}`
    : (stale ? 'record stale tidak diterapkan' : 'belum dihitung');
  const hasSlabOnFloor = (floor) => (bridge
    ? (bridge.elements?.slabs || []).some((item) => item.floor_index === floor.floor_index)
    : floor.floor_index > 1);
  const sheets = [];
  floors.forEach((floor) => {
    sheets.push({
      id: `denah-lantai-${floor.floor_index}`,
      type: 'plan',
      floor_index: floor.floor_index,
      title: `Denah lantai ${floor.floor_index}`,
      description: `Tata letak ruang lantai ${floor.floor_index} (${fmt(floor.width_m)} × ${fmt(floor.depth_m)} m) dari model bangunan.`,
    });
  });
  if (floors.length) {
    [
      ['tampak-depan', 'Tampak depan', 'Tampak depan dari model yang sama: bukaan fasad, level, dan bentuk atap.'],
      ['tampak-belakang', 'Tampak belakang', 'Tampak belakang dari model yang sama.'],
      ['tampak-kiri', 'Tampak samping kiri', 'Tampak samping kiri dari model yang sama.'],
      ['tampak-kanan', 'Tampak samping kanan', 'Tampak samping kanan dari model yang sama.'],
      ['potongan-aa', 'Potongan A - A', 'Potongan memanjang: level, pelat, kolom/balok, pondasi, dan rangka atap.'],
      ['potongan-bb', 'Potongan B - B', 'Potongan melintang: level, pelat, kolom/balok, pondasi, dan rangka atap.'],
      ['rencana-atap', 'Rencana atap', 'Rencana atap dari footprint dan arah ridge yang sama dengan tampak/potongan.'],
      ['rencana-pondasi', 'Rencana pondasi', applied
        ? `Denah pondasi telapak pada grid struktur; ${basisText}.`
        : `Denah pondasi telapak skematik pada grid struktur (${basisText}).`],
      ['rencana-sloof', 'Rencana sloof', applied
        ? `Denah sloof pada grid struktur; ${basisText}. Hanya sloof calculated yang diberi dimensi.`
        : `Denah sloof skematik pada grid struktur (${basisText}).`],
    ].forEach(([id, title, description]) => sheets.push({ id, type: id.split('-')[0], title, description }));
    floors.forEach((floor) => {
      sheets.push({
        id: `rencana-kolom-lantai-${floor.floor_index}`,
        type: 'structure',
        part: 'columns',
        floor_index: floor.floor_index,
        title: `Rencana kolom lantai ${floor.floor_index}`,
        description: `Denah kolom lantai ${floor.floor_index} pada grid; ${basisText}.`,
      });
    });
    floors.forEach((floor) => {
      sheets.push({
        id: `rencana-balok-lantai-${floor.floor_index}`,
        type: 'structure',
        part: 'beams',
        floor_index: floor.floor_index,
        title: `Rencana balok lantai ${floor.floor_index}`,
        description: `Denah balok lantai ${floor.floor_index} pada grid; ${basisText}.`,
      });
    });
    floors.filter(hasSlabOnFloor).forEach((floor) => {
      sheets.push({
        id: `rencana-pelat-lantai-${floor.floor_index}`,
        type: 'structure',
        part: 'slabs',
        floor_index: floor.floor_index,
        title: `Rencana pelat lantai ${floor.floor_index}`,
        description: `Denah pelat lantai ${floor.floor_index} pada grid; ${basisText}.`,
      });
    });
    sheets.push({
      id: 'rencana-rangka-atap',
      type: 'roof-frame',
      title: 'Rencana rangka atap',
      description: 'Denah rangka atap skematik dan balok level atap (LR) bila tersedia pada record.',
    });
    sheets.push({
      id: 'detail-konstruksi',
      type: 'detail',
      title: applied ? 'Detail konstruksi' : 'Detail konstruksi skematik',
      description: applied
        ? 'Detail tipikal pondasi–sloof–kolom, kolom–balok–pelat, dan rangka atap dari record.'
        : 'Detail tipikal pondasi, kolom–balok–pelat, dan rangka atap skematik.',
    });
  }
  if (
    model.validation?.engineering_record?.present
    && Boolean(state.bridge?.elements && Object.values(state.bridge.elements).some((items) => Array.isArray(items) && items.some((item) => item?.calculated)))
  ) {
    sheets.push({
      id: 'detail-pembesian',
      type: 'reinforcement-detail',
      title: 'Detail pembesian',
      description: 'Detail yang hanya menampilkan ukuran dan tulangan yang sudah dihitung. Bagian yang belum memiliki nilai tidak ditulis.',
    });
    if ((state.bridge?.elements?.stairs || []).some((item) => item.calculated)) {
      sheets.push({
        id: 'detail-tangga',
        type: 'stair-detail',
        title: 'Detail tangga',
        description: 'Detail pelat miring dan bordes tangga beton bertulang dari hasil desain, termasuk penyaluran, kait, lewatan, dan panjang potong.',
      });
    }
  }
  return sheets.map((sheet, index) => ({ ...sheet, sheet_no: `A-${String(index + 1).padStart(2, '0')}`, floors: meta.floors }));
}

export function buildDrawingSheets(input) {
  const model = computeModel(input);
  model.meta.sheet_count = sheetMetadata(model).length;
  const engineeringRecord = model.validation?.engineering_record?.present
    ? model.validation.engineering_record
    : null;
  const state = recordState(model);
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
    schedules: state.bridge?.schedules || null,
    sheets: sheetMetadata(model),
  };
}

function buildPageDescriptors(model) {
  const { floors } = model;
  const state = recordState(model);
  const applied = state.state === 'applied';
  const stale = state.state === 'stale';
  const bridge = state.bridge;
  const hasSlabOnFloor = (floor) => (bridge
    ? (bridge.elements?.slabs || []).some((item) => item.floor_index === floor.floor_index)
    : floor.floor_index > 1);
  const descriptors = [];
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
    descriptors.push({
      kind: 'foundation',
      part: 'foundation',
      title: 'Rencana pondasi',
      subtitle: applied ? `Dimensi dari record revisi ${state.record.revision ?? '—'}` : (stale ? 'Record stale — skematik' : 'Skematik · dimensi belum dihitung'),
      scale: null,
    });
    descriptors.push({
      kind: 'foundation',
      part: 'sloof',
      title: 'Rencana sloof',
      subtitle: applied ? `Dimensi dari record revisi ${state.record.revision ?? '—'}` : (stale ? 'Record stale — skematik' : 'Skematik · dimensi belum dihitung'),
      scale: null,
    });
    floors.forEach((floor) => {
      descriptors.push({
        kind: 'structure',
        part: 'columns',
        floor,
        title: `Rencana kolom lantai ${floor.floor_index}`,
        subtitle: applied ? 'Penampang kolom dari record perhitungan' : (stale ? 'Record stale — skematik' : 'Skematik · belum dihitung'),
        scale: null,
      });
    });
    floors.forEach((floor) => {
      descriptors.push({
        kind: 'structure',
        part: 'beams',
        floor,
        title: `Rencana balok lantai ${floor.floor_index}`,
        subtitle: applied ? 'Penampang balok dari record perhitungan' : (stale ? 'Record stale — skematik' : 'Skematik · belum dihitung'),
        scale: null,
      });
    });
    floors.filter(hasSlabOnFloor).forEach((floor) => {
      descriptors.push({
        kind: 'structure',
        part: 'slabs',
        floor,
        title: `Rencana pelat lantai ${floor.floor_index}`,
        subtitle: applied ? 'Tebal dan tulangan pelat dari record perhitungan' : (stale ? 'Record stale — skematik' : 'Skematik · belum dihitung'),
        scale: null,
      });
    });
    descriptors.push({
      kind: 'roof-frame',
      title: 'Rencana rangka atap',
      subtitle: applied ? 'Balok atap dari record; rangka skematik' : (stale ? 'Record stale — skematik' : 'Skematik · belum dihitung'),
      scale: null,
    });
    descriptors.push({
      kind: 'detail',
      title: applied ? 'Detail konstruksi' : 'Detail konstruksi skematik',
      subtitle: applied ? 'Detail tipikal dari hasil desain' : (stale ? 'Record stale — tidak diterapkan' : 'Dimensi & tulangan belum dihitung'),
      scale: null,
    });
  }
  if (
    model.validation?.engineering_record?.present
    && Boolean(state.bridge?.elements && Object.values(state.bridge.elements).some((items) => Array.isArray(items) && items.some((item) => item?.calculated)))
  ) {
    descriptors.push({ kind: 'reinforcement-detail', title: 'Detail pembesian', subtitle: 'Penampang, tulangan, penyaluran, kait, dan panjang potong', scale: '—' });
    if ((state.bridge?.elements?.stairs || []).some((item) => item.calculated)) {
      descriptors.push({ kind: 'stair-detail', title: 'Detail tangga', subtitle: 'Pelat miring dan bordes dari hasil desain', scale: '—' });
    }
  }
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
        model,
        pageNumber: index + 1,
        pageCount,
        kind: desc.kind,
        title: desc.title,
        subtitle: desc.subtitle,
        scale: desc.scale || '—',
      };
      if (desc.kind === 'plan') {
        drawFloorPlan(ctx, frame, model, desc.floor, index);
      } else if (desc.kind === 'elevation') {
        drawElevation(ctx, frame, model, model.floors, desc.view);
      } else if (desc.kind === 'section') {
        drawSection(ctx, frame, model, model.floors, desc.view);
      } else if (desc.kind === 'roof') {
        drawRoofPlan(ctx, frame, model, model.floors);
      } else if (desc.kind === 'foundation') {
        drawFoundationPlan(ctx, frame, model, desc.part || 'foundation');
      } else if (desc.kind === 'structure') {
        drawFloorStructure(ctx, frame, model, desc.floor, desc.part || 'all');
      } else if (desc.kind === 'roof-frame') {
        drawRoofFramePlan(ctx, frame, model);
      } else if (desc.kind === 'detail') {
        drawDetailSheet(ctx, frame, model);
      } else if (desc.kind === 'reinforcement-detail') {
        drawReinforcementDetailPage(ctx, frame, model);
      } else if (desc.kind === 'stair-detail') {
        drawStairDetailPage(ctx, frame, model);
      } else {
        throw new Error(`Jenis lembar gambar tidak dikenal: ${desc.kind}`);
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

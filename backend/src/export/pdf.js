/**
 * Penulis PDF vektor minimal tanpa dependensi tambahan.
 *
 * Cukup untuk gambar kerja teknis: garis, kotak, poligon, lingkaran, teks
 * (Helvetica / Helvetica-Bold / Helvetica-Oblique), arsiran, dan multi-halaman
 * A4 landscape. Koordinat kanvas memakai titik asal kiri-atas (pt), seperti
 * SVG/HTML, lalu dikonversi ke ruang PDF saat ditulis.
 */
import zlib from 'node:zlib';

const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667,
  778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
  556, 333, 500, 278, 556, 500, 722, 500, 500, 500,
  334, 260, 334, 584,
];

const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  333, 333, 584, 584, 584, 611, 975,
  722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667,
  778, 722, 667, 611, 722, 667, 944, 667, 667, 611,
  333, 278, 333, 584, 556, 333,
  556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611,
  611, 389, 556, 333, 611, 556, 778, 556, 556, 500,
  389, 280, 389, 584,
];

const FONT_KEYS = {
  regular: { resource: 'F1', widths: HELVETICA },
  bold: { resource: 'F2', widths: HELVETICA_BOLD },
  italic: { resource: 'F3', widths: HELVETICA },
};

const WIN_ANSI_SPECIAL = new Map([
  ['\u20ac', 0x80], ['\u201a', 0x82], ['\u0192', 0x83], ['\u201e', 0x84],
  ['\u2026', 0x85], ['\u2020', 0x86], ['\u2021', 0x87], ['\u02c6', 0x88],
  ['\u2030', 0x89], ['\u0160', 0x8a], ['\u2039', 0x8b], ['\u0152', 0x8c],
  ['\u017d', 0x8e], ['\u2018', 0x91], ['\u2019', 0x92], ['\u201c', 0x93],
  ['\u201d', 0x94], ['\u2022', 0x95], ['\u2013', 0x96], ['\u2014', 0x97],
  ['\u02dc', 0x98], ['\u2122', 0x99], ['\u0161', 0x9a], ['\u203a', 0x9b],
  ['\u0153', 0x9c], ['\u017e', 0x9e], ['\u0178', 0x9f],
]);

function winAnsiCode(char) {
  const code = char.codePointAt(0);
  if (code <= 0xff) return code;
  return WIN_ANSI_SPECIAL.get(char) ?? 0x3f;
}

function pdfString(value) {
  const text = String(value ?? '').replace(/[\r\n\t]+/g, ' ');
  let out = '(';
  for (const char of text) {
    const code = winAnsiCode(char);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${String.fromCharCode(code)}`;
    else if (code < 32 || code > 126) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(code);
  }
  return `${out})`;
}

const num = (value, digits = 3) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(Number(n.toFixed(digits)));
};

export function measureTextWidth(text, size = 8, font = 'regular') {
  const { widths } = FONT_KEYS[font] || FONT_KEYS.regular;
  let units = 0;
  for (const char of String(text ?? '')) {
    const code = winAnsiCode(char);
    units += code >= 32 && code <= 126 ? widths[code - 32] : 556;
  }
  return (units * size) / 1000;
}

function clipSegment(x1, y1, x2, y2, rx, ry, rw, rh) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks = [
    [-dx, x1 - rx],
    [dx, rx + rw - x1],
    [-dy, y1 - ry],
    [dy, ry + rh - y1],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return [x1 + t0 * dx, y1 + t0 * dy, x1 + t1 * dx, y1 + t1 * dy];
}

class PdfCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.ops = [];
  }

  y(pdfY) {
    return this.height - pdfY;
  }

  state({ strokeGray, fillGray, width, dash, lineCap, lineJoin }) {
    const parts = ['q'];
    if (strokeGray !== undefined) parts.push(`${num(strokeGray)} G`);
    if (fillGray !== undefined) parts.push(`${num(fillGray)} g`);
    if (width !== undefined) parts.push(`${num(width)} w`);
    if (dash) parts.push(`[${dash.map((v) => num(v)).join(' ')}] 0 d`);
    if (lineCap) parts.push(`${lineCap} J`);
    if (lineJoin) parts.push(`${lineJoin} j`);
    this.ops.push(parts.join(' '));
  }

  end() {
    this.ops.push('Q');
  }

  line(x1, y1, x2, y2, opts = {}) {
    const { width = 0.5, gray = 0, dash = null, cap = null } = opts;
    this.state({ strokeGray: gray, width, dash, lineCap: cap });
    this.ops.push(`${num(x1)} ${num(this.y(y1))} m ${num(x2)} ${num(this.y(y2))} l S`);
    this.end();
  }

  rect(x, y, w, h, opts = {}) {
    const {
      stroke = null, fill = null, width = 0.5, dash = null,
    } = opts;
    if (stroke === null && fill === null) return;
    this.state({
      strokeGray: stroke === null ? undefined : stroke,
      fillGray: fill === null ? undefined : fill,
      width: stroke === null ? undefined : width,
      dash: stroke === null ? null : dash,
    });
    const py = this.y(y + h);
    this.ops.push(`${num(x)} ${num(py)} ${num(w)} ${num(h)} re`);
    if (stroke !== null && fill !== null) this.ops.push('B');
    else if (stroke !== null) this.ops.push('S');
    else this.ops.push('f');
    this.end();
  }

  polygon(points, opts = {}) {
    const {
      stroke = null, fill = null, width = 0.5, dash = null, close = true,
    } = opts;
    if (!points.length) return;
    this.state({
      strokeGray: stroke === null ? undefined : stroke,
      fillGray: fill === null ? undefined : fill,
      width: stroke === null ? undefined : width,
      dash: stroke === null ? null : dash,
      lineJoin: 1,
    });
    points.forEach(([x, y], index) => {
      this.ops.push(`${num(x)} ${num(this.y(y))} ${index === 0 ? 'm' : 'l'}`);
    });
    if (close) this.ops.push('h');
    if (stroke !== null && fill !== null) this.ops.push('B');
    else if (stroke !== null) this.ops.push('S');
    else this.ops.push('f');
    this.end();
  }

  /** Garis terbuka melalui deretan titik (polyline). */
  polyline(points, opts = {}) {
    const {
      stroke = 0, width = 0.4, dash = null, cap = 1, join = 1,
    } = opts;
    if (!points.length) return;
    this.state({
      strokeGray: stroke,
      width,
      dash,
      lineCap: cap,
      lineJoin: join,
    });
    points.forEach(([x, y], index) => {
      this.ops.push(`${num(x)} ${num(this.y(y))} ${index === 0 ? 'm' : 'l'}`);
    });
    this.ops.push('S');
    this.end();
  }

  /** Busur lingkaran sebagai polyline halus (sudut dalam radian, koordinat kanvas). */
  arc(cx, cy, r, startAngle, endAngle, opts = {}) {
    const steps = Math.max(8, Math.ceil(Math.abs(endAngle - startAngle) / (Math.PI / 24)));
    const points = [];
    for (let index = 0; index <= steps; index += 1) {
      const angle = startAngle + ((endAngle - startAngle) * index) / steps;
      points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
    }
    this.polyline(points, { width: 0.4, ...opts });
  }

  circle(cx, cy, r, opts = {}) {
    const {
      stroke = null, fill = null, width = 0.5,
    } = opts;
    const k = r * 0.5522847498;
    const py = this.y(cy);
    this.state({
      strokeGray: stroke === null ? undefined : stroke,
      fillGray: fill === null ? undefined : fill,
      width: stroke === null ? undefined : width,
    });
    this.ops.push(
      `${num(cx + r)} ${num(py)} m`,
      `${num(cx + r)} ${num(py + k)} ${num(cx + k)} ${num(py + r)} ${num(cx)} ${num(py + r)} c`,
      `${num(cx - k)} ${num(py + r)} ${num(cx - r)} ${num(py + k)} ${num(cx - r)} ${num(py)} c`,
      `${num(cx - r)} ${num(py - k)} ${num(cx - k)} ${num(py - r)} ${num(cx)} ${num(py - r)} c`,
      `${num(cx + k)} ${num(py - r)} ${num(cx + r)} ${num(py - k)} ${num(cx + r)} ${num(py)} c`,
    );
    if (stroke !== null && fill !== null) this.ops.push('B');
    else if (stroke !== null) this.ops.push('S');
    else this.ops.push('f');
    this.end();
  }

  text(value, x, y, opts = {}) {
    const {
      size = 8, font = 'regular', gray = 0, align = 'left', rotate = 0,
    } = opts;
    const text = String(value ?? '');
    if (!text) return 0;
    const width = measureTextWidth(text, size, font);
    const { resource } = FONT_KEYS[font] || FONT_KEYS.regular;
    // Rotasi teks (derajat, berlawanan arah jarum jam di ruang PDF) untuk
    // label dimensi vertikal. Perataan dihitung searah sumbu teks.
    const rad = (Number(rotate) || 0) * Math.PI / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const localDx = align === 'center' ? -width / 2 : (align === 'right' ? -width : 0);
    const originX = x + localDx * cos;
    const originY = this.y(y) + localDx * sin;
    this.ops.push(`BT ${num(gray)} g /${resource} ${num(size)} Tf ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${num(originX)} ${num(originY)} Tm ${pdfString(text)} Tj ET`);
    return width;
  }

  truncate(value, maxWidth, size = 8, font = 'regular') {
    const text = String(value ?? '');
    if (measureTextWidth(text, size, font) <= maxWidth) return text;
    const ellipsis = '...';
    let out = '';
    for (const char of text) {
      if (measureTextWidth(out + char + ellipsis, size, font) > maxWidth) break;
      out += char;
    }
    return out ? `${out}${ellipsis}` : ellipsis;
  }

  wrapLines(value, maxWidth, size = 8, font = 'regular') {
    const paragraphs = String(value ?? '').split(/\r?\n/);
    const lines = [];
    for (const paragraph of paragraphs) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        continue;
      }
      let current = '';
      for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (measureTextWidth(candidate, size, font) <= maxWidth || !current) {
          current = candidate;
        } else {
          lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  }

  paragraph(value, x, y, maxWidth, opts = {}) {
    const {
      size = 7, font = 'regular', gray = 0, lineHeight = size * 1.35, align = 'left', maxLines = Infinity,
    } = opts;
    const lines = this.wrapLines(value, maxWidth, size, font).slice(0, maxLines);
    lines.forEach((line, index) => {
      this.text(line, x, y + index * lineHeight, { size, font, gray, align });
    });
    return y + lines.length * lineHeight;
  }

  hatchRect(x, y, w, h, opts = {}) {
    const {
      spacing = 4, gray = 0.62, width = 0.3, slope = 1,
    } = opts;
    if (w <= 0 || h <= 0) return;
    const start = slope > 0 ? (y - (x + w)) : (y + x);
    const end = slope > 0 ? ((y + h) - x) : ((y + h) + x + w);
    for (let b = start; b <= end; b += spacing) {
      let p1;
      let p2;
      if (slope > 0) {
        p1 = [x, x + b];
        p2 = [x + w, x + w + b];
      } else {
        p1 = [x, b - x];
        p2 = [x + w, b - (x + w)];
      }
      const clipped = clipSegment(p1[0], p1[1], p2[0], p2[1], x, y, w, h);
      if (!clipped) continue;
      this.line(clipped[0], clipped[1], clipped[2], clipped[3], { width, gray });
    }
  }

  toContent() {
    return this.ops.join('\n');
  }
}

export function createPdf({
  title = 'Dokumen', author = 'Rumah Tumbuh AI', subject = '', creator = 'Rumah Tumbuh AI',
  width = 842, height = 595, generatedAt = new Date(),
} = {}) {
  const pages = [];
  return {
    width,
    height,
    addPage(draw) {
      const canvas = new PdfCanvas(width, height);
      draw(canvas, { pageNumber: pages.length + 1, pageCount: pages.length + 1 });
      pages.push(canvas.toContent());
    },
    toBuffer() {
      const objects = [];
      const addObject = (body) => {
        objects.push(body);
        return objects.length;
      };
      const catalogId = addObject(null);
      const pagesId = addObject(null);
      const fontRegular = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const fontBold = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const fontItalic = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');

      const pageIds = [];
      for (const content of pages) {
        const compressed = zlib.deflateSync(Buffer.from(content, 'latin1'));
        const streamId = addObject(Buffer.concat([
          Buffer.from(`<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'),
          compressed,
          Buffer.from('\nendstream', 'latin1'),
        ]));
        const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R /F3 ${fontItalic} 0 R >> >> /Contents ${streamId} 0 R >>`);
        pageIds.push(pageId);
      }

      objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
      objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${generatedAt.getFullYear()}${pad(generatedAt.getMonth() + 1)}${pad(generatedAt.getDate())}${pad(generatedAt.getHours())}${pad(generatedAt.getMinutes())}${pad(generatedAt.getSeconds())}`;
      const infoId = addObject(`<< /Title ${pdfString(title)} /Author ${pdfString(author)} /Subject ${pdfString(subject)} /Creator ${pdfString(creator)} /Producer ${pdfString('Rumah Tumbuh AI PDF writer')} /CreationDate (D:${stamp}) >>`);

      const chunks = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
      let offset = chunks[0].length;
      const offsets = [0];
      objects.forEach((body, index) => {
        offsets.push(offset);
        const part = Buffer.concat([
          Buffer.from(`${index + 1} 0 obj\n`, 'latin1'),
          Buffer.isBuffer(body) ? body : Buffer.from(body, 'latin1'),
          Buffer.from('\nendobj\n', 'latin1'),
        ]);
        chunks.push(part);
        offset += part.length;
      });

      const xrefOffset = offset;
      const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
      for (let id = 1; id <= objects.length; id += 1) {
        xrefLines.push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
      }
      xrefLines.push(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
      chunks.push(Buffer.from(xrefLines.join(''), 'latin1'));
      return Buffer.concat(chunks);
    },
  };
}

export { clipSegment };

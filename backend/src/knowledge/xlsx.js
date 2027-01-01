/**
 * Pembaca XLSX minimal tanpa dependensi: cukup untuk menarik nilai sel
 * (angka, string bersama, inline string, hasil rumus) beserta nomor baris dan
 * nama kolom aslinya.
 *
 * Yang TIDAK didukung (sengaja): style, merged cell, gambar, pivot, macro.
 * Dataset proyek hanya butuh teks dan angka apa adanya, dan menghindari
 * dependensi native/berat lebih penting daripada kelengkapan format.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const EOCD_TAIL = 0x10000; // komentar ZIP maksimum 64 KB

/**
 * Buka arsip ZIP dan kembalikan fungsi pembaca entri. Hanya mendukung
 * metode "stored" dan "deflate", yang selalu dipakai Excel untuk XLSX.
 */
export function openZip(filePath) {
  const buf = fs.readFileSync(filePath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - EOCD_TAIL); i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIGNATURE) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error(`Bukan arsip ZIP: ${filePath}`);

  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (buf.readUInt32LE(offset) !== CENTRAL_SIGNATURE) {
      throw new Error(`Central directory ZIP rusak pada entri ${i}: ${filePath}`);
    }
    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.toString('utf8', offset + 46, offset + 46 + nameLen);
    entries.set(name, { method, compSize, localOffset });
    offset += 46 + nameLen + extraLen + commentLen;
  }

  return {
    names: () => [...entries.keys()],
    has: (name) => entries.has(name),
    read(name) {
      const entry = entries.get(name);
      if (!entry) return null;
      if (buf.readUInt32LE(entry.localOffset) !== LOCAL_SIGNATURE) {
        throw new Error(`Local header ZIP rusak: ${name}`);
      }
      const nameLen = buf.readUInt16LE(entry.localOffset + 26);
      const extraLen = buf.readUInt16LE(entry.localOffset + 28);
      const start = entry.localOffset + 30 + nameLen + extraLen;
      const data = buf.subarray(start, start + entry.compSize);
      if (entry.method === 0) return data;
      if (entry.method === 8) return zlib.inflateRawSync(data);
      throw new Error(`Metode kompresi ZIP ${entry.method} tidak didukung: ${name}`);
    },
  };
}

function decodeXmlText(value) {
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&amp;/g, '&');
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => {
    // String kaya (rich text) dipecah ke beberapa <r><t>; gabungkan.
    return [...match[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
      .map((text) => decodeXmlText(text[1]))
      .join('');
  });
}

/**
 * Daftar sheet berurutan sesuai tab di workbook: nama, rId, dan path XML.
 */
function parseWorkbook(sheetXml, relsXml) {
  const rels = new Map();
  for (const match of String(relsXml || '').matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = /Id="([^"]+)"/.exec(match[1])?.[1];
    const target = /Target="([^"]+)"/.exec(match[1])?.[1];
    if (!id || !target) continue;
    const normalized = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    rels.set(id, normalized.replace(/\/\.\//g, '/'));
  }
  const sheets = [];
  for (const match of String(sheetXml || '').matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const attrs = match[1];
    const name = decodeXmlText(/name="([^"]*)"/.exec(attrs)?.[1] || '');
    const rId = /r:id="([^"]+)"/.exec(attrs)?.[1];
    const path = rId ? rels.get(rId) : null;
    if (name && path) sheets.push({ name, path });
  }
  return sheets;
}

const CELL_RE = /<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g;
const ROW_RE = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;

function parseSheetRows(xml, sharedStrings) {
  const rows = [];
  for (const rowMatch of String(xml || '').matchAll(ROW_RE)) {
    const rowNumber = Number(/r="(\d+)"/.exec(rowMatch[1])?.[1]) || rows.length + 1;
    const cells = {};
    for (const cellMatch of rowMatch[2].matchAll(CELL_RE)) {
      const tag = cellMatch[0];
      const attrs = /^<c\b([^>]*?)\/?>/.exec(tag)?.[1] || '';
      const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1];
      if (!ref) continue;
      const type = /t="([^"]+)"/.exec(attrs)?.[1];
      const valueRaw = /<v>([\s\S]*?)<\/v>/.exec(tag)?.[1];
      const inline = [...tag.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)]
        .map((match) => decodeXmlText(match[1])).join('');
      let value = null;
      if (type === 's' && valueRaw !== undefined) value = sharedStrings[Number(valueRaw)] ?? null;
      else if (type === 'inlineStr') value = inline;
      else if (valueRaw !== undefined) value = decodeXmlText(valueRaw);
      if (value === null) continue;
      const text = String(value).trim();
      if (text === '') continue;
      cells[ref] = text;
    }
    rows.push({ row: rowNumber, cells });
  }
  return rows;
}

/**
 * Baca seluruh sheet dari file XLSX.
 * @returns {Map<string, Array<{row: number, cells: Record<string, string>}>>}
 */
export function readWorkbook(filePath) {
  const zip = openZip(filePath);
  const sharedStrings = parseSharedStrings(zip.read('xl/sharedStrings.xml')?.toString('utf8'));
  const sheets = parseWorkbook(
    zip.read('xl/workbook.xml')?.toString('utf8'),
    zip.read('xl/_rels/workbook.xml.rels')?.toString('utf8'),
  );
  const result = new Map();
  for (const sheet of sheets) {
    const xml = zip.read(sheet.path)?.toString('utf8');
    result.set(sheet.name, xml ? parseSheetRows(xml, sharedStrings) : []);
  }
  return result;
}

/**
 * Metadata dokumen (pembuat, waktu dibuat/diubah) dari docProps. Berguna untuk
 * membedakan tahun sumber data dari tahun build indeks.
 */
export function readWorkbookProperties(filePath) {
  const zip = openZip(filePath);
  const core = zip.read('docProps/core.xml')?.toString('utf8') || '';
  const pick = (tag) => {
    const match = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`).exec(core);
    return match ? decodeXmlText(match[1]) : null;
  };
  return {
    creator: pick('dc:creator'),
    last_modified_by: pick('cp:lastModifiedBy'),
    created_at: pick('dcterms:created'),
    modified_at: pick('dcterms:modified'),
  };
}

export function parseNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const normalized = String(value).trim().replace(/\s/g, '');
  if (!normalized) return null;
  let numeric;
  if (normalized.includes(',')) {
    // Format Indonesia: titik ribuan, koma desimal (mis. 1.234,56).
    numeric = normalized.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d{1,3}(?:\.\d{3}){2,}$/.test(normalized)) {
    // Beberapa kelompok titik tiga angka: pemisah ribuan (mis. 1.100.000).
    numeric = normalized.replace(/\./g, '');
  } else {
    // Nilai numerik Excel tersimpan dengan titik desimal apa adanya
    // (mis. 2.468 berarti 2,468 — bukan 2.468 ribuan).
    numeric = normalized;
  }
  const parsed = Number(numeric);
  return Number.isFinite(parsed) ? parsed : null;
}

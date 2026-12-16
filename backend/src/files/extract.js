/**
 * Ekstraksi teks dokumen unggahan proyek (Tahap 2).
 *
 * Tujuan: dokumen yang diunggah pengguna menjadi SUMBER KONTEKS analisis,
 * bukan sekadar lampiran mati. Ekstraksi bersifat best-effort dan jujur:
 * - DOCX/XLSX dibaca dari XML di dalam arsip ZIP (`adm-zip`).
 * - PDF dibaca dari content stream teks; PDF hasil pindai (gambar) hanya
 *   menghasilkan metadata dan ditandai `metadata_only`, bukan dikarang.
 * - Gambar/DWG/DXF tidak di-OCR; statusnya `metadata_only`.
 * - Tidak ada angka dari dokumen yang dipakai untuk mengubah RAB secara
 *   otomatis; teks hanya menjadi kutipan sumber/konteks.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import AdmZip from 'adm-zip';

const MAX_TEXT_CHARS = 12000;
const MAX_ZIP_ENTRY_BYTES = 4 * 1024 * 1024;

const XML_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
};

function decodeXml(text) {
  return String(text || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => XML_ENTITIES[name.toLowerCase()] ?? match);
}

function cleanText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

function readZipEntries(filePath, wanted) {
  const zip = new AdmZip(filePath);
  const entries = new Map();
  for (const entry of zip.getEntries()) {
    const name = entry.entryName.replace(/\\/g, '/');
    if (!wanted(name)) continue;
    if (entry.header.size > MAX_ZIP_ENTRY_BYTES) {
      throw new Error(`Entri arsip terlalu besar: ${name}`);
    }
    entries.set(name, entry.getData().toString('utf8'));
  }
  return entries;
}

function extractDocx(filePath) {
  const entries = readZipEntries(filePath, (name) => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/.test(name));
  const xml = entries.get('word/document.xml');
  if (!xml) return { status: 'failed', text: '', error: 'word/document.xml tidak ditemukan di DOCX' };
  const text = decodeXml(
    xml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tr>/g, '\n')
      .replace(/<\/w:tc>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  );
  const cleaned = cleanText(text);
  if (!cleaned) return { status: 'metadata_only', text: '', error: 'DOCX tidak memuat teks yang dapat dibaca' };
  return {
    status: cleaned.length >= 12000 ? 'partial' : 'extracted',
    text: cleaned,
    metadata: { entries: [...entries.keys()].length },
  };
}

function columnIndex(ref) {
  const letters = String(ref || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return Math.max(0, n - 1);
}

function extractXlsx(filePath) {
  const entries = readZipEntries(filePath, (name) => (
    name === 'xl/sharedStrings.xml'
    || name === 'xl/workbook.xml'
    || /^xl\/worksheets\/sheet\d+\.xml$/.test(name)
  ));
  const sharedXml = entries.get('xl/sharedStrings.xml') || '';
  const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) => decodeXml(
    [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''),
  ));

  const workbookXml = entries.get('xl/workbook.xml') || '';
  const sheetNames = [...workbookXml.matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g)].map((m) => decodeXml(m[1]));
  const sheetEntries = [...entries.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/sheet(\d+)/)[1]) - Number(b.match(/sheet(\d+)/)[1]));

  const chunks = [];
  sheetEntries.forEach((name, sheetIndex) => {
    const xml = entries.get(name);
    const rows = [...xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)];
    const lines = [];
    for (const rowMatch of rows) {
      const cells = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cellMatch[1];
        const body = cellMatch[2];
        const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1] || '';
        const type = attrs.match(/\bt="([^"]+)"/)?.[1] || 'n';
        let value = '';
        if (type === 'inlineStr') {
          value = decodeXml([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(''));
        } else {
          const raw = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
          if (type === 's') value = shared[Number(raw)] ?? '';
          else if (type === 'b') value = raw === '1' ? 'TRUE' : 'FALSE';
          else value = decodeXml(raw);
        }
        const idx = columnIndex(ref);
        while (cells.length < idx) cells.push('');
        cells[idx] = String(value).trim();
      }
      if (cells.some(Boolean)) lines.push(cells.join('\t').replace(/\t+$/g, ''));
    }
    if (lines.length) {
      chunks.push(`[Sheet: ${sheetNames[sheetIndex] || name.replace(/^xl\/worksheets\//, '')}]\n${lines.join('\n')}`);
    }
  });

  const cleaned = cleanText(chunks.join('\n\n'));
  if (!cleaned) return { status: 'metadata_only', text: '', error: 'Spreadsheet tidak memuat sel berisi teks/angka' };
  return {
    status: cleaned.length >= 12000 ? 'partial' : 'extracted',
    text: cleaned,
    metadata: { sheets: sheetEntries.length },
  };
}

function decodePdfString(raw) {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== '\\') { out += ch; continue; }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (next === 'n') { out += '\n'; i += 1; }
    else if (next === 'r') { out += '\r'; i += 1; }
    else if (next === 't') { out += '\t'; i += 1; }
    else if (next === 'b' || next === 'f') { i += 1; }
    else if (next === '(' || next === ')' || next === '\\') { out += next; i += 1; }
    else if (/[0-7]/.test(next)) {
      const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] || next;
      out += String.fromCharCode(parseInt(oct, 8));
      i += oct.length;
    } else if (next === '\n') { i += 1; }
    else { out += next; i += 1; }
  }
  return out;
}

function extractPdf(filePath) {
  const buffer = fs.readFileSync(filePath);
  const latin = buffer.toString('latin1');
  const pageCount = (latin.match(/\/Type\s*\/Page\b(?!s)/g) || []).length;
  const pieces = [];
  const streamRe = /(?:<<([\s\S]*?)>>\s*)?stream\r?\n/g;
  let match;
  while ((match = streamRe.exec(latin)) !== null) {
    const dict = match[1] || '';
    const start = match.index + match[0].length;
    const end = latin.indexOf('endstream', start);
    if (end < 0) break;
    const raw = buffer.subarray(start, end);
    let content;
    try {
      if (/\/FlateDecode\b/.test(dict)) content = zlib.inflateSync(raw).toString('latin1');
      else content = raw.toString('latin1');
    } catch {
      continue;
    }
    if (!/\bBT\b/.test(content)) continue;
    const textBlocks = content.match(/BT[\s\S]*?ET/g) || [];
    for (const block of textBlocks) {
      let line = '';
      const tokenRe = /(\((?:\\.|[^\\()])*\))\s*(?:Tj|'|")|\[((?:\\.|[^\\\]])*)\]\s*TJ|<([0-9A-Fa-f\s]+)>\s*Tj/g;
      let token;
      while ((token = tokenRe.exec(block)) !== null) {
        if (token[1] !== undefined) {
          line += decodePdfString(token[1].slice(1, -1));
        } else if (token[2] !== undefined) {
          const parts = [...token[2].matchAll(/\((?:\\.|[^\\()])*\)/g)]
            .map((m) => decodePdfString(m[0].slice(1, -1)));
          line += parts.join('');
        } else if (token[3] !== undefined) {
          const hex = token[3].replace(/\s+/g, '');
          let decoded = '';
          for (let i = 0; i < hex.length; i += 2) decoded += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
          line += decoded;
        }
      }
      if (line.trim()) pieces.push(line);
    }
    if (streamRe.lastIndex <= start) streamRe.lastIndex = end + 9;
  }
  const cleaned = cleanText(pieces.join('\n'));
  if (cleaned.replace(/\s/g, '').length < 20) {
    return {
      status: 'metadata_only',
      text: '',
      error: 'Teks PDF tidak dapat diekstrak (kemungkinan hasil pindai/gambar); hanya metadata yang tersedia.',
      metadata: { pages: pageCount, bytes: buffer.length },
    };
  }
  return {
    status: 'extracted',
    text: cleaned,
    metadata: { pages: pageCount, bytes: buffer.length },
  };
}

function imageMetadata(filePath, ext) {
  try {
    const buffer = fs.readFileSync(filePath);
    if (ext === '.png' && buffer.length > 24) {
      return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    }
    if (['.jpg', '.jpeg'].includes(ext)) {
      let offset = 2;
      while (offset + 9 < buffer.length) {
        if (buffer[offset] !== 0xff) { offset += 1; continue; }
        const marker = buffer[offset + 1];
        const length = buffer.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
        }
        offset += 2 + Math.max(1, length);
      }
    }
  } catch { /* metadata opsional */ }
  return {};
}

/** Ekstrak konten satu file. Tidak pernah melempar untuk error file rusak. */
export function extractFileContent({ absolutePath, ext, size }) {
  const extension = String(ext || path.extname(absolutePath || '')).toLowerCase();
  try {
    if (!absolutePath || !fs.existsSync(absolutePath)) {
      return { status: 'failed', text: '', error: 'Berkas fisik tidak ditemukan', metadata: {} };
    }
    if (['.txt', '.md', '.csv'].includes(extension)) {
      const text = cleanText(fs.readFileSync(absolutePath, 'utf8'));
      return text
        ? { status: 'extracted', text, metadata: { bytes: size ?? null } }
        : { status: 'metadata_only', text: '', error: 'Berkas teks kosong', metadata: { bytes: size ?? null } };
    }
    if (extension === '.docx') return extractDocx(absolutePath);
    if (extension === '.xlsx') return extractXlsx(absolutePath);
    if (extension === '.pdf') return extractPdf(absolutePath);
    if (['.png', '.jpg', '.jpeg', '.webp'].includes(extension)) {
      return {
        status: 'metadata_only',
        text: '',
        error: 'Gambar tidak di-OCR; hanya metadata yang tersedia.',
        metadata: imageMetadata(absolutePath, extension),
      };
    }
    if (['.dwg', '.dxf', '.xls', '.doc'].includes(extension)) {
      return {
        status: 'metadata_only',
        text: '',
        error: `Format ${extension} tidak diekstrak teksnya; hanya metadata yang tersedia.`,
        metadata: {},
      };
    }
    return { status: 'unsupported', text: '', error: `Tipe ${extension || 'tanpa ekstensi'} tidak didukung ekstraksi teks`, metadata: {} };
  } catch (error) {
    return { status: 'failed', text: '', error: error.message, metadata: {} };
  }
}

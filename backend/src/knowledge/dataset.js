/**
 * Normalisasi sumber pengetahuan konstruksi menjadi dokumen seragam.
 *
 * Sumber utama: snapshot `rag_knowledge.jsonl` (PUPR/AHSP) di backend/knowledge.
 * Sumber tambahan opsional dari database aplikasi:
 * - harga material/supplier -> kategori `price`
 * - ringkasan proyek     -> kategori `project` (hanya bila diminta eksplisit)
 *
 * Pemisahan kategori:
 * - regulation       : batang tubuh regulasi (Permen PUPR 8/2023, SE DJBK)
 * - ahsp_coefficient : item AHSP beserta koefisien tenaga kerja/bahan/peralatan
 * - reference_table  : tabel acuan/konversi (Lampiran II)
 * - ocr_reference    : halaman hasil OCR
 * - price            : katalog harga material/supplier GASIN-DAH
 * - project          : ringkasan data proyek (opt-in, tidak default)
 */
import fs from 'node:fs';
import crypto from 'node:crypto';
import { normalizeText } from './embedder.js';

export const CATEGORIES = [
  'regulation',
  'ahsp_coefficient',
  'reference_table',
  'ocr_reference',
  'price',
  'project',
  // Data proyek referensi (RAB gedung sekolah Bandar Lampung). Dipisahkan dari
  // `price`/`ahsp_coefficient` nasional agar harga proyek tidak pernah
  // disajikan sebagai standar umum.
  'project_volume',
  'project_price',
  'project_ahsp',
  'project_rab',
  'project_parameter',
  'project_document',
];

export function readJsonl(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw.split('\n').filter((line) => line.trim()).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      throw new Error(`JSONL tidak valid di ${filePath} baris ${index + 1}: ${error.message}`);
    }
  });
}

export function loadManifest(manifestPath) {
  if (!manifestPath || !fs.existsSync(manifestPath)) return { documents: [] };
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

function inferYear(manifestDoc, regulationNumber, fallback = null) {
  if (Number.isInteger(manifestDoc?.year)) return manifestDoc.year;
  const match = String(regulationNumber || '').match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : fallback;
}

export function categoryFor(record) {
  if (record.category) return record.category;
  switch (record.type) {
    case 'ahsp_item':
      return 'ahsp_coefficient';
    case 'page':
      return 'regulation';
    case 'table':
      return 'reference_table';
    case 'ocr_page':
      return 'ocr_reference';
    default:
      return 'regulation';
  }
}

export function contentHash(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}

export function normalizeKnowledgeRecord(record, manifestByDoc = new Map()) {
  const manifestDoc = manifestByDoc.get(record.doc_id) || {};
  const category = categoryFor(record);
  const year = record.year ?? inferYear(manifestDoc, record.regulation_number);
  const metadata = {
    ...(record.metadata || {}),
    source_type: record.type,
    scope: manifestDoc.scope || null,
  };
  return {
    id: String(record.id),
    type: record.type,
    category,
    doc_id: record.doc_id || null,
    doc_title: record.doc_title || manifestDoc.title || null,
    regulation_number: record.regulation_number || manifestDoc.regulation_number || null,
    year,
    page: Number.isInteger(record.page) ? record.page : null,
    table_index: Number.isInteger(record.table) ? record.table : (Number.isInteger(record.table_index) ? record.table_index : null),
    work_code: record.work_code || null,
    work_title: record.work_title || null,
    work_unit: record.work_unit || null,
    location: record.location || 'nasional',
    source: record.source || metadata.source || manifestDoc.short_title || null,
    source_url: record.source_url || manifestDoc.source_page || null,
    text: String(record.text || ''),
    metadata,
  };
}

/**
 * Teks yang di-embed menggabungkan judul pekerjaan, kode, dan isi agar
 * pencarian kode maupun semantik tetap kuat.
 */
export function embeddingTextFor(doc) {
  const parts = [
    doc.doc_title || '',
    doc.work_code ? `Kode pekerjaan ${doc.work_code}` : '',
    doc.work_title || '',
    doc.text || '',
  ];
  return parts.filter(Boolean).join('\n').slice(0, 8000);
}

export function loadPuprDocuments(datasetPath, manifestPath) {
  const manifest = loadManifest(manifestPath);
  const manifestByDoc = new Map((manifest.documents || []).map((doc) => [doc.id, doc]));
  const rows = readJsonl(datasetPath);
  const seen = new Set();
  const docs = [];
  for (const row of rows) {
    const doc = normalizeKnowledgeRecord(row, manifestByDoc);
    if (seen.has(doc.id)) continue;
    seen.add(doc.id);
    docs.push(doc);
  }
  return { docs, manifest };
}

/**
 * Katalog harga internal TIDAK menyimpan tanggal berlaku harga. Karena itu
 * tahun tidak boleh ditebak dari tahun build: harga akan tampak "terkini"
 * padahal usianya tidak diketahui. `year` hanya diisi bila pemanggil benar-benar
 * punya tanggalnya; selain itu null dan `price_status` = 'unknown'.
 */
export function materialsToDocuments(materials = [], { year = null, status = 'unknown', sourceLabel = 'Katalog material internal GASIN-DAH' } = {}) {
  return materials.map((material) => {
    const price = Number(material.unit_price);
    const text = [
      `Harga material ${material.name}`,
      `Satuan: ${material.unit}`,
      `Harga satuan: Rp${Number.isFinite(price) ? price.toLocaleString('id-ID') : material.unit_price}`,
      `Kategori: ${material.category}`,
      `Lokasi: ${material.location || 'nasional'}`,
      year ? `Tahun: ${year}` : 'Tahun harga: tidak tercatat pada katalog seed',
    ].join('\n');
    const doc = {
      id: `price:material:${material.id}`,
      type: 'material_price',
      category: 'price',
      doc_id: 'gasin_materials',
      doc_title: 'Katalog Harga Material GASIN-DAH',
      regulation_number: null,
      year,
      page: null,
      table_index: null,
      work_code: null,
      work_title: material.name,
      work_unit: material.unit,
      location: material.location || 'nasional',
      source: 'Katalog material internal GASIN-DAH',
      source_url: null,
      text,
      metadata: {
        kind: 'material',
        material_id: material.id,
        material_name: material.name,
        unit: material.unit,
        unit_price: price,
        category_material: material.category,
        location: material.location || 'nasional',
        year,
        price_status: status,
        currency: 'IDR',
      },
    };
    return doc;
  });
}

export function suppliersToDocuments(suppliers = [], { year = null, status = 'unknown' } = {}) {
  return suppliers.map((supplier) => {
    const text = [
      `Penawaran supplier ${supplier.supplier_name} untuk ${supplier.material_name}`,
      `Harga satuan: Rp${Number(supplier.unit_price).toLocaleString('id-ID')}`,
      `Lokasi: ${supplier.location || 'nasional'}`,
      `Estimasi kirim: ${supplier.lead_days} hari`,
      year ? `Tahun: ${year}` : 'Tahun harga: tidak tercatat pada katalog seed',
    ].join('\n');
    return {
      id: `price:supplier:${supplier.id}`,
      type: 'supplier_price',
      category: 'price',
      doc_id: 'gasin_suppliers',
      doc_title: 'Daftar Harga Supplier GASIN-DAH',
      regulation_number: null,
      year,
      page: null,
      table_index: null,
      work_code: null,
      work_title: supplier.material_name,
      work_unit: null,
      location: supplier.location || 'nasional',
      source: 'Database supplier internal GASIN-DAH',
      source_url: null,
      text,
      metadata: {
        kind: 'supplier',
        supplier_id: supplier.id,
        supplier_name: supplier.supplier_name,
        material_name: supplier.material_name,
        unit_price: Number(supplier.unit_price),
        lead_days: supplier.lead_days,
        location: supplier.location || 'nasional',
        year,
        price_status: status,
        currency: 'IDR',
      },
    };
  });
}

export function projectsToDocuments(projects = []) {
  return projects.map((project) => {
    const land = typeof project.land_info === 'string' ? safeParse(project.land_info) : (project.land_info || {});
    const building = typeof project.building_requirements === 'string'
      ? safeParse(project.building_requirements)
      : (project.building_requirements || {});
    const text = [
      `Proyek: ${project.name}`,
      `Status: ${project.status}`,
      `Lokasi: ${project.location || land.location || '-'}`,
      `Luas lahan: ${land.area || '-'} m2`,
      `Jumlah lantai: ${building.floors || '-'}`,
      `Kamar tidur: ${building.bedrooms || '-'}`,
      `Kamar mandi: ${building.bathrooms || '-'}`,
      `Gaya: ${building.style || '-'}`,
      `Kualitas: ${building.quality || '-'}`,
      `Anggaran: ${project.budget_limit || '-'}`,
    ].join('\n');
    return {
      id: `project:${project.id}`,
      type: 'project_summary',
      category: 'project',
      doc_id: 'gasin_projects',
      doc_title: 'Data Proyek GASIN-DAH',
      regulation_number: null,
      year: Number(String(project.created_at || '').slice(0, 4)) || null,
      page: null,
      table_index: null,
      work_code: null,
      work_title: project.name,
      work_unit: null,
      location: project.location || land.location || 'nasional',
      source: 'Database proyek GASIN-DAH',
      source_url: null,
      text,
      metadata: {
        kind: 'project',
        project_id: project.id,
        status: project.status,
        budget_limit: project.budget_limit,
        progress: project.progress,
        land_info: land,
        building_requirements: building,
      },
    };
  });
}

function safeParse(value) {
  try { return JSON.parse(value || '{}'); } catch { return {}; }
}

export function searchableText(doc) {
  return normalizeText([
    doc.doc_title, doc.regulation_number, doc.work_code, doc.work_title,
    doc.work_unit, doc.location, doc.text,
  ].filter(Boolean).join(' '));
}

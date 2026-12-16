/**
 * Konteks dokumen proyek untuk analisis AI (Tahap 2).
 *
 * Dokumen unggahan yang berhasil diekstrak diringkas menjadi kutipan pendek
 * per file. Kutipan ini adalah SUMBER KONTEKS (disebut di `sources` dan
 * narasi), bukan sumber angka: angka RAB tetap dari deterministic tools.
 */
export function serializeProjectFile(row) {
  if (!row) return null;
  const { extracted_text: text, ...rest } = row;
  return {
    ...rest,
    extraction_excerpt: text ? String(text).slice(0, 280) : null,
  };
}

export function getProjectDocuments(db, projectId, {
  maxFiles = 6, perFileChars = 1200, totalChars = 5000,
} = {}) {
  const rows = db.prepare(
    `SELECT id, file_name, file_type, file_size, extraction_status, extraction_error,
            extracted_text, extracted_chars, extracted_at, uploaded_at
     FROM project_files WHERE project_id = ? ORDER BY id DESC`
  ).all(projectId);

  let remaining = totalChars;
  const documents = [];
  for (const row of rows) {
    if (documents.length >= maxFiles) break;
    const full = String(row.extracted_text || '');
    const excerpt = remaining > 0 ? full.slice(0, Math.min(perFileChars, remaining)) : '';
    remaining -= excerpt.length;
    documents.push({
      file_id: row.id,
      file_name: row.file_name,
      file_type: row.file_type,
      extraction_status: row.extraction_status || 'pending',
      extraction_error: row.extraction_error || null,
      extracted_chars: Number(row.extracted_chars) || 0,
      excerpt: excerpt || null,
      truncated: full.length > excerpt.length,
    });
  }
  return documents;
}

export function documentContextStats(documents) {
  const list = Array.isArray(documents) ? documents : [];
  const extracted = list.filter((doc) => doc.extraction_status === 'extracted' || doc.extraction_status === 'partial');
  return {
    total: list.length,
    extracted: extracted.length,
    metadata_only: list.filter((doc) => doc.extraction_status === 'metadata_only').length,
    failed: list.filter((doc) => doc.extraction_status === 'failed' || doc.extraction_status === 'pending').length,
  };
}

/** Ubah daftar dokumen menjadi objek `sources` specialist. */
export function documentSources(documents) {
  return (Array.isArray(documents) ? documents : []).map((doc) => ({
    kind: 'project_document',
    id: `file:${doc.file_id}`,
    label: doc.file_name,
    detail: {
      file_id: doc.file_id,
      file_type: doc.file_type,
      extraction_status: doc.extraction_status,
      extracted_chars: doc.extracted_chars,
      excerpt: doc.excerpt ? String(doc.excerpt).slice(0, 400) : null,
      note: 'Dokumen unggahan pengguna — konteks tambahan, bukan sumber angka RAB.',
    },
  }));
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { config } from '../config.js';
import { getDb } from '../db.js';
import { ApiError, ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { extractFileContent } from '../files/extract.js';
import { serializeProjectFile } from '../ai/documents.js';

const router = Router();
router.use(authRequired);

fs.mkdirSync(config.uploadDir, { recursive: true });

const ALLOWED_EXT = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.dwg', '.dxf', '.doc', '.docx', '.xls', '.xlsx',
  '.txt', '.md', '.csv',
]);
const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/svg+xml',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/octet-stream',
  'text/plain',
  'text/markdown',
  'text/csv',
]);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: config.uploadMaxBytes, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(file.mimetype)) {
      return cb(new ApiError(422, 'INVALID_FILE_TYPE', `Tipe file ${ext || file.mimetype} tidak diizinkan`));
    }
    return cb(null, true);
  },
});

function ownedProject(req) {
  const row = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!row) throw new ApiError(404, 'PROJECT_NOT_FOUND', 'Proyek tidak ditemukan');
  if (row.user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke proyek ini');
  }
  return row;
}

const uploadRoot = path.resolve(config.uploadDir);

/**
 * Menolak path yang keluar dari folder upload. Pemeriksaan memakai
 * path.relative (bukan startsWith) agar prefiks serupa tidak lolos.
 */
export function resolveStoredPath(relativePath) {
  const absolute = path.resolve(uploadRoot, relativePath || '');
  const relative = path.relative(uploadRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative === '') {
    throw new ApiError(400, 'INVALID_PATH', 'Path file tidak valid');
  }
  return absolute;
}

/** Jalankan ekstraksi teks dan simpan hasilnya ke baris `project_files`. */
function extractAndStore(fileRow) {
  const absolute = resolveStoredPath(fileRow.file_path);
  const ext = path.extname(fileRow.file_name).toLowerCase();
  const extraction = extractFileContent({ absolutePath: absolute, ext, size: fileRow.file_size });
  let text = extraction.text || '';
  const metaPairs = Object.entries(extraction.metadata || {}).filter(([, value]) => value !== null && value !== undefined);
  if (!text && metaPairs.length > 0) {
    text = `[metadata] ${metaPairs.map(([key, value]) => `${key}=${value}`).join(', ')}`;
  }
  const status = extraction.status || 'failed';
  getDb().prepare(
    `UPDATE project_files
     SET extraction_status = ?, extraction_error = ?, extracted_text = ?,
         extracted_chars = ?, extracted_at = datetime('now')
     WHERE id = ?`
  ).run(status, extraction.error || null, text || null, text.length, fileRow.id);
  return getDb().prepare('SELECT * FROM project_files WHERE id = ?').get(fileRow.id);
}

function singleUpload(req, res) {
  return new Promise((resolve, reject) => {
    upload.single('file')(req, res, (error) => (error ? reject(error) : resolve()));
  });
}

router.post('/:id/files', wrap(async (req, res) => {
  const project = ownedProject(req);
  await singleUpload(req, res);
  if (!req.file) throw new ApiError(422, 'FILE_REQUIRED', 'Field file wajib diisi');

  const result = getDb().prepare(
    `INSERT INTO project_files (project_id, file_name, file_path, file_type, file_size, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(
    project.id,
    req.file.originalname,
    path.relative(config.uploadDir, req.file.path),
    req.file.mimetype,
    req.file.size,
    req.user.id
  );

  let row = getDb().prepare('SELECT * FROM project_files WHERE id = ?').get(result.lastInsertRowid);
  try {
    row = extractAndStore(row);
  } catch (error) {
    // Ekstraksi gagal tidak boleh membatalkan unggahan yang sudah tersimpan.
    getDb().prepare(
      `UPDATE project_files SET extraction_status = 'failed', extraction_error = ? WHERE id = ?`
    ).run(error.message, row.id);
    row = getDb().prepare('SELECT * FROM project_files WHERE id = ?').get(row.id);
  }
  return ok(res, serializeProjectFile(row), 'File berhasil diunggah', 201);
}));

router.get('/:id/files', wrap(async (req, res) => {
  const project = ownedProject(req);
  const files = getDb().prepare('SELECT * FROM project_files WHERE project_id = ? ORDER BY id DESC').all(project.id)
    .map(serializeProjectFile);
  return ok(res, files, 'Daftar file proyek');
}));

/** Ekstrak ulang teks dokumen (mis. setelah file lama diunggah sebelum Tahap 2). */
router.post('/:id/files/:fileId/reprocess', wrap(async (req, res) => {
  const project = ownedProject(req);
  const file = getDb().prepare('SELECT * FROM project_files WHERE id = ? AND project_id = ?')
    .get(req.params.fileId, project.id);
  if (!file) throw new ApiError(404, 'FILE_NOT_FOUND', 'File tidak ditemukan');
  const absolute = resolveStoredPath(file.file_path);
  if (!fs.existsSync(absolute)) throw new ApiError(410, 'FILE_MISSING', 'File fisik sudah tidak ada');
  const row = extractAndStore(file);
  return ok(res, serializeProjectFile(row), 'Ekstraksi dokumen diperbarui');
}));

router.get('/:id/files/:fileId/download', wrap(async (req, res) => {
  const project = ownedProject(req);
  const file = getDb().prepare('SELECT * FROM project_files WHERE id = ? AND project_id = ?')
    .get(req.params.fileId, project.id);
  if (!file) throw new ApiError(404, 'FILE_NOT_FOUND', 'File tidak ditemukan');

  const absolute = resolveStoredPath(file.file_path);
  if (!fs.existsSync(absolute)) throw new ApiError(410, 'FILE_MISSING', 'File fisik sudah tidak ada');
  return res.download(absolute, file.file_name);
}));

router.delete('/:id/files/:fileId', wrap(async (req, res) => {
  const project = ownedProject(req);
  const file = getDb().prepare('SELECT * FROM project_files WHERE id = ? AND project_id = ?')
    .get(req.params.fileId, project.id);
  if (!file) throw new ApiError(404, 'FILE_NOT_FOUND', 'File tidak ditemukan');

  const absolute = resolveStoredPath(file.file_path);
  if (fs.existsSync(absolute)) fs.unlinkSync(absolute);
  getDb().prepare('DELETE FROM project_files WHERE id = ?').run(file.id);
  return ok(res, { id: file.id }, 'File dihapus');
}));

export default router;

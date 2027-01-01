import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { z } from 'zod';
import { getDb } from '../db.js';
import { ApiError, ok, validate, wrap } from '../http.js';
import { authRequired, publicUser, signToken } from '../middleware/auth.js';
import { config } from '../config.js';
import { logSystem } from '../logger.js';
import { clearPresence, presenceState, touchPresence } from '../presence.js';

const AVATAR_DIR = path.join(config.uploadDir, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });

// Foto profil dibatasi 5 MB (bisa diubah lewat AVATAR_MAX_BYTES).
const avatarMaxBytes = (() => {
  const parsed = Number(process.env.AVATAR_MAX_BYTES);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 5 * 1024 * 1024;
})();

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: avatarMaxBytes, files: 1, fields: 4 },
});

/**
 * Deteksi format gambar dari magic bytes, bukan hanya MIME kiriman browser.
 * Format yang didukung: JPEG, PNG, WebP, GIF, BMP. SVG sengaja ditolak karena
 * dapat membawa script (avatar disajikan dari origin yang sama).
 */
function detectImageExtension(buffer) {
  if (!buffer || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpg';
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  const gif = buffer.subarray(0, 6).toString('ascii');
  if (gif === 'GIF87a' || gif === 'GIF89a') return 'gif';
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'bmp';
  return null;
}

function removeAvatarFile(filename) {
  if (!filename) return;
  const safe = path.basename(String(filename));
  const target = path.join(AVATAR_DIR, safe);
  if (path.dirname(target) !== AVATAR_DIR) return;
  try { fs.unlinkSync(target); } catch { /* file mungkin sudah tidak ada */ }
}

const router = Router();

// Akun demo & email admin terdaftar lewat ADMIN_EMAILS tidak boleh didaftarkan
// ulang atau ditebak dari pesan error (pesan tetap generik).
const DEMO_EMAIL = 'demo@rumahtumbuh.ai';
export function isReservedEmail(email) {
  const normalized = String(email || '').trim().toLowerCase();
  return normalized === DEMO_EMAIL || config.adminEmails.includes(normalized);
}

const registerSchema = z.object({
  name: z.string().min(2).max(255),
  email: z.string().email(),
  password: z.string().min(6).max(128),
  student_id: z.string().max(100).optional(),
  institution: z.string().max(255).optional(),
  level: z.enum(['SMA', 'SMK', 'Mahasiswa', 'Umum']).optional(),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

/**
 * Ganti kata sandi (Tahap 4). Validasi keamanan:
 * - minimal 8 karakter, wajib huruf + angka (atau karakter khusus),
 * - tidak sama dengan kata sandi lama,
 * - konfirmasi harus sama persis.
 */
const changePasswordSchema = z.object({
  current_password: z.string().min(1),
  new_password: z.string().min(8).max(128)
    .regex(/[A-Za-z]/, 'Kata sandi baru harus mengandung huruf')
    .regex(/[0-9!@#$%^&*()_+\-=[\]{};:"\\|,.<>/?`~]/, 'Kata sandi baru harus mengandung angka atau karakter khusus'),
  confirm_password: z.string(),
}).refine((input) => input.new_password === input.confirm_password, {
  message: 'Konfirmasi kata sandi tidak cocok',
  path: ['confirm_password'],
});

const profileSchema = z.object({
  name: z.string().min(2).max(255).optional(),
  institution: z.string().max(255).optional(),
  student_id: z.string().max(100).optional(),
  level: z.enum(['SMA', 'SMK', 'Mahasiswa', 'Umum']).optional(),
});

function findUserByEmail(email) {
  return getDb().prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email);
}

router.post('/register', wrap(async (req, res) => {
  const input = validate(registerSchema, req.body);
  if (findUserByEmail(input.email) || isReservedEmail(input.email)) {
    throw new ApiError(409, 'EMAIL_EXISTS', 'Email sudah terdaftar');
  }

  const hash = await bcrypt.hash(input.password, 10);
  const result = getDb().prepare(
    `INSERT INTO users (name, email, password_hash, student_id, institution, level, is_verified, role)
     VALUES (?, ?, ?, ?, ?, ?, 0, 'user')`
  ).run(
    input.name,
    input.email.toLowerCase(),
    hash,
    input.student_id || null,
    input.institution || null,
    input.level || null
  );

  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  touchPresence(user.id);
  return ok(res, { user: publicUser(user), token: signToken(user) }, 'Registrasi berhasil', 201);
}));

router.post('/login', wrap(async (req, res) => {
  const input = validate(loginSchema, req.body);
  let user = findUserByEmail(input.email);
  if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah');
  }
  // Bootstrap admin lewat ADMIN_EMAILS: hanya berlaku bila email memang cocok
  // dan kredensial sudah benar.
  if (config.adminEmails.includes(user.email.toLowerCase()) && user.role !== 'admin') {
    getDb().prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(user.id);
    user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  }
  touchPresence(user.id);
  return ok(res, { user: publicUser(user), token: signToken(user) }, 'Login berhasil');
}));

// Heartbeat presence dari frontend yang sedang login. Request ini juga
// melewati authRequired sehingga otomatis memperbarui cap waktu online.
router.post('/heartbeat', authRequired, wrap(async (req, res) => {
  touchPresence(req.user.id);
  return ok(res, {
    ...presenceState(req.user.id),
    server_time: new Date().toISOString(),
  }, 'Presence diperbarui');
}));

router.get('/me', authRequired, wrap(async (req, res) => {
  return ok(res, req.user, 'Profil pengguna');
}));

router.put('/profile', authRequired, wrap(async (req, res) => {
  const input = validate(profileSchema, req.body);
  const fields = Object.entries(input).filter(([, value]) => value !== undefined);
  if (fields.length === 0) throw new ApiError(422, 'EMPTY_UPDATE', 'Tidak ada data yang diubah');

  const setSql = fields.map(([key]) => `${key} = ?`).join(', ');
  getDb().prepare(`UPDATE users SET ${setSql} WHERE id = ?`).run(...fields.map(([, value]) => value), req.user.id);
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  return ok(res, publicUser(user), 'Profil diperbarui');
}));

router.post('/password', authRequired, wrap(async (req, res) => {
  const input = validate(changePasswordSchema, req.body);
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan');

  if (!(await bcrypt.compare(input.current_password, user.password_hash))) {
    // 422 (bukan 401): ini kegagalan validasi, bukan sesi tidak valid. Klien
    // frontend menghapus sesi pada respons 401 dan akan mengusir pengguna
    // saat hanya kata sandi lama yang salah.
    throw new ApiError(422, 'INVALID_PASSWORD', 'Kata sandi saat ini salah');
  }
  if (input.current_password === input.new_password) {
    throw new ApiError(422, 'SAME_PASSWORD', 'Kata sandi baru tidak boleh sama dengan kata sandi saat ini');
  }

  const hash = await bcrypt.hash(input.new_password, 10);
  getDb().prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
  return ok(res, null, 'Kata sandi diperbarui');
}));

router.post('/avatar', authRequired, (req, res, next) => {
  avatarUpload.single('avatar')(req, res, (error) => {
    if (error) {
      if (error.code === 'LIMIT_FILE_SIZE') {
        const limitMb = Math.floor(avatarMaxBytes / (1024 * 1024));
        return next(new ApiError(413, 'AVATAR_TOO_LARGE', `Ukuran foto maksimal ${limitMb} MB`));
      }
      return next(error);
    }
    return next();
  });
}, wrap(async (req, res) => {
  if (!req.file) throw new ApiError(422, 'AVATAR_REQUIRED', 'Pilih file foto terlebih dahulu');
  const ext = detectImageExtension(req.file.buffer);
  if (!ext) {
    throw new ApiError(422, 'AVATAR_INVALID_TYPE', 'Format foto harus JPG, PNG, WebP, GIF, atau BMP');
  }
  const filename = `${req.user.id}-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${ext}`;
  const target = path.join(AVATAR_DIR, filename);
  fs.writeFileSync(target, req.file.buffer);

  const db = getDb();
  const previous = db.prepare('SELECT avatar FROM users WHERE id = ?').get(req.user.id)?.avatar;
  db.prepare('UPDATE users SET avatar = ? WHERE id = ?').run(filename, req.user.id);
  if (previous && previous !== filename) removeAvatarFile(previous);

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  logSystem('info', 'auth', `Foto profil diperbarui oleh pengguna #${req.user.id}`, {
    userId: req.user.id,
    requestId: req.requestId || null,
    meta: { bytes: req.file.size, format: ext },
  });
  return ok(res, publicUser(updated), 'Foto profil diperbarui');
}));

router.delete('/avatar', authRequired, wrap(async (req, res) => {
  const db = getDb();
  const current = db.prepare('SELECT avatar FROM users WHERE id = ?').get(req.user.id);
  if (current?.avatar) removeAvatarFile(current.avatar);
  db.prepare('UPDATE users SET avatar = NULL WHERE id = ?').run(req.user.id);
  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  return ok(res, publicUser(updated), 'Foto profil dihapus');
}));

router.post('/verify-status', authRequired, wrap(async (req, res) => {
  const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const eligible = Boolean(user.institution) && ['Mahasiswa', 'SMA', 'SMK'].includes(user.level);
  getDb().prepare('UPDATE users SET is_verified = ? WHERE id = ?').run(eligible ? 1 : 0, user.id);
  const updated = getDb().prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  return ok(res, publicUser(updated), eligible
    ? 'Status pelajar/mahasiswa terverifikasi'
    : 'Data institusi/level belum lengkap');
}));

router.post('/logout', authRequired, wrap(async (req, res) => {
  // JWT stateless: klien menghapus token. Presence langsung ditandai offline.
  clearPresence(req.user.id);
  return ok(res, null, 'Logout berhasil');
}));

export default router;

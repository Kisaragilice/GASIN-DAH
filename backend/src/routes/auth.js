import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db.js';
import { ApiError, ok, validate, wrap } from '../http.js';
import { authRequired, publicUser, signToken } from '../middleware/auth.js';
import { config } from '../config.js';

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
  return ok(res, { user: publicUser(user), token: signToken(user) }, 'Login berhasil');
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
  // JWT stateless: klien menghapus token. Endpoint disediakan untuk kontrak API.
  return ok(res, null, 'Logout berhasil');
}));

export default router;

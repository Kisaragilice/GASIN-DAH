import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db.js';
import { ApiError, ok, validate, wrap } from '../http.js';
import { authRequired, publicUser, signToken } from '../middleware/auth.js';

const router = Router();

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
  if (findUserByEmail(input.email)) {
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
  const user = findUserByEmail(input.email);
  if (!user || !(await bcrypt.compare(input.password, user.password_hash))) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email atau kata sandi salah');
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

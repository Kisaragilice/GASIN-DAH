import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { getDb } from '../db.js';
import { ApiError } from '../http.js';
import { touchPresence } from '../presence.js';

export function publicUser(row) {
  if (!row) return null;
  const { password_hash, ...rest } = row;
  const avatar = rest.avatar || null;
  return {
    ...rest,
    avatar,
    avatar_url: avatar ? `/api/avatar/${encodeURIComponent(avatar)}` : null,
    is_verified: Boolean(rest.is_verified),
  };
}

export function signToken(user) {
  return jwt.sign(
    {
      userId: user.id,
      role: user.role,
      institution: user.institution || null,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(new ApiError(401, 'UNAUTHORIZED', 'Header Authorization Bearer wajib diisi'));
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = getDb().prepare('SELECT * FROM users WHERE id = ?').get(payload.userId);
    if (!user) return next(new ApiError(401, 'UNAUTHORIZED', 'Pengguna tidak ditemukan'));
    req.user = publicUser(user);
    req.jwt = payload;
    // Setiap request terautentikasi menandai pengguna sedang aktif.
    touchPresence(user.id);
    return next();
  } catch (error) {
    return next(new ApiError(401, 'INVALID_TOKEN', 'Token tidak valid atau kedaluwarsa'));
  }
}

export function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') {
    return next(new ApiError(403, 'FORBIDDEN', 'Hanya admin yang diizinkan'));
  }
  return next();
}

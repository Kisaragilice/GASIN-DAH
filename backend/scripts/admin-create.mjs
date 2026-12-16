#!/usr/bin/env node
/**
 * Buat atau promosikan akun administrator.
 *
 * Pemakaian:
 *   ADMIN_EMAIL=admin@contoh.ai ADMIN_PASSWORD='rahasia-panjang' npm run admin:create
 * atau:
 *   npm run admin:create -- admin@contoh.ai 'rahasia-panjang'
 *
 * Email admin yang terdaftar di ADMIN_EMAILS otomatis dipromosikan saat login,
 * tetapi registrasi publik untuk email tersebut selalu ditolak.
 */
import bcrypt from 'bcryptjs';
import { config } from '../src/config.js';
import { getDb, closeDb } from '../src/db.js';

const [argEmail, argPassword] = process.argv.slice(2);
const email = String(argEmail || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const password = String(argPassword || process.env.ADMIN_PASSWORD || '');

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Email admin tidak valid. Contoh: npm run admin:create -- admin@contoh.ai "kata-sandi-panjang"');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Kata sandi admin minimal 8 karakter.');
  process.exit(1);
}

const db = getDb();
const existing = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
if (existing) {
  db.prepare(`UPDATE users SET role = 'admin' WHERE id = ?`).run(existing.id);
  console.log(`Akun ${email} dipromosikan menjadi admin (id=${existing.id}).`);
} else {
  const hash = await bcrypt.hash(password, 10);
  const result = db.prepare(
    `INSERT INTO users (name, email, password_hash, role, is_verified)
     VALUES (?, ?, ?, 'admin', 1)`
  ).run(process.env.ADMIN_NAME || 'Administrator', email, hash);
  console.log(`Admin ${email} dibuat (id=${result.lastInsertRowid}).`);
}
if (config.adminEmails.length > 0 && !config.adminEmails.includes(email)) {
  console.log('Info: tambahkan email ini ke ADMIN_EMAILS agar tetap dipromosikan saat login.');
}
closeDb();

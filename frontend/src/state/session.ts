import type { User } from '../types.js';

/**
 * State sesi terpusat. Satu-satunya modul yang membaca/menulis localStorage
 * untuk token dan profil pengguna. Lapisan API dan UI memakai fungsi di sini
 * agar tidak ada akses storage yang tersebar.
 */

const TOKEN_KEY = 'rt_token';
const USER_KEY = 'rt_user';

export interface SessionPayload {
  token: string;
  user?: User;
}

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

export function getUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch { return null; }
}

export function isAuthenticated(): boolean {
  return Boolean(getToken());
}

export function setSession(payload: SessionPayload): void {
  try {
    localStorage.setItem(TOKEN_KEY, payload.token);
    if (payload.user) localStorage.setItem(USER_KEY, JSON.stringify(payload.user));
  } catch { /* storage dapat diblokir mode privat */ }
}

export function setUser(user: User): void {
  try { localStorage.setItem(USER_KEY, JSON.stringify(user)); } catch { /* ignore */ }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
}

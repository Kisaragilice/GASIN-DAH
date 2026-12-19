import { API_BASE } from '../config.js';
import type { User } from '../types.js';
import { escapeHtml, initials } from '../utils.js';

/** URL absolut avatar dari backend; aman untuk dev (port API terpisah). */
export function avatarSrc(user: Pick<User, 'avatar_url'> | null | undefined): string | null {
  const raw = user?.avatar_url;
  if (!raw) return null;
  if (/^data:image\//i.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  const origin = API_BASE.replace(/\/api\/?$/i, '');
  return `${origin}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

/**
 * Avatar bulat: foto kustom bila pengguna sudah mengunggahnya, selain itu
 * inisial nama. `data-avatar` dipakai `syncShellUser` untuk pembaruan langsung.
 */
export function avatarMarkup(user: User, className = ''): string {
  const src = avatarSrc(user);
  const classes = `avatar${src ? ' has-image' : ''}${className ? ` ${className}` : ''}`;
  return `<span class="${classes}" data-avatar>${src
    ? `<img src="${escapeHtml(src)}" alt="Foto profil ${escapeHtml(user.name)}" loading="lazy" decoding="async">`
    : escapeHtml(initials(user.name))}</span>`;
}

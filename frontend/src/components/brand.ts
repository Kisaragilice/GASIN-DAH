import { escapeHtml } from '../utils.js';

/**
 * Logo aplikasi. Dua varian resmi dari pemilik proyek:
 * - `logo-on-light.webp` (kotak gelap) untuk permukaan terang.
 * - `logo-on-dark.webp` (transparan) untuk sidebar, footer, dan panel gelap.
 *
 * Logo selalu menaut ke landing publik `/`. Saat berada di landing, router
 * menggulir halaman ke atas alih-alih merender ulang.
 */

export type BrandTone = 'light' | 'dark';

export interface BrandOptions {
  tone?: BrandTone;
  href?: string;
  label?: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SOURCES: Record<BrandTone, string> = {
  light: '/assets/logo-on-light.webp',
  dark: '/assets/logo-on-dark.webp',
};

export function brandMarkup(options: BrandOptions = {}): string {
  const {
    tone = 'light',
    href = '/',
    label = 'Rumah Tumbuh',
    subtitle = 'AI Workspace',
    size = 'md',
    className = '',
  } = options;

  return `<a class="brand brand-${tone} brand-${size} ${className}" href="${href}" data-brand-home="true" aria-label="${escapeHtml(`${label} — beranda`)}">
    <img class="brand-logo" src="${SOURCES[tone]}" width="512" height="512" alt="" loading="eager" decoding="async">
    ${subtitle === '' && label === '' ? '' : `<span class="brand-text">${escapeHtml(label)}<span>${escapeHtml(subtitle)}</span></span>`}
  </a>`;
}

/** Logo ringkas tanpa teks, untuk ruang sempit atau boot screen. */
export function brandMarkupCompact(tone: BrandTone = 'dark', className = ''): string {
  return `<img class="brand-logo ${className}" src="${SOURCES[tone]}" width="512" height="512" alt="" decoding="async">`;
}

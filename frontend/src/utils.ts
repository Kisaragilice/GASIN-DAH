import type { Project, ProjectStatus } from './types.js';

export const qs = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document): T | null =>
  scope.querySelector<T>(selector);

export const qsa = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = document): T[] =>
  Array.from(scope.querySelectorAll<T>(selector));

export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch] as string));

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export const formatNumber = (value: number, decimals = 0): string =>
  Number(value || 0).toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

export const money = (value: unknown): string => `Rp${formatNumber(Math.round(Number(value) || 0))}`;

export const moneyShort = (value: unknown): string => {
  const num = Number(value) || 0;
  if (num >= 1e12) return `Rp${formatNumber(num / 1e12, 1)} T`;
  if (num >= 1e9) return `Rp${formatNumber(num / 1e9, 1)} M`;
  if (num >= 1e6) return `Rp${formatNumber(num / 1e6, num >= 1e8 ? 0 : 1)} jt`;
  if (num >= 1e3) return `Rp${formatNumber(num / 1e3, 0)} rb`;
  return `Rp${formatNumber(num)}`;
};

export const percent = (value: unknown, decimals = 0): string => `${formatNumber(Number(value) || 0, decimals)}%`;

/**
 * Picu unduhan blob: anchor harus terpasang di DOM agar klik diproses
 * browser, dan URL objek baru dicabut setelah unduhan dimulai (bukan langsung
 * setelah click, yang membuat unduhan gagal / kosong di sebagian browser).
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const icon = (name: string, cls = 'icon'): string =>
  `<svg class="${cls}" aria-hidden="true"><use href="#${name}"/></svg>`;

export const areaOf = (project: Pick<Project, 'land_info'> | null | undefined): number => {
  const land = project?.land_info ?? {};
  const area = Number(land.area) || (Number(land.length) * Number(land.width)) || 0;
  return area > 0 ? area : 0;
};

export const initials = (name?: string | null): string => {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part[0] || '').join('').toUpperCase() || '?';
};

const parseDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const text = String(value);
  const date = new Date(text.includes('T') ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const relativeTime = (value?: string | null): string => {
  const date = parseDate(value);
  if (!date) return '';
  const diff = Math.max(0, Date.now() - date.getTime()) / 1000;
  if (diff < 60) return 'baru saja';
  if (diff < 3600) return `${Math.floor(diff / 60)} menit lalu`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} jam lalu`;
  if (diff < 604800) return `${Math.floor(diff / 86400)} hari lalu`;
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
};

export const shortDate = (value?: string | null): string => {
  const date = parseDate(value);
  return date ? date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
};

export const formatBytes = (bytes?: number | null): string => {
  const value = Number(bytes) || 0;
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value >= 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${value} B`;
};

export const STATUS_META: Record<ProjectStatus | string, { label: string; tone: string }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  in_analysis: { label: 'Menganalisis', tone: 'warning' },
  waiting_approval: { label: 'Menunggu persetujuan', tone: 'warning' },
  in_progress: { label: 'Konstruksi', tone: 'success' },
  completed: { label: 'Selesai', tone: 'success' },
  failed: { label: 'Gagal', tone: 'danger' },
  approved: { label: 'Disetujui', tone: 'success' },
  changes_requested: { label: 'Perlu revisi', tone: 'warning' },
  archived: { label: 'Arsip', tone: 'neutral' },
  queued: { label: 'Dijadwalkan', tone: 'neutral' },
  running: { label: 'Berjalan', tone: 'warning' },
  pending: { label: 'Menunggu', tone: 'warning' },
  rejected: { label: 'Ditolak', tone: 'danger' },
};

export const statusPill = (status: string): string => {
  const meta = STATUS_META[status] ?? { label: status || '—', tone: 'neutral' };
  return `<span class="pill tone-${meta.tone}">${escapeHtml(meta.label)}</span>`;
};

/** Label ramah untuk jenis keputusan approval manusia. */
export const DECISION_TYPE_LABEL: Record<string, string> = {
  budget_approval: 'Persetujuan anggaran',
  safety_approval: 'Keputusan keamanan/kualitas',
  rab_validation: 'Validasi RAB',
};

/** Status RAB dalam kata-kata sederhana (nilai tersimpan tidak diubah). */
export const rabStatusLabel = (status?: string | null): string => ({
  approved: 'Disetujui',
  changes_requested: 'Perlu revisi',
  rejected: 'Ditolak',
  pending_review: 'Menunggu',
  pending: 'Menunggu',
  unvalidated: 'Belum divalidasi',
}[status ?? ''] || status || 'Belum divalidasi');

/** Status generik -> kata Indonesia sederhana untuk rendering. */
export const statusWord = (status?: string | null, fallback = '—'): string => {
  const text = String(status ?? '').trim();
  if (!text) return fallback;
  const map: Record<string, string> = {
    passed: 'Lulus',
    passed_with_warnings: 'Lulus dengan catatan',
    failed: 'Gagal',
    complete: 'Lengkap',
    partial: 'Sebagian',
    pending: 'Menunggu',
    running: 'Berjalan',
    queued: 'Antrean',
    rejected: 'Ditolak',
    unknown: 'Belum diketahui',
    current: 'Tercatat',
    metadata_only: 'Hanya metadata',
    extracted: 'Teks terbaca',
    ok: 'Berhasil',
    in_progress: 'Berjalan',
    waiting_approval: 'Menunggu persetujuan',
    approved: 'Disetujui',
    cancelled: 'Dibatalkan',
    unsupported: 'Tidak didukung',
    deterministic: 'Hitung otomatis',
    llm: 'AI',
  };
  return map[text] || text;
};

export const debounce = <A extends unknown[]>(fn: (...args: A) => void, wait = 200): ((...args: A) => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (...args: A) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
};

export const prefersReducedMotion = (): boolean =>
  Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export function toast(message: string, kind: ToastKind = 'info', timeout = 3600): void {
  const stack = qs('#toast-stack');
  if (!stack) return;
  const icons: Record<ToastKind, string> = {
    info: 'i-info', success: 'i-check-circle', warning: 'i-alert', error: 'i-alert',
  };
  const node = document.createElement('div');
  node.className = `toast toast-${kind}`;
  node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  node.innerHTML = `${icon(icons[kind])}<span></span><button type="button" class="toast-close" aria-label="Tutup notifikasi">${icon('i-x')}</button>`;
  const text = node.querySelector('span');
  if (text) text.textContent = message;
  const remove = (): void => node.remove();
  node.querySelector('.toast-close')?.addEventListener('click', remove);
  stack.appendChild(node);
  window.setTimeout(remove, timeout);
}

/* ----------------------------- Dialog ----------------------------- */

interface DialogOptions {
  title: string;
  subtitle?: string;
  body: string;
  footer?: string;
  size?: 'sm' | 'md' | 'lg';
  onMount?: (dialog: HTMLElement, close: () => void) => void;
}

let activeDialog: { node: HTMLElement; restoreFocus: Element | null; previousOverflow: string } | null = null;

export function closeDialog(): void {
  if (!activeDialog) return;
  const { node, restoreFocus, previousOverflow } = activeDialog;
  activeDialog = null;
  node.remove();
  document.body.style.overflow = previousOverflow;
  if (restoreFocus instanceof HTMLElement) restoreFocus.focus();
}

export function openDialog(options: DialogOptions): void {
  closeDialog();
  const root = qs('#dialog-root');
  if (!root) return;

  const restoreFocus = document.activeElement;
  const previousOverflow = document.body.style.overflow;
  const wrapper = document.createElement('div');
  wrapper.className = 'dialog-layer';
  wrapper.innerHTML = `
    <div class="dialog-backdrop" data-dialog-close></div>
    <div class="dialog-card dialog-${options.size ?? 'md'}" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1">
      <header class="dialog-head">
        <div>
          <h2 id="dialog-title">${escapeHtml(options.title)}</h2>
          ${options.subtitle ? `<p>${escapeHtml(options.subtitle)}</p>` : ''}
        </div>
        <button type="button" class="icon-btn" data-dialog-close aria-label="Tutup dialog">${icon('i-x')}</button>
      </header>
      <div class="dialog-body">${options.body}</div>
      ${options.footer ? `<footer class="dialog-foot">${options.footer}</footer>` : ''}
    </div>`;
  root.appendChild(wrapper);
  document.body.style.overflow = 'hidden';
  activeDialog = { node: wrapper, restoreFocus, previousOverflow };

  wrapper.querySelectorAll('[data-dialog-close]').forEach((node) => {
    node.addEventListener('click', closeDialog);
  });

  const card = wrapper.querySelector<HTMLElement>('.dialog-card');
  const focusables = (): HTMLElement[] => Array.from(
    wrapper.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
  ).filter((node) => !node.hasAttribute('disabled'));

  wrapper.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) { card?.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  if (options.onMount) options.onMount(wrapper, closeDialog);
  else card?.focus();
}

/* ----------------------------- Misc ----------------------------- */

export function setBusy(button: HTMLButtonElement | null, busy: boolean, busyLabel = 'Memproses…'): void {
  if (!button) return;
  if (busy) {
    button.dataset.originalHtml = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${escapeHtml(busyLabel)}`;
  } else {
    button.disabled = false;
    if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
    delete button.dataset.originalHtml;
  }
}

export function emptyState(title: string, message: string, action = ''): string {
  return `<div class="empty-state">
    <span class="empty-icon">${icon('i-layers')}</span>
    <h3>${escapeHtml(title)}</h3>
    <p>${escapeHtml(message)}</p>
    ${action}
  </div>`;
}

export function errorState(message: string, retryId = 'retry'): string {
  return `<div class="empty-state state-error">
    <span class="empty-icon">${icon('i-alert')}</span>
    <h3>Tidak dapat memuat data</h3>
    <p>${escapeHtml(message)}</p>
    <button class="btn btn-secondary" type="button" id="${retryId}">${icon('i-arrow-up')} Coba lagi</button>
  </div>`;
}

export function skeleton(rows = 3): string {
  return `<div class="skeleton-stack" aria-busy="true" aria-label="Memuat data">
    ${Array.from({ length: rows }, () => '<div class="skeleton-row"></div>').join('')}
  </div>`;
}

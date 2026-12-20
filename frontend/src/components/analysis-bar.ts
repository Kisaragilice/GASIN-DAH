import { api, getToken } from '../api.js';
import type { AnalysisSummary } from '../types.js';
import { escapeHtml, icon, prefersReducedMotion, qs } from '../utils.js';

/**
 * Bilah progres analisis global (di bawah layar, di luar `#view`).
 *
 * Kenapa di shell dan bukan per halaman:
 * - Analisis berjalan di backend (antrean in-process) dan statusnya tersimpan
 *   di `analysis_results`. Pengguna boleh berpindah tab, halaman, atau me-refresh
 *   browser tanpa kehilangan indikator.
 * - `onRouteCleanup` sengaja TIDAK dipakai: registry itu dikosongkan setiap
 *   navigasi (lihat lifecycle.ts), sedangkan bilah ini harus hidup lintas rute.
 *   Satu-satunya pemicu berhenti adalah logout atau tidak ada analisis aktif.
 *
 * Bilah hanya tampil saat ada analisis `queued`/`running` milik pengguna, dan
 * disembunyikan lagi setelah selesai.
 */

const ACTIVE_STATUSES = ['queued', 'running'];
const POLL_INTERVAL_MS = 2500;
// Batas aman: bila status tidak berubah selama ini, polling berhenti agar tidak
// memutar request selamanya. Backend juga menandai analisis yatim sebagai
// `failed` saat start (lihat recoverStaleAnalyses di db.js).
const MAX_IDLE_MS = 15 * 60 * 1000;

const STAGE_LABEL: Record<string, string> = {
  queued: 'Menunggu antrean AI',
  running: 'Analisis berjalan',
};

let timer: number | null = null;
let elapsedTimer: number | null = null;
let running = false;
let lastSignature = '';
let startedAt = 0;
let elapsedBaseMs = 0;
let elapsedBaseAt = 0;
let elapsedStatus = 'queued';

function host(): HTMLElement | null {
  return qs<HTMLElement>('#analysis-bar');
}

function ensureHost(): HTMLElement {
  const existing = host();
  if (existing) return existing;
  const element = document.createElement('div');
  element.id = 'analysis-bar';
  element.className = 'analysis-bar';
  element.hidden = true;
  element.setAttribute('role', 'status');
  element.setAttribute('aria-live', 'polite');
  document.body.appendChild(element);
  return element;
}

function parseServerTime(value: string | null | undefined): number {
  if (!value) return Date.now();
  const normalized = /[zZ]|[+-]\d\d:\d\d$/.test(value)
    ? value
    : `${value.replace(' ', 'T')}Z`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function elapsedText(): string {
  const ms = elapsedBaseMs + Math.max(0, Date.now() - elapsedBaseAt);
  return `${elapsedStatus === 'queued' ? 'Menunggu' : 'Berjalan'} ${formatDuration(ms)}`;
}

function updateElapsed(): void {
  const node = host()?.querySelector<HTMLElement>('[data-elapsed]');
  if (node) node.textContent = elapsedText();
}

function startElapsedTimer(): void {
  if (elapsedTimer !== null) return;
  elapsedTimer = window.setInterval(updateElapsed, 1000);
}

function stopElapsedTimer(): void {
  if (elapsedTimer !== null) {
    window.clearInterval(elapsedTimer);
    elapsedTimer = null;
  }
}

function setElapsed(item: AnalysisSummary): void {
  const queued = item.status === 'queued';
  elapsedStatus = item.status;
  const waiting = item.queue_waiting_ms;
  const runningMs = item.elapsed_ms;
  if (queued && waiting != null && Number.isFinite(Number(waiting))) {
    elapsedBaseMs = Math.max(0, Number(waiting));
  } else if (!queued && runningMs != null && Number.isFinite(Number(runningMs))) {
    elapsedBaseMs = Math.max(0, Number(runningMs));
  } else {
    elapsedBaseMs = Math.max(0, Date.now() - parseServerTime(item.created_at));
  }
  elapsedBaseAt = Date.now();
}

/** Angka progres 0-100 yang aman; `queued` selalu tampil tak-tentu. */
function progressOf(item: AnalysisSummary): number {
  if (item.status === 'queued') return 0;
  const value = Number(item.progress) || 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * Progres yang ditampilkan tidak pernah mundur selama satu analisis berjalan.
 * Backend menulis progres bertahap (2, 5, 25, 45, 65, 100); tanpa penjagaan ini
 * bilah bisa tampak "turun" ketika ada penulisan ulang.
 */
let shownProgress = 0;
let shownAnalysisId = 0;

function render(items: AnalysisSummary[]): void {
  const element = ensureHost();
  if (!items.length) {
    element.hidden = true;
    element.innerHTML = '';
    lastSignature = '';
    shownProgress = 0;
    shownAnalysisId = 0;
    stopElapsedTimer();
    return;
  }

  // Satu bilah per analisis aktif; antrean AI bersifat serial (concurrency 1),
  // jadi menampilkan yang tertua sudah mewakili keseluruhan.
  const item = items[0];
  const extra = items.length - 1;
  const queued = item.status === 'queued';
  let value = progressOf(item);
  if (item.id === shownAnalysisId) value = Math.max(value, shownProgress);
  shownAnalysisId = item.id;
  shownProgress = value;
  setElapsed(item);

  const indeterminate = queued || value <= 0;
  const hasQueuePosition = queued && item.queue_position != null && item.queue_total != null;
  const stage = hasQueuePosition
    ? `Antrean ${item.queue_position} dari ${item.queue_total}`
    : (STAGE_LABEL[item.status] || item.status);
  const extraSuffix = extra > 0 && !hasQueuePosition ? ` · +${extra} antre` : '';
  const signature = `${item.id}:${item.status}:${value}:${items.length}:${item.queue_position ?? ''}:${item.queue_total ?? ''}`;

  element.hidden = false;
  startElapsedTimer();
  if (signature !== lastSignature) {
    lastSignature = signature;
    const reduced = prefersReducedMotion();
    element.innerHTML = `
      <a class="analysis-bar-card" href="/projects/${item.project_id}?tab=ringkasan">
        <span class="analysis-bar-icon" aria-hidden="true">${icon('i-sparkles')}</span>
        <span class="analysis-bar-body">
          <span class="analysis-bar-head">
            <strong>${escapeHtml(item.project_name || 'Proyek')}</strong>
            <span class="analysis-bar-stage">${escapeHtml(stage)}${extraSuffix}</span>
            <span class="analysis-bar-time" data-elapsed>${escapeHtml(elapsedText())}</span>
          </span>
          <span class="analysis-bar-track${indeterminate ? ' is-indeterminate' : ''}" role="progressbar"
                aria-valuemin="0" aria-valuemax="100"
                ${indeterminate ? '' : `aria-valuenow="${value}" aria-valuetext="${value}%"`}
                aria-label="Progres analisis ${escapeHtml(item.project_name || 'proyek')}">
            <span class="analysis-bar-fill" style="width:${indeterminate && reduced ? '100' : indeterminate ? '38' : value}%"></span>
          </span>
        </span>
        <span class="analysis-bar-pct">${indeterminate ? '·' : `${value}%`}</span>
      </a>`;
  }
}

async function tick(): Promise<void> {
  if (!getToken()) { stop(); return; }
  try {
    const page = await api.listAnalyses({ limit: 5, status: ACTIVE_STATUSES.join(',') });
    const items = (page.items || []).filter((item) => ACTIVE_STATUSES.includes(item.status));
    render(items);
    if (!items.length) { stop(); return; }
    if (Date.now() - startedAt > MAX_IDLE_MS) { stop(); return; }
  } catch {
    // Jaringan/API sedang bermasalah: biarkan bilah apa adanya dan coba lagi.
  }
  if (!running) return;
  timer = window.setTimeout(() => void tick(), POLL_INTERVAL_MS);
}

function schedule(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => void tick(), 400);
}

/** Mulai (atau segarkan) pemantauan. Aman dipanggil berulang. */
export function startAnalysisBar(): void {
  if (!getToken()) { stop(); return; }
  if (!running) {
    running = true;
    startedAt = Date.now();
  }
  schedule();
}

/** Hentikan pemantauan dan sembunyikan bilah (dipakai saat logout). */
export function stopAnalysisBar(): void {
  running = false;
  if (timer !== null) { window.clearTimeout(timer); timer = null; }
  stopElapsedTimer();
  const element = host();
  if (element) { element.hidden = true; element.innerHTML = ''; }
  lastSignature = '';
  shownProgress = 0;
  shownAnalysisId = 0;
}

/**
 * Analisis baru saja dijadwalkan: tampilkan bilah segera tanpa menunggu poll
 * berikutnya, lalu serahkan ke pemantauan normal.
 */
export function notifyAnalysisStarted(projectId: number, projectName?: string): void {
  const element = ensureHost();
  element.hidden = false;
  elapsedStatus = 'queued';
  elapsedBaseMs = 0;
  elapsedBaseAt = Date.now();
  element.innerHTML = `
    <a class="analysis-bar-card" href="/projects/${projectId}?tab=ringkasan">
      <span class="analysis-bar-icon" aria-hidden="true">${icon('i-sparkles')}</span>
      <span class="analysis-bar-body">
        <span class="analysis-bar-head">
          <strong>${escapeHtml(projectName || 'Proyek')}</strong>
          <span class="analysis-bar-stage">Menyiapkan analisis</span>
          <span class="analysis-bar-time" data-elapsed>${escapeHtml(elapsedText())}</span>
        </span>
        <span class="analysis-bar-track is-indeterminate" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Progres analisis">
          <span class="analysis-bar-fill" style="width:38%"></span>
        </span>
      </span>
      <span class="analysis-bar-pct">·</span>
    </a>`;
  startElapsedTimer();
  startAnalysisBar();
}

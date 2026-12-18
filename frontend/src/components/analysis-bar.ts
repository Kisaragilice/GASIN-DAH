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
let running = false;
let lastSignature = '';
let startedAt = 0;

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

  const indeterminate = queued || value <= 0;
  const stage = STAGE_LABEL[item.status] || item.status;
  const signature = `${item.id}:${item.status}:${value}:${items.length}`;

  element.hidden = false;
  if (signature !== lastSignature) {
    lastSignature = signature;
    const reduced = prefersReducedMotion();
    element.innerHTML = `
      <a class="analysis-bar-card" href="/projects/${item.project_id}?tab=ringkasan">
        <span class="analysis-bar-icon" aria-hidden="true">${icon('i-sparkles')}</span>
        <span class="analysis-bar-body">
          <span class="analysis-bar-head">
            <strong>${escapeHtml(item.project_name || 'Proyek')}</strong>
            <span class="analysis-bar-stage">${escapeHtml(stage)}${extra > 0 ? ` · +${extra} antre` : ''}</span>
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
  element.innerHTML = `
    <a class="analysis-bar-card" href="/projects/${projectId}?tab=ringkasan">
      <span class="analysis-bar-icon" aria-hidden="true">${icon('i-sparkles')}</span>
      <span class="analysis-bar-body">
        <span class="analysis-bar-head">
          <strong>${escapeHtml(projectName || 'Proyek')}</strong>
          <span class="analysis-bar-stage">Menyiapkan analisis</span>
        </span>
        <span class="analysis-bar-track is-indeterminate" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-label="Progres analisis">
          <span class="analysis-bar-fill" style="width:38%"></span>
        </span>
      </span>
      <span class="analysis-bar-pct">·</span>
    </a>`;
  startAnalysisBar();
}

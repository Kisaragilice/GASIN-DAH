import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import type { Project, Timeline } from '../types.js';
import {
  emptyState, errorState, escapeHtml, icon, percent, qs, setBusy, shortDate, skeleton,
} from '../utils.js';
import { bindProjectSwitcher, pageHeader, projectSwitcher } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { pickActiveProject, syncProjectUrl } from '../state/active-project.js';
import { onRouteCleanup } from '../lifecycle.js';
import { toast } from '../utils.js';

let requestSeq = 0;

export async function renderTimeline(container: HTMLElement, route: RouteInfo): Promise<void> {
  container.className = 'view view-page';
  container.innerHTML = pageHeader({
    eyebrow: 'Timeline',
    title: 'Jadwal konstruksi',
    subtitle: 'Fase pekerjaan, durasi, dan pembaruan progres lapangan.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  }) + `<div id="timeline-body"><section class="card panel">${skeleton(4)}</section></div>`;

  requestSeq += 1;
  const controller = new AbortController();
  window.addEventListener('app:projectchange', (event) => {
    const detail = (event as CustomEvent<{ path?: string; projectId?: number }>).detail;
    if (!detail || detail.path !== '/timeline' || !detail.projectId) return;
    route.query.set('project', String(detail.projectId));
    void renderBody(container, route, false);
  }, { signal: controller.signal });
  onRouteCleanup(() => controller.abort());

  await renderBody(container, route);
}

async function renderBody(container: HTMLElement, route: RouteInfo, animate = true): Promise<void> {
  const body = qs('#timeline-body', container);
  if (!body) return;
  const token = ++requestSeq;

  let projects: Project[];
  try {
    projects = (await api.listProjects({ limit: 100 })).items;
  } catch (error) {
    if (token !== requestSeq) return;
    body.innerHTML = `<section class="card panel">${errorState(error instanceof Error ? error.message : 'Gagal memuat proyek.')}</section>`;
    return;
  }
  if (token !== requestSeq) return;

  if (!projects.length) {
    body.innerHTML = `<section class="card panel">${emptyState('Belum ada proyek', 'Timeline dibuat per proyek. Buat proyek terlebih dahulu.',
      `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`)}</section>`;
    return;
  }

  const requested = Number(route.query.get('project'));
  const selected = pickActiveProject(projects, Number.isFinite(requested) ? requested : null);
  if (!selected) return;
  syncProjectUrl(route.path, route.query, selected.id);

  let timeline: Timeline | null = null;
  try {
    timeline = (await api.getTimeline(selected.id)).timeline;
  } catch {
    timeline = null;
  }
  if (token !== requestSeq) return;

  const disabled = timeline ? timeline.enabled === false : false;

  body.innerHTML = `
    ${projectSwitcher(projects, selected.id, '/timeline')}
    ${timeline && !disabled ? timelineContent(selected, timeline) : timelineDisabled(selected, Boolean(timeline))}`;

  bindProjectSwitcher();
  if (timeline && !disabled) bindProgress(body, selected);
  if (animate) animatePage(container);
}

/** Timeline opsional: pengguna boleh memilih tanpa jadwal konstruksi. */
function timelineDisabled(project: Project, hasTimeline: boolean): string {
  return `<section class="card panel">
    <div class="panel-head"><div><h2>Timeline tidak diaktifkan</h2><p>${escapeHtml(project.name)}</p></div></div>
    ${emptyState(
    'Timeline opsional dimatikan',
    hasTimeline
      ? 'Proyek ini dibuat tanpa jadwal konstruksi. Aktifkan di data proyek untuk menyusun fase dan progres.'
      : 'Jalankan analisis terlebih dahulu, atau aktifkan timeline lewat data proyek.',
    `<a class="btn btn-primary" href="/projects/${project.id}">${icon('i-settings')} Buka data proyek</a>`,
  )}
  </section>`;
}

function timelineContent(project: Project, timeline: Timeline): string {
  const phases = timeline.phases ?? [];
  return `<div class="page-split">
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Jadwal konstruksi</h2><p>${shortDate(timeline.start_date)} – ${shortDate(timeline.end_date)} · ${timeline.total_weeks} minggu</p></div>
        <span class="pill tone-${timeline.progress >= 100 ? 'success' : 'warning'}">${percent(timeline.progress)} selesai</span>
      </div>
      ${phases.length ? `<div class="gantt">
        ${phases.map((phase) => `<div class="gantt-row">
          <div class="gantt-label"><strong>${escapeHtml(phase.name)}</strong><small>${shortDate(phase.start_date)} – ${shortDate(phase.end_date)}</small></div>
          <div class="gantt-track"><span class="gantt-bar status-${phase.status}" style="width:${Math.max(8, (phase.duration_weeks / Math.max(1, timeline.total_weeks)) * 100)}%">${phase.duration_weeks} mg</span></div>
          <span class="gantt-pct">${phase.progress}%</span>
        </div>`).join('')}
      </div>` : '<p class="muted">Belum ada fase konstruksi.</p>'}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Perbarui progres</h2><p>Status fase mengikuti progres total.</p></div></div>
      <form id="progress-form" class="form-stack">
        <label class="field"><span>Progres total</span>
          <input type="range" id="progress-range" name="progress" min="0" max="100" step="1" value="${Number(project.progress) || 0}">
        </label>
        <output class="range-output" id="progress-output">${percent(project.progress)}</output>
        <button class="btn btn-primary" type="submit" id="progress-submit">${icon('i-check')} Simpan progres</button>
      </form>
      <p class="muted small">Progres tersimpan ke proyek #${project.id} dan dipakai halaman Dashboard.</p>
    </section>
  </div>

  <section class="card panel" data-anim>
    <div class="panel-head"><div><h2>Fase & tugas</h2><p>${phases.length} fase pekerjaan.</p></div></div>
    ${phases.length ? `<ol class="phase-list">${phases.map((phase) => `<li class="phase-item status-${phase.status}">
      <div class="phase-head"><strong>${escapeHtml(phase.name)}</strong>
        <span>${phase.progress}% · ${phase.duration_weeks} minggu</span></div>
      <ul class="task-list">${phase.tasks.map((task) => `<li class="${task.done ? 'done' : ''}">
        ${icon(task.done ? 'i-check-circle' : 'i-clock')} ${escapeHtml(task.name)}</li>`).join('')}</ul>
    </li>`).join('')}</ol>` : '<p class="muted">Belum ada fase.</p>'}
  </section>`;
}

function bindProgress(body: HTMLElement, project: Project): void {
  const range = qs<HTMLInputElement>('#progress-range', body);
  const output = qs<HTMLOutputElement>('#progress-output', body);
  range?.addEventListener('input', () => {
    if (output) output.value = percent(Number(range.value));
  });

  qs<HTMLFormElement>('#progress-form', body)?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = qs<HTMLButtonElement>('#progress-submit', body);
    const value = Number(range?.value) || 0;
    setBusy(submit, true, 'Menyimpan…');
    try {
      await api.updateTimeline(project.id, value);
      toast(`Progres proyek diperbarui ke ${value}%.`, 'success');
      window.location.reload();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menyimpan progres.', 'error');
      setBusy(submit, false);
    }
  });
}

import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import type { Analysis, Project } from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, percent, qs, shortDate, skeleton, statusPill,
} from '../utils.js';
import { bindProjectSwitcher, pageHeader, projectSwitcher } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { pickActiveProject, syncProjectUrl } from '../state/active-project.js';
import { onRouteCleanup } from '../lifecycle.js';
import { friendlyIssueLabel } from '../glossary.js';

let requestSeq = 0;

export async function renderPlanning(container: HTMLElement, route: RouteInfo): Promise<void> {
  container.className = 'view view-page';
  container.innerHTML = pageHeader({
    eyebrow: 'Perencanaan',
    title: 'Zonasi & kelayakan',
    subtitle: 'Alternatif tata ruang dan temuan Quality Assurance untuk setiap proyek.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  }) + `<div id="planning-body"><section class="card panel">${skeleton(4)}</section></div>`;

  requestSeq += 1;
  const controller = new AbortController();
  window.addEventListener('app:projectchange', (event) => {
    const detail = (event as CustomEvent<{ path?: string; projectId?: number }>).detail;
    if (!detail || detail.path !== '/planning' || !detail.projectId) return;
    route.query.set('project', String(detail.projectId));
    void renderBody(container, route, false);
  }, { signal: controller.signal });
  onRouteCleanup(() => controller.abort());

  await renderBody(container, route);
}

async function renderBody(container: HTMLElement, route: RouteInfo, animate = true): Promise<void> {
  const body = qs('#planning-body', container);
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
    body.innerHTML = `<section class="card panel">${emptyState(
      'Belum ada proyek',
      'Perencanaan membutuhkan data proyek. Buat proyek pertama untuk memulai.',
      `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
    )}</section>`;
    return;
  }

  const requested = Number(route.query.get('project'));
  const selected = pickActiveProject(projects, Number.isFinite(requested) ? requested : null);
  if (!selected) return;
  syncProjectUrl(route.path, route.query, selected.id);
  let analysis: Analysis | null = null;
  try {
    analysis = await api.getAnalysis(selected.id);
  } catch {
    analysis = null;
  }
  if (token !== requestSeq) return;

  const building = selected.building_requirements ?? {};
  const feasibility = analysis?.feasibility ?? {};
  const zonations = analysis?.zonations ?? [];
  const recs = analysis?.qa_report?.recommendations ?? [];
  const issues = analysis?.qa_report?.issues ?? [];

  body.innerHTML = `
    ${projectSwitcher(projects, selected.id, '/planning')}
    <div class="page-split">
      <section class="card panel" data-anim>
        <div class="panel-head">
          <div><h2>Kebutuhan bangunan</h2><p>Input yang dipakai House Planning Agent.</p></div>
          ${statusPill(selected.status)}
        </div>
        <dl class="fact-list two-col">
          <div><dt>Lantai</dt><dd>${escapeHtml(String(building.floors ?? '—'))}</dd></div>
          <div><dt>Kamar tidur</dt><dd>${escapeHtml(String(building.bedrooms ?? '—'))}</dd></div>
          <div><dt>Kamar mandi</dt><dd>${escapeHtml(String(building.bathrooms ?? '—'))}</dd></div>
          <div><dt>Gaya</dt><dd>${escapeHtml(String(building.style ?? '—'))}</dd></div>
          <div><dt>Ruang tambahan</dt><dd>${escapeHtml(String(building.extra_room ?? '—'))}</dd></div>
          <div><dt>Prioritas</dt><dd>${escapeHtml(String(building.priority ?? '—'))}</dd></div>
        </dl>
        ${building.notes ? `<p class="muted">Catatan: ${escapeHtml(String(building.notes))}</p>` : ''}
        <dl class="fact-list two-col">
          <div><dt>Kelayakan</dt><dd>${escapeHtml(String(feasibility.status ?? 'Belum dianalisis'))}</dd></div>
          <div><dt>Batas luas bangunan</dt><dd>${feasibility.kdb ? percent(Number(feasibility.kdb) * 100, 1) : '—'}</dd></div>
        </dl>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head">
          <div><h2>Rekomendasi QA</h2><p>${analysis ? `Dari analisis #${analysis.id} · ${shortDate(analysis.completed_at || analysis.created_at)}` : 'Belum ada analisis'}</p></div>
        </div>
        ${recs.length ? `<ul class="bullet-list">${recs.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '<p class="muted">Belum ada rekomendasi. Jalankan analisis terlebih dahulu.</p>'}
        ${issues.length ? `<ul class="finding-list">${issues.slice(0, 5).map((issue) => `<li><span class="pill tone-${issue.severity === 'critical' ? 'danger' : 'warning'}">${escapeHtml(friendlyIssueLabel(issue))}</span> ${escapeHtml(issue.message)}</li>`).join('')}</ul>` : ''}
      </section>
    </div>

    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Alternatif zonasi</h2><p>${zonations.length ? `${zonations.length} alternatif dari House Planning Agent.` : 'Belum ada zonasi.'}</p></div>
      </div>
      ${zonations.length ? `<div class="zonation-grid">${zonations.map((zone, index) => `
        <article class="zonation-card ${index === 0 ? 'recommended' : ''}">
          <div class="zonation-head"><strong>${escapeHtml(zone.name)}</strong>${index === 0 ? '<span class="pill tone-success">Rekomendasi</span>' : ''}</div>
          <p class="zonation-area">${escapeHtml(zone.area || '—')}</p>
          ${zone.building_area ? `<p class="muted">Luas bangunan ${formatNumber(Number(zone.building_area))} m²</p>` : ''}
          ${zone.pros?.length ? `<ul class="bullet-list">${zone.pros.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
          ${zone.cons?.length ? `<ul class="bullet-list cons">${zone.cons.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
        </article>`).join('')}</div>`
    : emptyState('Belum ada zonasi', 'Jalankan analisis agar House Planning Agent mengisi alternatif zonasi.', analysis ? '' : `<a class="btn btn-primary" href="/projects/${selected.id}">${icon('i-play')} Buka proyek</a>`)}
    </section>`;

  bindProjectSwitcher();
  if (animate) animatePage(container);
}

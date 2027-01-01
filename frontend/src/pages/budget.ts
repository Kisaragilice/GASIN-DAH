import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import type { Analysis, Project, RabEstimate, Optimization } from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, money, moneyShort, qs,
  setBusy, skeleton,
} from '../utils.js';
import { bindProjectSwitcher, pageHeader, projectSwitcher } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { pickActiveProject, syncProjectUrl } from '../state/active-project.js';
import { onRouteCleanup } from '../lifecycle.js';
import { toast } from '../utils.js';
import { glossaryBlock } from '../glossary.js';

const RAB_LABELS: Record<string, string> = {
  struktur: 'Struktur', finishing: 'Finishing', atap: 'Atap', mep: 'MEP*', kontingensi: 'Kontingensi',
};

interface BudgetSummary {
  total_estimate: number;
  budget_limit: number;
  remaining: number | null;
  utilization_pct: number | null;
  over_budget: boolean;
  rab: RabEstimate | null;
  optimization?: Optimization | null;
}

let requestSeq = 0;

export async function renderBudget(container: HTMLElement, route: RouteInfo): Promise<void> {
  container.className = 'view view-page';
  container.innerHTML = pageHeader({
    eyebrow: 'Budget & RAB',
    title: 'Rencana anggaran biaya',
    subtitle: 'Estimasi material, upah, dan optimasi biaya per proyek.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  }) + `<div id="budget-body"><section class="card panel">${skeleton(4)}</section></div>`;

  requestSeq += 1;
  const controller = new AbortController();
  window.addEventListener('app:projectchange', (event) => {
    const detail = (event as CustomEvent<{ path?: string; projectId?: number }>).detail;
    if (!detail || detail.path !== '/budget' || !detail.projectId) return;
    route.query.set('project', String(detail.projectId));
    void renderBody(container, route, false);
  }, { signal: controller.signal });
  onRouteCleanup(() => controller.abort());

  await renderBody(container, route);
}

async function renderBody(container: HTMLElement, route: RouteInfo, animate = true): Promise<void> {
  const body = qs('#budget-body', container);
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
    body.innerHTML = `<section class="card panel">${emptyState('Belum ada proyek', 'RAB dihitung per proyek. Buat proyek terlebih dahulu.',
      `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`)}</section>`;
    return;
  }

  const requested = Number(route.query.get('project'));
  const selected = pickActiveProject(projects, Number.isFinite(requested) ? requested : null);
  if (!selected) return;
  syncProjectUrl(route.path, route.query, selected.id);

  let summary: BudgetSummary | null = null;
  let analysis: Analysis | null = null;
  try {
    summary = await api.getBudget(selected.id);
  } catch {
    summary = null;
  }
  try {
    analysis = await api.getAnalysis(selected.id);
  } catch {
    analysis = null;
  }
  if (token !== requestSeq) return;

  body.innerHTML = `
    ${projectSwitcher(projects, selected.id, '/budget')}
    ${summary?.rab ? renderBudgetContent(selected, summary, analysis) : renderNoBudget(selected, analysis)}`;

  bindProjectSwitcher();
  bindActions(body, selected);
  if (animate) animatePage(container);
}

function renderNoBudget(project: Project, analysis: Analysis | null): string {
  return `<div class="page-split single">
    <section class="card panel">
      <div class="panel-head">
        <div><h2>Belum ada RAB</h2><p>${escapeHtml(project.name)} · ${escapeHtml(project.location || 'lokasi belum diisi')}</p></div>
      </div>
      ${emptyState(
    'RAB belum dihitung',
    analysis
      ? 'Estimasi biaya belum tersedia. Buat estimasi untuk melihat rincian material dan upah.'
      : 'Jalankan analisis proyek atau buat estimasi RAB langsung dari katalog material.',
    `<div class="btn-row">
          ${analysis ? '' : `<a class="btn btn-secondary" href="/projects/${project.id}">${icon('i-play')} Jalankan analisis</a>`}
          <button class="btn btn-primary" type="button" id="estimate-rab">${icon('i-receipt')} Buat estimasi RAB</button>
        </div>`,
  )}
    </section>
  </div>`;
}

function renderBudgetContent(project: Project, summary: BudgetSummary, analysis: Analysis | null): string {
  const rab = summary.rab as RabEstimate;
  const total = Number(rab.total_estimate) || 0;
  const limit = Number(summary.budget_limit) || 0;
  const utilization = Number(summary.utilization_pct) || 0;
  const over = Boolean(summary.over_budget);
  const optimization = summary.optimization ?? analysis?.optimization ?? null;
  const items = rab.items ?? [];

  return `<div class="page-split">
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Total RAB</h2><p>Estimasi katalog material &amp; upah regional.</p></div>
        <span class="pill tone-${over ? 'danger' : 'success'}">${formatNumber(utilization, 1)}% dari anggaran</span>
      </div>
      <div class="rab-total"><strong>${money(total)}</strong>
        <span class="muted">Luas bangunan ${formatNumber(Number(rab.building_area) || 0)} m²</span></div>
      <div class="meter large"><span style="width:${Math.min(100, utilization)}%"></span></div>
      <div class="rab-meta">
        <span>Batas anggaran ${moneyShort(limit)}</span>
        <span>${over ? `Kelebihan ${moneyShort(total - limit)}` : `Sisa ${moneyShort(Math.max(0, limit - total))}`}</span>
      </div>
      ${breakdownBlock(rab.breakdown, total)}
      <div class="btn-row">
        <button class="btn btn-secondary btn-sm" type="button" id="estimate-rab">${icon('i-receipt')} Hitung ulang</button>
        <button class="btn btn-ghost btn-sm" type="button" id="optimize-rab">${icon('i-sparkles')} Optimasi anggaran</button>
      </div>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Optimasi</h2><p>Budget Optimization Agent.</p></div></div>
      ${optimization ? `
        <p class="insight-line">${icon('i-sparkles')} Potensi penghematan <strong>${moneyShort(optimization.potential_savings)}</strong>
          (${formatNumber(Number(optimization.savings_pct) || 0, 1)}%)</p>
        ${optimization.suggestions?.length ? `<ul class="suggestion-list">${optimization.suggestions.map((item) => `
          <li><strong>${escapeHtml(item.area)}</strong><p>${escapeHtml(item.optimized)}</p>
            <small>${escapeHtml(item.reason || '')} · hemat ${moneyShort(item.savings)}</small></li>`).join('')}</ul>`
    : '<p class="muted">Tidak ada saran penghematan signifikan.</p>'}`
    : `<p class="muted">Optimasi belum dijalankan untuk proyek ini.</p>
        <button class="btn btn-primary btn-block" type="button" id="optimize-rab">${icon('i-sparkles')} Jalankan optimasi</button>`}
    </section>
  </div>

  <section class="card panel" data-anim>
    <div class="panel-head">
      <div><h2>Rincian item</h2><p>${items.length} item · ${escapeHtml(project.name)}</p></div>
      <a class="link-btn" href="/projects/${project.id}?tab=rab">Buka di proyek ${icon('i-arrow-right')}</a>
    </div>
    ${items.length ? `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>Item</th><th>Kategori</th><th class="num">Qty</th><th>Unit</th><th class="num">Harga satuan</th><th class="num">Total</th></tr></thead>
      <tbody>${items.map((item) => `<tr>
        <td>${escapeHtml(item.item)}</td>
        <td><span class="pill tone-neutral">${escapeHtml(item.category)}</span></td>
        <td class="num">${formatNumber(Number(item.quantity) || 0, 2)}</td>
        <td>${escapeHtml(item.unit)}</td>
        <td class="num">${money(item.unit_price)}</td>
        <td class="num"><strong>${money(item.total)}</strong></td>
      </tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="5">Total estimasi</td><td class="num"><strong>${money(total)}</strong></td></tr></tfoot>
    </table></div>` : '<p class="muted">Rincian item tidak tersedia.</p>'}
    ${rab.assumptions?.length ? `<p class="muted small">Asumsi: ${rab.assumptions.map((item) => escapeHtml(item)).join(' · ')}</p>` : ''}
  </section>
  ${glossaryBlock()}`;
}

function breakdownBlock(breakdown: Record<string, number | undefined>, total: number): string {
  const entries = Object.entries(RAB_LABELS)
    .map(([key, label]) => ({ key, label, value: Number(breakdown[key]) || 0 }))
    .filter((item) => item.value > 0);
  if (!entries.length) return '';
  return `<div class="stack" role="img" aria-label="Komposisi RAB">
    ${entries.map((item) => `<span class="stack-seg seg-${item.key}" style="width:${total > 0 ? (item.value / total) * 100 : 0}%" title="${item.label}"></span>`).join('')}
  </div>
  <ul class="legend">${entries.map((item) => `<li><span class="swatch seg-${item.key}"></span> ${item.label} <strong>${moneyShort(item.value)}</strong></li>`).join('')}</ul>`;
}

function bindActions(body: HTMLElement, project: Project): void {
  qs('#estimate-rab', body)?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    setBusy(button, true, 'Menghitung…');
    try {
      const result = await api.estimateBudget(project.id);
      toast(`RAB diperbarui: ${moneyShort(result.total_estimate)}.`, 'success');
      window.location.reload();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menghitung RAB.', 'error');
      setBusy(button, false);
    }
  });

  qs('#optimize-rab', body)?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    setBusy(button, true, 'Mengoptimalkan…');
    try {
      const result = await api.optimizeBudget(project.id);
      toast(result
        ? `Optimasi selesai. Potensi hemat ${moneyShort(result.potential_savings)}.`
        : 'Optimasi selesai tanpa saran penghematan.', 'success');
      window.location.reload();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal mengoptimalkan anggaran.', 'error');
      setBusy(button, false);
    }
  });
}

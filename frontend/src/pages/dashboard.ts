import { api } from '../api.js';
import { updateApprovalBadge, updateNotificationDot, updateQuotaCard } from '../layout.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import type { Analysis, DashboardData, NotificationItem, Project, User } from '../types.js';
import {
  areaOf, emptyState, escapeHtml, formatNumber, icon, moneyShort, qs, relativeTime, skeleton, statusPill,
} from '../utils.js';
import { animateCounters } from '../animations.js';
import {
  emptyProjectCard, pageHeader, projectCard, statCard,
} from '../components/ui.js';

const AGENTS = [
  { name: 'house_planning', label: 'House Planning', desc: 'Zonasi & tata ruang', icon: 'i-plan', tone: 'warning' },
  { name: 'cost_estimation', label: 'Cost Estimation', desc: 'Material & RAB', icon: 'i-receipt', tone: 'info' },
  { name: 'budget_optimization', label: 'Budget Optimization', desc: 'Efisiensi anggaran', icon: 'i-wallet', tone: 'success' },
  { name: 'quality_assurance', label: 'Quality Assurance', desc: 'Kepatuhan & laporan', icon: 'i-check-circle', tone: 'neutral' },
];

export async function renderDashboard(container: HTMLElement, route: RouteInfo, user: User): Promise<void> {
  void route;
  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Workspace',
    title: `Selamat datang, ${user.name.split(' ')[0]}`,
    subtitle: 'Ringkasan proyek, aktivitas agen, dan keputusan yang menunggu.',
    actions: `<a class="btn btn-secondary" href="/projects">${icon('i-folder')} Semua proyek</a>
      <a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  })}
    <section class="hero-panel" data-anim>
      <div>
        <span class="pill tone-warning">Agentic AI · Human-in-the-Loop</span>
        <h2>Rancang rumah yang <em>tumbuh</em> bersama keluargamu.</h2>
        <p>Ceritakan lahan dan anggaranmu. Agen akan menyiapkan zonasi, RAB, optimasi biaya, dan laporan kualitas.</p>
      </div>
      <form class="hero-form" id="hero-form">
        <label class="hero-input">
          ${icon('i-sparkles')}
          <input type="text" id="hero-prompt" placeholder="Lahan 120 m² di Bogor, budget 450 juta" aria-label="Deskripsi lahan dan anggaran" required>
        </label>
        <button class="btn btn-primary" type="submit">Mulai perencanaan ${icon('i-arrow-right')}</button>
      </form>
      <div class="hero-chips">
        <span>Contoh:</span>
        <button type="button" class="chip" data-prompt="Lahan 120 m² di Bogor, budget 450 juta, 3 kamar tidur">Lahan 120 m² · Bogor</button>
        <button type="button" class="chip" data-prompt="Rumah 2 lantai di Bandung, budget 800 juta, gaya minimalis">2 lantai · Bandung</button>
        <button type="button" class="chip" data-prompt="Renovasi rumah 90 m² di Surabaya, budget 250 juta">Renovasi · Surabaya</button>
      </div>
    </section>

    <section id="dash-stats" class="stats-grid">${skeleton(1)}</section>
    <section class="split-grid" id="dash-main">${skeleton(2)}</section>
    <section class="split-grid" id="dash-secondary">${skeleton(2)}</section>`;

  bindHero(container);

  try {
    const [dashboard, projectsResponse, notifications] = await Promise.all([
      api.dashboard(),
      api.listProjects({ limit: 6 }),
      api.notifications({ limit: 6 }),
    ]);

    const projects = projectsResponse.items;
    const latest = dashboard.latest_project_id
      ? projects.find((project) => project.id === dashboard.latest_project_id)
      : projects[0];
    let analysis: Analysis | null = null;
    if (latest) {
      analysis = await api.getAnalysis(latest.id).catch(() => null);
    }

    updateQuotaCard(dashboard.analyses, dashboard.pending_approvals);
    updateApprovalBadge(dashboard.pending_approvals);
    updateNotificationDot(dashboard.unread_notifications);

    renderStats(container, dashboard);
    renderMain(container, projects, notifications.items, analysis, latest);
    renderSecondary(container, analysis, dashboard, notifications.items);
    animateCounters(container);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat dashboard.';
    const target = qs('#dash-main', container);
    if (target) {
      target.innerHTML = `<div class="card span-2">${emptyState('Dashboard gagal dimuat', message)}</div>`;
    }
  }
}

function bindHero(container: HTMLElement): void {
  const form = qs<HTMLFormElement>('#hero-form', container);
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = qs<HTMLInputElement>('#hero-prompt', container)?.value.trim() ?? '';
    if (!value) return;
    navigate(`/projects/new?prefill=${encodeURIComponent(value)}`);
  });
  container.querySelectorAll<HTMLButtonElement>('[data-prompt]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const input = qs<HTMLInputElement>('#hero-prompt', container);
      if (input) { input.value = chip.dataset.prompt ?? ''; input.focus(); }
    });
  });
}

function renderStats(container: HTMLElement, dashboard: DashboardData): void {
  const stats = qs('#dash-stats', container);
  if (!stats) return;
  stats.innerHTML = [
    statCard({ label: 'Proyek terdaftar', value: String(dashboard.projects), hint: `${dashboard.analyses} analisis`, icon: 'i-folder', tone: 'warning', countTo: dashboard.projects }),
    statCard({ label: 'Total anggaran', value: moneyShort(dashboard.total_budget), hint: 'batas anggaran', icon: 'i-money', tone: 'info' }),
    statCard({ label: 'Rata-rata progres', value: `${formatNumber(dashboard.avg_progress, 1)}%`, hint: `${dashboard.tool_calls} tool call`, icon: 'i-building', tone: 'success' }),
    statCard({ label: 'Menunggu approval', value: String(dashboard.pending_approvals), hint: dashboard.pending_approvals ? 'perlu keputusan' : 'semua bersih', icon: 'i-check-circle', tone: dashboard.pending_approvals ? 'danger' : 'neutral', countTo: dashboard.pending_approvals }),
  ].join('');
}

function renderMain(container: HTMLElement, projects: Project[], notifications: NotificationItem[], analysis: Analysis | null, latest?: Project): void {
  const main = qs('#dash-main', container);
  if (!main) return;

  const projectMarkup = projects.length
    ? projects.slice(0, 3).map(projectCard).join('')
    : emptyState('Belum ada proyek', 'Buat proyek pertamamu untuk memulai analisis.', `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`);

  main.innerHTML = `
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Proyek terbaru</h2><p>Pantau proyek yang sedang berjalan.</p></div>
        <a class="link-btn" href="/projects">Semua proyek ${icon('i-arrow-right')}</a>
      </div>
      <div class="project-mini-grid">${projectMarkup}${projects.length ? emptyProjectCard() : ''}</div>
    </section>
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Aktivitas terbaru</h2><p>Jejak eksekusi dan keputusan.</p></div>
        <a class="link-btn" href="/agents">AI Agents ${icon('i-arrow-right')}</a>
      </div>
      ${notifications.length ? `<ul class="feed">${notifications.map((item) => feedItem(item)).join('')}</ul>`
    : `<div class="panel-empty">${emptyState('Belum ada aktivitas', 'Jalankan analisis pertama untuk melihat jejak agen.')}</div>`}
      ${latest && analysis?.status === 'waiting_approval' ? `<a class="inline-alert" href="/agents?filter=pending">${icon('i-alert')} Analisis “${escapeHtml(latest.name)}” menunggu approval.</a>` : ''}
    </section>`;
}

function feedItem(item: NotificationItem): string {
  const tone = /approval|revisi/i.test(item.title) ? 'warning'
    : /selesai|disetujui/i.test(item.title) ? 'success' : 'info';
  const iconName = tone === 'warning' ? 'i-alert' : tone === 'success' ? 'i-check' : 'i-bot';
  return `<li>
    <span class="feed-icon tone-${tone}">${icon(iconName)}</span>
    <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message || '')}</p><small>${relativeTime(item.created_at)}</small></div>
  </li>`;
}

function renderSecondary(container: HTMLElement, analysis: Analysis | null, dashboard: DashboardData, notifications: NotificationItem[]): void {
  void notifications;
  const secondary = qs('#dash-secondary', container);
  if (!secondary) return;

  const agents = AGENTS.map((agent) => {
    const execution = analysis?.agents.find((item) => item.agent_name === agent.name);
    const status = execution?.status ?? 'idle';
    const progress = status === 'completed' ? 100 : execution?.progress ?? 0;
    return `<li class="agent-row">
      <span class="agent-icon tone-${agent.tone}">${icon(agent.icon)}</span>
      <div class="agent-info">
        <div class="agent-line"><strong>${agent.label}</strong><span class="status-dot status-${status}" title="${escapeHtml(status)}"></span></div>
        <p>${agent.desc}${execution?.mode === 'llm' ? ' · LLM' : execution ? ' · deterministik' : ''}</p>
        <div class="meter small"><span style="width:${progress}%"></span></div>
      </div>
      <span class="agent-pct">${progress}%</span>
    </li>`;
  }).join('');

  const rab = analysis?.rab_estimate;
  const total = Number(rab?.total_estimate) || 0;
  const projectBudget = dashboard.total_budget;
  const utilization = projectBudget > 0 ? Math.round((total / projectBudget) * 100) : 0;
  const savings = Number(analysis?.optimization?.potential_savings) || 0;

  secondary.innerHTML = `
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Pipeline agen</h2><p>${analysis ? `Analisis #${analysis.id} · ${escapeHtml(analysis.status)}` : 'Orkestrasi 4 agen spesialis'}</p></div>
        ${analysis ? statusPill(analysis.status) : '<span class="pill tone-success">Siaga</span>'}
      </div>
      ${analysis ? `<ul class="agent-list">${agents}</ul>` : `<div class="panel-empty">${emptyState('Belum ada eksekusi agen', 'Buka proyek lalu jalankan analisis untuk melihat status agen.')}</div>`}
    </section>
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Ringkasan RAB</h2><p>${analysis?.rab_estimate ? `Estimasi ${moneyShort(total)}` : 'Belum ada RAB'}</p></div>
        <a class="link-btn" href="/budget">Buka RAB ${icon('i-arrow-right')}</a>
      </div>
      ${rab ? `
        <div class="rab-hero">
          <strong>${moneyShort(total)}</strong>
          <span class="pill tone-${utilization > 100 ? 'danger' : 'success'}">${utilization}% dari total anggaran</span>
        </div>
        ${breakdownBars(rab.breakdown, total)}
        ${savings > 0 ? `<p class="insight-line">${icon('i-sparkles')} Potensi penghematan <strong>${moneyShort(savings)}</strong></p>` : ''}`
    : `<div class="panel-empty">${emptyState('Belum ada RAB', 'Jalankan analisis untuk menghitung estimasi biaya.')}</div>`}
    </section>`;
}

const LABELS: Record<string, string> = { struktur: 'Struktur', finishing: 'Finishing', atap: 'Atap', mep: 'MEP', kontingensi: 'Kontingensi' };

function breakdownBars(breakdown: Record<string, number | undefined>, total: number): string {
  return `<div class="stack" role="img" aria-label="Komposisi RAB">
    ${Object.entries(LABELS).map(([key, label]) => {
    const value = Number(breakdown[key]) || 0;
    const width = total > 0 ? (value / total) * 100 : 0;
    return width > 0 ? `<span class="stack-seg seg-${key}" style="width:${width}%" title="${label} ${Math.round(width)}%"></span>` : '';
  }).join('')}
  </div>
  <ul class="legend">
    ${Object.entries(LABELS).map(([key, label]) => {
    const value = Number(breakdown[key]) || 0;
    return value > 0 ? `<li><span class="swatch seg-${key}"></span> ${label} <strong>${moneyShort(value)}</strong></li>` : '';
  }).join('')}
  </ul>`;
}

export function dashboardArea(project: Project): string {
  const area = areaOf(project);
  return area ? `${formatNumber(area)} m²` : '';
}

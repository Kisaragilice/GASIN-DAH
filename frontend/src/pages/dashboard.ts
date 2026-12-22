import { api } from '../api.js';
import { updateApprovalBadge, updateNotificationDot, updateQuotaCard } from '../layout.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import type {
  Analysis, DashboardData, NotificationItem, Project, ProjectStatus, User,
} from '../types.js';
import {
  areaOf, emptyState, escapeHtml, formatNumber, icon, moneyShort, qs, relativeTime,
  skeleton, statusPill,
} from '../utils.js';
import { animateCounters, animatePage } from '../animations.js';
import { pageHeader } from '../components/ui.js';

const AGENTS = [
  { name: 'house_planning', label: 'House Planning', desc: 'Zonasi & tata ruang', icon: 'i-plan', tone: 'warning' },
  { name: 'cost_estimation', label: 'Cost Estimation', desc: 'Material & RAB', icon: 'i-receipt', tone: 'info' },
  { name: 'budget_optimization', label: 'Budget Optimization', desc: 'Efisiensi anggaran', icon: 'i-wallet', tone: 'success' },
  { name: 'quality_assurance', label: 'Quality Assurance', desc: 'Kepatuhan & laporan', icon: 'i-check-circle', tone: 'neutral' },
];

const RAB_LABELS: Record<string, string> = {
  struktur: 'Struktur', finishing: 'Finishing', atap: 'Atap', mep: 'MEP', kontingensi: 'Kontingensi',
};

const CLOSED_STATUS: ProjectStatus[] = ['completed', 'archived'];

interface AttentionItem {
  tone: 'warning' | 'danger' | 'info' | 'success';
  icon: string;
  title: string;
  detail: string;
  href: string;
}

export async function renderDashboard(container: HTMLElement, route: RouteInfo, user: User): Promise<void> {
  void route;
  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Control room',
    title: `Selamat datang, ${user.name.split(' ')[0]}`,
    subtitle: 'Status proyek, kendali anggaran, dan keputusan yang menunggu.',
    actions: `<a class="btn btn-secondary" href="/projects">${icon('i-folder')} Semua proyek</a>
      <a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  })}
    <section class="dash-command" data-anim>
      <div class="dash-command-status" id="dash-status">
        <span class="dash-pulse" aria-hidden="true"></span>
        <div><strong>Memuat status workspace…</strong><p>Menyiapkan ringkasan proyek dan aktivitas agen.</p></div>
      </div>
      <form class="dash-quick" id="hero-form">
        <label class="dash-quick-input">
          ${icon('i-sparkles')}
          <input type="text" id="hero-prompt" placeholder="Rumah 2 lantai 10x12 di Bogor, 3 kamar tidur, material premium" aria-label="Ceritakan rencana bangunanmu" required>
        </label>
        <button class="btn btn-primary" type="submit">Susun form ${icon('i-arrow-right')}</button>
      </form>
    </section>

    <section id="dash-rail" class="dash-rail" aria-label="Ringkasan workspace">${skeleton(1)}</section>
    <div class="dash-grid" id="dash-grid">
      <div class="dash-col">
        <section class="card panel" id="dash-projects" data-anim>${skeleton(2)}</section>
        <section class="card panel" id="dash-activity" data-anim>${skeleton(2)}</section>
      </div>
      <div class="dash-col">
        <section class="card panel" id="dash-attention" data-anim>${skeleton(2)}</section>
        <section class="card panel" id="dash-budget" data-anim>${skeleton(2)}</section>
        <section class="card panel" id="dash-agents" data-anim>${skeleton(2)}</section>
      </div>
    </div>`;

  bindQuickStart(container);

  try {
    const [dashboard, projectsResponse, notifications] = await Promise.all([
      api.dashboard(),
      api.listProjects({ limit: 8 }),
      api.notifications({ limit: 6 }),
    ]);

    const projects = projectsResponse.items;
    const latest = (dashboard.latest_project_id
      ? projects.find((project) => project.id === dashboard.latest_project_id)
      : undefined) ?? projects[0] ?? null;
    const analysis = latest ? await api.getAnalysis(latest.id).catch(() => null) : null;

    updateQuotaCard(dashboard.analyses, dashboard.pending_approvals);
    updateApprovalBadge(dashboard.pending_approvals);
    updateNotificationDot(dashboard.unread_notifications);

    renderStatus(container, dashboard, projects, analysis, latest);
    renderRail(container, dashboard, analysis);
    renderProjects(container, projects);
    renderAttention(container, dashboard, projects, analysis, latest);
    renderBudget(container, analysis, latest);
    renderAgents(container, analysis);
    renderActivity(container, notifications.items, dashboard);

    animatePage(container);
    animateCounters(container);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memuat dashboard.';
    const target = qs('#dash-projects', container);
    if (target) target.innerHTML = emptyState('Dashboard gagal dimuat', message);
    const status = qs('#dash-status', container);
    if (status) status.innerHTML = `<div><strong>Status tidak tersedia</strong><p>${escapeHtml(message)}</p></div>`;
  }
}

function bindQuickStart(container: HTMLElement): void {
  const form = qs<HTMLFormElement>('#hero-form', container);
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = qs<HTMLInputElement>('#hero-prompt', container)?.value.trim() ?? '';
    if (!value) return;
    navigate(`/projects/new?prefill=${encodeURIComponent(value)}`);
  });
}

/* ----------------------------- Status & metrics ----------------------------- */

function activeProjects(projects: Project[]): Project[] {
  return projects.filter((project) => !CLOSED_STATUS.includes(project.status));
}

function renderStatus(
  container: HTMLElement,
  dashboard: DashboardData,
  projects: Project[],
  analysis: Analysis | null,
  latest: Project | null,
): void {
  const status = qs('#dash-status', container);
  if (!status) return;

  const active = activeProjects(projects).length;
  const running = Boolean(analysis && ['queued', 'running'].includes(analysis.status));
  const parts: string[] = [];
  parts.push(`${active} proyek aktif`);
  if (running && analysis) parts.push(`analisis berjalan ${analysis.progress}%`);
  parts.push(dashboard.pending_approvals
    ? `${dashboard.pending_approvals} persetujuan menunggu`
    : 'tidak ada persetujuan tertunda');
  if (latest) parts.push(`fokus: ${latest.name}`);

  const tone = running ? 'warning' : dashboard.pending_approvals ? 'danger' : 'success';
  status.innerHTML = `
    <span class="dash-pulse tone-${tone}" aria-hidden="true"></span>
    <div>
      <strong>${dashboard.pending_approvals ? 'Ada keputusan yang menunggu' : running ? 'Agen sedang bekerja' : 'Workspace dalam kondisi baik'}</strong>
      <p>${escapeHtml(parts.join(' · '))}</p>
    </div>`;
}

function renderRail(container: HTMLElement, dashboard: DashboardData, analysis: Analysis | null): void {
  const rail = qs('#dash-rail', container);
  if (!rail) return;
  const rabTotal = Number(analysis?.rab_estimate?.total_estimate) || 0;
  const metrics = [
    {
      icon: 'i-folder', tone: 'warning', value: String(dashboard.projects), label: 'Proyek terdaftar', hint: `${dashboard.analyses} analisis`,
    },
    {
      icon: 'i-building', tone: 'success', value: `${formatNumber(dashboard.avg_progress, 1)}%`, label: 'Rata-rata progres', hint: `${dashboard.tool_calls} tool call`,
    },
    {
      icon: 'i-check-circle', tone: dashboard.pending_approvals ? 'danger' : 'neutral', value: String(dashboard.pending_approvals), label: 'Persetujuan tertunda', hint: dashboard.pending_approvals ? 'perlu keputusan' : 'bersih',
    },
    {
      icon: 'i-receipt', tone: 'info', value: rabTotal ? moneyShort(rabTotal) : '—', label: 'RAB analisis terbaru', hint: analysis ? `analisis #${analysis.id}` : 'belum ada',
    },
  ];
  rail.innerHTML = metrics.map((metric) => `
    <article class="dash-metric">
      <span class="dash-metric-icon tone-${metric.tone}">${icon(metric.icon)}</span>
      <div class="dash-metric-body">
        <strong>${escapeHtml(metric.value)}</strong>
        <span>${escapeHtml(metric.label)}</span>
      </div>
      <span class="dash-metric-hint">${escapeHtml(metric.hint)}</span>
    </article>`).join('');
}

/* ----------------------------- Projects ----------------------------- */

function renderProjects(container: HTMLElement, projects: Project[]): void {
  const panel = qs('#dash-projects', container);
  if (!panel) return;
  const active = activeProjects(projects).slice(0, 4);

  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Proyek aktif</h2><p>Proyek yang masih berjalan atau menunggu keputusan.</p></div>
      <a class="link-btn" href="/projects">Semua proyek ${icon('i-arrow-right')}</a>
    </div>
    ${active.length
    ? `<div class="dash-project-list">${active.map(projectRow).join('')}</div>`
    : emptyState('Belum ada proyek aktif', 'Buat proyek pertamamu untuk memulai analisis.', `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`)}`;
}

function projectRow(project: Project): string {
  const area = areaOf(project);
  const progress = Math.max(0, Math.min(100, Number(project.progress) || 0));
  return `<a class="dash-project" href="/projects/${project.id}">
    <div class="dash-project-main">
      <div class="dash-project-title">
        <strong>${escapeHtml(project.name)}</strong>
        ${statusPill(project.status)}
      </div>
      <p>${icon('i-pin')} ${escapeHtml(project.location || 'Lokasi belum diisi')}${area ? ` · ${formatNumber(area)} m²` : ''}</p>
      <div class="meter small" aria-label="Progres ${progress}%"><span style="width:${progress}%"></span></div>
    </div>
    <div class="dash-project-side">
      <span class="dash-project-budget">${moneyShort(project.budget_limit)}</span>
      <span class="dash-project-progress">${progress}%</span>
    </div>
    <span class="dash-project-chevron">${icon('i-chev-right')}</span>
  </a>`;
}

/* ----------------------------- Attention ----------------------------- */

function buildAttention(
  dashboard: DashboardData,
  projects: Project[],
  analysis: Analysis | null,
  latest: Project | null,
): AttentionItem[] {
  const items: AttentionItem[] = [];

  if (dashboard.pending_approvals > 0) {
    items.push({
      tone: 'warning', icon: 'i-check-circle',
      title: `${dashboard.pending_approvals} persetujuan menunggu`,
      detail: 'Agen menahan eksekusi sampai keputusanmu dicatat.',
      href: '/agents?filter=pending',
    });
  }

  const waiting = dashboard.recent_analyses.find((item) => item.status === 'waiting_approval');
  if (waiting && dashboard.pending_approvals === 0) {
    items.push({
      tone: 'warning', icon: 'i-clock',
      title: `Analisis “${waiting.project_name}” menunggu tinjauan`,
      detail: 'Buka detail proyek untuk memeriksa hasil dan persetujuan.',
      href: `/projects/${waiting.project_id}?tab=ai`,
    });
  }

  const failed = projects.find((project) => project.status === 'failed');
  if (failed) {
    items.push({
      tone: 'danger', icon: 'i-alert',
      title: `Proyek “${failed.name}” gagal dianalisis`,
      detail: 'Periksa jejak agen dan jalankan ulang analisis.',
      href: `/projects/${failed.id}?tab=ai`,
    });
  }

  const unanalyzed = projects.find((project) => !project.latest_analysis_id && project.status !== 'archived');
  if (unanalyzed) {
    items.push({
      tone: 'info', icon: 'i-play',
      title: `“${unanalyzed.name}” belum dianalisis`,
      detail: 'Jalankan empat agen untuk mendapatkan zonasi dan RAB.',
      href: `/projects/${unanalyzed.id}`,
    });
  }

  if (analysis && latest) {
    const total = Number(analysis.rab_estimate?.total_estimate) || 0;
    const limit = Number(latest.budget_limit) || 0;
    if (limit > 0 && total > limit) {
      items.push({
        tone: 'danger', icon: 'i-money',
        title: `RAB ${moneyShort(total)} melebihi anggaran`,
        detail: `Kelebihan ${moneyShort(total - limit)} pada “${latest.name}”. Tinjau optimasi.`,
        href: `/projects/${latest.id}?tab=rab`,
      });
    }
  }

  if (dashboard.unread_notifications > 0) {
    items.push({
      tone: 'info', icon: 'i-bell',
      title: `${dashboard.unread_notifications} notifikasi belum dibaca`,
      detail: 'Aktivitas agen dan hasil analisis menunggu ditinjau.',
      href: '/agents',
    });
  }

  return items.slice(0, 4);
}

function renderAttention(
  container: HTMLElement,
  dashboard: DashboardData,
  projects: Project[],
  analysis: Analysis | null,
  latest: Project | null,
): void {
  const panel = qs('#dash-attention', container);
  if (!panel) return;
  const items = buildAttention(dashboard, projects, analysis, latest);

  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Butuh perhatian</h2><p>Hal yang menghambat atau butuh keputusan.</p></div>
      ${items.length ? `<span class="pill tone-warning">${items.length} item</span>` : '<span class="pill tone-success">Bersih</span>'}
    </div>
    ${items.length
    ? `<div class="dash-attention-list">${items.map((item) => `
        <a class="dash-attention-item" href="${item.href}">
          <span class="dash-attention-icon tone-${item.tone}">${icon(item.icon)}</span>
          <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.detail)}</p></div>
          ${icon('i-chev-right')}
        </a>`).join('')}</div>`
    : `<div class="dash-clear">${icon('i-check-circle')} <div><strong>Tidak ada hal mendesak</strong><p>Semua persetujuan dan analisis dalam status terkendali.</p></div></div>`}`;
}

/* ----------------------------- Budget ----------------------------- */

function renderBudget(container: HTMLElement, analysis: Analysis | null, latest: Project | null): void {
  const panel = qs('#dash-budget', container);
  if (!panel) return;

  const rab = analysis?.rab_estimate;
  const total = Number(rab?.total_estimate) || 0;
  const limit = Number(latest?.budget_limit) || 0;
  const utilization = limit > 0 ? (total / limit) * 100 : null;
  const over = utilization !== null && utilization > 100;
  const savings = Number(analysis?.optimization?.potential_savings) || 0;

  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Kendali anggaran</h2><p>${latest ? escapeHtml(latest.name) : 'Belum ada proyek'}</p></div>
      <a class="link-btn" href="/budget">RAB ${icon('i-arrow-right')}</a>
    </div>
    ${rab ? `
      <div class="dash-budget-head">
        <strong>${moneyShort(total)}</strong>
        <span class="pill tone-${over ? 'danger' : 'success'}">${utilization !== null ? `${formatNumber(utilization, 1)}% dari anggaran` : 'tanpa batas'}</span>
      </div>
      <div class="meter large" aria-label="Pemakaian anggaran"><span style="width:${Math.min(100, utilization ?? 0)}%"></span></div>
      <div class="dash-budget-meta">
        <span>Batas ${moneyShort(limit)}</span>
        <span>${over ? `Kelebihan ${moneyShort(total - limit)}` : limit ? `Sisa ${moneyShort(Math.max(0, limit - total))}` : '—'}</span>
      </div>
      ${breakdownBars(rab.breakdown, total)}
      ${savings > 0 ? `<p class="insight-line">${icon('i-sparkles')} Potensi penghematan <strong>${moneyShort(savings)}</strong></p>` : ''}`
    : `<div class="panel-empty">${emptyState('Belum ada RAB', 'Jalankan analisis untuk menghitung estimasi biaya dan melihat kendali anggaran.', `<a class="btn btn-secondary" href="${latest ? `/projects/${latest.id}` : '/projects'}">${icon('i-play')} Buka proyek</a>`)}</div>`}`;
}

function breakdownBars(breakdown: Record<string, number | undefined>, total: number): string {
  const entries = Object.entries(RAB_LABELS)
    .map(([key, label]) => ({ key, label, value: Number(breakdown[key]) || 0 }))
    .filter((item) => item.value > 0);
  if (!entries.length) return '';
  return `<div class="stack" role="img" aria-label="Komposisi RAB">
    ${entries.map((item) => `<span class="stack-seg seg-${item.key}" style="width:${total > 0 ? (item.value / total) * 100 : 0}%" title="${item.label} ${Math.round((item.value / total) * 100)}%"></span>`).join('')}
  </div>
  <ul class="legend">${entries.map((item) => `<li><span class="swatch seg-${item.key}"></span> ${item.label} <strong>${moneyShort(item.value)}</strong></li>`).join('')}</ul>`;
}

/* ----------------------------- Agents ----------------------------- */

function renderAgents(container: HTMLElement, analysis: Analysis | null): void {
  const panel = qs('#dash-agents', container);
  if (!panel) return;

  const rows = AGENTS.map((agent) => {
    const execution = analysis?.agents.find((item) => item.agent_name === agent.name);
    const state = execution?.status ?? 'idle';
    const progress = state === 'completed' ? 100 : execution?.progress ?? 0;
    return `<li class="agent-row">
      <span class="agent-icon tone-${agent.tone}">${icon(agent.icon)}</span>
      <div class="agent-info">
        <div class="agent-line"><strong>${agent.label}</strong><span class="status-dot status-${escapeHtml(state)}" title="${escapeHtml(state)}"></span></div>
        <p>${agent.desc}${execution?.mode === 'llm' ? ' · dengan penjelasan AI' : execution ? ' · hitung otomatis' : ''}</p>
        <div class="meter small"><span style="width:${progress}%"></span></div>
      </div>
      <span class="agent-pct">${progress}%</span>
    </li>`;
  }).join('');

  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Pipeline agen</h2><p>${analysis ? `Analisis #${analysis.id} · ${escapeHtml(analysis.status)}` : '4 agen AI bekerja berurutan'}</p></div>
      ${analysis ? statusPill(analysis.status) : '<span class="pill tone-success">Siaga</span>'}
    </div>
    ${analysis
    ? `<ul class="agent-list compact">${rows}</ul>`
    : `<div class="panel-empty">${emptyState('Belum ada eksekusi agen', 'Buka proyek lalu jalankan analisis untuk melihat status setiap agen.')}</div>`}`;
}

/* ----------------------------- Activity ----------------------------- */

function renderActivity(container: HTMLElement, notifications: NotificationItem[], dashboard: DashboardData): void {
  const panel = qs('#dash-activity', container);
  if (!panel) return;

  const waiting = dashboard.recent_analyses.filter((item) => item.status === 'waiting_approval').length;
  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Aktivitas terbaru</h2><p>Jejak eksekusi agen dan keputusan.</p></div>
      <a class="link-btn" href="/agents">Agen AI ${icon('i-arrow-right')}</a>
    </div>
    ${notifications.length
    ? `<ul class="feed compact">${notifications.map((item) => feedItem(item)).join('')}</ul>`
    : `<div class="panel-empty">${emptyState('Belum ada aktivitas', 'Jalankan analisis pertama untuk melihat jejak agen.')}</div>`}
    ${waiting ? `<a class="inline-alert" href="/agents?filter=pending">${icon('i-alert')} ${waiting} analisis menunggu persetujuan.</a>` : ''}`;
}

function feedItem(item: NotificationItem): string {
  const tone = /approval|persetujuan|revisi/i.test(item.title) ? 'warning'
    : /selesai|disetujui/i.test(item.title) ? 'success' : 'info';
  const iconName = tone === 'warning' ? 'i-alert' : tone === 'success' ? 'i-check' : 'i-bot';
  return `<li>
    <span class="feed-icon tone-${tone}">${icon(iconName)}</span>
    <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message || '')}</p><small>${relativeTime(item.created_at)}</small></div>
  </li>`;
}

export function dashboardArea(project: Project): string {
  const area = areaOf(project);
  return area ? `${formatNumber(area)} m²` : '';
}

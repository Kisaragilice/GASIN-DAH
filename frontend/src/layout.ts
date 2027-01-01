import { api, clearSession } from './api.js';
import type { NotificationItem, User } from './types.js';
import type { RouteInfo, RouteName } from './router.js';
import { navigate } from './router.js';
import {
  escapeHtml, icon, qs, qsa, relativeTime, toast,
} from './utils.js';
import { brandMarkup } from './components/brand.js';
import { avatarMarkup } from './components/avatar.js';
import { startAnalysisBar, stopAnalysisBar } from './components/analysis-bar.js';
import { stopHeartbeat } from './state/presence.js';

interface NavItem {
  route: RouteName;
  href: string;
  label: string;
  icon: string;
  badge?: string;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Workspace',
    items: [
      { route: 'dashboard', href: '/dashboard', label: 'Dashboard', icon: 'i-grid' },
      { route: 'projects', href: '/projects', label: 'Proyek', icon: 'i-folder' },
      { route: 'agents', href: '/agents', label: 'Agen AI', icon: 'i-bot', badge: '4' },
    ],
  },
  {
    label: 'Perencanaan',
    items: [
      { route: 'planning', href: '/planning', label: 'Perencanaan', icon: 'i-plan' },
      { route: 'budget', href: '/budget', label: 'Budget & RAB', icon: 'i-wallet' },
      { route: 'timeline', href: '/timeline', label: 'Timeline', icon: 'i-calendar' },
    ],
  },
  {
    label: 'Akun',
    items: [
      { route: 'settings', href: '/settings', label: 'Pengaturan', icon: 'i-settings' },
    ],
  },
];

const ROUTE_LABEL: Record<RouteName, string> = {
  landing: 'Beranda',
  login: 'Masuk',
  dashboard: 'Dashboard',
  projects: 'Proyek',
  'project-new': 'Proyek Baru',
  'project-detail': 'Proyek',
  agents: 'Agen AI',
  planning: 'Perencanaan',
  budget: 'Budget & RAB',
  timeline: 'Timeline',
  settings: 'Pengaturan',
  admin: 'Monitoring Admin',
  'not-found': 'Tidak ditemukan',
};

let shellUser: User | null = null;
let notifOpen = false;
let userMenuOpen = false;

function navMarkup(user: User): string {
  const groups = NAV_GROUPS.map((group) => ({
    ...group,
    items: [...group.items],
  }));
  // Menu admin hanya dirender untuk peran admin; backend tetap menolak
  // akses non-admin di setiap endpoint /api/admin.
  if (user.role === 'admin') {
    groups[groups.length - 1].items.push({
      route: 'admin', href: '/admin', label: 'Monitoring Admin', icon: 'i-shield',
    });
  }
  return groups.map((group) => `
    <div class="nav-group">
      <p class="nav-label">${escapeHtml(group.label)}</p>
      ${group.items.map((item) => `
        <a class="nav-item" href="${item.href}" data-nav="${item.route}">
          ${icon(item.icon)}
          <span>${escapeHtml(item.label)}</span>
          ${item.badge ? `<span class="nav-badge">${escapeHtml(item.badge)}</span>` : ''}
        </a>`).join('')}
    </div>`).join('');
}

export function mountShell(user: User): void {
  shellUser = user;
  if (qs('.app-shell')) return;
  const root = qs('#app');
  if (!root) return;

  root.innerHTML = `
    <div class="app-shell">
      <div class="drawer-scrim" data-drawer-close aria-hidden="true"></div>
      <aside class="sidebar" id="sidebar" aria-label="Navigasi aplikasi">
        <div class="sidebar-head">
          ${brandMarkup({ tone: 'dark', label: 'Rumah Tumbuh', subtitle: 'AI Workspace', className: 'sidebar-brand' })}
          <button type="button" class="icon-btn sidebar-close" data-drawer-close aria-label="Tutup menu">${icon('i-x')}</button>
        </div>
        <nav class="nav" aria-label="Navigasi utama">${navMarkup(user)}</nav>
        <div class="sidebar-foot">
          <div class="sidebar-card">
            <span class="sidebar-card-head">${icon('i-sparkles')} Kuota AI harian</span>
            <strong id="quota-text">—</strong>
            <div class="meter"><span id="quota-fill" style="width:0%"></span></div>
          </div>
          <div class="sidebar-note">Rumah Tumbuh AI</div>
        </div>
      </aside>

      <div class="main">
        <header class="topbar">
          <button type="button" class="icon-btn menu-btn" id="drawer-toggle" aria-label="Buka menu navigasi" aria-expanded="false" aria-controls="sidebar">${icon('i-menu')}</button>
          <nav class="breadcrumb" aria-label="Breadcrumb">
            <a href="/dashboard">Workspace</a>
            ${icon('i-chev-right', 'icon icon-sm')}
            <strong id="crumb-current">Dashboard</strong>
          </nav>
          <form class="topbar-search" id="global-search" role="search">
            ${icon('i-search')}
            <input type="search" id="global-search-input" placeholder="Cari proyek atau lokasi…" aria-label="Cari proyek">
          </form>
          <div class="topbar-actions">
            <a class="btn btn-ghost btn-sm approval-link" href="/agents?filter=pending" id="approval-link">
              ${icon('i-check-circle')} <span>Persetujuan</span>
              <span class="count-dot" id="approval-count" hidden>0</span>
            </a>
            <button type="button" class="icon-btn has-dot" id="notif-btn" aria-label="Notifikasi" aria-expanded="false" aria-haspopup="dialog">${icon('i-bell')}</button>
            <a class="btn btn-primary btn-sm" href="/projects/new">${icon('i-plus')} Proyek baru</a>
            <button type="button" class="user-chip" id="user-menu-btn" aria-label="Menu akun" aria-expanded="false">
              ${avatarMarkup(user)}
              <span class="user-chip-text"><strong data-user-name>${escapeHtml(user.name)}</strong><small data-user-level>${escapeHtml(user.level || user.role)}</small></span>
              ${icon('i-chev-down', 'icon icon-sm')}
            </button>
          </div>
          <div class="popover" id="notif-panel" hidden role="dialog" aria-label="Notifikasi"></div>
          <div class="popover popover-user" id="user-panel" hidden>
            <div class="popover-user-head">
              ${avatarMarkup(user)}
              <div><strong data-user-name>${escapeHtml(user.name)}</strong><small data-user-email>${escapeHtml(user.email)}</small></div>
            </div>
            <a href="/settings" class="popover-item">${icon('i-user')} Profil & pengaturan</a>
            <button type="button" class="popover-item" id="logout-btn">${icon('i-logout')} Keluar</button>
          </div>
        </header>

        <main class="view" id="view" tabindex="-1"></main>

        <footer class="footer">
          <span>© 2026 Rumah Tumbuh AI</span>
          <a href="https://github.com/Kisaragilice/GASIN-DAH" target="_blank" rel="noopener noreferrer">GitHub ${icon('i-arrow-right', 'icon icon-sm')}</a>
        </footer>
      </div>
    </div>
    <div id="analysis-bar" class="analysis-bar" role="status" aria-live="polite" hidden></div>`;

  bindShellEvents();
  void refreshQuota();
  // Lanjutkan pemantauan analisis yang mungkin sudah berjalan sebelum
  // halaman dimuat/refresh.
  startAnalysisBar();
}

async function refreshQuota(): Promise<void> {
  try {
    const dashboard = await api.dashboard();
    updateQuotaCard(dashboard.analyses, dashboard.pending_approvals);
    updateApprovalBadge(dashboard.pending_approvals);
    updateNotificationDot(dashboard.unread_notifications);
  } catch {
    // Sidebar tetap menampilkan status netral bila ringkasan tidak tersedia.
  }
  try {
    const usage = await api.aiUsage();
    updateAiQuotaCard(usage.quota, usage.queue.mine);
  } catch {
    // Kuota AI mungkin gagal dimuat; biarkan teks default.
  }
}

export function updateAiQuotaCard(quota: {
  used: number; limit: number; remaining: number | null; unlimited: boolean;
}, mine?: { active: number; pending: number; position: number | null }): void {
  const text = qs('#quota-text');
  const fill = qs('#quota-fill');
  const queueNote = mine && (mine.active > 0 || mine.pending > 0)
    ? ` · ${mine.active > 0 ? '1 berjalan' : `${mine.pending} antre${mine.position ? ` #${mine.position}` : ''}`}`
    : '';
  if (quota.unlimited) {
    if (text) text.textContent = `${quota.used} permintaan AI · tanpa batas${queueNote}`;
    if (fill) fill.style.width = '100%';
    return;
  }
  if (text) text.textContent = `${quota.used}/${quota.limit} permintaan AI hari ini${queueNote}`;
  if (fill) fill.style.width = `${Math.min(100, Math.round((quota.used / Math.max(1, quota.limit)) * 100))}%`;
}

export function updateShell(route: RouteInfo, user: User, crumb?: string): void {
  shellUser = user;
  const label = crumb || ROUTE_LABEL[route.name];
  const crumbNode = qs('#crumb-current');
  if (crumbNode) crumbNode.textContent = label;
  document.title = `${label} · Rumah Tumbuh AI`;

  qsa<HTMLAnchorElement>('[data-nav]').forEach((link) => {
    const active = link.dataset.nav === route.name
      || (route.name === 'project-detail' && link.dataset.nav === 'projects')
      || (route.name === 'project-new' && link.dataset.nav === 'projects');
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  syncShellUser(user);
  closeDrawer();
}

/** Perbarui avatar/nama di seluruh shell tanpa memuat ulang halaman. */
export function syncShellUser(user: User): void {
  shellUser = user;
  qsa('[data-avatar]').forEach((node) => {
    const container = document.createElement('span');
    container.innerHTML = avatarMarkup(user);
    const next = container.firstElementChild;
    if (next) node.replaceWith(next);
  });
  qsa('[data-user-name]').forEach((node) => { node.textContent = user.name; });
  qsa('[data-user-level]').forEach((node) => { node.textContent = user.level || user.role; });
  qsa('[data-user-email]').forEach((node) => { node.textContent = user.email; });
}

export function updateApprovalBadge(count: number): void {
  const dot = qs('#approval-count');
  if (!dot) return;
  dot.hidden = count <= 0;
  dot.textContent = count > 99 ? '99+' : String(count);
  const btn = qs('#notif-btn');
  // badge titik untuk notifikasi belum dibaca diatur terpisah
  void btn;
}

export function updateNotificationDot(unread: number): void {
  qs('#notif-btn')?.classList.toggle('has-dot', unread > 0);
}

export function updateQuotaCard(analyses: number, pending: number): void {
  const text = qs('#quota-text');
  if (text) text.textContent = `${analyses} analisis · ${pending} persetujuan`;
  const fill = qs('#quota-fill');
  if (fill) fill.style.width = `${Math.min(100, Math.round((analyses / 12) * 100))}%`;
}

/** Memperbarui breadcrumb halaman setelah data (mis. nama proyek) diketahui. */
export function setBreadcrumb(label: string): void {
  const node = qs('#crumb-current');
  if (node) node.textContent = label;
  document.title = `${label} · Rumah Tumbuh AI`;
}

function closeDrawer(): void {
  document.body.classList.remove('drawer-open');
  qs('#drawer-toggle')?.setAttribute('aria-expanded', 'false');
}

function toggleDrawer(): void {
  const open = document.body.classList.toggle('drawer-open');
  qs('#drawer-toggle')?.setAttribute('aria-expanded', String(open));
}

function closePopovers(): void {
  notifOpen = false;
  userMenuOpen = false;
  const notif = qs('#notif-panel');
  const userPanel = qs('#user-panel');
  if (notif) notif.hidden = true;
  if (userPanel) userPanel.hidden = true;
  qs('#notif-btn')?.setAttribute('aria-expanded', 'false');
  qs('#user-menu-btn')?.setAttribute('aria-expanded', 'false');
}

function bindShellEvents(): void {
  qsa('[data-drawer-close]').forEach((node) => node.addEventListener('click', closeDrawer));
  qs('#drawer-toggle')?.addEventListener('click', toggleDrawer);

  qs('#global-search')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = qs<HTMLInputElement>('#global-search-input')?.value.trim() ?? '';
    navigate(`/projects${value ? `?q=${encodeURIComponent(value)}` : ''}`);
  });

  qs('#notif-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const panel = qs('#notif-panel');
    if (!panel) return;
    if (notifOpen) { closePopovers(); return; }
    closePopovers();
    notifOpen = true;
    userMenuOpen = false;
    panel.hidden = false;
    qs('#notif-btn')?.setAttribute('aria-expanded', 'true');
    void renderNotifications(panel);
  });

  qs('#user-menu-btn')?.addEventListener('click', (event) => {
    event.stopPropagation();
    const panel = qs('#user-panel');
    if (!panel) return;
    if (userMenuOpen) { closePopovers(); return; }
    closePopovers();
    userMenuOpen = true;
    notifOpen = false;
    panel.hidden = false;
    qs('#user-menu-btn')?.setAttribute('aria-expanded', 'true');
  });

  qs('#logout-btn')?.addEventListener('click', () => {
    stopAnalysisBar();
    stopHeartbeat();
    void api.logout().catch(() => { /* tetap keluar lokal bila jaringan gagal */ });
    clearSession();
    closePopovers();
    toast('Kamu telah keluar.', 'info');
    navigate('/login');
  });

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('#notif-panel') || target.closest('#user-panel')) return;
    closePopovers();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePopovers();
  });
}

async function renderNotifications(panel: HTMLElement): Promise<void> {
  panel.innerHTML = `<div class="popover-head"><strong>Notifikasi</strong><span class="spinner" aria-hidden="true"></span></div>`;
  try {
    const result = await api.notifications({ limit: 8 });
    const items = result.items;
    panel.innerHTML = `
      <div class="popover-head">
        <strong>Notifikasi</strong>
        <button type="button" class="link-btn" id="mark-all-read" ${result.unread ? '' : 'disabled'}>Tandai semua dibaca</button>
      </div>
      ${items.length ? `<ul class="notif-list">${items.map(notifItem).join('')}</ul>`
    : `<div class="popover-empty">Belum ada notifikasi.</div>`}
      <a class="popover-foot" href="/agents">Lihat semua aktivitas</a>`;

    qs('#mark-all-read', panel)?.addEventListener('click', async () => {
      try {
        await api.markAllRead();
        updateNotificationDot(0);
        await renderNotifications(panel);
        toast('Semua notifikasi ditandai dibaca.', 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal menandai notifikasi.', 'error');
      }
    });
  } catch (error) {
    panel.innerHTML = `<div class="popover-empty">${escapeHtml(error instanceof Error ? error.message : 'Gagal memuat notifikasi.')}</div>`;
  }
}

function notifItem(item: NotificationItem): string {
  const tone = /approval|persetujuan|revisi/i.test(item.title) ? 'warning'
    : /selesai|disetujui/i.test(item.title) ? 'success' : 'info';
  const iconName = tone === 'warning' ? 'i-alert' : tone === 'success' ? 'i-check' : 'i-bot';
  return `<li class="notif-item ${item.is_read ? '' : 'unread'}">
    <span class="notif-icon tone-${tone}">${icon(iconName)}</span>
    <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message || '')}</p><small>${relativeTime(item.created_at)}</small></div>
  </li>`;
}

export function shellUserSnapshot(): User | null {
  return shellUser;
}

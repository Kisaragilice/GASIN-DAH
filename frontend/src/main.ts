import { api, clearSession, getUser, getToken, setUser } from './api.js';
import { cleanupAnimations } from './animations.js';
import { runRouteCleanups } from './lifecycle.js';
import { setBreadcrumb, mountShell, updateShell } from './layout.js';
import { currentRoute, interceptLinks, navigate, type RouteInfo } from './router.js';
import type { User } from './types.js';
import { emptyState, icon, qs } from './utils.js';
import { renderLanding } from './pages/landing.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderLogin } from './pages/login.js';
import { renderProjects } from './pages/projects.js';
import { renderProjectNew } from './pages/project-new.js';
import { renderProjectDetail } from './pages/project-detail.js';
import { renderAgents } from './pages/agents.js';
import { renderPlanning } from './pages/planning.js';
import { renderBudget } from './pages/budget.js';
import { renderTimeline } from './pages/timeline.js';
import { renderSettings } from './pages/settings.js';
import { renderAdmin } from './pages/admin.js';
import { startHeartbeat, stopHeartbeat } from './state/presence.js';

let bootstrapping = false;
let routeSeq = 0;

function view(): HTMLElement | null {
  return qs<HTMLElement>('#view');
}

async function ensureUser(): Promise<User | null> {
  const cached = getUser();
  // Tanpa token tidak ada sesi. Token ada tapi cache profil kosong tetap
  // divalidasi ke API — jangan menganggapnya sebagai tamu.
  if (!getToken()) return null;
  try {
    const fresh = await api.me();
    setUser(fresh);
    return fresh;
  } catch (error) {
    if (error instanceof Error && 'status' in error && (error as { status?: number }).status === 401) {
      clearSession();
      return null;
    }
    // API sementara tidak tersedia: tetap tampilkan shell dengan data cache.
    return cached;
  }
}

function renderNotFound(container: HTMLElement): void {
  container.className = 'view view-page';
  container.innerHTML = `<div class="card">${emptyState(
    'Halaman tidak ditemukan',
    'Alamat yang kamu buka tidak tersedia. Periksa menu navigasi atau kembali ke dashboard.',
    `<a class="btn btn-primary" href="/dashboard">${icon('i-grid')} Kembali ke dashboard</a>`,
  )}</div>`;
}

async function handleRoute(route: RouteInfo): Promise<void> {
  const seq = ++routeSeq;
  // Hentikan timer/loop dari halaman sebelumnya sebelum merender halaman baru.
  runRouteCleanups();
  if (getToken()) startHeartbeat();
  else stopHeartbeat();
  const container = view();

  if (route.name === 'landing') {
    // Landing selalu dapat diakses, termasuk oleh pengguna yang sudah login.
    // Klik logo dari workspace harus kembali ke sini tanpa menghapus sesi.
    cleanupAnimations();
    window.scrollTo({ top: 0, behavior: 'auto' });
    const root = qs('#app');
    if (root) root.innerHTML = '';
    const landingHost = document.createElement('div');
    landingHost.id = 'view';
    landingHost.className = 'view view-landing';
    root?.appendChild(landingHost);
    await renderLanding(landingHost, route, getToken() ? getUser() : null);
    return;
  }

  if (route.name === 'login') {
    if (getToken()) {
      const cached = getUser();
      if (cached) {
        navigate(route.query.get('next') || '/dashboard', { replace: true });
        return;
      }
      clearSession();
    }
    cleanupAnimations();
    const root = qs('#app');
    if (root) root.innerHTML = '';
    const loginHost = document.createElement('div');
    loginHost.id = 'view';
    loginHost.className = 'view view-auth';
    root?.appendChild(loginHost);
    await renderLogin(loginHost, route);
    return;
  }

  if (!getToken()) {
    const next = `${window.location.pathname}${window.location.search}`;
    navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
    return;
  }

  if (!container) {
    if (bootstrapping) return;
    bootstrapping = true;
    const user = await ensureUser();
    bootstrapping = false;
    if (seq !== routeSeq) return;
    if (!user) { navigate('/login', { replace: true }); return; }
    mountShell(user);
    await renderRoute(route, user);
    return;
  }

  // Token bisa ada sementara cache profil hilang (tab lain baru menulis sesi,
  // storage tempatan dibersihkan sebagian, atau halaman dipulihkan dari cache).
  // Ambil profil dari API dulu; hanya arahkan ke login bila token memang ditolak.
  let user = getUser();
  if (!user) {
    user = await ensureUser();
    if (seq !== routeSeq) return;
    if (!user) { navigate('/login', { replace: true }); return; }
  }
  mountShell(user);
  await renderRoute(route, user);
}

async function renderRoute(route: RouteInfo, user: User): Promise<void> {
  const container = view();
  if (!container) return;

  cleanupAnimations();
  container.className = 'view';
  container.innerHTML = '';
  updateShell(route, user);
  window.scrollTo({ top: 0, behavior: 'auto' });

  switch (route.name) {
    case 'dashboard': await renderDashboard(container, route, user); break;
    case 'projects': await renderProjects(container, route); break;
    case 'project-new': await renderProjectNew(container, route); break;
    case 'project-detail': await renderProjectDetail(container, route); break;
    case 'agents': await renderAgents(container, route); break;
    case 'planning': await renderPlanning(container, route); break;
    case 'budget': await renderBudget(container, route); break;
    case 'timeline': await renderTimeline(container, route); break;
    case 'settings': await renderSettings(container, route, user); break;
    case 'admin': await renderAdmin(container, route, user); break;
    default:
      renderNotFound(container);
      setBreadcrumb('Halaman tidak ditemukan');
  }
}

const PRESSABLE = 'button, a.btn, a.link-btn, .icon-btn, .seg, .chip, .tab, .nav-item, .prompt-example, .land-menu-btn, .land-nav a, .popover-item, .project-card, .analysis-item, .chip-check span, .toast-close';

function bindPressFeedback(): void {
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const target = event.target as Element | null;
    const node = target?.closest<HTMLElement>(PRESSABLE);
    if (!node || (node instanceof HTMLButtonElement && node.disabled)) return;
    node.classList.add('is-pressed');
    const release = (): void => {
      window.setTimeout(() => node.classList.remove('is-pressed'), 90);
      node.removeEventListener('pointerup', release);
      node.removeEventListener('pointercancel', release);
      node.removeEventListener('pointerleave', release);
    };
    node.addEventListener('pointerup', release, { once: true });
    node.addEventListener('pointercancel', release, { once: true });
    node.addEventListener('pointerleave', release, { once: true });
    // Jaring pengaman bila pointerup terjadi di luar elemen.
    window.setTimeout(() => node.classList.remove('is-pressed'), 420);
  }, { passive: true });
}

function boot(): void {
  interceptLinks(document);
  bindPressFeedback();
  window.addEventListener('popstate', () => {
    void handleRoute(currentRoute());
  });
  // Sinkronkan kembali saat tab aktif lagi. Sesi bisa berubah di tab lain
  // (mis. pengguna login/daftar di tab kedua), jadi token divalidasi ulang:
  // token yang ada langsung dipakai, bukan malah dilempar ke login.
  //
  // PENTING: jangan merender ulang rute bila halaman sudah ter-render dan sesi
  // masih ada. `handleRoute` membongkar `#view` (skeleton + fetch baru),
  // menggulir ke atas, memutar ulang animasi masuk, dan membatalkan poll
  // analisis yang sedang berjalan — persis "website refresh sendiri" yang
  // dilaporkan pengguna saat berpindah tab.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const route = currentRoute();
    if (!getToken()) {
      if (route.name === 'landing' || route.name === 'login') return;
      clearSession();
      const next = `${window.location.pathname}${window.location.search}`;
      navigate(`/login?next=${encodeURIComponent(next)}`, { replace: true });
      return;
    }
    // Hanya bangun ulang bila shell/halaman belum ada (mis. tab dipulihkan
    // dari bfcache dalam keadaan kosong).
    if (view() && getUser()) return;
    void handleRoute(route);
  });
  void handleRoute(currentRoute());
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}

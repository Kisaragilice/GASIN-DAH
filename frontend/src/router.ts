/** Routing berbasis History API. Setiap halaman punya URL sendiri. */

export type RouteName =
  | 'landing'
  | 'login'
  | 'dashboard'
  | 'projects'
  | 'project-new'
  | 'project-detail'
  | 'agents'
  | 'planning'
  | 'budget'
  | 'timeline'
  | 'settings'
  | 'admin'
  | 'not-found';

export interface RouteInfo {
  name: RouteName;
  path: string;
  segments: string[];
  params: Record<string, string>;
  query: URLSearchParams;
}

const PAGE_TITLES: Record<RouteName, string> = {
  landing: 'Rumah Tumbuh AI',
  login: 'Masuk',
  dashboard: 'Dashboard',
  projects: 'Proyek',
  'project-new': 'Proyek Baru',
  'project-detail': 'Detail Proyek',
  agents: 'Agen AI',
  planning: 'Perencanaan',
  budget: 'Budget & RAB',
  timeline: 'Timeline',
  settings: 'Pengaturan',
  admin: 'Monitoring Admin',
  'not-found': 'Halaman tidak ditemukan',
};

export const ROUTE_TITLES = PAGE_TITLES;

export function parsePath(pathname: string, search = window.location.search): RouteInfo {
  const clean = decodeURI(pathname).replace(/\/+$/, '') || '/';
  const segments = clean.split('/').filter(Boolean);
  const query = new URLSearchParams(search);
  const base: RouteInfo = { name: 'not-found', path: clean, segments, params: {}, query };

  if (segments.length === 0) return { ...base, name: 'landing' };
  const [first, second, third] = segments;

  if (first === 'login' && segments.length === 1) return { ...base, name: 'login' };
  if (first === 'dashboard' && segments.length === 1) return { ...base, name: 'dashboard' };
  if (first === 'projects') {
    if (segments.length === 1) return { ...base, name: 'projects' };
    if (second === 'new' && segments.length === 2) return { ...base, name: 'project-new' };
    if (segments.length === 2 && /^\d+$/.test(second)) {
      return { ...base, name: 'project-detail', params: { id: second } };
    }
    if (third === undefined) return { ...base, name: 'not-found' };
  }
  if (first === 'agents' && segments.length === 1) return { ...base, name: 'agents' };
  if (first === 'planning' && segments.length === 1) return { ...base, name: 'planning' };
  if (first === 'budget' && segments.length === 1) return { ...base, name: 'budget' };
  if (first === 'timeline' && segments.length === 1) return { ...base, name: 'timeline' };
  if (first === 'settings' && segments.length === 1) return { ...base, name: 'settings' };
  if (first === 'admin' && segments.length === 1) return { ...base, name: 'admin' };

  return base;
}

export function currentRoute(): RouteInfo {
  return parsePath(window.location.pathname, window.location.search);
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  const url = new URL(to, window.location.origin);
  if (url.origin !== window.location.origin) {
    window.location.href = url.href;
    return;
  }
  const target = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (target === current) {
    window.dispatchEvent(new PopStateEvent('popstate'));
    return;
  }
  if (options.replace) window.history.replaceState({}, '', target);
  else window.history.pushState({}, '', target);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function buildUrl(path: string, query: Record<string, string | number | undefined | null> = {}): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  });
  const suffix = params.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export function projectUrl(id: number, tab?: string): string {
  return buildUrl(`/projects/${id}`, { tab });
}

/** Intersepsi tautan internal agar tidak memuat ulang halaman. */
const boundRoots = new WeakSet<EventTarget>();

export function interceptLinks(root: ParentNode = document): void {
  const target = root as unknown as EventTarget;
  if (boundRoots.has(target)) return;
  boundRoots.add(target);
  target.addEventListener('click', (event) => {
    const mouse = event as MouseEvent;
    const node = mouse.target as HTMLElement | null;
    const link = node?.closest<HTMLAnchorElement>('a[href]');
    if (!link) return;
    if (link.target && link.target !== '_self') return;
    if (link.dataset.external === 'true') return;
    // Unduhan blob/berkas memakai anchor sementara; jangan diintersep router.
    if (link.hasAttribute('download')) return;
    if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey || mouse.button !== 0) return;
    const url = new URL(link.href, window.location.origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (url.origin !== window.location.origin) return;
    if (url.pathname.startsWith('/api/')) return;
    // Logo aplikasi di landing: gulir ke atas, jangan render ulang halaman.
    if (
      link.dataset.brandHome === 'true'
      && url.pathname === '/'
      && window.location.pathname === '/'
    ) {
      event.preventDefault();
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      return;
    }
    // Anchor ke bagian di halaman yang sama: biarkan browser menggulir.
    if (url.pathname === window.location.pathname && url.hash) return;
    event.preventDefault();
    navigate(`${url.pathname}${url.search}${url.hash}`);
  });
}

export function onRouteChange(handler: (route: RouteInfo) => void): void {
  window.addEventListener('popstate', () => handler(currentRoute()));
}

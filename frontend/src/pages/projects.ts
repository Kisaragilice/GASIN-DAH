import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { buildUrl, navigate } from '../router.js';
import type { Project } from '../types.js';
import {
  emptyState, errorState, escapeHtml, icon, qs, skeleton,
} from '../utils.js';
import { animatePage } from '../animations.js';
import {
  emptyProjectCard, pageHeader, projectCard,
} from '../components/ui.js';

const PAGE_SIZE = 9;
const STATUS_OPTIONS = [
  { value: '', label: 'Semua status' },
  { value: 'draft', label: 'Draft' },
  { value: 'in_analysis', label: 'Menganalisis' },
  { value: 'waiting_approval', label: 'Menunggu persetujuan' },
  { value: 'in_progress', label: 'Konstruksi' },
  { value: 'completed', label: 'Selesai' },
  { value: 'failed', label: 'Gagal' },
  { value: 'archived', label: 'Arsip' },
];

export async function renderProjects(container: HTMLElement, route: RouteInfo): Promise<void> {
  const query = route.query.get('q') ?? '';
  const status = route.query.get('status') ?? '';
  const sort = route.query.get('sort') ?? 'newest';
  const page = Math.max(1, Number(route.query.get('page')) || 1);

  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Manajemen proyek',
    title: 'Proyek',
    subtitle: 'Cari, filter, dan buka detail proyek perencanaan rumah.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  })}
    <section class="card toolbar" data-anim>
      <form class="toolbar-search" id="project-search" role="search">
        ${icon('i-search')}
        <input type="search" name="q" value="${escapeHtml(query)}" placeholder="Cari nama proyek atau lokasi…" aria-label="Cari proyek">
        <button class="btn btn-secondary btn-sm" type="submit">Cari</button>
      </form>
      <label class="toolbar-field"><span>Status</span>
        <select id="filter-status">
          ${STATUS_OPTIONS.map((option) => `<option value="${option.value}" ${option.value === status ? 'selected' : ''}>${option.label}</option>`).join('')}
        </select>
      </label>
      <label class="toolbar-field"><span>Urutkan</span>
        <select id="sort-projects">
          <option value="newest" ${sort === 'newest' ? 'selected' : ''}>Terbaru</option>
          <option value="budget" ${sort === 'budget' ? 'selected' : ''}>Anggaran terbesar</option>
          <option value="progress" ${sort === 'progress' ? 'selected' : ''}>Progres tertinggi</option>
          <option value="name" ${sort === 'name' ? 'selected' : ''}>Nama A–Z</option>
        </select>
      </label>
    </section>

    <section class="result-meta" id="projects-meta"></section>
    <section class="project-grid" id="project-grid" aria-live="polite">${skeleton(3)}</section>
    <nav class="pagination" id="projects-pagination" aria-label="Navigasi halaman"></nav>`;

  bindToolbar(container, { q: query, status, sort });

  try {
    const response = await api.listProjects({
      q: query || undefined,
      status: status || undefined,
      limit: PAGE_SIZE,
      offset: (page - 1) * PAGE_SIZE,
    });

    const sorted = sortProjects(response.items, sort);
    const meta = qs('#projects-meta', container);
    if (meta) {
      meta.innerHTML = `<p>${response.total} proyek${query ? ` untuk “${escapeHtml(query)}”` : ''}${status ? ` · status ${escapeHtml(status)}` : ''}</p>`;
    }

    const grid = qs('#project-grid', container);
    if (grid) {
      grid.innerHTML = sorted.length
        ? sorted.map(projectCard).join('') + emptyProjectCard()
        : emptyState(
          'Tidak ada proyek',
          query || status ? 'Coba ubah kata kunci atau filter status.' : 'Buat proyek pertama untuk memulai analisis.',
          `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
        );
    }

    renderPagination(container, response.total, page, { q: query, status, sort });
    animatePage(container);
  } catch (error) {
    const grid = qs('#project-grid', container);
    const message = error instanceof Error ? error.message : 'Gagal memuat proyek.';
    if (grid) {
      grid.innerHTML = errorState(message);
      qs('#retry', grid)?.addEventListener('click', () => navigate(window.location.pathname + window.location.search));
    }
  }
}

function sortProjects(projects: Project[], sort: string): Project[] {
  const items = [...projects];
  if (sort === 'budget') items.sort((a, b) => (b.budget_limit ?? 0) - (a.budget_limit ?? 0));
  else if (sort === 'progress') items.sort((a, b) => b.progress - a.progress);
  else if (sort === 'name') items.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  else items.sort((a, b) => b.id - a.id);
  return items;
}

function bindToolbar(container: HTMLElement, current: { q: string; status: string; sort: string }): void {
  qs<HTMLFormElement>('#project-search', container)?.addEventListener('submit', (event) => {
    event.preventDefault();
    const q = qs<HTMLInputElement>('#project-search input', container)?.value.trim() ?? '';
    navigate(buildUrl('/projects', { q, status: current.status, sort: current.sort }));
  });

  qs<HTMLSelectElement>('#filter-status', container)?.addEventListener('change', (event) => {
    const status = (event.target as HTMLSelectElement).value;
    navigate(buildUrl('/projects', { q: current.q, status, sort: current.sort }));
  });

  qs<HTMLSelectElement>('#sort-projects', container)?.addEventListener('change', (event) => {
    const sort = (event.target as HTMLSelectElement).value;
    navigate(buildUrl('/projects', { q: current.q, status: current.status, sort }));
  });
}

function renderPagination(container: HTMLElement, total: number, page: number, filters: { q: string; status: string; sort: string }): void {
  const nav = qs('#projects-pagination', container);
  if (!nav) return;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (pages <= 1) { nav.innerHTML = ''; return; }

  const link = (target: number, label: string, disabled = false): string => disabled
    ? `<span class="page-btn disabled">${label}</span>`
    : `<a class="page-btn" href="${buildUrl('/projects', { ...filters, page: target })}">${label}</a>`;

  nav.innerHTML = `
    ${link(page - 1, icon('i-chev-left'), page <= 1)}
    <span class="page-info">Halaman ${page} dari ${pages}</span>
    ${link(page + 1, icon('i-chev-right'), page >= pages)}`;
}

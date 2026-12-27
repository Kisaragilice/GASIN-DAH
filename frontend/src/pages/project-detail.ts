import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { buildUrl, navigate } from '../router.js';
import type {
  Analysis, Approval, BuildingRequirements, ProjectDetail, ProjectFile, RabEstimate, RabLine, Timeline,
} from '../types.js';
import {
  DECISION_TYPE_LABEL, emptyState, escapeHtml, formatBytes, formatNumber, icon, money, moneyShort, openDialog,
  percent, qs, qsa, setBusy, shortDate, skeleton, statusPill, statusWord, toast,
} from '../utils.js';
import { animatePage } from '../animations.js';
import { setBreadcrumb } from '../layout.js';
import { onRouteCleanup } from '../lifecycle.js';
import {
  AnalysisCancelledError, openApprovalDialog, pageHeader, runAnalysisFlow,
} from '../components/ui.js';
import { mountOrchestrator } from '../components/orchestrator.js';
import { mountFloorPlan } from '../components/floorplan.js';
import { mountEngineeringPanel } from '../components/engineering.js';

type Tab = 'ringkasan' | 'perencanaan' | 'denah' | 'rab' | 'timeline' | 'ai' | 'orkestrasi' | 'dokumen' | 'rekayasa';

const TABS: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'ringkasan', label: 'Ringkasan', icon: 'i-grid' },
  { id: 'perencanaan', label: 'Perencanaan', icon: 'i-plan' },
  { id: 'denah', label: 'Denah', icon: 'i-layers' },
  { id: 'rab', label: 'RAB', icon: 'i-receipt' },
  { id: 'timeline', label: 'Timeline', icon: 'i-calendar' },
  { id: 'ai', label: 'Analisis Agen', icon: 'i-bot' },
  { id: 'orkestrasi', label: 'Asisten AI', icon: 'i-share' },
  { id: 'dokumen', label: 'Dokumen', icon: 'i-file' },
  { id: 'rekayasa', label: 'Rekayasa', icon: 'i-shield' },
];

let renderToken = 0;
let pollTimer: number | null = null;

const AGENT_LABEL: Record<string, string> = {
  house_planning: 'House Planning Agent',
  cost_estimation: 'Cost Estimation Agent',
  budget_optimization: 'Budget Optimization Agent',
  quality_assurance: 'Quality Assurance Agent',
};

const RAB_LABELS: Record<string, string> = {
  struktur: 'Struktur', finishing: 'Finishing', atap: 'Atap', mep: 'MEP', kontingensi: 'Kontingensi',
};

export async function renderProjectDetail(container: HTMLElement, route: RouteInfo): Promise<void> {
  const projectId = Number(route.params.id);
  const tab = (route.query.get('tab') as Tab) || 'ringkasan';
  const token = ++renderToken;
  if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = null; }
  // Saat pengguna pindah rute, hentikan polling dan batalkan render yang tertunda.
  onRouteCleanup(() => {
    renderToken += 1;
    if (pollTimer) { window.clearTimeout(pollTimer); pollTimer = null; }
  });

  container.className = 'view view-page';
  container.innerHTML = skeleton(4);

  let project: ProjectDetail;
  let analysis: Analysis | null = null;
  let files: ProjectFile[] = [];

  try {
    project = await api.getProject(projectId);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Proyek tidak dapat dimuat.';
    container.innerHTML = `<div class="card">${emptyState('Proyek tidak ditemukan', message, `<a class="btn btn-primary" href="/projects">${icon('i-chev-left')} Kembali ke proyek</a>`)}</div>`;
    return;
  }

  try {
    // Jangan memanggil /analysis bila proyek belum punya analisis: endpoint itu
    // membalas 404 dan mengotori console dengan "Failed to load resource".
    const analysisRequest = project.latest_analysis_id
      ? api.getAnalysis(projectId).catch(() => null)
      : Promise.resolve(null);
    [analysis, files] = await Promise.all([
      analysisRequest,
      api.listFiles(projectId).catch(() => []),
    ]);
  } catch {
    analysis = null;
  }

  if (token !== renderToken) return;

  render(container, project, analysis, files, tab);

  if (analysis && ['queued', 'running'].includes(analysis.status)) {
    pollAnalysis(container, projectId, token);
  }
}

function render(container: HTMLElement, project: ProjectDetail, analysis: Analysis | null, files: ProjectFile[], tab: Tab): void {
  const area = Number(project.land_info.area) || (Number(project.land_info.length) * Number(project.land_info.width)) || 0;
  const pending = (analysis?.approvals ?? []).filter((approval) => approval.status === 'pending');
  const currentTab = TABS.find((item) => item.id === tab) ?? TABS[0];
  setBreadcrumb(project.name);

  container.innerHTML = `
    ${pageHeader({
    eyebrow: `Proyek #${project.id}`,
    title: project.name,
    subtitle: `${project.location || 'Lokasi belum diisi'}${area ? ` · ${formatNumber(area)} m²` : ''}`,
    actions: `
        <a class="btn btn-ghost" href="/projects">${icon('i-chev-left')} Semua proyek</a>
        ${pending.length ? `<button class="btn btn-secondary" type="button" id="btn-approval">${icon('i-check-circle')} Persetujuan (${pending.length})</button>` : ''}
        <button class="btn btn-secondary" type="button" id="btn-edit-project">${icon('i-settings')} Edit data</button>
        <button class="btn btn-primary" type="button" id="btn-run-analysis">${icon('i-play')} ${analysis ? 'Analisis ulang' : 'Jalankan analisis'}</button>
        <button class="btn btn-ghost btn-danger-text" type="button" id="btn-delete-project">${icon('i-x')} Hapus proyek</button>`,
  })}

    <section class="detail-facts" data-anim>
      <div class="fact"><span>Status</span><strong>${statusPill(project.status)}</strong></div>
      <div class="fact"><span>Anggaran</span><strong>${moneyShort(project.budget_limit)}</strong></div>
      <div class="fact"><span>Luas lahan</span><strong>${area ? `${formatNumber(area)} m²` : '—'}</strong></div>
      <div class="fact"><span>Progres</span><strong>${percent(project.progress)}</strong></div>
      <div class="fact"><span>Analisis</span><strong>${analysis ? statusPill(analysis.status) : '<span class="pill tone-neutral">Belum ada</span>'}</strong></div>
    </section>

    <div id="run-status" class="run-status" hidden></div>

    <div class="detail-tabs" id="detail-tabs">
      <button type="button" class="tabs-toggle" id="tabs-toggle" aria-expanded="false" aria-controls="detail-tabs-nav">
        ${icon(currentTab.icon)}
        <span class="tabs-toggle-copy"><small>Bagian proyek</small><strong class="tabs-toggle-label">${currentTab.label}</strong></span>
        ${icon('i-chev-down', 'icon icon-sm tabs-toggle-chevron')}
      </button>
      <nav class="tabs" id="detail-tabs-nav" aria-label="Bagian proyek">
        ${TABS.map((item) => `<a class="tab ${item.id === currentTab.id ? 'active' : ''}" href="${buildUrl(`/projects/${project.id}`, { tab: item.id })}" ${item.id === currentTab.id ? 'aria-current="page"' : ''}>${icon(item.icon)} ${item.label}</a>`).join('')}
      </nav>
    </div>

    <div id="tab-panel" class="tab-panel"></div>`;

  bindTabsMenu(container);

  const panel = qs('#tab-panel', container)!;
  panel.innerHTML = renderTab(tab, project, analysis, files);
  bindTab(panel, container, project, analysis, files, tab);

  const approvalButton = qs('#btn-approval', container);
  if (approvalButton && analysis) {
    approvalButton.addEventListener('click', () => openApprovalDialog(analysis, () => {
      navigate(buildUrl(`/projects/${project.id}`, { tab }), { replace: true });
    }));
  }

  qs('#btn-run-analysis', container)?.addEventListener('click', (event) => {
    void runAnalysis(container, project, event.currentTarget as HTMLButtonElement);
  });
  qs('#btn-delete-project', container)?.addEventListener('click', () => openDeleteProject(project));
  qs('#btn-edit-project', container)?.addEventListener('click', () => openEditProject(project, () => {
    navigate(buildUrl(`/projects/${project.id}`, { tab }), { replace: true });
  }));

  animatePage(container);
}

/**
 * Menu tab mobile: tombol hamburger membuka daftar bagian proyek (dropdown),
 * desktop tetap menampilkan tab horizontal. Menutup saat klik di luar/Escape
 * atau setelah memilih tab, dan mengembalikan fokus ke tombol saat Escape.
 */
function bindTabsMenu(container: HTMLElement): void {
  const wrap = qs<HTMLElement>('#detail-tabs', container);
  const toggle = qs<HTMLButtonElement>('#tabs-toggle', container);
  const nav = qs<HTMLElement>('#detail-tabs-nav', container);
  if (!wrap || !toggle || !nav) return;

  const controller = new AbortController();
  const { signal } = controller;
  onRouteCleanup(() => controller.abort());

  const setOpen = (open: boolean, focusToggle = false): void => {
    wrap.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (!open && focusToggle) toggle.focus();
  };

  toggle.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!wrap.classList.contains('is-open'));
  }, { signal });

  nav.querySelectorAll<HTMLAnchorElement>('a.tab').forEach((link) => {
    link.addEventListener('click', () => setOpen(false), { signal });
  });

  document.addEventListener('pointerdown', (event) => {
    if (!wrap.classList.contains('is-open')) return;
    const target = event.target as Node | null;
    if (target && !wrap.contains(target)) setOpen(false);
  }, { signal, capture: true });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && wrap.classList.contains('is-open')) {
      event.preventDefault();
      setOpen(false, true);
    }
  }, { signal });
}

function renderTab(tab: Tab, project: ProjectDetail, analysis: Analysis | null, files: ProjectFile[]): string {
  switch (tab) {
    case 'perencanaan': return planningTab(project, analysis);
    case 'denah': return floorplanTab();
    case 'rab': return rabTab(project, analysis);
    case 'timeline': return timelineTab(project, analysis);
    case 'ai': return aiTab(analysis);
    case 'orkestrasi': return orchestratorTab();
    case 'dokumen': return documentsTab(project, files);
    case 'rekayasa': return engineeringTab();
    default: return overviewTab(project, analysis);
  }
}

/* ----------------------------- Ringkasan ----------------------------- */

function overviewTab(project: ProjectDetail, analysis: Analysis | null): string {
  const land = project.land_info;
  const building = project.building_requirements;
  const feasibility = analysis?.feasibility ?? {};
  const recommendations = analysis?.qa_report?.recommendations ?? [];
  const pending = (analysis?.approvals ?? []).filter((approval) => approval.status === 'pending');

  return `<div class="tab-grid">
    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Data proyek</h2><p>Input yang dipakai agen.</p></div></div>
      <dl class="fact-list two-col">
        <div><dt>Lokasi</dt><dd>${escapeHtml(project.location || '—')}</dd></div>
        <div><dt>Luas lahan</dt><dd>${land.area ? `${formatNumber(Number(land.area))} m²` : '—'}</dd></div>
        <div><dt>Dimensi</dt><dd>${land.length && land.width ? `${formatNumber(Number(land.length))} × ${formatNumber(Number(land.width))} m` : '—'}</dd></div>
        <div><dt>Jenis</dt><dd>${escapeHtml(building.building_type || '—')}</dd></div>
        <div><dt>Lantai</dt><dd>${building.floors ?? '—'}</dd></div>
        <div><dt>Ruang</dt><dd>${roomSummary(building.rooms)}</dd></div>
        <div><dt>Kualitas</dt><dd>${qualitySummary(building)}</dd></div>
        <div><dt>Prioritas</dt><dd>${Array.isArray(building.priorities) && building.priorities.length ? escapeHtml(building.priorities.join(', ')) : '—'}</dd></div>
        <div><dt>Timeline</dt><dd>${building.timeline_enabled === false ? 'Tidak disertakan' : 'Disertakan'}</dd></div>
      </dl>
      ${analysis?.summary ? `<p class="insight-line">${icon('i-sparkles')} ${escapeHtml(analysis.summary)}</p>` : `<p class="muted">Belum ada ringkasan analisis.</p>`}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Status perencanaan</h2><p>Kelayakan dan keputusan.</p></div></div>
      <dl class="fact-list">
        <div><dt>Kelayakan</dt><dd>${escapeHtml(String(feasibility.status ?? 'Belum dianalisis'))}</dd></div>
        <div><dt>Batas luas bangunan</dt><dd>${feasibility.kdb ? percent(Number(feasibility.kdb) * 100, 1) : '—'}</dd></div>
        <div><dt>Persetujuan tertunda</dt><dd>${pending.length} keputusan</dd></div>
        <div><dt>Analisis terakhir</dt><dd>${analysis ? `#${analysis.id} · ${shortDate(analysis.completed_at || analysis.created_at)}` : '—'}</dd></div>
      </dl>
      ${pending.length ? `<div class="inline-alert">${icon('i-alert')} ${pending.length} keputusan menunggu persetujuan Anda.</div>` : ''}
      ${recommendations.length ? `<ul class="bullet-list">${recommendations.slice(0, 4).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
    </section>

    ${analysis ? `<section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Progres 4 agen</h2><p>Eksekusi terakhir untuk proyek ini.</p></div><a class="link-btn" href="/projects/${project.id}?tab=ai">Detail AI ${icon('i-arrow-right')}</a></div>
      <ul class="agent-list">${analysis.agents.map(agentRow).join('')}</ul>
    </section>` : `<section class="card panel span-2" data-anim>${emptyState('Belum ada analisis', 'Jalankan analisis untuk melihat zonasi, RAB, timeline, dan laporan QA.', `<button class="btn btn-primary" type="button" data-run-analysis>${icon('i-play')} Jalankan analisis</button>`)}</section>`}
  </div>`;
}

/* ----------------------------- Perencanaan ----------------------------- */

function floorplanTab(): string {
  return `<div class="floorplan-wrap">
    <section class="card panel" data-anim>
      <div class="panel-head">
        <div><h2>Denah &amp; visualisasi bangunan</h2><p>Denah awal digenerate dari data proyek (lahan, lantai, daftar ruang). Kustomisasi tersimpan per proyek dan dipakai visualisasi 2D maupun 3D.</p></div>
        <div class="row-actions">
          <button class="btn btn-secondary btn-sm" type="button" data-export-drawings>${icon('i-plan')} Gambar kerja (PDF)</button>
        </div>
      </div>
      <div id="floorplan-host">${skeleton(3)}</div>
    </section>
  </div>`;
}

function planningTab(project: ProjectDetail, analysis: Analysis | null): string {
  const building = project.building_requirements;
  const zonations = analysis?.zonations ?? [];
  const feasibility = analysis?.feasibility ?? {};
  const recs = analysis?.qa_report?.recommendations ?? [];

  return `<div class="tab-grid">
    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Kebutuhan bangunan</h2><p>Input perencanaan.</p></div></div>
      <dl class="fact-list two-col">
        <div><dt>Lantai</dt><dd>${building.floors ?? '—'}</dd></div>
        <div><dt>Kamar tidur</dt><dd>${building.bedrooms ?? '—'}</dd></div>
        <div><dt>Kamar mandi</dt><dd>${building.bathrooms ?? '—'}</dd></div>
        <div><dt>Gaya</dt><dd>${escapeHtml(building.style || '—')}</dd></div>
        <div><dt>Ruang tambahan</dt><dd>${escapeHtml(String(building.extra_room || '—'))}</dd></div>
        <div><dt>Prioritas</dt><dd>${escapeHtml(String(building.priority || '—'))}</dd></div>
      </dl>
      ${building.notes ? `<p class="muted">Catatan: ${escapeHtml(String(building.notes))}</p>` : ''}
      <dl class="fact-list">
        <div><dt>Status kelayakan</dt><dd>${escapeHtml(String(feasibility.status ?? 'Belum dianalisis'))}</dd></div>
        <div><dt>Batas luas bangunan</dt><dd>${feasibility.kdb ? percent(Number(feasibility.kdb) * 100, 1) : '—'}</dd></div>
      </dl>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Rekomendasi</h2><p>Dari Quality Assurance Agent.</p></div></div>
      ${recs.length ? `<ul class="bullet-list">${recs.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : `<p class="muted">Belum ada rekomendasi. Jalankan analisis terlebih dahulu.</p>`}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Alternatif zonasi</h2><p>${zonations.length ? `${zonations.length} alternatif dari House Planning Agent.` : 'Belum ada zonasi.'}</p></div></div>
      ${zonations.length ? `<div class="zonation-grid">${zonations.map((zone, index) => `
        <article class="zonation-card ${analysis?.zonations[index]?.id === analysis?.zonations.find((z) => z.id === analysis?.zonations[0]?.id)?.id && index === 0 ? 'recommended' : ''}">
          <div class="zonation-head"><strong>${escapeHtml(zone.name)}</strong>${index === 0 ? '<span class="pill tone-success">Rekomendasi</span>' : ''}</div>
          <p class="zonation-area">${escapeHtml(zone.area)}</p>
          ${zone.building_area ? `<p class="muted">Luas bangunan ${formatNumber(Number(zone.building_area))} m²</p>` : ''}
          ${zone.pros?.length ? `<ul class="bullet-list">${zone.pros.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
          ${zone.cons?.length ? `<ul class="bullet-list cons">${zone.cons.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
        </article>`).join('')}</div>`
    : emptyState('Belum ada zonasi', 'House Planning Agent akan mengisi alternatif zonasi setelah analisis dijalankan.')}
    </section>
  </div>`;
}

/* ----------------------------- RAB ----------------------------- */

const RAB_STATUS_LABEL: Record<string, string> = {
  unvalidated: 'Belum divalidasi',
  pending_review: 'Menunggu validasi',
  approved: 'Tervalidasi',
  changes_requested: 'Perlu revisi',
  rejected: 'Ditolak',
};

function rabStatusTone(status: string | undefined): string {
  if (status === 'approved') return 'success';
  if (status === 'rejected') return 'danger';
  if (status === 'pending_review' || status === 'changes_requested') return 'warning';
  return 'neutral';
}

function rabTab(project: ProjectDetail, analysis: Analysis | null): string {
  const rab = analysis?.rab_estimate;
  if (!rab) {
    return `<div class="card">${emptyState('Belum ada RAB', 'Jalankan analisis untuk menghitung estimasi biaya material, upah, MEP, dan kontingensi.', `<button class="btn btn-primary" type="button" data-run-analysis>${icon('i-play')} Jalankan analisis</button>`)}</div>`;
  }
  const total = Number(rab.total_estimate) || 0;
  const limit = Number(project.budget_limit) || 0;
  const utilization = limit > 0 ? Math.round((total / limit) * 1000) / 10 : null;
  const over = utilization !== null && utilization > 100;
  const items = rab.items ?? [];
  const lines = rab.lines ?? [];
  const optimization = analysis?.optimization;
  const rabStatus = analysis?.rab_status || rab.validation?.status || 'unvalidated';
  const validation = rab.validation;
  const counts = rab.counts;
  const docs = rab.documents ?? analysis?.documents_used ?? [];

  return `<div class="tab-grid">
    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Total RAB</h2><p>Hasil hitung otomatis dari standar satuan bangunan (AHSP) dan harga pada data proyek Anda.</p></div>
        <div class="row-actions">
          <span class="pill tone-${rabStatusTone(rabStatus)}">RAB: ${escapeHtml(RAB_STATUS_LABEL[rabStatus] || rabStatus)}</span>
          <span class="pill tone-${over ? 'danger' : 'success'}">${utilization !== null ? `${formatNumber(utilization, 1)}% dari anggaran` : 'Tanpa batas anggaran'}</span>
          <button class="btn btn-secondary btn-sm" type="button" data-export-rab>${icon('i-download')} Export Excel</button>
          <button class="btn btn-ghost btn-sm" type="button" data-export-drawings>${icon('i-plan')} Gambar kerja (PDF)</button>
        </div></div>
      <div class="rab-total"><strong>${money(total)}</strong><span class="muted">${rab.building_area
        ? `Luas bangunan ${formatNumber(Number(rab.building_area))} m² · ${formatNumber(Number(rab.takeoff?.floors) || 1)} lantai`
        : 'Luas bangunan belum diketahui'}</span></div>
      ${rab.volume_source === 'reference_catalog' ? `<p class="muted small">Volume pekerjaan masih memakai RAB proyek referensi
        (gedung sekolah Bandar Lampung), bukan proyek ini. Isi luas lahan dan jumlah lantai lalu jalankan ulang analisis
        agar RAB mengikuti proyek.</p>` : ''}
      <div class="meter large" aria-label="Pemakaian anggaran"><span style="width:${Math.min(100, utilization ?? 0)}%"></span></div>
      <div class="rab-meta"><span>Batas anggaran ${moneyShort(limit)}</span><span>${over ? `Kelebihan ${moneyShort(total - limit)}` : `Sisa ${moneyShort(Math.max(0, limit - total))}`}</span></div>
      ${counts ? `<p class="muted small">Kelengkapan: ${formatNumber(counts.complete)} lengkap · ${formatNumber(counts.partial)} parsial · ${formatNumber(counts.unavailable)} belum dapat dihitung. Harga: ${escapeHtml(statusWord(rab.price_status || 'unknown', 'Belum diketahui'))}${rab.price_year ? ` · tahun ${escapeHtml(String(rab.price_year))}` : ' · tahun harga tidak tercatat'}.</p>` : ''}
      ${validation ? `<p class="muted small">Validasi manusia: ${escapeHtml(RAB_STATUS_LABEL[validation.status] || validation.status)}${validation.note ? ` — ${escapeHtml(validation.note)}` : ''}</p>` : ''}
      ${breakdownBlock(rab.breakdown, total)}
      ${docs.length ? `<div class="inline-alert">${icon('i-file')} ${docs.length} dokumen proyek menjadi konteks analisis (${docs.filter((doc) => doc.extraction_status === 'extracted' || doc.extraction_status === 'partial').length} terbaca teksnya): ${escapeHtml(docs.map((doc) => doc.file_name).join(', '))}. Isi dokumen tidak mengubah angka RAB otomatis.</div>` : ''}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Rekap per bagian</h2><p>Dari ${formatNumber(rab.by_section?.length ?? 0)} bagian pekerjaan aktual.</p></div></div>
      ${Array.isArray(rab.by_section) && rab.by_section.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Bagian</th><th class="num">Baris</th><th class="num">Subtotal</th><th class="num">Belum dihitung</th></tr></thead>
        <tbody>${rab.by_section.map((entry: string | { section?: unknown; name?: string; code?: string; count?: number; subtotal?: number; unavailable?: number }) => {
          const section = typeof entry === 'string' ? entry : (entry.section || entry.name || entry.code || 'Tanpa bagian');
          const info = typeof entry === 'string' ? {} : entry;
          return `<tr><td>${escapeHtml(typeof section === 'string' ? section : JSON.stringify(section))}</td>
            <td class="num">${formatNumber(Number(info.count) || 0)}</td>
            <td class="num">${money(Number(info.subtotal) || 0)}</td>
            <td class="num">${formatNumber(Number(info.unavailable) || 0)}</td></tr>`;
        }).join('')}</tbody></table></div>` : '<p class="muted">Rekap bagian tidak tersedia.</p>'}
    </section>

    ${basicPriceBlock(rab.basic_prices)}

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Optimasi anggaran</h2><p>Budget Optimization Agent.</p></div></div>
      ${optimization ? `
        <p class="insight-line">${icon('i-sparkles')} Potensi penghematan <strong>${moneyShort(optimization.potential_savings)}</strong> (${formatNumber(Number(optimization.savings_pct) || 0, 1)}%)</p>
        ${optimization.suggestions?.length ? `<ul class="suggestion-list">${optimization.suggestions.map((item) => `
          <li><strong>${escapeHtml(item.area)}</strong><p>${escapeHtml(item.optimized)}</p><small>${escapeHtml(item.reason || '')} · hemat ${moneyShort(item.savings)}</small></li>`).join('')}</ul>` : '<p class="muted">Tidak ada saran penghematan signifikan.</p>'}`
    : '<p class="muted">Optimasi belum tersedia.</p>'}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Rincian item</h2><p>${lines.length ? `${lines.length} baris RAB aktual (termasuk yang belum dapat dihitung).` : `${items.length} item material &amp; upah.`}</p></div></div>
      ${lines.length && counts && (counts.partial || counts.unavailable) ? incompleteSummaryBlock(rab) : ''}
      ${lines.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>WBS</th><th>Uraian</th><th class="num">Volume</th><th>Satuan</th><th class="num">Harga satuan</th><th class="num">Jumlah</th><th>Status</th><th>Temuan / komponen kurang</th></tr></thead>
        <tbody>${lines.map((line) => `<tr>
          <td>${escapeHtml(line.wbs_code || '—')}${line.work_code ? `<br><small class="muted">${escapeHtml(line.work_code)}</small>` : ''}</td>
          <td>${escapeHtml(line.name || '—')}${line.volume_basis ? `<br><small class="muted">Volume: ${escapeHtml(line.volume_basis)}${line.volume_formula ? ` (${escapeHtml(line.volume_formula)})` : ''}</small>` : ''}</td>
          <td class="num">${line.volume !== null && line.volume !== undefined ? formatNumber(Number(line.volume), 2) : '—'}</td>
          <td>${escapeHtml(line.unit || '—')}</td>
          <td class="num">${line.unit_price !== null && line.unit_price !== undefined ? money(Number(line.unit_price)) : '—'}</td>
          <td class="num"><strong>${line.total !== null && line.total !== undefined ? money(Number(line.total)) : '—'}</strong></td>
          <td><span class="pill tone-${line.status === 'complete' ? 'success' : line.status === 'partial' ? 'warning' : 'danger'}">${escapeHtml(STATUS_LINE_LABEL[line.status || ''] || line.status || '—')}</span></td>
          <td>${issueDetailsHtml(line)}
            ${line.missing_components?.length ? `<br><small class="muted">Komponen belum berharga: ${escapeHtml(line.missing_components.map((comp) => comp.uraian || comp.identity || 'komponen').join(', '))}</small>` : ''}</td>
        </tr>`).join('')}</tbody>
        <tfoot><tr><td colspan="5">Total estimasi</td><td class="num"><strong>${money(total)}</strong></td><td colspan="2"></td></tr></tfoot>
      </table></div>` : (items.length ? `<div class="table-wrap"><table class="data-table">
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
      </table></div>` : '<p class="muted">Rincian item tidak tersedia.</p>')}
      ${rab.warnings?.length ? `<ul class="bullet-list assumptions">${rab.warnings.slice(0, 8).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
      ${rab.assumptions?.length ? `<ul class="bullet-list assumptions">${rab.assumptions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
    </section>
  </div>`;
}

const STATUS_LINE_LABEL: Record<string, string> = {
  complete: 'Lengkap',
  partial: 'Sebagian',
  unavailable: 'Belum dapat dihitung',
};

/** Penjelasan kode temuan per baris: arti + solusi, bukan kode mentah. */
function issueDetailsHtml(line: RabLine): string {
  const details = line.issue_details?.length
    ? line.issue_details
    : (line.issues || []).map((code) => ({ code, label: code, description: '', solution: '', severity: '' }));
  if (!details.length) return '';
  return details.map((detail) => `<div class="issue-note">
      <strong>${escapeHtml(detail.label)}</strong> <code>${escapeHtml(detail.code)}</code>
      ${detail.description ? `<br><small class="muted">${escapeHtml(detail.description)}</small>` : ''}
      ${detail.solution ? `<br><small class="muted">Solusi: ${escapeHtml(detail.solution)}</small>` : ''}
    </div>`).join('');
}

/** Ringkasan & solusi baris yang belum/parsial dihitung (bukan sekadar kode). */
function incompleteSummaryBlock(rab: RabEstimate): string {
  const summary = rab.issue_summary ?? [];
  const partial = Number(rab.counts?.partial) || 0;
  const unavailable = Number(rab.counts?.unavailable) || 0;
  const items = summary.slice(0, 6);
  return `<div class="inline-alert issue-summary-alert">
    ${icon('i-alert')} <strong>${formatNumber(partial)} baris sebagian dan ${formatNumber(unavailable)} baris belum dapat dihitung.</strong>
    Angka baris tersebut tidak masuk total RAB (atau hanya komponen berharga yang dihitung), jadi total belum lengkap.
    ${items.length ? `<ul class="bullet-list">${items.map((item) => `<li><strong>${escapeHtml(item.label)}</strong> (${formatNumber(Number(item.count) || 0)} baris) — ${escapeHtml(item.description)} <em>Solusi: ${escapeHtml(item.solution)}</em></li>`).join('')}</ul>` : ''}
    <small class="muted">Rincian tiap baris beserta solusinya ada di tabel di bawah dan sheet "Temuan" pada export Excel.</small>
  </div>`;
}

const KIND_LABEL: Record<string, string> = { bahan: 'Bahan', upah: 'Upah', alat: 'Alat', lainnya: 'Lainnya' };

/**
 * Rekap harga satuan dasar (bahan/upah/alat) dari komponen AHSP.
 * Angka berasal dari calculator deterministik; komponen tanpa harga tetap
 * ditampilkan dengan tanda "—" agar lubang data terlihat, bukan disembunyikan.
 */
function basicPriceBlock(basic: RabEstimate['basic_prices']): string {
  if (!basic || !Array.isArray(basic.items) || !basic.items.length) {
    return `<section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Rekap harga dasar</h2><p>Harga satuan bahan, upah, dan alat dari komponen AHSP.</p></div></div>
      <p class="muted">Rekap harga dasar belum tersedia untuk analisis ini. Jalankan ulang analisis agar komponen AHSP ikut dihitung, atau lihat baris yang belum berharga pada tabel rincian.</p>
    </section>`;
  }

  const kinds = Object.keys(basic.by_kind || {});
  const shown = basic.items.slice(0, 80);
  return `<section class="card panel span-2" data-anim id="rekap-harga-dasar">
    <div class="panel-head"><div><h2>Rekap harga dasar</h2>
      <p>${formatNumber(basic.unique_components)} komponen unik dari ${formatNumber(basic.component_count)} pemakaian, dikelompokkan per jenis.</p></div>
      <span class="pill tone-neutral">${formatNumber(basic.missing_price_count)} tanpa harga</span></div>
    <div class="rab-basic-summary">
      ${kinds.map((kind) => `
        <div class="rab-basic-card">
          <span>${escapeHtml(KIND_LABEL[kind] || kind)}</span>
          <strong>${money(Number(basic.by_kind[kind]?.biaya) || 0)}</strong>
          <small>${formatNumber(Number(basic.by_kind[kind]?.count) || 0)} komponen${Number(basic.by_kind[kind]?.tanpa_harga) ? ` · ${formatNumber(Number(basic.by_kind[kind].tanpa_harga))} tanpa harga` : ''}</small>
        </div>`).join('')}
      <div class="rab-basic-card is-total">
        <span>Total komponen</span>
        <strong>${money(Number(basic.total_biaya_komponen) || 0)}</strong>
        <small>harga satuan dasar, bukan total RAB</small>
      </div>
    </div>
    ${basic.components_with_multiple_prices ? `<p class="muted small">${formatNumber(basic.components_with_multiple_prices)} komponen muncul dengan lebih dari satu harga satuan di data sumber; harga terbesar dipakai sebagai acuan dan harga lain ditampilkan di kolom "Harga lain".</p>` : ''}
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>Kode</th><th>Uraian</th><th>Jenis</th><th>Satuan</th><th class="num">Harga satuan</th><th class="num">Total kebutuhan</th><th class="num">Biaya</th><th>Harga lain</th></tr></thead>
      <tbody>${shown.map((item) => `<tr>
        <td>${escapeHtml(item.price_code || item.identity || '—')}</td>
        <td>${escapeHtml(item.uraian || '—')}</td>
        <td><span class="pill tone-neutral">${escapeHtml(KIND_LABEL[item.kind] || item.kind || '—')}</span></td>
        <td>${escapeHtml(item.unit || '—')}</td>
        <td class="num">${item.price_available ? money(item.harga_satuan) : '<span class="pill tone-warning">belum ada harga</span>'}</td>
        <td class="num">${formatNumber(Number(item.total_quantity) || 0, 2)}</td>
        <td class="num">${item.price_available ? money(item.biaya) : '—'}</td>
        <td>${item.harga_satuan_alternatif?.length ? escapeHtml(item.harga_satuan_alternatif.map((price) => money(price)).join(' / ')) : '—'}</td>
      </tr>`).join('')}</tbody>
    </table></div>
    ${basic.items.length > shown.length ? `<p class="muted small">Menampilkan ${shown.length} dari ${formatNumber(basic.items.length)} komponen (diurutkan menurut biaya terbesar). Export Excel memuat seluruhnya di sheet "Rekap Harga Dasar".</p>` : ''}
    <p class="muted small">${escapeHtml(basic.note || '')}</p>
  </section>`;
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

/* ----------------------------- Timeline ----------------------------- */

function timelineTab(project: ProjectDetail, analysis: Analysis | null): string {
  const timeline: Timeline | null = analysis?.timeline ?? null;
  if (!timeline) {
    return `<div class="card">${emptyState('Belum ada timeline', 'Timeline dibentuk setelah analisis. Kamu juga dapat memperbarui progres setelah fase tersedia.', `<button class="btn btn-primary" type="button" data-run-analysis>${icon('i-play')} Jalankan analisis</button>`)}</div>`;
  }
  // Timeline opsional: fase tetap ada untuk progres, tetapi tidak ditampilkan
  // sebagai jadwal konstruksi bila pengguna mematikannya saat membuat proyek.
  if (timeline.enabled === false) {
    return `<div class="card">${emptyState(
      'Timeline opsional dimatikan',
      'Proyek ini dibuat tanpa jadwal konstruksi. Aktifkan timeline lewat “Edit data” bila jadwal sudah dibutuhkan.',
      `<button class="btn btn-secondary" type="button" id="btn-enable-timeline">${icon('i-calendar')} Aktifkan timeline</button>`,
    )}</div>`;
  }
  return `<div class="tab-grid">
    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Jadwal konstruksi</h2><p>${shortDate(timeline.start_date)} – ${shortDate(timeline.end_date)} · ${timeline.total_weeks} minggu</p></div>
        <span class="pill tone-${timeline.progress >= 100 ? 'success' : 'warning'}">${percent(timeline.progress)} selesai</span></div>
      <div class="gantt">
        ${timeline.phases.map((phase) => `<div class="gantt-row">
          <div class="gantt-label"><strong>${escapeHtml(phase.name)}</strong><small>${shortDate(phase.start_date)} – ${shortDate(phase.end_date)}</small></div>
          <div class="gantt-track"><span class="gantt-bar status-${phase.status}" style="width:${Math.max(6, (phase.duration_weeks / timeline.total_weeks) * 100)}%">${phase.duration_weeks} mg</span></div>
          <span class="gantt-pct">${phase.progress}%</span>
        </div>`).join('')}
      </div>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Perbarui progres</h2><p>Progres proyek memengaruhi status fase.</p></div></div>
      <form id="progress-form" class="form-stack">
        <label class="field"><span>Progres total</span>
          <input type="range" id="progress-range" name="progress" min="0" max="100" step="1" value="${Number(project.progress) || 0}">
        </label>
        <output class="range-output" id="progress-output">${percent(project.progress)}</output>
        <button class="btn btn-primary" type="submit" id="progress-submit">${icon('i-check')} Simpan progres</button>
      </form>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Fase & tugas</h2><p>${analysis?.timeline?.phases.length ?? 0} fase</p></div></div>
      <ol class="phase-list">${timeline.phases.map((phase) => `<li class="phase-item status-${phase.status}">
        <div class="phase-head"><strong>${escapeHtml(phase.name)}</strong><span>${phase.progress}%</span></div>
        <ul class="task-list">${phase.tasks.map((task) => `<li class="${task.done ? 'done' : ''}">${icon(task.done ? 'i-check-circle' : 'i-clock')} ${escapeHtml(task.name)}</li>`).join('')}</ul>
      </li>`).join('')}</ol>
    </section>
  </div>`;
}

/* ----------------------------- AI ----------------------------- */

/** Fase 6: panel AI Orchestrator. Markup dipasang di bindTab. */
function orchestratorTab(): string {
  return '<div id="orch-host"></div>';
}

function engineeringTab(): string {
  return '<div id="engineering-host"></div>';
}

function aiTab(analysis: Analysis | null): string {
  if (!analysis) {
    return `<div class="card">${emptyState('Belum ada eksekusi agen', 'Jalankan analisis untuk melihat jejak tool calling, biaya token, dan laporan QA.', `<button class="btn btn-primary" type="button" data-run-analysis>${icon('i-play')} Jalankan analisis</button>`)}</div>`;
  }
  const qa = analysis.qa_report;
  const approvals = analysis.approvals;
  const cost = analysis.cost_tracking;

  return `<div class="tab-grid">
    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Eksekusi agen</h2><p>Analisis #${analysis.id} · mode ${escapeHtml(statusWord(analysis.mode))}</p></div>${statusPill(analysis.status)}</div>
      <ul class="agent-list">${analysis.agents.map(agentRow).join('')}</ul>
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Jejak tool calling</h2><p>${analysis.tool_calls.length} pemanggilan tercatat.</p></div></div>
      ${analysis.tool_calls.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>#</th><th>Agen</th><th>Tool</th><th>Status</th><th class="num">Durasi</th></tr></thead>
        <tbody>${analysis.tool_calls.map((call, index) => `<tr>
          <td>${index + 1}</td>
          <td>${escapeHtml(AGENT_LABEL[call.agent_name] || call.agent_name)}</td>
          <td><code>${escapeHtml(call.tool_name)}</code></td>
          <td><span class="pill tone-${call.status === 'ok' ? 'success' : call.status === 'error' ? 'danger' : 'warning'}">${escapeHtml(call.status)}</span></td>
          <td class="num">${formatNumber(Number(call.duration_ms) || 0)} ms</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p class="muted">Belum ada tool call.</p>'}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Laporan QA</h2><p>${qa?.compliance_status ? escapeHtml(statusWord(qa.compliance_status)) : 'Belum tersedia'}</p></div></div>
      ${qa ? `
        <div class="rab-total"><strong>${qa.quality_score !== undefined ? formatNumber(Number(qa.quality_score) * 100, 0) : '—'}</strong><span class="muted">skor kualitas</span></div>
        ${qa.issues?.length ? `<ul class="finding-list">${qa.issues.map((issue) => `<li>
          <span class="pill tone-${issue.severity === 'critical' ? 'danger' : issue.severity === 'high' ? 'warning' : 'neutral'}">${escapeHtml(issue.code || issue.severity || 'Temuan')}</span>
          <strong>${escapeHtml(issue.message)}</strong>
          ${issue.risk ? `<p class="muted small">Risiko: ${escapeHtml(issue.risk)}</p>` : ''}
          ${issue.recommendation ? `<p class="small">Rekomendasi: ${escapeHtml(issue.recommendation)}</p>` : ''}
          ${issue.user_action ? `<p class="muted small">Tindakan: ${escapeHtml(issue.user_action)}</p>` : ''}
        </li>`).join('')}</ul>` : '<p class="muted">Tidak ada temuan.</p>'}`
    : '<p class="muted">Belum ada laporan QA.</p>'}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Persetujuan</h2><p>${approvals.length} keputusan · RAB ${escapeHtml(RAB_STATUS_LABEL[analysis.rab_status || 'unvalidated'] || analysis.rab_status || 'belum divalidasi')}</p></div></div>
      ${approvals.length ? `<ul class="approval-list">${approvals.map(approvalRow).join('')}</ul>` : '<p class="muted">Tidak ada approval untuk analisis ini.</p>'}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Riwayat Persetujuan</h2><p>${analysis.audit_trail?.length ?? 0} peristiwa tercatat.</p></div></div>
      ${analysis.audit_trail?.length ? `<ul class="bullet-list">${analysis.audit_trail.slice().reverse().map((event) => {
        const payload = event.payload || {};
        const impact = typeof payload.option_impact === 'string' ? payload.option_impact : '';
        return `<li><strong>${escapeHtml(event.action)}</strong> · ${escapeHtml(event.decision_type || '—')} · ${escapeHtml(event.to_status || '—')}${event.selected_option ? ` (${escapeHtml(event.selected_option)})` : ''}
          <br><small class="muted">${escapeHtml(event.actor_type === 'human' ? (event.user_name || `pengguna #${event.user_id}`) : 'sistem')} · ${shortDate(event.created_at)}${event.reason ? ` · alasan: ${escapeHtml(event.reason)}` : ''}</small>
          ${impact ? `<br><small>Dampak: ${escapeHtml(impact)}</small>` : ''}</li>`;
      }).join('')}</ul>` : '<p class="muted">Belum ada peristiwa audit.</p>'}
      ${analysis.documents_used?.length ? `<p class="muted small">Dokumen konteks: ${escapeHtml(analysis.documents_used.map((doc) => `${doc.file_name} (${statusWord(doc.extraction_status, 'Status tidak diketahui')})`).join(', '))}</p>` : ''}
    </section>

    ${cost ? `<section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Biaya & token</h2><p>Mode ${escapeHtml(statusWord(cost.mode))}${cost.llm_disabled_after_error ? ' · cadangan hitung otomatis aktif' : ''}</p></div></div>
      <div class="cost-grid">
        <div><span>Prompt token</span><strong>${formatNumber(cost.total_prompt_tokens)}</strong></div>
        <div><span>Completion token</span><strong>${formatNumber(cost.total_completion_tokens)}</strong></div>
        <div><span>Estimasi biaya</span><strong>$${formatNumber(cost.total_cost, 6)}</strong></div>
        <div><span>Tool call</span><strong>${formatNumber(cost.total_tool_calls)}</strong></div>
      </div>
    </section>` : ''}
  </div>`;
}

function agentRow(agent: Analysis['agents'][number]): string {
  const progress = agent.status === 'completed' ? 100 : agent.progress;
  return `<li class="agent-row">
    <span class="agent-icon tone-${agent.mode === 'llm' ? 'success' : 'neutral'}">${icon('i-bot')}</span>
    <div class="agent-info">
      <div class="agent-line"><strong>${escapeHtml(agent.agent_label || AGENT_LABEL[agent.agent_name] || agent.agent_name)}</strong><span class="pill tone-${agent.status === 'completed' ? 'success' : agent.status === 'failed' ? 'danger' : 'warning'}">${escapeHtml(agent.status)}</span></div>
      <p>${agent.mode === 'llm' ? 'AI (dengan penjelasan)' : agent.mode === 'deterministic' ? 'Hitung otomatis' : 'Menunggu'} · ${formatNumber(agent.tokens_input)} input / ${formatNumber(agent.tokens_output)} output token</p>
      <div class="meter small"><span style="width:${progress}%"></span></div>
      ${agent.error ? `<small class="error-text">${escapeHtml(agent.error)}</small>` : ''}
    </div>
    <span class="agent-pct">${progress}%</span>
  </li>`;
}

function approvalRow(approval: Approval): string {
  const selected = approval.options?.find((option) => option.value === approval.selected_option);
  return `<li class="approval-row">
    <div><strong>${escapeHtml(approval.title)}</strong><p>${escapeHtml(approval.description || '')}</p>
      ${approval.selected_option ? `<p class="small">Keputusan: <strong>${escapeHtml(selected?.label || approval.selected_option)}</strong>${selected?.impact ? ` — ${escapeHtml(selected.impact)}` : ''}</p>` : ''}
      ${approval.rejection_reason ? `<p class="muted small">Alasan: ${escapeHtml(approval.rejection_reason)}</p>` : ''}
      <small>${escapeHtml(DECISION_TYPE_LABEL[approval.decision_type] || approval.decision_type)} · ${shortDate(approval.created_at)}</small></div>
    ${statusPill(approval.status)}
  </li>`;
}

/* ----------------------------- Dokumen ----------------------------- */

const EXTRACTION_LABEL: Record<string, string> = {
  pending: 'Menunggu',
  extracted: 'Teks terbaca',
  partial: 'Teks terpotong',
  metadata_only: 'Metadata saja',
  unsupported: 'Tidak didukung',
  failed: 'Gagal',
};

function extractionTone(status: string | undefined): string {
  if (status === 'extracted') return 'success';
  if (status === 'partial') return 'warning';
  if (status === 'failed' || status === 'unsupported') return 'danger';
  return 'neutral';
}

function documentsTab(project: ProjectDetail, files: ProjectFile[]): string {
  return `<div class="tab-grid">
    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Dokumen proyek</h2><p>PDF, teks/CSV, gambar, DWG/DXF, Word, atau Excel maksimal 10 MB. Dokumen yang teksnya terbaca dipakai sebagai konteks analisis AI (bukan sumber angka RAB).</p></div></div>
      <form class="upload-form" id="upload-form">
        <label class="file-drop">
          ${icon('i-download')}
          <span><strong>Pilih file untuk diunggah</strong><small id="upload-name">Belum ada file dipilih</small></span>
          <input type="file" name="file" id="upload-input" accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.txt,.md,.csv">
        </label>
        <button class="btn btn-primary" type="submit" id="upload-submit" disabled>${icon('i-arrow-up')} Unggah</button>
      </form>
      ${files.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Nama file</th><th>Tipe</th><th class="num">Ukuran</th><th>Ekstraksi</th><th>Diunggah</th><th></th></tr></thead>
        <tbody>${files.map((file) => `<tr>
          <td>${escapeHtml(file.file_name)}${file.extraction_excerpt ? `<br><small class="muted">${escapeHtml(file.extraction_excerpt.slice(0, 140))}${file.extraction_excerpt.length > 140 ? '…' : ''}</small>` : ''}</td>
          <td>${escapeHtml(file.file_type || '—')}</td>
          <td class="num">${formatBytes(file.file_size)}</td>
          <td><span class="pill tone-${extractionTone(file.extraction_status)}">${escapeHtml(EXTRACTION_LABEL[file.extraction_status || 'pending'] || file.extraction_status || 'Menunggu')}</span>
            ${file.extracted_chars ? `<br><small class="muted">${formatNumber(file.extracted_chars)} karakter</small>` : ''}
            ${file.extraction_error ? `<br><small class="muted">${escapeHtml(file.extraction_error)}</small>` : ''}</td>
          <td>${shortDate(file.uploaded_at)}</td>
          <td class="row-actions">
            ${['pending', 'failed', 'metadata_only', 'unsupported', 'partial'].includes(file.extraction_status || 'pending') ? `<button class="link-btn" type="button" data-reprocess-file="${file.id}">Ekstrak ulang</button>` : ''}
            <button class="link-btn" type="button" data-download="${file.id}">Unduh</button>
            <button class="link-btn danger" type="button" data-delete-file="${file.id}">Hapus</button>
          </td>
        </tr>`).join('')}</tbody>
      </table></div>` : emptyState('Belum ada dokumen', 'Unggah dokumen pendukung proyek seperti denah, RAB, atau kontrak.')}
      <p class="muted small">Catatan: proyek #${project.id}. File disimpan di server dan hanya dapat diakses pemilik proyek. PDF hasil pindai/gambar tidak di-OCR; statusnya "Metadata saja".</p>
    </section>
  </div>`;
}

function bindTab(
  panel: HTMLElement,
  container: HTMLElement,
  project: ProjectDetail,
  analysis: Analysis | null,
  files: ProjectFile[],
  tab: Tab,
): void {
  panel.querySelectorAll<HTMLElement>('[data-run-analysis]').forEach((button) => {
    button.addEventListener('click', () => {
      const runButton = button as HTMLButtonElement;
      void runAnalysis(container, project, runButton);
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-export-rab]').forEach((button) => {
    button.addEventListener('click', async () => {
      setBusy(button, true, 'Menyiapkan…');
      try {
        const blob = await api.downloadRabExport(project.id, analysis?.id);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `RAB-${project.id}-analisis-${analysis?.id || 'terbaru'}.xlsx`;
        link.click();
        URL.revokeObjectURL(url);
        toast('RAB berhasil diekspor ke Excel.', 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal mengekspor RAB.', 'error');
      } finally {
        setBusy(button, false);
      }
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-export-drawings]').forEach((button) => {
    button.addEventListener('click', async () => {
      setBusy(button, true, 'Menyiapkan…');
      try {
        const blob = await api.downloadDrawings(project.id);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Gambar-Kerja-${project.id}.pdf`;
        link.click();
        URL.revokeObjectURL(url);
        toast('Gambar kerja berhasil diunduh sebagai PDF.', 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal membuat gambar kerja.', 'error');
      } finally {
        setBusy(button, false);
      }
    });
  });

  // Aktifkan kembali timeline opsional langsung dari tab Timeline.
  qs('#btn-enable-timeline', panel)?.addEventListener('click', (event) => {
    void enableTimeline(project, event.currentTarget as HTMLButtonElement, tab);
  });

  if (tab === 'orkestrasi') {
    const host = qs('#orch-host', panel);
    // Tanpa callback render ulang: halaman tidak boleh di-render ulang setelah
    // orkestrasi selesai, karena itu menghapus hasil yang baru ditampilkan.
    if (host) mountOrchestrator(host, project.id);
  }

  if (tab === 'denah') {
    const host = qs('#floorplan-host', panel);
    if (host) mountFloorPlan(host, project);
  }

  if (tab === 'timeline' && analysis?.timeline) {
    const range = qs<HTMLInputElement>('#progress-range', panel);
    const output = qs<HTMLOutputElement>('#progress-output', panel);
    range?.addEventListener('input', () => {
      if (output) output.value = percent(Number(range.value));
    });
    qs<HTMLFormElement>('#progress-form', panel)?.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = qs<HTMLButtonElement>('#progress-submit', panel);
      const value = Number(range?.value) || 0;
      setBusy(submit, true, 'Menyimpan…');
      try {
        await api.updateTimeline(project.id, value);
        toast(`Progres diperbarui ke ${value}%.`, 'success');
        navigate(buildUrl(`/projects/${project.id}`, { tab }), { replace: true });
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal menyimpan progres.', 'error');
        setBusy(submit, false);
      }
    });
  }

  if (tab === 'dokumen') {
    bindDocuments(panel, project, files);
  }

  if (tab === 'rekayasa') {
    const host = qs('#engineering-host', panel);
    if (host) mountEngineeringPanel(host, project.id);
  }
}

function bindDocuments(panel: HTMLElement, project: ProjectDetail, files: ProjectFile[]): void {
  void files;
  const input = qs<HTMLInputElement>('#upload-input', panel);
  const label = qs('#upload-name', panel);
  const submit = qs<HTMLButtonElement>('#upload-submit', panel);
  input?.addEventListener('change', () => {
    const file = input.files?.[0];
    if (label) label.textContent = file ? `${file.name} · ${formatBytes(file.size)}` : 'Belum ada file dipilih';
    if (submit) submit.disabled = !file;
  });

  qs<HTMLFormElement>('#upload-form', panel)?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = input?.files?.[0];
    if (!file) return;
    setBusy(submit, true, 'Mengunggah…');
    try {
      await api.uploadFile(project.id, file);
      toast('File berhasil diunggah.', 'success');
      navigate(buildUrl(`/projects/${project.id}`, { tab: 'dokumen' }), { replace: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal mengunggah file.', 'error');
      setBusy(submit, false);
    }
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-reprocess-file]').forEach((button) => {
    button.addEventListener('click', async () => {
      const fileId = Number(button.dataset.reprocessFile);
      setBusy(button, true, 'Memproses…');
      try {
        await api.reprocessFile(project.id, fileId);
        toast('Ekstraksi dokumen diperbarui.', 'success');
        navigate(buildUrl(`/projects/${project.id}`, { tab: 'dokumen' }), { replace: true });
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal memproses ulang dokumen.', 'error');
        setBusy(button, false);
      }
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-download]').forEach((button) => {
    button.addEventListener('click', async () => {
      const fileId = Number(button.dataset.download);
      try {
        const blob = await api.downloadFile(project.id, fileId);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = files.find((file) => file.id === fileId)?.file_name || 'dokumen';
        link.click();
        URL.revokeObjectURL(url);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal mengunduh file.', 'error');
      }
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-delete-file]').forEach((button) => {
    button.addEventListener('click', () => {
      const fileId = Number(button.dataset.deleteFile);
      const file = files.find((item) => item.id === fileId);
      openDialog({
        title: 'Hapus dokumen?',
        subtitle: 'Tindakan ini tidak dapat dibatalkan.',
        size: 'sm',
        body: `<p>Hapus <strong>${escapeHtml(file?.file_name || 'file')}</strong> dari proyek ini?</p>`,
        footer: `<button type="button" class="btn btn-ghost" data-dialog-close>Batal</button>
          <button type="button" class="btn btn-danger" id="confirm-delete-file">${icon('i-x')} Hapus</button>`,
        onMount: (dialog, close) => {
          dialog.querySelectorAll('[data-dialog-close]').forEach((node) => node.addEventListener('click', close));
          qs('#confirm-delete-file', dialog)?.addEventListener('click', async () => {
            try {
              await api.deleteFile(project.id, fileId);
              close();
              toast('File dihapus.', 'success');
              navigate(buildUrl(`/projects/${project.id}`, { tab: 'dokumen' }), { replace: true });
            } catch (error) {
              toast(error instanceof Error ? error.message : 'Gagal menghapus file.', 'error');
            }
          });
        },
      });
    });
  });
}

/* ----------------------------- Actions ----------------------------- */

async function runAnalysis(container: HTMLElement, project: ProjectDetail, button: HTMLButtonElement | null): Promise<void> {
  setBusy(button, true, 'Menjalankan…');
  const status = qs('#run-status', container);
  if (status) {
    status.hidden = false;
    status.innerHTML = `<span class="spinner" aria-hidden="true"></span> Menjalankan 4 agen AI berurutan…`;
  }
  try {
    const analysis = await runAnalysisFlow(project.id, (partial) => {
      if (!status) return;
      status.innerHTML = `<span class="spinner" aria-hidden="true"></span> Analisis berjalan · ${partial.progress}% · ${escapeHtml(partial.status)}`;
    });
    if (analysis.status === 'waiting_approval') {
      toast('Analisis selesai. Beberapa keputusan menunggu persetujuan Anda.', 'warning');
    } else if (analysis.status === 'failed') {
      toast(`Analisis gagal: ${analysis.error || 'lihat detail'}`, 'error');
    } else {
      toast('Analisis selesai. Zonasi, RAB, timeline, dan laporan QA diperbarui.', 'success');
    }
    navigate(buildUrl(`/projects/${project.id}`, { tab: 'ringkasan' }), { replace: true });
  } catch (error) {
    if (error instanceof AnalysisCancelledError) return;
    toast(error instanceof Error ? error.message : 'Analisis gagal.', 'error');
    setBusy(button, false);
    if (status) status.hidden = true;
  }
}

const GROUP_LABEL: Record<string, string> = {
  struktur: 'Struktur', dinding: 'Dinding', atap: 'Atap', mep: 'MEP',
};

/** Ringkasan ruang dari form dinamis; jatuh ke jumlah kamar untuk data lama. */
function roomSummary(rooms: BuildingRequirements['rooms']): string {
  if (!Array.isArray(rooms) || !rooms.length) return 'Belum dirinci';
  const total = rooms.reduce((sum, room) => sum + (Number(room.count) || 1), 0);
  return `${total} ruang · ${escapeHtml(rooms.slice(0, 3).map((room) => room.label || room.key).join(', '))}${rooms.length > 3 ? '…' : ''}`;
}

/** Kombinasi kualitas per kelompok, atau nilai tunggal untuk data lama. */
function qualitySummary(building: BuildingRequirements): string {
  const mix = building.quality_mix ?? {};
  const entries = Object.entries(mix);
  if (entries.length) {
    return entries.map(([group, level]) => `${escapeHtml(GROUP_LABEL[group] ?? group)} ${escapeHtml(level)}`).join(' · ');
  }
  return escapeHtml(String(building.quality ?? '—'));
}

function openDeleteProject(project: ProjectDetail): void {
  openDialog({
    title: 'Hapus proyek?',
    subtitle: 'Tindakan ini tidak dapat dibatalkan.',
    size: 'sm',
    body: `<p>Proyek <strong>${escapeHtml(project.name)}</strong> beserta analisis, approval, timeline,
      dan dokumen terunggahnya akan dihapus permanen.</p>
      <label class="field"><span>Ketik nama proyek untuk konfirmasi</span>
        <input type="text" id="delete-confirm-input" autocomplete="off" placeholder="${escapeHtml(project.name)}">
      </label>`,
    footer: `<button type="button" class="btn btn-ghost" data-dialog-close>Batal</button>
      <button type="button" class="btn btn-danger" id="confirm-delete-project" disabled>${icon('i-x')} Hapus permanen</button>`,
    onMount: (dialog, close) => {
      dialog.querySelectorAll('[data-dialog-close]').forEach((node) => node.addEventListener('click', close));
      const input = qs<HTMLInputElement>('#delete-confirm-input', dialog);
      const confirm = qs<HTMLButtonElement>('#confirm-delete-project', dialog);
      input?.addEventListener('input', () => {
        if (confirm) confirm.disabled = input.value.trim() !== project.name.trim();
      });
      confirm?.addEventListener('click', async () => {
        setBusy(confirm, true, 'Menghapus…');
        try {
          await api.deleteProject(project.id);
          close();
          setBreadcrumb('Proyek');
          toast(`Proyek “${project.name}” dihapus.`, 'success');
          navigate('/projects', { replace: true });
        } catch (error) {
          setBusy(confirm, false);
          toast(error instanceof Error ? error.message : 'Gagal menghapus proyek.', 'error');
        }
      });
      input?.focus();
    },
  });
}

async function enableTimeline(project: ProjectDetail, button: HTMLButtonElement, tab: Tab): Promise<void> {
  setBusy(button, true, 'Mengaktifkan…');
  try {
    await api.updateProject(project.id, {
      building_requirements: { ...project.building_requirements, timeline_enabled: true },
    });
    toast('Timeline diaktifkan. Jalankan analisis ulang untuk menyusun jadwal.', 'success');
    navigate(buildUrl(`/projects/${project.id}`, { tab }), { replace: true });
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Gagal mengaktifkan timeline.', 'error');
    setBusy(button, false);
  }
}

function openEditProject(project: ProjectDetail, onDone: () => void): void {
  const land = project.land_info;
  openDialog({
    title: 'Edit data proyek',
    subtitle: 'Perbarui informasi dasar proyek.',
    size: 'md',
    body: `<form class="form-stack" id="edit-project-form">
      <label class="field"><span>Nama proyek</span><input name="name" value="${escapeHtml(project.name)}" required minlength="2"></label>
      <label class="field"><span>Lokasi</span><input name="location" value="${escapeHtml(project.location || '')}"></label>
      <div class="field-row">
        <label class="field"><span>Panjang lahan (m)</span><input type="number" name="length" min="1" step="0.5" value="${Number(land.length) || ''}"></label>
        <label class="field"><span>Lebar lahan (m)</span><input type="number" name="width" min="1" step="0.5" value="${Number(land.width) || ''}"></label>
      </div>
      <label class="field"><span>Luas lahan (m²)</span>
        <input type="number" name="area" min="9" step="1" value="${Number(land.area) || ''}" placeholder="otomatis dari panjang × lebar">
        <small class="field-note">Boleh diisi langsung sesuai sertifikat/denah; kosongkan agar dihitung dari panjang × lebar.</small>
      </label>
      <label class="field"><span>Batas anggaran (opsional)</span><input type="number" name="budget_limit" min="1000000" step="1000000" value="${Number(project.budget_limit) || ''}">
        <small class="field-note">Kosongkan bila tidak ingin memakai batas; RAB tetap dihitung sistem.</small>
      </label>
    </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-dialog-close>Batal</button>
      <button type="button" class="btn btn-primary" id="save-project">${icon('i-check')} Simpan</button>`,
    onMount: (dialog, close) => {
      dialog.querySelectorAll('[data-dialog-close]').forEach((node) => node.addEventListener('click', close));
      qs('#save-project', dialog)?.addEventListener('click', async () => {
        const form = qs<HTMLFormElement>('#edit-project-form', dialog);
        if (!form) return;
        const data = new FormData(form);
        const length = Number(data.get('length')) || Number(land.length) || 0;
        const width = Number(data.get('width')) || Number(land.width) || 0;
        const area = Number(data.get('area')) || (length * width) || Number(land.area) || 0;
        const name = String(data.get('name') || '').trim();
        if (name.length < 2) { toast('Nama proyek minimal 2 karakter.', 'warning'); return; }
        try {
          await api.updateProject(project.id, {
            name,
            location: String(data.get('location') || '').trim() || undefined,
            budget_limit: Number(data.get('budget_limit')) || undefined,
            land_info: { ...land, length, width, area },
          });
          close();
          toast('Data proyek diperbarui.', 'success');
          onDone();
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Gagal memperbarui proyek.', 'error');
        }
      });
    },
  });
}

function pollAnalysis(container: HTMLElement, projectId: number, token: number): void {
  pollTimer = window.setTimeout(async () => {
    if (token !== renderToken) return;
    try {
      const analysis = await api.getAnalysis(projectId);
      if (token !== renderToken) return;
      if (['queued', 'running'].includes(analysis.status)) {
        const status = qs('#run-status', container);
        if (status) {
          status.hidden = false;
          status.innerHTML = `<span class="spinner" aria-hidden="true"></span> Analisis berjalan · ${analysis.progress}% · ${escapeHtml(analysis.status)}`;
        }
        pollAnalysis(container, projectId, token);
      } else {
        navigate(buildUrl(`/projects/${projectId}`, { tab: new URLSearchParams(window.location.search).get('tab') || 'ringkasan' }), { replace: true });
      }
    } catch {
      // Diamkan; pengguna dapat memuat ulang halaman.
    }
  }, 1800);
}

export { qsa };

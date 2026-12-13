import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { buildUrl, navigate, projectUrl } from '../router.js';
import type { Analysis, AnalysisSummary, Approval } from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, qs, qsa, shortDate, skeleton, statusPill,
} from '../utils.js';
import { pageHeader, openApprovalDialog, runAnalysisFlow } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { updateApprovalBadge } from '../layout.js';
import { toast } from '../utils.js';

const PAGE_SIZE = 10;

const AGENT_LABEL: Record<string, string> = {
  house_planning: 'House Planning',
  cost_estimation: 'Cost Estimation',
  budget_optimization: 'Budget Optimization',
  quality_assurance: 'Quality Assurance',
};

export async function renderAgents(container: HTMLElement, route: RouteInfo): Promise<void> {
  const filter = route.query.get('filter') ?? '';
  const page = Math.max(1, Number(route.query.get('page')) || 1);
  const selectedId = Number(route.query.get('analysis')) || null;

  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Orkestrasi',
    title: 'AI Agents',
    subtitle: 'Riwayat analisis 4 agen spesialis, jejak tool calling, dan keputusan manusia.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  })}
    <section class="card toolbar" data-anim>
      <div class="segmented" role="tablist" aria-label="Filter analisis">
        <a class="seg ${!filter ? 'active' : ''}" role="tab" aria-selected="${!filter}" href="/agents">Semua</a>
        <a class="seg ${filter === 'pending' ? 'active' : ''}" role="tab" aria-selected="${filter === 'pending'}" href="/agents?filter=pending">Menunggu approval</a>
        <a class="seg ${filter === 'running' ? 'active' : ''}" role="tab" aria-selected="${filter === 'running'}" href="/agents?filter=running">Berjalan</a>
      </div>
      <p class="toolbar-note">${icon('i-info')} Mode deterministik tetap berjalan tanpa model AI lokal.</p>
    </section>

    <div class="agents-layout">
      <section class="card panel" id="analysis-list" aria-live="polite">${skeleton(3)}</section>
      <aside class="card panel" id="analysis-detail">${skeleton(3)}</aside>
    </div>`;

  let summaries: AnalysisSummary[] = [];
  try {
    const response = await api.listAnalyses({ limit: 100 });
    summaries = response.items;
  } catch (error) {
    const list = qs('#analysis-list', container);
    if (list) list.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat analisis.');
    return;
  }

  const filtered = summaries.filter((item) => {
    if (filter === 'pending') return item.pending_approvals > 0 || item.status === 'waiting_approval';
    if (filter === 'running') return ['queued', 'running'].includes(item.status);
    return true;
  });

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  renderList(container, pageItems, selectedId, filter, safePage, pages, filtered.length);

  const target = selectedId ?? pageItems[0]?.id ?? filtered[0]?.id ?? null;
  if (target) void showDetail(container, target);

  animatePage(container);
}

function renderList(
  container: HTMLElement,
  items: AnalysisSummary[],
  selectedId: number | null,
  filter: string,
  page: number,
  pages: number,
  total: number,
): void {
  const list = qs('#analysis-list', container);
  if (!list) return;

  if (!items.length) {
    list.innerHTML = `<div class="panel-head"><div><h2>Riwayat analisis</h2><p>Belum ada analisis.</p></div></div>
      ${emptyState('Belum ada analisis', 'Buka proyek lalu jalankan analisis agar 4 agen bekerja.', `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`)}`;
    return;
  }

  list.innerHTML = `
    <div class="panel-head">
      <div><h2>Riwayat analisis</h2><p>${total} analisis${filter === 'pending' ? ' menunggu approval' : filter === 'running' ? ' sedang berjalan' : ''}.</p></div>
    </div>
    <ul class="analysis-list">
      ${items.map((item) => `<li>
        <a class="analysis-item ${item.id === selectedId ? 'active' : ''}" href="${buildUrl('/agents', { filter: filter || undefined, analysis: item.id, page: page > 1 ? page : undefined })}">
          <div class="analysis-item-head">
            <strong>${escapeHtml(item.project_name)}</strong>
            ${statusPill(item.status)}
          </div>
          <p>${escapeHtml(item.summary || 'Ringkasan belum tersedia.')}</p>
          <div class="analysis-item-meta">
            <span>${icon('i-bot')} #${item.id}</span>
            <span>${icon('i-calendar')} ${shortDate(item.completed_at || item.created_at)}</span>
            ${item.pending_approvals ? `<span class="pill tone-warning">${item.pending_approvals} approval</span>` : ''}
            ${item.confidence_score !== null ? `<span>${formatNumber(Number(item.confidence_score) * 100, 0)}% keyakinan</span>` : ''}
          </div>
        </a>
      </li>`).join('')}
    </ul>
    ${pages > 1 ? `<nav class="pagination" aria-label="Halaman analisis">
      ${page > 1 ? `<a class="page-btn" href="${buildUrl('/agents', { filter: filter || undefined, analysis: selectedId ?? undefined, page: page - 1 })}" aria-label="Sebelumnya">${icon('i-chev-left')}</a>` : `<span class="page-btn disabled">${icon('i-chev-left')}</span>`}
      <span class="page-info">Halaman ${page} dari ${pages}</span>
      ${page < pages ? `<a class="page-btn" href="${buildUrl('/agents', { filter: filter || undefined, analysis: selectedId ?? undefined, page: page + 1 })}" aria-label="Berikutnya">${icon('i-chev-right')}</a>` : `<span class="page-btn disabled">${icon('i-chev-right')}</span>`}
    </nav>` : ''}`;
}

async function showDetail(container: HTMLElement, analysisId: number): Promise<void> {
  const panel = qs('#analysis-detail', container);
  if (!panel) return;
  panel.innerHTML = skeleton(3);

  let analysis: Analysis;
  try {
    analysis = await api.analysisDetail(analysisId);
  } catch (error) {
    panel.innerHTML = `<div class="panel-head"><div><h2>Detail analisis</h2></div></div>${errorState(error instanceof Error ? error.message : 'Gagal memuat detail.')}`;
    return;
  }

  const pending = analysis.approvals.filter((approval) => approval.status === 'pending');
  updateApprovalBadge(pending.length);

  panel.innerHTML = `
    <div class="panel-head">
      <div><h2>Analisis #${analysis.id}</h2><p>Mode ${escapeHtml(analysis.mode)} · ${statusPill(analysis.status)}</p></div>
      <a class="link-btn" href="${projectUrl(analysis.project_id, 'ai')}">Buka proyek ${icon('i-arrow-right')}</a>
    </div>

    ${analysis.summary ? `<p class="insight-line">${icon('i-sparkles')} ${escapeHtml(analysis.summary)}</p>` : ''}
    ${analysis.error ? `<p class="inline-alert tone-danger">${icon('i-alert')} ${escapeHtml(analysis.error)}</p>` : ''}

    <ul class="agent-list compact">
      ${analysis.agents.map((agent) => `<li class="agent-row">
        <span class="agent-icon tone-${agent.mode === 'llm' ? 'success' : 'neutral'}">${icon('i-bot')}</span>
        <div class="agent-info">
          <div class="agent-line"><strong>${escapeHtml(AGENT_LABEL[agent.agent_name] || agent.agent_label)}</strong>
            <span class="pill tone-${agent.status === 'completed' ? 'success' : agent.status === 'failed' ? 'danger' : 'warning'}">${escapeHtml(agent.status)}</span></div>
          <div class="meter small"><span style="width:${agent.status === 'completed' ? 100 : agent.progress}%"></span></div>
        </div>
      </li>`).join('')}
    </ul>

    ${pending.length ? `<button class="btn btn-primary btn-block" type="button" id="agents-approve">${icon('i-check-circle')} Tinjau ${pending.length} approval</button>` : ''}

    ${analysis.approvals.length ? `<div class="detail-block">
      <h3>Keputusan</h3>
      <ul class="approval-list compact">${analysis.approvals.map(approvalRow).join('')}</ul>
    </div>` : ''}

    ${analysis.tool_calls.length ? `<div class="detail-block">
      <h3>Tool terakhir</h3>
      <ul class="trace-list">${analysis.tool_calls.slice(-6).reverse().map((call) => `<li>
        <code>${escapeHtml(call.tool_name)}</code>
        <span class="pill tone-${call.status === 'ok' ? 'success' : call.status === 'error' ? 'danger' : 'warning'}">${escapeHtml(call.status)}</span>
        <small>${formatNumber(Number(call.duration_ms) || 0)} ms</small>
      </li>`).join('')}</ul>
    </div>` : ''}

    ${analysis.status === 'waiting_approval' ? '' : `<button class="btn btn-secondary btn-block" type="button" id="agents-rerun">${icon('i-play')} Analisis ulang proyek</button>`}`;

  qs('#agents-approve', panel)?.addEventListener('click', () => {
    openApprovalDialog(analysis, () => navigate(buildUrl('/agents', { analysis: analysis.id }), { replace: true }));
  });

  qs('#agents-rerun', panel)?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    button.disabled = true;
    button.innerHTML = `<span class="spinner" aria-hidden="true"></span> Menjalankan…`;
    try {
      await runAnalysisFlow(analysis.project_id, (partial) => {
        button.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${partial.progress}%`;
      });
      toast('Analisis selesai.', 'success');
      navigate(buildUrl('/agents', { analysis: analysis.id }), { replace: true });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Analisis gagal.', 'error');
      button.disabled = false;
      button.innerHTML = `${icon('i-play')} Analisis ulang proyek`;
    }
  });

  qsa('[data-agent-approve]', panel).forEach((node) => {
    node.addEventListener('click', () => {
      void node;
      openApprovalDialog(analysis, () => navigate(buildUrl('/agents', { analysis: analysis.id }), { replace: true }));
    });
  });
}

function approvalRow(approval: Approval): string {
  return `<li class="approval-row">
    <div><strong>${escapeHtml(approval.title)}</strong><p>${escapeHtml(approval.description || '')}</p>
      <small>${escapeHtml(approval.decision_type)} · ${shortDate(approval.approved_at || approval.created_at)}</small></div>
    ${statusPill(approval.status)}
  </li>`;
}

import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { buildUrl, navigate, projectUrl } from '../router.js';
import type { Analysis, AnalysisSummary, Approval } from '../types.js';
import {
  DECISION_TYPE_LABEL, emptyState, errorState, escapeHtml, formatNumber, icon, qs, qsa, shortDate, skeleton, statusPill, statusWord,
} from '../utils.js';
import { pageHeader, openApprovalDialog, runAnalysisFlow } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { updateApprovalBadge } from '../layout.js';
import { toast } from '../utils.js';

const PAGE_SIZE = 10;

const AGENT_LABEL: Record<string, string> = {
  house_planning: 'Perencanaan Ruang',
  cost_estimation: 'Perkiraan Biaya',
  budget_optimization: 'Optimasi Anggaran',
  quality_assurance: 'Pengecekan Kualitas',
};

/** Kartu penjelasan 4 agen untuk panel pemanggilan langsung. */
const SPECIALIST_CARDS: Array<{ value: string; label: string; desc: string }> = [
  {
    value: 'house_planning',
    label: 'Perencanaan Ruang',
    desc: 'Menyusun pembagian ruang dan kebutuhan luas bangunan dari jumlah penghuni dan ukuran lahan.',
  },
  {
    value: 'cost_estimation',
    label: 'Perkiraan Biaya',
    desc: 'Menghitung RAB: kebutuhan bahan, upah, dan alat dari standar satuan bangunan dan harga data proyek.',
  },
  {
    value: 'budget_optimization',
    label: 'Optimasi Anggaran',
    desc: 'Mencari cara menghemat biaya tanpa mengurangi kebutuhan utama, dengan pilihan penghematan yang jelas.',
  },
  {
    value: 'quality_assurance',
    label: 'Pengecekan Kualitas',
    desc: 'Memeriksa konsistensi data dan aturan bangunan (seperti batas tutupan lahan), lalu melaporkan risikonya.',
  },
];

export async function renderAgents(container: HTMLElement, route: RouteInfo): Promise<void> {
  const filter = route.query.get('filter') ?? '';
  const page = Math.max(1, Number(route.query.get('page')) || 1);
  const selectedId = Number(route.query.get('analysis')) || null;

  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Agen AI',
    title: 'Agen AI',
    subtitle: 'Lihat riwayat analisis proyek, hasil kerja 4 agen AI, dan keputusan yang menunggu persetujuan Anda.',
    actions: `<a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`,
  })}
    <section class="card panel" aria-labelledby="agent-roles-title">
      <div class="panel-head"><div><h2 id="agent-roles-title">Apa yang dikerjakan 4 agen AI?</h2><p>Setiap agen punya satu tugas. Angka selalu dihitung sistem dari data proyek; AI hanya membantu menjelaskan hasilnya.</p></div></div>
      <div class="agent-role-grid">
        ${SPECIALIST_CARDS.map((card, index) => `
          <article class="agent-role-card">
            <span class="agent-role-num">${index + 1}</span>
            <div><strong>${card.label}</strong><p>${card.desc}</p></div>
          </article>`).join('')}
      </div>
    </section>
    <section class="card toolbar" data-anim>
      <div class="segmented" role="tablist" aria-label="Filter analisis">
        <a class="seg ${!filter ? 'active' : ''}" role="tab" aria-selected="${!filter}" href="/agents">Semua</a>
        <a class="seg ${filter === 'pending' ? 'active' : ''}" role="tab" aria-selected="${filter === 'pending'}" href="/agents?filter=pending">Menunggu persetujuan</a>
        <a class="seg ${filter === 'running' ? 'active' : ''}" role="tab" aria-selected="${filter === 'running'}" href="/agents?filter=running">Berjalan</a>
      </div>
      <p class="toolbar-note">${icon('i-info')} Perhitungan tetap berjalan tanpa model AI lokal — AI hanya menambah penjelasan bahasa.</p>
    </section>

    <section class="card panel" data-specialist-panel>
      <details data-specialist-details>
        <summary class="panel-summary">
          <h2>Coba satu agen secara manual</h2>
          <p>Khusus pengujian/tingkat lanjut: jalankan satu agen sendiri dengan parameter teknis. Untuk pemakaian sehari-hari, cukup buat proyek lalu jalankan analisis, atau gunakan tab "Asisten AI" di detail proyek.</p>
        </summary>
        <form class="form-stack" data-specialist-form>
          <div class="specialist-picker" role="radiogroup" aria-label="Pilih agen">
            ${SPECIALIST_CARDS.map((card) => `
              <label class="specialist-card">
                <input type="radio" name="specialist" value="${card.value}" ${card.value === 'house_planning' ? 'checked' : ''}>
                <span class="specialist-card-body">
                  <strong>${card.label}</strong>
                  <small>${card.desc}</small>
                </span>
              </label>`).join('')}
          </div>
          <div class="field-row">
            <div class="field">
              <span>Penjelasan AI</span>
              <label class="check"><input type="checkbox" name="narrate"> <span>Tambahkan penjelasan AI (butuh layanan AI lokal)</span></label>
            </div>
          </div>
          <details class="orch-details">
            <summary>Pengaturan teknis (opsional)</summary>
            <p class="field-hint muted small">Nilai contoh sudah terisi otomatis sesuai agen. Biarkan apa adanya bila tidak yakin — ubah hanya bila Anda tahu arti tiap nilainya.</p>
            <label class="field">
              <span>Parameter agen (format JSON)</span>
              <textarea name="input" rows="4" spellcheck="false">{"occupants":4,"floors":1,"land":{"length":10,"width":8}}</textarea>
            </label>
          </details>
          <div class="orch-actions">
            <button class="btn btn-primary btn-sm" type="submit" data-specialist-run>${icon('i-play')} Jalankan agen</button>
          </div>
        </form>
        <div data-specialist-output aria-live="polite"></div>
      </details>
    </section>

    <div class="agents-layout">
      <section class="card panel" id="analysis-list" aria-live="polite">${skeleton(3)}</section>
      <aside class="card panel" id="analysis-detail">${skeleton(3)}</aside>
    </div>`;

  bindSpecialistPanel(container);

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
  if (target) {
    void showDetail(container, target);
  } else {
    // Tanpa target (daftar kosong / filter tidak ada hasilnya) panel detail
    // harus diberi state kosong, bukan skeleton yang "loading" selamanya.
    const detail = qs('#analysis-detail', container);
    if (detail) {
      detail.innerHTML = `<div class="panel-head"><div><h2>Detail analisis</h2></div></div>
        ${emptyState('Tidak ada yang bisa ditampilkan', filter ? 'Filter saat ini tidak menemukan analisis. Coba filter "Semua".' : 'Jalankan analisis pada sebuah proyek untuk melihat detail di sini.')}`;
    }
  }

  animatePage(container);
}

const SPECIALIST_PRESETS: Record<string, Record<string, unknown>> = {
  house_planning: { occupants: 4, floors: 1, land: { length: 10, width: 8 } },
  cost_estimation: { budget_limit: 500000000, project: { building_area: 80, floors: 1 } },
  budget_optimization: { budget_limit: 500000000 },
  quality_assurance: { planning: { building_area: 80, floors: 1 }, budget_limit: 500000000 },
};

function bindSpecialistPanel(container: HTMLElement): void {
  const form = qs<HTMLFormElement>('[data-specialist-form]', container);
  const output = qs<HTMLElement>('[data-specialist-output]', container);
  if (!form || !output) return;
  const inputArea = qs<HTMLTextAreaElement>('textarea[name="input"]', form)!;

  const syncPreset = (): void => {
    const value = (qs<HTMLInputElement>('input[name="specialist"]:checked', form)?.value) ?? 'house_planning';
    inputArea.value = JSON.stringify(SPECIALIST_PRESETS[value] ?? {}, null, 2);
  };
  qsa<HTMLInputElement>('input[name="specialist"]', form).forEach((radio) => {
    radio.addEventListener('change', syncPreset);
  });
  syncPreset();

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = qs<HTMLButtonElement>('[data-specialist-run]', form)!;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(inputArea.value || '{}') as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Input harus objek JSON');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Input JSON tidak valid.', 'error');
      return;
    }
    const narrate = qs<HTMLInputElement>('input[name="narrate"]', form)?.checked ?? false;
    button.disabled = true;
    button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Menjalankan…';
    output.innerHTML = skeleton(2);
    try {
      const specialist = qs<HTMLInputElement>('input[name="specialist"]:checked', form)?.value ?? 'house_planning';
      const result = await api.runSpecialist(specialist, { input: parsed, narrate });
      output.innerHTML = `<div class="orch-result">
        <div class="orch-result-head">
          <span class="pill tone-${result.status === 'complete' ? 'success' : result.status === 'partial' ? 'warning' : 'neutral'}">${escapeHtml(statusWord(result.status))}</span>
          <p>${escapeHtml(result.summary || '')}</p>
        </div>
        ${result.narration ? `<div class="orch-narration"><p class="orch-narration-label">${icon('i-sparkles')} Penjelasan AI — bukan sumber angka</p><p>${escapeHtml(result.narration)}</p></div>` : ''}
        ${result.warnings.length ? `<ul class="orch-list tone-warning">${result.warnings.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
        <details class="orch-details"><summary>Hasil perhitungan (JSON)</summary>
          <pre class="muted small" style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(JSON.stringify(result.result, null, 2))}</pre>
        </details>
      </div>`;
      toast('Agen selesai dijalankan.', 'success');
    } catch (error) {
      output.innerHTML = errorState(error instanceof Error ? error.message : 'Agen gagal dijalankan.');
      toast(error instanceof Error ? error.message : 'Agen gagal dijalankan.', 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = `${icon('i-play')} Jalankan agen`;
    }
  });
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
      <div><h2>Riwayat analisis</h2><p>${total} analisis${filter === 'pending' ? ' menunggu persetujuan' : filter === 'running' ? ' sedang berjalan' : ''}.</p></div>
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
      <div><h2>Analisis #${analysis.id}</h2><p>Mode ${escapeHtml(statusWord(analysis.mode))} · ${statusPill(analysis.status)}</p></div>
      <a class="link-btn" href="${projectUrl(analysis.project_id, 'ai')}">Buka proyek ${icon('i-arrow-right')}</a>
    </div>

    ${analysis.summary ? `<p class="insight-line">${icon('i-sparkles')} ${escapeHtml(analysis.summary)}</p>` : ''}
    ${analysis.error ? `<p class="inline-alert tone-danger">${icon('i-alert')} ${escapeHtml(analysis.error)}</p>` : ''}

    <ul class="agent-list compact">
      ${analysis.agents.map((agent) => `<li class="agent-row">
        <span class="agent-icon tone-${agent.mode === 'llm' ? 'success' : 'neutral'}">${icon('i-bot')}</span>
        <div class="agent-info">
          <div class="agent-line"><strong>${escapeHtml(AGENT_LABEL[agent.agent_name] || agent.agent_label)}</strong>
            <span class="pill tone-${agent.status === 'completed' ? 'success' : agent.status === 'failed' ? 'danger' : 'warning'}">${escapeHtml(statusWord(agent.status))}</span></div>
          <div class="meter small"><span style="width:${agent.status === 'completed' ? 100 : agent.progress}%"></span></div>
        </div>
      </li>`).join('')}
    </ul>

    ${pending.length ? `<button class="btn btn-primary btn-block" type="button" id="agents-approve">${icon('i-check-circle')} Tinjau ${pending.length} persetujuan</button>` : ''}

    ${analysis.approvals.length ? `<div class="detail-block">
      <h3>Keputusan persetujuan</h3>
      <ul class="approval-list compact">${analysis.approvals.map(approvalRow).join('')}</ul>
    </div>` : ''}

    ${analysis.tool_calls.length ? `<div class="detail-block">
      <h3>Langkah perhitungan terakhir</h3>
      <ul class="trace-list">${analysis.tool_calls.slice(-6).reverse().map((call) => `<li>
        <code>${escapeHtml(call.tool_name)}</code>
        <span class="pill tone-${call.status === 'ok' ? 'success' : call.status === 'error' ? 'danger' : 'warning'}">${escapeHtml(statusWord(call.status))}</span>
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
      <small>${escapeHtml(DECISION_TYPE_LABEL[approval.decision_type] || approval.decision_type)} · ${shortDate(approval.approved_at || approval.created_at)}</small></div>
    ${statusPill(approval.status)}
  </li>`;
}

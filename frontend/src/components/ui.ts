import { api } from '../api.js';
import type {
  Analysis, Approval, Project,
} from '../types.js';
import { buildUrl, navigate, projectUrl } from '../router.js';
import { onRouteCleanup } from '../lifecycle.js';
import { notifyAnalysisStarted } from './analysis-bar.js';
import {
  areaOf, closeDialog, DECISION_TYPE_LABEL, escapeHtml, formatNumber, icon, moneyShort, openDialog, rabStatusLabel, statusPill, toast,
} from '../utils.js';
import { rememberActiveProject } from '../state/active-project.js';

export interface PageHeaderOptions {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: string;
}

export function pageHeader(options: PageHeaderOptions): string {
  return `<header class="page-head" data-anim>
    <div>
      ${options.eyebrow ? `<p class="eyebrow">${escapeHtml(options.eyebrow)}</p>` : ''}
      <h1>${escapeHtml(options.title)}</h1>
      ${options.subtitle ? `<p class="page-sub">${escapeHtml(options.subtitle)}</p>` : ''}
    </div>
    ${options.actions ? `<div class="page-actions">${options.actions}</div>` : ''}
  </header>`;
}

export function statCard(options: {
  label: string; value: string; hint?: string; icon: string; tone?: string;
  countTo?: number; countDecimals?: number; countSuffix?: string; countPrefix?: string;
}): string {
  const counter = options.countTo !== undefined
    ? `<p class="stat-value" data-count-to="${options.countTo}" data-count-decimals="${options.countDecimals ?? 0}" data-count-prefix="${escapeHtml(options.countPrefix ?? '')}" data-count-suffix="${escapeHtml(options.countSuffix ?? '')}">${escapeHtml(options.value)}</p>`
    : `<p class="stat-value">${escapeHtml(options.value)}</p>`;
  return `<article class="card stat-card" data-anim>
    <div class="stat-top">
      <span class="stat-icon tone-${options.tone ?? 'info'}">${icon(options.icon)}</span>
      ${options.hint ? `<span class="stat-hint">${escapeHtml(options.hint)}</span>` : ''}
    </div>
    ${counter}
    <p class="stat-label">${escapeHtml(options.label)}</p>
  </article>`;
}

export function projectCard(project: Project): string {
  const area = areaOf(project);
  const analyzed = Boolean(project.latest_analysis_id);
  return `<article class="card project-card" data-anim>
    <div class="project-card-top">
      ${statusPill(project.status)}
      <span class="project-budget">${moneyShort(project.budget_limit)}</span>
    </div>
    <h3><a href="/projects/${project.id}">${escapeHtml(project.name)}</a></h3>
    <p class="project-meta">${icon('i-pin')} ${escapeHtml(project.location || 'Lokasi belum diisi')}${area ? ` · ${formatNumber(area)} m²` : ''}</p>
    <div class="meter" aria-label="Progres ${project.progress}%"><span style="width:${Math.max(0, Math.min(100, Number(project.progress) || 0))}%"></span></div>
    <div class="project-card-foot">
      <span>${Number(project.progress) || 0}% selesai</span>
      <a class="link-btn" href="/projects/${project.id}">${analyzed ? 'Lihat detail' : 'Buka proyek'} ${icon('i-arrow-right')}</a>
    </div>
  </article>`;
}

export function emptyProjectCard(): string {
  return `<a class="card project-card project-card-new" href="/projects/new" data-anim>
    <span class="project-new-icon">${icon('i-plus')}</span>
    <strong>Buat proyek baru</strong>
    <p>Mulai dari data lahan dan kebutuhan ruang.</p>
  </a>`;
}

export function projectPicker(projects: Project[], selectedId: number | null, hrefFor: (id: number) => string): string {
  if (!projects.length) return '';
  return `<label class="project-picker">
    <span>Proyek</span>
    <select id="project-picker" aria-label="Pilih proyek">
      ${projects.map((project) => `<option value="${project.id}" ${project.id === selectedId ? 'selected' : ''}>${escapeHtml(project.name)}</option>`).join('')}
    </select>
  </label>
  <a class="btn btn-ghost btn-sm" id="project-picker-link" href="${selectedId ? hrefFor(selectedId) : '#'}">Buka detail</a>`;
}

export function bindProjectPicker(hrefFor: (id: number) => string): void {
  const picker = document.querySelector<HTMLSelectElement>('#project-picker');
  if (!picker) return;
  const link = document.querySelector<HTMLAnchorElement>('#project-picker-link');
  picker.addEventListener('change', () => {
    const id = Number(picker.value);
    if (link) link.href = hrefFor(id);
    navigate(hrefFor(id));
  });
}

export function projectSummaryBar(projects: Project[], selected: Project | null, hrefFor: (id: number) => string): string {
  return `<section class="project-context" data-anim>
    <div class="project-context-info">
      ${selected ? `<span class="eyebrow">Proyek aktif</span>
        <h2>${escapeHtml(selected.name)}</h2>
        <p>${escapeHtml(selected.location || 'Lokasi belum diisi')} · ${statusPill(selected.status)}</p>` : ''}
    </div>
    <div class="project-context-actions">${projectPicker(projects, selected?.id ?? null, hrefFor)}</div>
  </section>`;
}

/**
 * Pemilih proyek untuk halaman lintas-proyek (Perencanaan, RAB, Timeline).
 * Perpindahan proyek mempertahankan path halaman dan hanya mengganti query.
 */
export function projectSwitcher(
  projects: Project[],
  selectedId: number | null,
  path: string,
  extraQuery: Record<string, string | undefined> = {},
): string {
  if (!projects.length) {
    return `<div class="project-switcher">
      <p>Belum ada proyek. ${'<a class="link-btn" href="/projects/new">Buat proyek baru '}${icon('i-arrow-right')}</a></p>
    </div>`;
  }
  const options = projects.map((project) =>
    `<option value="${project.id}" ${project.id === selectedId ? 'selected' : ''}>${escapeHtml(project.name)}${project.status === 'draft' ? ' (draft)' : ''}</option>`).join('');
  return `<div class="project-switcher">
    <label class="project-picker">
      <span>Proyek aktif</span>
      <select id="project-picker" aria-label="Pilih proyek">${options}</select>
    </label>
    ${selectedId ? `<a class="btn btn-ghost btn-sm" href="/projects/${selectedId}">Detail proyek ${icon('i-arrow-right')}</a>` : ''}
  </div>
  <script type="application/json" id="project-switcher-config">${JSON.stringify({ path, extraQuery }).replace(/</g, '\\u003c')}</script>`;
}

export function bindProjectSwitcher(): void {
  const picker = document.querySelector<HTMLSelectElement>('#project-picker');
  const configNode = document.querySelector<HTMLScriptElement>('#project-switcher-config');
  if (!picker || !configNode) return;
  const config = JSON.parse(configNode.textContent || '{}') as {
    path: string;
    extraQuery?: Record<string, string | undefined>;
  };
  picker.addEventListener('change', () => {
    const projectId = Number(picker.value);
    rememberActiveProject(projectId);
    // Sudah berada di halaman yang sama: perbarui isi di tempat agar pilihan
    // proyek tidak menggulir ke atas atau memutar ulang animasi masuk.
    if (window.location.pathname === config.path) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(config.extraQuery ?? {})) {
        if (value !== undefined) params.set(key, String(value));
      }
      params.set('project', picker.value);
      window.history.replaceState(window.history.state, '', `${config.path}?${params.toString()}`);
      window.dispatchEvent(new CustomEvent('app:projectchange', {
        detail: { path: config.path, projectId },
      }));
      return;
    }
    const query: Record<string, string | number | undefined | null> = { ...config.extraQuery, project: picker.value };
    navigate(buildUrl(config.path, query));
  });
}

/** Dilempar saat pengguna meninggalkan halaman sebelum analisis selesai. */
export class AnalysisCancelledError extends Error {
  constructor() {
    super('Analisis dihentikan karena halaman ditinggalkan.');
    this.name = 'AnalysisCancelledError';
  }
}

/** Jalankan analisis lalu polling sampai selesai. */
export async function runAnalysisFlow(projectId: number, onProgress?: (analysis: Analysis) => void): Promise<Analysis> {
  let cancelled = false;
  const release = onRouteCleanup(() => { cancelled = true; });
  try {
    await api.analyze(projectId, { mode: 'auto' });
    // Bilah progres global ikut menyala; ia bertahan lintas rute dan refresh,
    // jadi pengguna tetap tahu analisis berjalan meski meninggalkan halaman ini.
    notifyAnalysisStarted(projectId);
    // Analisis `auto` memanggil LLM per agen (±25 s masing-masing di GPU 8 GB)
    // plus perhitungan deterministik, jadi batas 3 menit terlalu ketat.
    const deadline = Date.now() + 360000;
    while (Date.now() < deadline) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      if (cancelled) throw new AnalysisCancelledError();
      let analysis: Analysis;
      try {
        analysis = await api.getAnalysis(projectId);
      } catch (error) {
        if (error instanceof Error && 'status' in error && (error as { status?: number }).status === 404) continue;
        throw error;
      }
      if (cancelled) throw new AnalysisCancelledError();
      if (onProgress) onProgress(analysis);
      if (!['queued', 'running'].includes(analysis.status)) return analysis;
    }
    throw new Error('Analisis melewati batas waktu 6 menit. Buka halaman Agen AI untuk memeriksa status.');
  } finally {
    release();
  }
}

export function openApprovalDialog(analysis: Analysis, onDone: () => void): void {
  const approvals = (analysis.approvals || []).filter((approval) => approval.status === 'pending');
  if (!approvals.length) {
    toast('Tidak ada persetujuan tertunda untuk analisis ini.', 'info');
    return;
  }

  let index = 0;
  const total = approvals.length;

  const renderStep = (): void => {
    const approval = approvals[index];
    if (!approval) { closeDialog(); onDone(); return; }
    const isSafety = approval.decision_type === 'safety_approval';
    // Temuan QA hanya relevan pada keputusan kualitas; jangan diulang di
    // setiap langkah (anggaran & validasi RAB) agar dialog tidak terasa template.
    const issues = isSafety ? (analysis.qa_report?.issues?.slice(0, 4) ?? []) : [];
    const options = approval.options.length ? approval.options : [
      { value: 'approve', label: 'Setujui', description: 'Agen melanjutkan.' },
      { value: 'reject', label: 'Tolak', description: 'Agen menahan eksekusi.' },
    ];
    const title = DECISION_TYPE_LABEL[approval.decision_type] || 'Persetujuan diperlukan';

    openDialog({
      title,
      subtitle: total > 1
        ? `Keputusan ${index + 1} dari ${total} · ${approval.title}`
        : 'Persetujuan Anda diperlukan agar hasil boleh dipakai.',
      size: 'md',
      body: `
        <p class="dialog-lead">${escapeHtml(approval.title)}</p>
        ${approval.description ? `<p class="muted">${escapeHtml(approval.description)}</p>` : ''}
        ${issues.length ? `<ul class="finding-list">${issues.map((issue) => `<li><span class="pill tone-${issue.severity === 'critical' ? 'danger' : 'warning'}">${issue.severity === 'critical' ? 'Kritis' : 'Perhatian'}</span> ${escapeHtml(issue.message)}${issue.recommendation ? `<br><small class="muted">Saran: ${escapeHtml(issue.recommendation)}</small>` : ''}</li>`).join('')}</ul>` : ''}
        <fieldset class="choice-group">
          <legend>Pilih tindakan</legend>
          ${options.map((option, optionIndex) => `
            <label class="choice">
              <input type="radio" name="approval-choice" value="${escapeHtml(option.value)}" ${optionIndex === 0 ? 'checked' : ''}>
              <span><strong>${escapeHtml(option.label)}</strong><small class="muted">${escapeHtml(option.description || '')}</small>${option.impact ? `<small class="muted">Akibatnya: ${escapeHtml(option.impact)}</small>` : ''}</span>
            </label>`).join('')}
        </fieldset>
        <label class="field"><span>Catatan untuk keputusan ini (opsional)</span>
          <textarea id="approval-reason" rows="2" maxlength="1000" placeholder="Mis. lengkapi harga keramik dulu, atau setuju dengan catatan…"></textarea>
        </label>
        <p class="field-note">${icon('i-info')} Angka RAB tidak diubah oleh keputusan ini. Peran Anda: menentukan apakah hasil boleh dipakai — <strong>Setujui</strong> menerima hasil dan proyek lanjut; <strong>Tolak/Revisi</strong> menahan hasil dan meminta analisis ulang.</p>`,
      footer: `<button type="button" class="btn btn-ghost" data-dialog-close>Batal</button>
        <button type="button" class="btn btn-primary" id="approval-submit">${icon('i-check')} Kirim keputusan</button>`,
      onMount: (dialog, close) => {
        dialog.querySelectorAll('[data-dialog-close]').forEach((node) => node.addEventListener('click', close));
        dialog.querySelector<HTMLButtonElement>('#approval-submit')?.addEventListener('click', async (event) => {
          const button = event.currentTarget as HTMLButtonElement;
          const selected = dialog.querySelector<HTMLInputElement>('input[name="approval-choice"]:checked');
          if (!selected) { toast('Pilih salah satu tindakan.', 'warning'); return; }
          const reason = dialog.querySelector<HTMLTextAreaElement>('#approval-reason')?.value.trim();
          button.disabled = true;
          button.innerHTML = '<span class="spinner" aria-hidden="true"></span> Mengirim…';
          try {
            const decision = await api.decide(analysis.id, approval.id, {
              selected_option: selected.value,
              ...(reason ? { rejection_reason: reason } : {}),
            });
            const rabNote = decision.rab_status ? ` Status RAB: ${rabStatusLabel(decision.rab_status)}.` : '';
            toast((selected.value === 'reject' ? 'Keputusan ditolak.' : selected.value === 'adjust' || selected.value === 'engineer' ? 'Revisi diminta.' : 'Persetujuan diterima.') + rabNote, selected.value === 'reject' ? 'warning' : 'success');
            index += 1;
            if (index < approvals.length) renderStep();
            else { closeDialog(); onDone(); }
          } catch (error) {
            button.disabled = false;
            button.innerHTML = `${icon('i-check')} Kirim keputusan`;
            toast(error instanceof Error ? error.message : 'Gagal menyimpan keputusan.', 'error');
          }
        });
        dialog.querySelector<HTMLElement>('.dialog-card')?.focus();
      },
    });
  };
  renderStep();
}

export function pendingApprovalCount(analysis: Analysis | null): number {
  return (analysis?.approvals || []).filter((approval: Approval) => approval.status === 'pending').length;
}

export function detailLink(projectId: number, tab?: string): string {
  return projectUrl(projectId, tab);
}

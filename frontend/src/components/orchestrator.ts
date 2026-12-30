import { api } from '../api.js';
import { ApiError } from '../api.js';
import type {
  BudgetConsultation, OrchestratorResult, OrchestratorRunSummary, OrchestratorSummary, SpecialistOutput,
  SpecialistStage,
} from '../types.js';
import {
  errorState, escapeHtml, formatNumber, icon, money, qs, qsa, shortDate, skeleton, toast,
} from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';

/**
 * Fase 6 — tampilan AI Orchestrator.
 *
 * Modul ini hanya MENAMPILKAN hasil backend. Tidak ada perhitungan di sini:
 * semua angka berasal dari `construction/` lewat orchestrator.
 */

const STAGE_LABEL: Record<SpecialistStage, string> = {
  house_planning: 'Perencanaan Ruang',
  cost_estimation: 'Estimasi RAB',
  budget_optimization: 'Optimasi Anggaran',
  quality_assurance: 'Pemeriksaan QA',
};

const STAGE_ICON: Record<SpecialistStage, string> = {
  house_planning: 'i-plan',
  cost_estimation: 'i-receipt',
  budget_optimization: 'i-trending',
  quality_assurance: 'i-shield',
};

const STAGE_ORDER: SpecialistStage[] = [
  'house_planning', 'cost_estimation', 'budget_optimization', 'quality_assurance',
];

/** Saran yang mengisi kotak pesan; semuanya memetakan ke intent backend. */
const QUICK_PROMPTS = [
  { label: 'Rencanakan ruang', message: 'Tolong susun program ruang dan kebutuhan luas untuk rumah ini.' },
  { label: 'Hitung RAB', message: 'Berapa perkiraan RAB untuk rencana rumah ini?' },
  {
    label: 'Cek anggaran 100 juta',
    message: 'Saya punya anggaran 100 juta. Apakah cukup untuk lahan dan rencana rumah ini? Sarankan penyesuaian ruang atau rumah tumbuh, lalu hitung perkiraan RAB-nya.',
  },
  { label: 'Optimasi anggaran', message: 'Tolong optimasi anggaran agar lebih efisien.' },
  { label: 'Periksa kualitas', message: 'Periksa konsistensi data dan kelengkapan perhitungannya.' },
];

const STATUS_TONE: Record<string, string> = {
  complete: 'success',
  partial: 'warning',
  unavailable: 'neutral',
  failed: 'danger',
};

const STATUS_LABEL: Record<string, string> = {
  complete: 'Lengkap',
  partial: 'Sebagian',
  unavailable: 'Tidak tersedia',
  failed: 'Gagal',
};

export function stageLabel(stage: string): string {
  return STAGE_LABEL[stage as SpecialistStage] || stage;
}

export function orchestratorStatusPill(status: string): string {
  return `<span class="pill tone-${STATUS_TONE[status] || 'neutral'}">${escapeHtml(STATUS_LABEL[status] || status)}</span>`;
}

/* ------------------------------------------------------------------ */
/* Kerangka halaman                                                    */
/* ------------------------------------------------------------------ */

export interface OrchestratorPanel {
  /** Muat ulang riwayat percakapan. */
  refreshHistory: () => Promise<void>;
  /** Jalankan percakapan baru / lanjutan. */
  submit: (options: { message: string; conversationId?: number }) => Promise<void>;
}

/**
 * Pasang panel orchestrator ke dalam `host`.
 * `onFinished` dipanggil setelah percakapan selesai agar halaman bisa memuat
 * ulang analisis bila orchestrator memperbarui data proyek.
 */
export function mountOrchestrator(
  host: HTMLElement,
  projectId: number,
  onFinished?: () => void,
): OrchestratorPanel {
  let conversationId: number | null = null;
  let busy = false;
  let disposed = false;
  const release = onRouteCleanup(() => { disposed = true; });

  host.innerHTML = `
    <section class="card panel orchestrator" data-orch-root>
      <div class="panel-head">
        <div>
          <h2>Asisten AI Proyek</h2>
          <p>Tanyakan apa saja tentang proyek ini dalam kalimat sehari-hari — misalnya "hitung RAB saya". Tulis permintaan dalam bahasa sehari-hari; empat agen AI bekerja berurutan di belakang layar. Semua angka dihitung dari data proyek, AI hanya membantu menjelaskan hasilnya.</p>
        </div>
        <span class="pill tone-neutral" data-orch-conv>Percakapan baru</span>
      </div>

      <form class="orch-form" data-orch-form>
        <label class="field">
          <span>Permintaan</span>
          <textarea name="message" rows="2" maxlength="2000"
            placeholder="Contoh: anggaran saya 100 juta, apakah cukup? Atau: berapa RAB rumah ini dan periksa konsistensinya?"></textarea>
        </label>
        <div class="field-row">
          <label class="field">
            <span>Pilihan tahap</span>
            <select name="stage_mode" data-orch-stage-mode>
              <option value="auto">Otomatis dari permintaan</option>
              <option value="all">Jalankan semua tahap</option>
              <option value="custom">Pilih tahap sendiri</option>
            </select>
          </label>
          <div class="field" data-orch-stage-picks hidden>
            <span>Tahap yang dijalankan</span>
            <div class="orch-quick">
              ${STAGE_ORDER.map((stage) => `<label class="check"><input type="checkbox" name="stage" value="${stage}"> <span>${escapeHtml(STAGE_LABEL[stage])}</span></label>`).join('')}
            </div>
          </div>
        </div>
        <div class="orch-actions">
          <div class="orch-quick">
            ${QUICK_PROMPTS.map((prompt) => `<button class="chip" type="button" data-orch-quick="${escapeHtml(prompt.message)}">${escapeHtml(prompt.label)}</button>`).join('')}
          </div>
          <div class="orch-submit">
            <label class="check"><input type="checkbox" name="narrate"> <span>Pakai narasi AI</span></label>
            <button class="btn btn-primary" type="submit" data-orch-run>${icon('i-play')} Jalankan</button>
          </div>
        </div>
        <p class="orch-hint muted">Penjelasan AI butuh layanan model AI lokal; bila tidak tersedia, hasil tetap lengkap tanpa penjelasan.</p>
      </form>

      <div data-orch-output aria-live="polite"></div>
    </section>

    <section class="card panel" data-orch-history-panel>
      <div class="panel-head"><div><h2>Riwayat percakapan</h2><p>Percakapan tersimpan per proyek.</p></div></div>
      <div data-orch-history>${skeleton(2)}</div>
    </section>`;

  const form = qs<HTMLFormElement>('[data-orch-form]', host)!;
  const output = qs('[data-orch-output]', host)!;
  const historyBox = qs('[data-orch-history]', host)!;
  const convPill = qs('[data-orch-conv]', host)!;
  const runButton = qs<HTMLButtonElement>('[data-orch-run]', host)!;
  const messageInput = qs<HTMLTextAreaElement>('textarea[name="message"]', host)!;
  const stageMode = qs<HTMLSelectElement>('[data-orch-stage-mode]', host)!;
  const stagePicks = qs<HTMLElement>('[data-orch-stage-picks]', host)!;
  stageMode.addEventListener('change', () => {
    stagePicks.hidden = stageMode.value !== 'custom';
  });

  function setBusy(next: boolean): void {
    busy = next;
    runButton.disabled = next;
    runButton.innerHTML = next
      ? '<span class="spinner" aria-hidden="true"></span> Menjalankan…'
      : `${icon('i-play')} Jalankan`;
  }

  function renderHistory(rows: OrchestratorRunSummary[]): void {
    if (!rows.length) {
      historyBox.innerHTML = '<p class="muted">Belum ada percakapan untuk proyek ini.</p>';
      return;
    }
    historyBox.innerHTML = `<ul class="orch-history">${rows.map((row) => `
      <li>
        <div class="orch-history-head">
          <strong>#${row.id}</strong>
          ${orchestratorStatusPill(row.status)}
          <span class="muted">${shortDate(row.completed_at || row.created_at)}</span>
        </div>
        <p class="orch-history-msg">${escapeHtml(row.message || 'Tanpa pesan')}</p>
        <p class="muted small">${row.stages.map((stage) => escapeHtml(stageLabel(stage))).join(' · ') || 'Tidak ada tahap'}</p>
        <button class="link-btn" type="button" data-orch-resume="${row.id}">${icon('i-arrow-right')} Lanjutkan percakapan</button>
      </li>`).join('')}</ul>`;
  }

  async function refreshHistory(): Promise<void> {
    try {
      const rows = await api.orchestratorHistory(projectId, 8);
      if (disposed) return;
      renderHistory(rows);
    } catch (error) {
      if (disposed) return;
      historyBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat riwayat.');
    }
  }

  /* ----------------------------- Render hasil ----------------------------- */

  function metricChips(result: OrchestratorResult): string {
    const chips: string[] = [];
    const planning = result.results.house_planning?.result as
      { building_area?: number; occupants?: number } | undefined;
    if (planning?.building_area) {
      chips.push(`<span class="orch-metric">${icon('i-plan')} ${formatNumber(planning.building_area)} m² bangunan</span>`);
    }

    const cost = result.results.cost_estimation?.result as
      { grand_total?: number | null; total?: number | null; counts?: { complete?: number; unavailable?: number } } | undefined;
    if (cost) {
      const total = cost.grand_total ?? cost.total;
      if (typeof total === 'number') {
        chips.push(`<span class="orch-metric">${icon('i-receipt')} ${money(total)}</span>`);
      }
      if (cost.counts) {
        chips.push(`<span class="orch-metric">${icon('i-grid')} ${formatNumber(cost.counts.complete ?? 0)} baris lengkap</span>`);
        if (cost.counts.unavailable) {
          chips.push(`<span class="orch-metric tone-warning">${icon('i-alert')} ${formatNumber(cost.counts.unavailable)} baris belum</span>`);
        }
      }
    }

    const optimization = result.results.budget_optimization?.result as
      { total_savings_computed?: number | null } | undefined;
    if (typeof optimization?.total_savings_computed === 'number') {
      chips.push(`<span class="orch-metric">${icon('i-trending')} selisih ${money(optimization.total_savings_computed)}</span>`);
    }

    const qa = result.results.quality_assurance?.result as
      { findings_by_severity?: Record<string, number> } | undefined;
    if (qa?.findings_by_severity) {
      const critical = qa.findings_by_severity.Critical ?? 0;
      const high = qa.findings_by_severity.High ?? 0;
      chips.push(`<span class="orch-metric ${critical ? 'tone-danger' : ''}">${icon('i-shield')} QA ${critical} Critical · ${high} High</span>`);
    }

    return chips.length ? `<div class="orch-metrics">${chips.join('')}</div>` : '';
  }

  function stageCard(stage: SpecialistStage, entry: OrchestratorResult['timeline'][number],
    payload: SpecialistOutput | undefined): string {
    const status = entry.status;
    const missing = payload?.missing_information ?? [];
    const assumptions = payload?.assumptions ?? [];
    const warnings = payload?.warnings ?? [];
    const sources = payload?.sources ?? [];
    const llm = payload?.llm;

    return `<li class="orch-stage" data-orch-stage="${stage}">
      <div class="orch-stage-head">
        <span class="orch-stage-icon">${icon(STAGE_ICON[stage] || 'i-bot')}</span>
        <div>
          <strong>${escapeHtml(stageLabel(stage))}</strong>
          <p class="muted small">${escapeHtml(entry.summary || '')}</p>
        </div>
        <div class="orch-stage-meta">
          ${orchestratorStatusPill(status)}
          <span class="muted small">${formatNumber(entry.duration_ms)} ms</span>
        </div>
      </div>

      ${payload?.narration ? `<div class="orch-narration">
        <p class="orch-narration-label">${icon('i-sparkles')} Penjelasan AI — bukan sumber angka</p>
        <p>${escapeHtml(payload.narration)}</p>
      </div>` : ''}
      ${warnings.length ? `<details class="orch-details"><summary>Catatan teknis (${warnings.length})</summary>
        <ul class="orch-list tone-warning">${warnings.slice(0, 8).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : ''}
      ${missing.length ? `<details class="orch-details"><summary>Informasi yang masih dibutuhkan (${missing.length})</summary>
        <ul class="orch-list">${missing.slice(0, 10).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : ''}
      ${assumptions.length ? `<details class="orch-details"><summary>Asumsi (${assumptions.length})</summary>
        <ul class="orch-list">${assumptions.slice(0, 10).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : ''}
      ${sources.length ? `<details class="orch-details"><summary>Sumber data (${sources.length})</summary>
        <ul class="orch-list">${sources.slice(0, 12).map((source) => `<li><code>${escapeHtml(source.kind)}</code> ${escapeHtml(source.label || source.id || '')}</li>`).join('')}</ul></details>` : ''}
      ${llm?.status === 'failed' ? `<p class="inline-alert">${icon('i-alert')} Narasi AI gagal; hasil perhitungan tetap lengkap.</p>` : ''}
      ${llm?.status === 'unverified_numbers' ? `<p class="inline-alert">${icon('i-alert')} Narasi memuat angka tanpa sumber dan tidak dipakai sebagai acuan.</p>` : ''}
    </li>`;
  }

  function budgetStatusPill(status: string | undefined): string {
    if (status === 'sufficient') return '<span class="pill tone-success">Anggaran cukup</span>';
    if (status === 'insufficient') return '<span class="pill tone-warning">Anggaran belum cukup</span>';
    if (status === 'error') return '<span class="pill tone-danger">Konsultasi gagal</span>';
    return '<span class="pill tone-neutral">Belum dapat dinilai</span>';
  }

  function renderBudgetConsultation(consult: BudgetConsultation | null | undefined): string {
    if (!consult) return '';
    const assessment = consult.assessment || {};
    const land = consult.land || {};
    const budget = consult.budget || {};
    const suggestions = consult.suggestions || [];
    const warnings = consult.warnings || [];
    const assumptions = consult.assumptions || [];
    return `<section class="orch-budget" data-budget-consult>
      <div class="orch-budget-head">
        <div>
          <strong>${icon('i-wallet')} Konsultasi anggaran</strong>
          <p>${escapeHtml(consult.summary || '')}</p>
        </div>
        ${budgetStatusPill(consult.status)}
      </div>
      <div class="detail-facts">
        <div class="fact"><span>Anggaran disebut</span><strong>${money(budget.nominal)}</strong></div>
        ${typeof assessment.estimate === 'number' ? `<div class="fact"><span>Estimasi RAB</span><strong>${money(assessment.estimate)}</strong></div>` : ''}
        ${typeof assessment.remaining === 'number' ? `<div class="fact"><span>${assessment.remaining >= 0 ? 'Sisa anggaran' : 'Kekurangan'}</span><strong>${money(Math.abs(assessment.remaining))}</strong></div>` : ''}
        ${typeof assessment.utilization_pct === 'number' ? `<div class="fact"><span>Pemakaian anggaran</span><strong>${formatNumber(assessment.utilization_pct, 1)}%</strong></div>` : ''}
        ${typeof assessment.building_area_m2 === 'number' ? `<div class="fact"><span>Luas bangunan</span><strong>${formatNumber(assessment.building_area_m2, 1)} m²${assessment.floors ? ` · ${formatNumber(assessment.floors)} lantai` : ''}</strong></div>` : ''}
        ${typeof land.area_m2 === 'number' ? `<div class="fact"><span>Luas lahan</span><strong>${formatNumber(land.area_m2, 1)} m²</strong></div>` : ''}
        ${typeof land.footprint_m2 === 'number' ? `<div class="fact"><span>Perkiraan tapak</span><strong>${formatNumber(land.footprint_m2, 1)} m²${typeof land.footprint_to_land_ratio === 'number' ? ` (${formatNumber(land.footprint_to_land_ratio * 100, 1)}% lahan)` : ''}</strong></div>` : ''}
      </div>
      ${land.note ? `<p class="muted small">${escapeHtml(land.note)}</p>` : ''}
      ${suggestions.length ? `<div class="orch-budget-list">${suggestions.map((item) => `<article class="orch-budget-item">
        <div class="orch-budget-item-head">
          <strong>${escapeHtml(item.title || 'Saran')}</strong>
          ${typeof item.estimate_total === 'number' ? `<span class="pill tone-${item.within_budget ? 'success' : 'warning'}">${money(item.estimate_total)}${item.within_budget ? ' · masuk anggaran' : ' · di atas anggaran'}</span>` : ''}
        </div>
        <p>${escapeHtml(item.description || '')}</p>
        ${item.scenario?.building_area_m2 ? `<p class="muted small">Skenario: ${formatNumber(item.scenario.building_area_m2, 1)} m² · ${formatNumber(item.scenario.floors || 1)} lantai</p>` : ''}
        ${item.room_adjustments?.length ? `<ul class="orch-list">${item.room_adjustments.map((adj) => `<li>${escapeHtml(adj.description || `${adj.action || ''} ${adj.room || ''}`)}</li>`).join('')}</ul>` : ''}
      </article>`).join('')}</div>` : ''}
      ${warnings.length ? `<ul class="orch-list tone-warning">${warnings.slice(0, 6).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : ''}
      ${assumptions.length ? `<details class="orch-details"><summary>Asumsi konsultasi (${assumptions.length})</summary>
        <ul class="orch-list">${assumptions.slice(0, 8).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : ''}
      <p class="muted small">Penilaian memakai RAB deterministik; harga acuan belum mencantumkan tahun berlaku, jadi anggap sebagai estimasi awal.</p>
    </section>`;
  }

  function renderResult(result: OrchestratorResult): void {
    const failures = result.failures ?? [];
    const failed = failures.length
      ? `<div class="inline-alert tone-danger">${icon('i-alert')} ${failures.length} tahap gagal: ${failures.map((item) => escapeHtml(stageLabel(item.stage))).join(', ')}. Hasil tahap lain tetap ditampilkan.</div>`
      : '';

    const skipped = result.stages_skipped ?? [];
    const skippedNote = skipped.length
      ? `<p class="muted small">Tahap tidak dijalankan: ${skipped.map((stage) => escapeHtml(stageLabel(stage))).join(', ')}</p>`
      : '';

    const nextActions = result.next_actions ?? [];

    output.innerHTML = `
      <div class="orch-result" data-anim>
        <div class="orch-result-head">
          ${orchestratorStatusPill(result.status)}
          <p>${escapeHtml(result.summary || '')}</p>
        </div>
        ${failed}
        ${metricChips(result)}
        ${renderBudgetConsultation(result.budget_consultation)}
        <ol class="orch-pipeline">
          ${result.timeline.map((entry) => stageCard(
    entry.stage,
    entry,
    result.results[entry.stage] ?? undefined,
  )).join('')}
        </ol>
        ${skippedNote}
        ${nextActions.length ? `<div class="orch-next"><strong>Langkah berikutnya</strong>
          <ul class="orch-list">${nextActions.slice(0, 6).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul></div>` : ''}
      </div>`;
  }

  function renderError(error: unknown): void {
    const message = error instanceof Error ? error.message : 'Permintaan AI gagal.';
    const code = error instanceof ApiError ? error.code : '';
    const hint = code === 'KNOWLEDGE_NOT_READY'
      ? 'Indeks pengetahuan belum dibangun di server.'
      : code === 'NO_STAGES' ? 'Tidak ada tahap yang cocok dengan permintaan.'
        : code === 'AI_QUOTA_EXCEEDED' ? 'Kuota AI harian habis. Coba lagi setelah tengah malam UTC atau besok.'
          : code === 'AI_QUEUE_FULL' ? 'Antrean AI sedang penuh; tunggu permintaan lain selesai.'
            : code === 'AI_QUEUE_TIMEOUT' ? 'Permintaan menunggu terlalu lama di antrean.'
              : '';
    output.innerHTML = `<div class="orch-result">${errorState(message)}
      ${hint ? `<p class="muted">${escapeHtml(hint)}</p>` : ''}
      <p class="muted small">Hasil analisis sebelumnya tidak terpengaruh.</p></div>`;
  }

  /* ----------------------------- Aksi ---------------------------------- */

  async function submit({ message, conversationId: nextConversation }: { message: string; conversationId?: number }): Promise<void> {
    if (busy) return;
    if (!message.trim()) {
      toast('Tulis permintaan dulu.', 'warning');
      messageInput.focus();
      return;
    }

    let stages: SpecialistStage[] | undefined;
    if (stageMode.value === 'custom') {
      stages = qsa<HTMLInputElement>('input[name="stage"]:checked', host)
        .map((input) => input.value as SpecialistStage);
      if (stages.length === 0) {
        toast('Pilih minimal satu tahap atau gunakan mode otomatis.', 'warning');
        return;
      }
    }

    setBusy(true);
    conversationId = nextConversation ?? conversationId;
    output.innerHTML = `<div class="orch-loading">${skeleton(3)}<p class="muted">Menjalankan agen…</p></div>`;

    try {
      const result = await api.runOrchestrator(projectId, {
        message: message.trim(),
        ...(stageMode.value === 'all' ? { run_all: true } : {}),
        ...(stages ? { stages } : {}),
        ...(conversationId ? { conversation_id: conversationId } : {}),
        narrate: qs<HTMLInputElement>('input[name="narrate"]', host)?.checked ?? false,
      });
      if (disposed) return;
      conversationId = result.conversation_id;
      convPill.textContent = `Percakapan #${conversationId}`;
      renderResult(result);
      if (result.status === 'unavailable') {
        toast('Tidak ada tahap yang menghasilkan data. Lengkapi informasi rumah.', 'warning');
      } else if (result.failures?.length) {
        toast('Sebagian tahap gagal. Lihat rincian di bawah.', 'warning');
      }
      await refreshHistory();
      if (onFinished) onFinished();
    } catch (error) {
      if (disposed) return;
      renderError(error);
      toast(error instanceof Error ? error.message : 'Permintaan AI gagal.', 'error');
    } finally {
      if (!disposed) setBusy(false);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void submit({ message: messageInput.value });
  });

  qsa<HTMLButtonElement>('[data-orch-quick]', host).forEach((button) => {
    button.addEventListener('click', () => {
      messageInput.value = button.dataset.orchQuick || '';
      messageInput.focus();
    });
  });

  historyBox.addEventListener('click', (event) => {
    const trigger = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-orch-resume]');
    if (!trigger) return;
    const id = Number(trigger.dataset.orchResume);
    if (!id) return;
    conversationId = id;
    convPill.textContent = `Percakapan #${id}`;
    messageInput.value = '';
    messageInput.focus();
    messageInput.scrollIntoView({ block: 'center', behavior: 'smooth' });
    toast(`Melanjutkan percakapan #${id}. Tulis permintaan lanjutan.`, 'info');
  });

  void refreshHistory();

  // Lepas listener saat rute berubah agar tidak menumpuk.
  onRouteCleanup(() => { release(); host.innerHTML = ''; });

  return { refreshHistory, submit };
}

/** Ringkasan status orchestrator untuk dipakai di tempat lain (mis. kartu). */
export function orchestratorSummaryLine(summary: OrchestratorSummary | null): string {
  if (!summary) return 'Belum ada percakapan.';
  const stages = summary.stages_run.map((stage) => stageLabel(stage)).join(' → ');
  return `${summary.status} · ${stages}`;
}

export { STAGE_ORDER };

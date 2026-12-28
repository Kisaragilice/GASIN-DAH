import { api } from '../api.js';
import type {
  EngineeringConflict, EngineeringDesignMember, EngineeringModel, EngineeringPipelineResult,
} from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, money, qs, setBusy, skeleton, toast,
} from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';

/**
 * Tab Rekayasa: menjalankan pipeline Engineering Engine deterministik
 * (Building Model -> koordinasi -> solver OpenSeesPy -> desain SNI ->
 * sinkronisasi gambar/RAB) dan menampilkan hasil apa adanya. Modul ini tidak
 * menghitung angka dan tidak pernah mengklaim struktur aman.
 */

const STAGE_LABEL: Record<string, string> = {
  building_model: 'Building Model',
  coordination: 'Koordinasi',
  analysis: 'Analisis struktur',
  design: 'Desain elemen',
  drawings: 'Gambar kerja',
  cost: 'RAB',
};

const PIPELINE_STATUS: Record<string, { tone: string; label: string }> = {
  completed_with_review_flags: { tone: 'success', label: 'Selesai — perlu tinjauan' },
  requires_data: { tone: 'warning', label: 'Perlu data' },
  check_failed: { tone: 'danger', label: 'Ada temuan gagal' },
};

const MEMBER_STATUS_TONE: Record<string, string> = {
  calculated: 'success',
  requires_data: 'warning',
  requires_engineer_check: 'warning',
  design_check_failed: 'danger',
  section_insufficient: 'danger',
};

function statusTone(status: string | undefined): string {
  if (!status) return 'neutral';
  if (['synchronized', 'calculated', 'completed', 'coordinated', 'ok', 'available_via_openseespy'].includes(status)) return 'success';
  if (['requires_data', 'not_run', 'not_requested', 'conflicts_found', 'warning', 'skipped'].includes(status)) return 'warning';
  if (['check_failed', 'failed', 'error', 'conflicts_found'].includes(status)) return 'danger';
  return 'neutral';
}

function pill(status: string | undefined, labelOverride?: string): string {
  const text = labelOverride || status || '—';
  return `<span class="pill tone-${statusTone(status)}">${escapeHtml(text)}</span>`;
}

function severityPill(severity: string | undefined): string {
  const tone = severity === 'error' ? 'danger' : severity === 'warning' ? 'warning' : 'neutral';
  return `<span class="pill tone-${tone}">${escapeHtml(severity || 'info')}</span>`;
}

function listItems(items: string[] | undefined, empty = 'Tidak ada data wajib yang kurang.'): string {
  if (!items || !items.length) return `<p class="muted">${escapeHtml(empty)}</p>`;
  return `<ul class="finding-list">${items.map((item) => `<li>${escapeHtml(String(item))}</li>`).join('')}</ul>`;
}

function conflictList(conflicts: EngineeringConflict[] | undefined): string {
  if (!conflicts || !conflicts.length) return '<p class="muted">Tidak ada konflik geometris/MEP yang dilaporkan.</p>';
  return `<div class="table-wrap"><table class="data-table">
    <thead><tr><th>Tingkat</th><th>Kode</th><th>Pesan</th><th>Lantai</th></tr></thead>
    <tbody>${conflicts.map((item) => `<tr>
      <td>${severityPill(item.severity)}</td>
      <td><code>${escapeHtml(item.code || '—')}</code></td>
      <td>${escapeHtml(item.message || '')}</td>
      <td>${item.floor_index ?? '—'}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function memberRow(member: EngineeringDesignMember): string {
  const outputs = member.outputs || {};
  const util = [
    outputs.flexure && typeof outputs.flexure === 'object' ? (outputs.flexure as Record<string, unknown>).utilization : null,
    outputs.shear && typeof outputs.shear === 'object' ? (outputs.shear as Record<string, unknown>).utilization : null,
    outputs.axial_flexure && typeof outputs.axial_flexure === 'object' ? (outputs.axial_flexure as Record<string, unknown>).utilization : null,
    outputs.compression && typeof outputs.compression === 'object' ? (outputs.compression as Record<string, unknown>).utilization : null,
  ].filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const maxUtil = util.length ? Math.max(...util) : null;
  const demand = member.demand_used
    ? Object.entries(member.demand_used)
      .filter(([, value]) => typeof value === 'number')
      .map(([key, value]) => `${key}=${formatNumber(Number(value))}`)
      .join(' · ')
    : '';
  return `<tr>
    <td><strong>${escapeHtml(member.source_element_id || member.element || '—')}</strong>${member.design_kind || member.element ? `<br><small class="muted">${escapeHtml(member.design_kind || member.element || '')}</small>` : ''}</td>
    <td><span class="pill tone-${MEMBER_STATUS_TONE[member.status || ''] || 'neutral'}">${escapeHtml(member.status || '—')}</span></td>
    <td>${maxUtil !== null ? `${formatNumber(maxUtil * 100, 1)}%` : '—'}${demand ? `<br><small class="muted">${escapeHtml(demand)}</small>` : ''}</td>
    <td>${member.required_data?.length ? escapeHtml(member.required_data.join(', ')) : (member.issues?.length ? escapeHtml(member.issues.map((item) => item.code || item.message || '').join(', ')) : '—')}</td>
    <td><small>${escapeHtml(member.standard_reference || '—')}</small></td>
  </tr>`;
}

function renderResult(result: EngineeringPipelineResult): string {
  const statusMeta = PIPELINE_STATUS[result.status || ''] || { tone: 'neutral', label: result.status || '—' };
  const stages = result.stage_status || {};
  const model = result.building_model || {};
  const summary = model.summary || {};
  const coord = result.coordination || {};
  const analysis = result.analysis;
  const design = result.design;
  const members = design?.members || [];
  const narration = result.narration;

  return `
    <section class="card panel span-2" data-anim>
      <div class="panel-head">
        <div>
          <h2>Hasil pipeline rekayasa</h2>
          <p>Seluruh angka dihitung deterministik dari Building Model proyek; hasil bukan pernyataan aman dan bukan sertifikasi SNI.</p>
        </div>
        <span class="pill tone-${statusMeta.tone}">${escapeHtml(statusMeta.label)}</span>
      </div>
      <div class="detail-facts">
        ${Object.entries(STAGE_LABEL).map(([key, label]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${pill(stages[key])}</strong></div>`).join('')}
        <div class="fact"><span>Record engineering</span><strong>${result.engineering_record?.saved
          ? `revisi ${formatNumber(Number(result.engineering_record.revision) || 0)} · ${result.engineering_record.stale ? 'stale' : 'tersimpan'}`
          : (result.engineering_record?.error ? 'gagal disimpan' : 'belum ada')}</strong></div>
        <div class="fact"><span>Basis gambar</span><strong>${escapeHtml(result.drawings?.drawing_basis?.document_status || 'SKEMATIK — BUKAN DED')}</strong></div>
      </div>
      ${result.engineering_record?.error ? `<p class="muted small">Record engineering gagal disimpan: ${escapeHtml(result.engineering_record.error)}</p>` : ''}
      ${result.safety_verified === false ? `<p class="muted small">${icon('i-info')} Status keselamatan: belum terverifikasi (<code>safety_verified: false</code>) · kepatuhan standar: ${escapeHtml(result.standard_compliance || 'not_certified')}. Wajib ditinjau engineer.</p>` : ''}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Building Model & koordinasi</h2><p>Geometri yang sama dipakai denah, gambar kerja, volume, dan RAB.</p></div></div>
      <div class="detail-facts">
        <div class="fact"><span>Level</span><strong>${formatNumber(Number(summary.levels) || 0)}</strong></div>
        <div class="fact"><span>Grid X × Y</span><strong>${formatNumber(Number(summary.grid_x) || 0)} × ${formatNumber(Number(summary.grid_y) || 0)}</strong></div>
        <div class="fact"><span>Kolom</span><strong>${formatNumber(Number(summary.columns) || 0)}</strong></div>
        <div class="fact"><span>Balok</span><strong>${formatNumber(Number(summary.beams) || 0)}</strong></div>
        <div class="fact"><span>Konflik</span><strong>${coord.counts?.total ?? 0} (${coord.counts?.error ?? 0} error)</strong></div>
        <div class="fact"><span>MEP kurang</span><strong>${coord.mep?.required_data?.length ?? 0} data</strong></div>
      </div>
      <h3>Konflik koordinasi</h3>
      ${conflictList(coord.conflicts)}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Analisis & desain elemen</h2><p>Analisis solver dan desain SNI dipisahkan; angka desain tidak berasal dari LLM.</p></div></div>
      ${analysis ? `
        <p><strong>Status analisis:</strong> ${pill(analysis.status)}${analysis.analysis_input?.combination_plan ? ` · kombinasi: ${escapeHtml((analysis.analysis_input.combination_plan.combinations_used || []).join(', ') || '—')}` : ''}</p>
        ${analysis.solver_error ? `<p class="pill tone-danger">${escapeHtml(analysis.solver_error.code || 'SOLVER_ERROR')}: ${escapeHtml(analysis.solver_error.message || '')}</p>` : ''}
        ${analysis.validation?.counts ? `<p class="muted small">Validasi: ${analysis.validation.counts.fail ?? 0} gagal · ${analysis.validation.counts.warning ?? 0} peringatan · ${analysis.validation.counts.info ?? 0} info</p>` : ''}
      ` : '<p class="muted">Analisis solver tidak dijalankan. Isi data frame, material, penampang, tumpuan, beban, dan elemen desain di bagian data teknis bila diperlukan.</p>'}
      ${members.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Elemen</th><th>Status</th><th>Utilisasi / demand</th><th>Data kurang / temuan</th><th>Acuan</th></tr></thead>
        <tbody>${members.map(memberRow).join('')}</tbody>
      </table></div>` : '<p class="muted">Belum ada elemen yang didesain.</p>'}
      ${design?.summary ? `<p class="muted small">Ringkasan desain: ${Object.entries(design.summary).map(([key, value]) => `${escapeHtml(key)}=${formatNumber(Number(value) || 0)}`).join(' · ')}</p>` : ''}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Sinkronisasi keluaran</h2></div></div>
      <p><strong>Gambar kerja:</strong> ${pill(result.drawings?.status)} ${result.drawings?.sheet_count != null ? `· ${formatNumber(Number(result.drawings.sheet_count) || 0)} lembar` : ''}</p>
      ${result.drawings?.status === 'synchronized' ? `<button class="btn btn-secondary" type="button" data-eng-download-drawings>${icon('i-download')} Unduh gambar kerja (PDF)</button>` : (result.drawings?.error ? `<p class="muted small">${escapeHtml(result.drawings.error)}</p>` : '')}
      ${result.cost ? `<p><strong>RAB:</strong> ${pill(result.cost.status)} ${result.cost.total != null ? `· ${money(Number(result.cost.total) || 0)}` : ''}</p>` : ''}
      <p class="muted small">Perubahan model/denah wajib dihitung ulang agar gambar, volume, dan RAB tetap sinkron.</p>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Data yang masih diperlukan</h2></div></div>
      ${listItems(result.required_data, 'Semua data wajib untuk tahap yang dipilih sudah tersedia.')}
      ${result.failures?.length ? `<h3>Temuan gagal</h3><ul class="finding-list">${result.failures.map((item) => `<li>${escapeHtml(JSON.stringify(item))}</li>`).join('')}</ul>` : ''}
    </section>

    ${narration ? `<section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Penjelasan AI (opsional)</h2><p>Bukan sumber angka. Hanya menjelaskan hasil perhitungan deterministik.</p></div>${pill(narration.status)}</div>
      ${narration.narration ? `<p>${escapeHtml(narration.narration)}</p>
        ${narration.source_of_truth === false ? `<p class="muted small">Sumber angka tetap hasil perhitungan. ${narration.verified_numbers === false ? `Angka tidak terverifikasi: ${escapeHtml((narration.unverified_numbers || []).join(', '))}` : 'Semua angka narasi cocok dengan hasil perhitungan.'}</p>` : ''}`
      : `<p class="muted">${escapeHtml(narration.error || 'Narasi tidak tersedia; hasil perhitungan tetap lengkap.')}</p>`}
    </section>` : ''}
  `;
}

function renderModel(model: EngineeringModel | null): string {
  if (!model) return '<p class="muted">Ringkasan Building Model belum dimuat.</p>';
  const summary = model.summary || {};
  return `<div class="detail-facts">
    <div class="fact"><span>Status model</span><strong>${pill(model.status)}</strong></div>
    <div class="fact"><span>Level</span><strong>${formatNumber(Number(summary.levels) || 0)}</strong></div>
    <div class="fact"><span>Grid X × Y</span><strong>${formatNumber(Number(summary.grid_x) || 0)} × ${formatNumber(Number(summary.grid_y) || 0)}</strong></div>
    <div class="fact"><span>Kolom / balok</span><strong>${formatNumber(Number(summary.columns) || 0)} / ${formatNumber(Number(summary.beams) || 0)}</strong></div>
    <div class="fact"><span>Material / penampang</span><strong>${formatNumber(Number(summary.materials) || 0)} / ${formatNumber(Number(summary.sections) || 0)}</strong></div>
  </div>
  ${(model.required_data || []).length ? `<p class="muted small">Data model yang belum ada: ${escapeHtml((model.required_data || []).join(', '))}</p>` : ''}`;
}

export function mountEngineeringPanel(host: HTMLElement, projectId: number): void {
  let disposed = false;
  onRouteCleanup(() => { disposed = true; });

  host.innerHTML = `
    <div class="tab-grid">
      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>Pemeriksaan rekayasa struktur</h2>
            <p>Menjalankan Building Model → koordinasi arsitektur-struktur-MEP → analisis OpenSeesPy (bila data lengkap) → desain SNI deterministik → sinkronisasi gambar kerja & RAB. Tidak ada angka yang dikarang dan tidak ada klaim aman/SNI tanpa tinjauan engineer.</p>
          </div>
          <button class="btn btn-primary" type="button" data-eng-run>${icon('i-play')} Jalankan pipeline</button>
        </div>
        <div data-eng-model>${skeleton(1)}</div>
        <details class="eng-advanced">
          <summary>Data teknis eksplisit (opsional, JSON)</summary>
          <p class="muted small">Tanpa data ini, tahap analisis/desain melaporkan data yang kurang. Isi satuan SI eksplisit (m, kN, kPa, m², m⁴). Contoh kunci: <code>frame</code>, <code>engineering</code> (materials/sections/assignments/supports/loads/load_cases), <code>members</code>, <code>design_elements</code>, <code>mep</code>, <code>specifications</code>, <code>include_cost</code>.</p>
          <label class="field">
            <span>Input pipeline (JSON)</span>
            <textarea name="engineering_json" rows="8" spellcheck="false" placeholder='{"frame":{"axis":"x","line":"1"},"include_cost":true}'></textarea>
          </label>
          <label class="check"><input type="checkbox" name="engineering_narrate"> <span>Minta penjelasan AI (opsional; tidak menjadi sumber angka)</span></label>
        </details>
      </section>
      <div class="span-2" data-eng-result></div>
    </div>`;

  const runButton = qs<HTMLButtonElement>('[data-eng-run]', host)!;
  const modelBox = qs<HTMLElement>('[data-eng-model]', host)!;
  const resultBox = qs<HTMLElement>('[data-eng-result]', host)!;
  const textarea = qs<HTMLTextAreaElement>('textarea[name="engineering_json"]', host)!;
  const narrateInput = qs<HTMLInputElement>('input[name="engineering_narrate"]', host)!;

  api.engineeringModel(projectId)
    .then((model) => {
      if (disposed) return;
      modelBox.innerHTML = renderModel(model);
    })
    .catch((error) => {
      if (disposed) return;
      modelBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat Building Model.');
    });

  runButton.addEventListener('click', async () => {
    let body: Record<string, unknown> = {};
    const raw = textarea.value.trim();
    if (raw) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Input JSON harus berupa objek.');
        }
        body = parsed as Record<string, unknown>;
      } catch (error) {
        toast(error instanceof Error ? `JSON tidak valid: ${error.message}` : 'JSON tidak valid.', 'error');
        return;
      }
    }
    if (narrateInput.checked) body.narrate = true;
    setBusy(runButton, true, 'Menjalankan…');
    try {
      const result = await api.runEngineeringPipeline(projectId, body);
      if (disposed) return;
      resultBox.innerHTML = renderResult(result);
      resultBox.querySelector<HTMLButtonElement>('[data-eng-download-drawings]')?.addEventListener('click', async (event) => {
        const button = event.currentTarget as HTMLButtonElement;
        setBusy(button, true, 'Menyiapkan…');
        try {
          const blob = await api.downloadDrawings(projectId);
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `Gambar-Kerja-${projectId}.pdf`;
          link.click();
          URL.revokeObjectURL(url);
          toast('Gambar kerja berhasil diunduh sebagai PDF.', 'success');
        } catch (error) {
          toast(error instanceof Error ? error.message : 'Gagal membuat gambar kerja.', 'error');
        } finally {
          setBusy(button, false);
        }
      });
    } catch (error) {
      if (disposed) return;
      resultBox.innerHTML = `<div class="card">${emptyState('Pipeline rekayasa gagal dijalankan', error instanceof Error ? error.message : 'Terjadi kesalahan.')}</div>`;
    } finally {
      if (!disposed) setBusy(runButton, false);
    }
  });

}

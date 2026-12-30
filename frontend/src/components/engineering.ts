import { api } from '../api.js';
import type {
  EngineeringConflict, EngineeringDesignMember, EngineeringInputDraft, EngineeringModel,
  EngineeringPipelineResult, EngineeringRecordSummary,
} from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, money, qs, setBusy, skeleton, toast,
} from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';

/**
 * Tab Rekayasa: menjalankan pipeline Engineering Engine deterministik
 * (Building Model → koordinasi → solver OpenSeesPy → desain SNI →
 * sinkronisasi gambar/RAB), menampilkan kekurangan input secara actionable,
 * serta menyimpan input eksplisit proyek. Modul ini tidak menghitung angka
 * dan tidak pernah mengklaim struktur aman.
 */

const STAGE_LABEL: Record<string, string> = {
  building_model: 'Ukuran bangunan',
  coordination: 'Hubungan ruang',
  analysis: 'Hitung kekuatan',
  design: 'Ukuran beton & tulangan',
  drawings: 'Gambar kerja',
  cost: 'Biaya',
};

const PIPELINE_STATUS: Record<string, { tone: string; label: string }> = {
  completed_with_review_flags: { tone: 'success', label: 'Selesai — perlu tinjauan' },
  requires_data: { tone: 'warning', label: 'Perlu data / belum ada elemen terhitung' },
  check_failed: { tone: 'danger', label: 'Ada temuan gagal' },
};

const MEMBER_STATUS_TONE: Record<string, string> = {
  calculated: 'success',
  requires_data: 'warning',
  requires_engineer_check: 'warning',
  design_check_failed: 'danger',
  section_insufficient: 'danger',
};

function statusTone(status: string | null | undefined): string {
  if (!status) return 'neutral';
  if (['synchronized', 'calculated', 'completed', 'coordinated', 'ok', 'available_via_openseespy', 'provided'].includes(status)) return 'success';
  if (['requires_data', 'not_run', 'not_requested', 'conflicts_found', 'warning', 'skipped', 'missing', 'partial'].includes(status)) return 'warning';
  if (['check_failed', 'failed', 'error'].includes(status)) return 'danger';
  return 'neutral';
}

function pill(status: string | null | undefined, labelOverride?: string): string {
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
  const det = outputs.detailing && typeof outputs.detailing === 'object'
    ? (outputs.detailing as Record<string, unknown>)
    : null;
  const detInfo = det && typeof det.development_length_tension_mm === 'number'
    ? `<br><small class="muted">ld ${formatNumber(det.development_length_tension_mm, 0)} mm</small>`
    : '';
  return `<tr>
    <td><strong>${escapeHtml(member.source_element_id || member.element || '—')}</strong>${member.design_kind || member.element ? `<br><small class="muted">${escapeHtml(member.design_kind || member.element || '')}</small>` : ''}</td>
    <td><span class="pill tone-${MEMBER_STATUS_TONE[member.status || ''] || 'neutral'}">${escapeHtml(member.status || '—')}</span></td>
    <td>${maxUtil !== null ? `${formatNumber(maxUtil * 100, 1)}%` : '—'}${demand ? `<br><small class="muted">${escapeHtml(demand)}</small>` : ''}${detInfo}</td>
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
  const counts = result.engineering_record?.counts;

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
        <div class="fact"><span>Elemen terhitung</span><strong>${counts ? `${formatNumber(Number(counts.calculated) || 0)} / ${formatNumber(Number(counts.total) || 0)}` : (result.has_calculated_elements ? 'ada' : '0')}</strong></div>
        <div class="fact"><span>Basis gambar</span><strong>${escapeHtml(result.drawings?.drawing_basis?.document_status || 'SKEMATIK — BUKAN DED')}</strong></div>
      </div>
      ${result.required_data?.length ? `<p class="pill tone-warning">Belum ada elemen calculated / data kurang</p>` : ''}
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
        <div class="fact"><span>Material / penampang</span><strong>${formatNumber(Number(summary.materials) || 0)} / ${formatNumber(Number(summary.sections) || 0)}</strong></div>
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
      ` : '<p class="muted">Analisis solver tidak dijalankan. Lengkapi material, penampang, tumpuan, beban, dan pilih rangka pada panel Input data rekayasa.</p>'}
      ${members.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Elemen</th><th>Status</th><th>Utilisasi / demand / detailing</th><th>Data kurang / temuan</th><th>Acuan</th></tr></thead>
        <tbody>${members.slice(0, 200).map(memberRow).join('')}</tbody>
      </table></div>${members.length > 200 ? `<p class="muted small">… ${members.length - 200} elemen lain tidak ditampilkan di tabel; semuanya tersimpan pada Engineering Record.</p>` : ''}` : '<p class="muted">Belum ada elemen yang didesain.</p>'}
      ${design?.summary ? `<p class="muted small">Ringkasan desain: ${Object.entries(design.summary).map(([key, value]) => `${escapeHtml(key)}=${formatNumber(Number(value) || 0)}`).join(' · ')}</p>` : ''}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Sinkronisasi keluaran</h2></div></div>
      <p><strong>Gambar kerja:</strong> ${pill(result.drawings?.status)} ${result.drawings?.sheet_count != null ? `· ${formatNumber(Number(result.drawings.sheet_count) || 0)} lembar` : ''}</p>
      ${result.drawings?.status === 'synchronized' ? `<button class="btn btn-secondary" type="button" data-eng-download-drawings>${icon('i-download')} Unduh gambar kerja (PDF)</button>` : (result.drawings?.error ? `<p class="muted small">${escapeHtml(result.drawings.error)}</p>` : '')}
      ${result.cost ? `<p><strong>RAB:</strong> ${pill(result.cost.status)} ${result.cost.total != null ? `· ${money(Number(result.cost.total) || 0)}` : ''}</p>` : ''}
      <p class="muted small">Perubahan model/denah/parameter input wajib dihitung ulang agar gambar, volume, dan RAB tetap sinkron (record lama ditandai stale).</p>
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

function renderInputDraft(draft: EngineeringInputDraft | null): string {
  if (!draft) return '<p class="muted">Draft input belum dimuat.</p>';
  const geo = draft.geometry || {};
  const counts = geo.counts || {};
  const frames = geo.frames || [];
  const groups = draft.groups || [];
  return `
    <div class="detail-facts">
      <div class="fact"><span>Input tersimpan</span><strong>${draft.saved
        ? `ya${draft.updated_at ? ` · ${escapeHtml(String(draft.updated_at))}` : ''}`
        : 'belum ada'}</strong></div>
      <div class="fact"><span>Kelengkapan</span><strong>${draft.completeness?.complete ? pill('provided', 'lengkap') : pill('missing', `${draft.completeness?.required_groups?.length ?? (draft.required_data || []).length} kelompok kurang`)}</strong></div>
      <div class="fact"><span>Geometri</span><strong>${formatNumber(Number(counts.levels) || 0)} level · ${formatNumber(Number(counts.columns) || 0)} kolom · ${formatNumber(Number(counts.beams) || 0)} balok</strong></div>
      <div class="fact"><span>Opsi rangka</span><strong>${formatNumber(frames.length)}</strong></div>
    </div>
    ${frames.length ? `<p class="muted small">Opsi rangka tersedia (axis/line): ${escapeHtml(frames.slice(0, 12).map((frame) => `${frame.axis}:${frame.line} (${frame.column_count} kolom, ${frame.beam_count} balok, bentang ${(frame.spans_m || []).join('/') || '—'} m)`).join(' · '))}${frames.length > 12 ? ' · …' : ''}</p>` : ''}
    <h3>Kebutuhan input engineering</h3>
    <div class="table-wrap"><table class="data-table">
      <thead><tr><th>Kelompok</th><th>Status</th><th>Field wajib / catatan</th></tr></thead>
      <tbody>${groups.map((group) => `<tr>
        <td><strong>${escapeHtml(group.label)}</strong><br><small class="muted"><code>${escapeHtml(group.id)}</code></small></td>
        <td>${pill(group.status, group.status === 'provided' ? 'terisi' : (group.status === 'missing' ? 'kurang' : 'opsional'))}</td>
        <td><ul class="finding-list">${group.items.map((item) => `<li><code>${escapeHtml(item.field)}</code>${item.required ? ' <strong>(wajib)</strong>' : ''} — ${escapeHtml(item.note || '')}</li>`).join('')}</ul></td>
      </tr>`).join('')}</tbody>
    </table></div>
    ${(draft.required_data || []).length ? `<details open><summary>${escapeHtml((draft.required_data || []).join(' · '))}</summary></details>` : ''}`;
}

function renderRecord(record: EngineeringRecordSummary | null): string {
  if (!record || !record.present) {
    return '<p class="muted">Belum ada Engineering Record tersimpan. Isi input engineering lalu jalankan pipeline.</p>';
  }
  const counts = record.counts || {};
  const reasons = record.stale_reasons || [];
  const reasonLabel = reasons.map((reason) => (reason === 'geometry_changed' ? 'geometri denah berubah' : reason === 'input_changed' ? 'parameter input berubah' : reason)).join(', ');
  return `
    <div class="detail-facts">
      <div class="fact"><span>Revisi</span><strong>#${formatNumber(Number(record.revision) || 0)}</strong></div>
      <div class="fact"><span>Status</span><strong>${pill(record.status)}</strong></div>
      <div class="fact"><span>Stale</span><strong>${record.stale ? pill('check_failed', `stale${reasonLabel ? ` — ${reasonLabel}` : ''}`) : pill('provided', 'tidak stale')}</strong></div>
      <div class="fact"><span>Elemen terhitung</span><strong>${formatNumber(Number(counts.calculated) || 0)} / ${formatNumber(Number(counts.total) || 0)}</strong></div>
      <div class="fact"><span>Requires data</span><strong>${formatNumber(Number(counts.requires_data) || 0)}</strong></div>
      <div class="fact"><span>Gagal cek</span><strong>${formatNumber(Number(counts.design_check_failed) || 0)}</strong></div>
      <div class="fact"><span>Dibuat</span><strong>${escapeHtml(String(record.generated_at || '—'))}</strong></div>
      <div class="fact"><span>Sumber</span><strong>${escapeHtml(String(record.source || '—'))}</strong></div>
    </div>
    <p class="muted small">Basis gambar: ${escapeHtml(record.drawing_basis || '—')} · record stale atau tanpa elemen terhitung tidak diterapkan ke gambar kerja.</p>
    <button class="btn btn-secondary" type="button" data-eng-download-drawings>${icon('i-download')} Unduh gambar kerja (PDF)</button>`;
}

function bindDownload(root: HTMLElement, projectId: number): void {
  root.querySelectorAll<HTMLButtonElement>('[data-eng-download-drawings]').forEach((button) => {
    button.addEventListener('click', async () => {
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
  });
}

export function mountEngineeringPanel(host: HTMLElement, projectId: number): void {
  let disposed = false;
  onRouteCleanup(() => { disposed = true; });
  let lastSavedSerialized = '';

  host.innerHTML = `
    <div class="tab-grid">
      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>Rekayasa beton bertulang</h2>
            <p>Tiga langkah: lengkapi data → hitung → lihat gambar kerja.</p>
          </div>
        </div>
        <div class="stepper" aria-label="Langkah rekayasa">
          <span class="pill tone-warning">1 · Lengkapi data</span>
          <span class="pill tone-neutral">2 · Hitung struktur</span>
          <span class="pill tone-neutral">3 · Lihat gambar kerja</span>
        </div>
      </section>

      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>1. Lengkapi data struktur</h2>
            <p>Isi nilai yang benar-benar diketahui engineer: mutu beton & baja, ukuran penampang, tumpuan, beban, dan daya dukung tanah. Jangan menebak data yang belum tersedia.</p>
          </div>
          <div class="row-actions">
            <button class="btn btn-secondary" type="button" data-eng-skeleton>Siapkan kerangka</button>
            <button class="btn btn-secondary" type="button" data-eng-save>${icon('i-check')} Simpan data</button>
          </div>
        </div>
        <div data-eng-draft>${skeleton(1)}</div>
        <details>
          <summary>Pengaturan teknis lanjutan (opsional)</summary>
          <div data-eng-model>${skeleton(1)}</div>
          <label class="field">
            <span>Data teknis JSON</span>
            <textarea name="engineering_json" rows="10" spellcheck="false" placeholder='{"frame":{"axis":"x","line":"1"},"engineering":{"materials":[],"sections":[],"assignments":{},"supports":[],"load_cases":{},"design_parameters":{}}}'></textarea>
          </label>
        </details>
        <label class="check"><input type="checkbox" name="engineering_narrate"> <span>Tambahkan penjelasan ringkas (tidak menjadi sumber angka)</span></label>
      </section>

      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>2. Hitung struktur</h2>
            <p>Sistem membaca data tersimpan, menghitung, dan menandai bagian yang belum memiliki data.</p>
          </div>
          <button class="btn btn-primary" type="button" data-eng-run>${icon('i-play')} Hitung & buat gambar</button>
        </div>
      </section>

      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>3. Lihat & unduh gambar kerja</h2>
            <p>Hasil hanya skematik sampai data dihitung dan ditinjau engineer.</p>
          </div>
        </div>
        <div data-eng-record>${skeleton(1)}</div>
        <button class="btn btn-secondary" type="button" data-eng-download-example disabled aria-disabled="true">${icon('i-download')} Lihat/unduh contoh uji berlabel</button>
        <p class="muted small" data-eng-example-help>Contoh baru dapat dibuka setelah data disimpan dan perhitungan dijalankan.</p>
      </section>

      <div class="span-2" data-eng-result></div>
    </div>`;

  const runButton = qs<HTMLButtonElement>('[data-eng-run]', host)!;
  const saveButton = qs<HTMLButtonElement>('[data-eng-save]', host)!;
  const skeletonButton = qs<HTMLButtonElement>('[data-eng-skeleton]', host)!;
  const modelBox = qs<HTMLElement>('[data-eng-model]', host)!;
  const draftBox = qs<HTMLElement>('[data-eng-draft]', host)!;
  const recordBox = qs<HTMLElement>('[data-eng-record]', host)!;
  const resultBox = qs<HTMLElement>('[data-eng-result]', host)!;
  const exampleButton = qs<HTMLButtonElement>('[data-eng-download-example]', host)!;
  const exampleHelp = qs<HTMLElement>('[data-eng-example-help]', host)!;
  const textarea = qs<HTMLTextAreaElement>('textarea[name="engineering_json"]', host)!;
  const narrateInput = qs<HTMLInputElement>('input[name="engineering_narrate"]', host)!;
  let currentDraft: EngineeringInputDraft | null = null;

  const loadModel = () => api.engineeringModel(projectId).then((model) => {
    if (disposed) return;
    modelBox.innerHTML = renderModel(model);
  }).catch((error) => {
    if (disposed) return;
    modelBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat Building Model.');
  });

  const loadDraft = (fillTextarea = true) => api.engineeringInput(projectId).then((draft) => {
    if (disposed) return;
    currentDraft = draft;
    draftBox.innerHTML = renderInputDraft(draft);
    if (fillTextarea) {
      const serialized = draft.input ? JSON.stringify(draft.input, null, 2) : '';
      lastSavedSerialized = serialized;
      if (!textarea.value.trim() || textarea.value.trim() === lastSavedSerialized.trim()) {
        textarea.value = serialized;
      }
      if (!draft.input && // isi awal hanya kerangka frame yang berasal dari geometri
        draft.geometry?.frames?.length && !textarea.value.trim()) {
        // biarkan kosong sampai pengguna menekan "Isi kerangka"
      }
    }
  }).catch((error) => {
    if (disposed) return;
    draftBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat draft input.');
  });

  const loadRecord = () => api.engineeringRecord(projectId).then((record) => {
    if (disposed) return;
    recordBox.innerHTML = renderRecord(record);
    bindDownload(recordBox, projectId);
    const ready = Boolean(record.present && !record.stale && (record.counts?.calculated || 0) > 0);
    exampleButton.disabled = !ready;
    exampleButton.setAttribute('aria-disabled', ready ? 'false' : 'true');
    exampleHelp.textContent = ready
      ? 'Contoh uji dapat dibuka. Contoh ini terpisah dan tidak masuk ke project atau perhitungan ini.'
      : 'Contoh baru dapat dibuka setelah data disimpan dan perhitungan dijalankan.';
  }).catch((error) => {
    if (disposed) return;
    recordBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat record engineering.');
  });

  void loadModel();
  void loadDraft(true);
  void loadRecord();

  exampleButton.addEventListener('click', async () => {
    setBusy(exampleButton, true, 'Menyiapkan contoh…');
    try {
      const blob = await api.engineeringExampleDrawing();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'CONTOH-UJI-Gambar-Kerja.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast('Contoh uji berlabel telah diunduh.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal mengunduh contoh gambar.', 'error');
    } finally {
      setBusy(exampleButton, false);
    }
  });

  function parseTextarea(): Record<string, unknown> | null {
    const raw = textarea.value.trim();
    if (!raw) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      toast(error instanceof Error ? `JSON tidak valid: ${error.message}` : 'JSON tidak valid.', 'error');
      return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      toast('Input JSON harus berupa objek.', 'error');
      return null;
    }
    return parsed as Record<string, unknown>;
  }

  async function saveTextarea(silent = false): Promise<boolean> {
    const body = parseTextarea();
    if (!body) return false;
    setBusy(saveButton, true, 'Menyimpan…');
    try {
      const draft = await api.engineeringInput(projectId).then(async (current) => {
        // Simpan sebagai replace penuh: body yang dikirim pengguna.
        const saved = await api.saveEngineeringInput(projectId, body);
        void current;
        return saved;
      });
      if (disposed) return false;
      currentDraft = draft;
      draftBox.innerHTML = renderInputDraft(draft);
      lastSavedSerialized = JSON.stringify(draft.input, null, 2);
      textarea.value = lastSavedSerialized;
      if (!silent) toast('Input engineering proyek disimpan.', 'success');
      return true;
    } catch (error) {
      if (!silent) toast(error instanceof Error ? error.message : 'Gagal menyimpan input engineering.', 'error');
      return false;
    } finally {
      if (!disposed) setBusy(saveButton, false);
    }
  }

  skeletonButton.addEventListener('click', () => {
    const frames = currentDraft?.geometry?.frames || [];
    const first = frames[0];
    const skeleton: Record<string, unknown> = {
      frame: first ? { axis: first.axis, line: first.line } : null,
      engineering: {
        materials: [],
        sections: [],
        assignments: {},
        supports: [],
        load_cases: {
          D: { nodes: [], elements: [] },
          L: { nodes: [], elements: [] },
        },
        design_parameters: {
          common: {},
          columns: {},
          beams: {},
          slabs: {},
          foundations: {},
        },
      },
      members: [],
      design_elements: [],
      mep: {},
      specifications: [],
    };
    textarea.value = JSON.stringify(skeleton, null, 2);
    toast('Kerangka JSON diisi dari geometri proyek. Lengkapi nilai rekayasa secara eksplisit lalu simpan.', 'success');
  });

  saveButton.addEventListener('click', async () => {
    await saveTextarea(false);
    await loadDraft(false);
  });

  runButton.addEventListener('click', async () => {
    const raw = textarea.value.trim();
    if (raw && raw !== lastSavedSerialized.trim()) {
      const saved = await saveTextarea(true);
      if (!saved) return;
    }
    const body: Record<string, unknown> = {};
    if (narrateInput.checked) body.narrate = true;
    setBusy(runButton, true, 'Menjalankan…');
    try {
      const result = await api.runEngineeringPipeline(projectId, body);
      if (disposed) return;
      resultBox.innerHTML = renderResult(result);
      bindDownload(resultBox, projectId);
      const readyAfterRun = Boolean(
        result.engineering_record?.saved
        && !result.engineering_record?.stale
        && (result.engineering_record?.counts?.calculated || 0) > 0
      );
      exampleButton.disabled = !readyAfterRun;
      exampleButton.setAttribute('aria-disabled', readyAfterRun ? 'false' : 'true');
      exampleHelp.textContent = readyAfterRun
        ? 'Contoh uji dapat dibuka. Contoh ini terpisah dan tidak masuk ke project atau perhitungan ini.'
        : 'Contoh baru dapat dibuka setelah data disimpan dan perhitungan dijalankan.';
      await Promise.all([loadDraft(false), loadRecord(), loadModel()]);
    } catch (error) {
      if (disposed) return;
      resultBox.innerHTML = `<div class="card">${emptyState('Pipeline rekayasa gagal dijalankan', error instanceof Error ? error.message : 'Terjadi kesalahan.')}</div>`;
    } finally {
      if (!disposed) setBusy(runButton, false);
    }
  });
}

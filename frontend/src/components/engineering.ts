import { api } from '../api.js';
import type {
  EngineeringConflict, EngineeringDesignMember, EngineeringInputDraft, EngineeringModel,
  EngineeringPipelineResult, EngineeringRecordSummary,
} from '../types.js';
import {
  downloadBlob, emptyState, errorState, escapeHtml, formatNumber, icon, money, qs, setBusy, skeleton, toast,
} from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';
import {
  buildEngineeringInput, engineeringInputHasContent, populateEngineeringForm, renderEngineeringForm,
} from './engineering-form.js';

/**
 * Tab Rekayasa: formulir data struktur yang mudah dipahami, lalu menjalankan
 * perhitungan deterministik (model bangunan → hubungan ruang → hitung kekuatan
 * → desain tulangan → gambar kerja). Modul ini tidak menghitung angka sendiri
 * dan tidak pernah mengklaim struktur aman.
 */

const STAGE_LABEL: Record<string, string> = {
  building_model: 'Data bangunan',
  coordination: 'Hubungan ruang',
  analysis: 'Hitung kekuatan',
  design: 'Ukuran beton & tulangan',
  drawings: 'Gambar kerja',
  cost: 'Biaya',
};

const STATUS_LABEL: Record<string, string> = {
  completed: 'selesai',
  completed_with_review_flags: 'selesai — perlu tinjauan',
  synchronized: 'siap',
  coordinated: 'selaras',
  calculated: 'terhitung',
  provided: 'tersedia',
  ok: 'baik',
  available_via_openseespy: 'tersedia',
  ready_for_analysis: 'siap dihitung',
  defined: 'terdefinisi',
  requires_data: 'data kurang',
  requires_engineer_check: 'perlu tinjauan',
  requires_material: 'perlu bahan',
  not_run: 'belum dihitung',
  not_requested: 'tidak diminta',
  not_designed: 'belum didesain',
  skipped: 'dilewati',
  missing: 'kurang',
  partial: 'sebagian',
  conflicts_found: 'ada konflik',
  check_failed: 'gagal',
  failed: 'gagal',
  error: 'gagal',
  warning: 'perhatian',
  design_check_failed: 'tidak lolos',
  section_insufficient: 'ukuran penampang kurang',
  stale: 'perlu dihitung ulang',
};

const DESIGN_KIND_LABEL: Record<string, string> = {
  rc_beam: 'Balok beton',
  rc_column: 'Kolom beton',
  rc_slab: 'Pelat beton',
  rc_foundation: 'Pondasi beton',
  rc_stair: 'Tangga beton',
  steel_beam: 'Balok baja',
  steel_column: 'Kolom baja',
  steel_truss: 'Rangka baja',
  steel_connection: 'Sambungan baja',
  roof_purlin: 'Gording atap',
  roof_truss: 'Kuda-kuda atap',
};

const FIELD_LABEL: Record<string, string> = {
  b_m: 'lebar penampang',
  h_m: 'tinggi penampang',
  span_m: 'bentang',
  length_m: 'panjang',
  thickness_m: 'tebal',
  cover_m: 'selimut beton',
  bar_diameter_mm: 'diameter tulangan utama',
  stirrup_diameter_mm: 'diameter sengkang',
  tie_diameter_mm: 'diameter sengkang',
  fc_kPa: 'mutu beton fc',
  fy_kPa: 'mutu baja fy',
  E_kPa: 'modulus elastisitas',
  density_kN_m3: 'berat jenis',
  concrete_density_kN_m3: 'berat jenis beton',
  Mu_kN_m: 'momen',
  Vu_kN: 'geser',
  Pu_kN: 'beban aksial',
  Tu_kN: 'torsi',
  service_axial_kN: 'beban aksial layan',
  factored_axial_kN: 'beban aksial rencana',
  factored_moment_kN_m: 'momen rencana',
  factored_shear_kN: 'geser rencana',
  soil_bearing_kPa: 'daya dukung tanah',
  allowance_kPa: 'daya dukung izin',
  pile_capacity_kN: 'kapasitas tiang',
  B_m: 'lebar pondasi',
  L_m: 'panjang pondasi',
  dead_load_kN_m2: 'beban mati pelat',
  live_load_kN_m2: 'beban hidup pelat',
  support_condition: 'kondisi tumpuan pelat',
  support_width_m: 'lebar tumpuan pelat',
  width_m: 'lebar',
  service_load_kN_m: 'beban layan',
  deflection_limit_mm: 'batas lendutan',
  deflection_limit_ratio: 'rasio batas lendutan',
  type: 'jenis pondasi',
  A_m2: 'luas penampang',
  I_m4: 'inersia penampang',
  Ix_m4: 'inersia penampang',
  Fy_kPa: 'mutu baja',
  Fu_kPa: 'kuat tarik baja',
  E_kPa_steel: 'modulus elastisitas baja',
  column_b_m: 'lebar kolom',
  column_h_m: 'tinggi kolom',
  Lb_m: 'panjang tanpa sokongan',
  unbraced_length_m: 'panjang tanpa sokongan',
  K: 'faktor panjang efektif',
  L_m_steel: 'panjang batang',
  weld_size_mm: 'ukuran las',
  weld_length_mm: 'panjang las',
  total: 'total',
  calculated: 'terhitung',
  requires_data: 'data kurang',
  design_check_failed: 'tidak lolos',
  section_insufficient: 'penampang kurang',
  not_designed: 'belum didesain',
  columns: 'kolom',
  beams: 'balok',
  slabs: 'pelat',
  foundations: 'pondasi',
};

type NeedReplacement = string | ((match: string) => string);

const TRIVIAL_REQUIRED_PATTERNS: Array<[RegExp, NeedReplacement]> = [
  [/^materials \(.*\)$/i, 'Kekuatan dan berat jenis bahan (beton/baja)'],
  [/^sections \(.*\)$/i, 'Ukuran penampang kolom, balok, pelat, dan pondasi'],
  [/^assignments \(.*\)$/i, 'Pemetaan penampang ke elemen bangunan'],
  [/^frame \(.*\)$/i, 'Bidang rangka yang akan diperiksa'],
  [/^supports \(.*\)$/i, 'Jenis tumpuan di dasar bangunan'],
  [/^loads\/load_cases.*$/i, 'Beban mati dan beban hidup'],
  [/^design_parameters \(.*\)$/i, 'Parameter desain dan kebutuhan tulangan'],
  [/^design_parameters\.common.*$/i, 'Mutu beton, selimut, dan diameter tulangan'],
  [/^design_elements\/members.*$/i, 'Data elemen khusus yang akan dihitung'],
  [/^mep\.plumbing_fixtures.*$/i, 'Daftar titik air dan sanitasi'],
  [/^mep\.shafts.*$/i, 'Daftar shaft/riser MEP'],
  [/^mep\.electrical_load.*$/i, 'Kapasitas listrik terpasang dan suplai'],
  [/^engineering_model\.materials$/i, 'Data bahan bangunan'],
  [/^engineering_model\.sections$/i, 'Data ukuran penampang'],
  [/^assignments\.columns$/i, 'Penampang untuk kolom'],
  [/^assignments\.beams$/i, 'Penampang untuk balok'],
  [/^assignments\.slabs$/i, 'Penampang untuk pelat'],
  [/^assignments\.foundations$/i, 'Penampang untuk pondasi'],
  [/^frame\.axis$/i, 'Arah bidang rangka'],
  [/^frame\.line$/i, 'Garis bidang rangka'],
  [/^frame\.levels$/i, 'Lantai yang diperiksa'],
  [/^member\.element_id dan member\.kind$/i, 'Jenis dan nomor elemen'],
  [/^section assignment \((\w+)\)$/i, (m: string) => `Penampang untuk ${FIELD_LABEL[m] || m}`],
  [/^section definition '(.+)'$/i, 'Ukuran penampang yang dirujuk'],
  [/^material_id for section '(.+)'$/i, 'Data bahan untuk penampang yang dirujuk'],
  [/^material definition '(.+)'$/i, 'Data bahan yang dirujuk'],
  [/^foundation\.shallow$/i, 'Data pondasi dangkal'],
  [/^foundation\.thickness_m$/i, 'Tebal pondasi'],
  [/^rc\.beam\.flexure$/i, 'Momen lentur balok'],
  [/^rc\.beam\.shear$/i, 'Geser balok'],
  [/^rc\.column\.axial_flexure$/i, 'Beban aksial dan momen kolom'],
  [/^rc\.slab\.flexure$/i, 'Momen lentur pelat'],
];

function statusLabel(status: string | null | undefined): string {
  if (!status) return '—';
  return STATUS_LABEL[status] || status.replace(/_/g, ' ');
}

function statusTone(status: string | null | undefined): string {
  if (!status) return 'neutral';
  if (['synchronized', 'calculated', 'completed', 'completed_with_review_flags', 'coordinated', 'ok', 'available_via_openseespy', 'provided', 'ready_for_analysis', 'defined'].includes(status)) return 'success';
  if (['requires_data', 'requires_engineer_check', 'requires_material', 'not_run', 'not_requested', 'not_designed', 'conflicts_found', 'warning', 'skipped', 'missing', 'partial'].includes(status)) return 'warning';
  if (['check_failed', 'failed', 'error', 'design_check_failed', 'section_insufficient'].includes(status)) return 'danger';
  return 'neutral';
}

function pill(status: string | null | undefined, labelOverride?: string): string {
  return `<span class="pill tone-${statusTone(status)}">${escapeHtml(labelOverride || statusLabel(status))}</span>`;
}

function statusPill(status: string | null | undefined): string {
  return pill(status, statusLabel(status));
}

function severityPill(severity: string | undefined): string {
  const label = severity === 'error' ? 'Masalah' : severity === 'warning' ? 'Perhatian' : 'Info';
  const tone = severity === 'error' ? 'danger' : severity === 'warning' ? 'warning' : 'neutral';
  return `<span class="pill tone-${tone}">${label}</span>`;
}

function fieldLabel(key: string): string {
  return FIELD_LABEL[key] || key.replace(/_/g, ' ');
}

function friendlyNeed(raw: string): string {
  const text = String(raw || '').trim();
  if (!text) return '';
  for (const [pattern, replacement] of TRIVIAL_REQUIRED_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      if (typeof replacement === 'string') return replacement;
      return replacement(match[1] || '');
    }
  }
  const parts = text.split(/\s+atau\s+/i).map((part) => {
    const cleaned = part
      .replace(/^(engineering|engineering_model|design_parameters|input|frame|foundation|flight|landing)\./i, '')
      .replace(/^(rc|steel|roof)\./i, '')
      .replace(/\[[^\]]*\]/g, '')
      .trim();
    const mapped = FIELD_LABEL[cleaned];
    if (mapped) return mapped;
    if (cleaned.includes('.')) {
      const last = cleaned.split('.').pop() || cleaned;
      if (FIELD_LABEL[last]) return FIELD_LABEL[last];
      return last.replace(/_/g, ' ').replace(/\b(kN|kPa|mm|m2|m3|m4|m)\b/g, '').trim();
    }
    return cleaned.replace(/_/g, ' ');
  });
  return [...new Set(parts.filter(Boolean))].join(' atau ');
}

function listItems(items: string[] | undefined, empty = 'Tidak ada data yang kurang.'): string {
  if (!items || !items.length) return `<p class="muted">${escapeHtml(empty)}</p>`;
  const friendly = [...new Set(items.map(friendlyNeed).filter(Boolean))];
  return `<ul class="finding-list">${friendly.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

function conflictList(conflicts: EngineeringConflict[] | undefined): string {
  if (!conflicts || !conflicts.length) return '<p class="muted">Tidak ada benturan tata ruang atau layanan yang dilaporkan.</p>';
  return `<div class="table-wrap"><table class="data-table">
    <thead><tr><th>Tingkat</th><th>Keterangan</th><th>Lantai</th></tr></thead>
    <tbody>${conflicts.map((item) => `<tr>
      <td>${severityPill(item.severity)}</td>
      <td>${escapeHtml(item.message || '')}</td>
      <td>${item.floor_index ?? '—'}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function drawingBasisLabel(value: string | undefined | null): string {
  if (!value) return 'Belum ada';
  return String(value)
    .replace(/SKEMATIK\s*[—-]\s*BUKAN DED TERVALIDASI/gi, 'Skematik — perlu tinjauan engineer')
    .replace(/BERBASIS DESAIN\s*[—-]\s*PERLU TINJAUAN ENGINEER/gi, 'Berdasarkan desain — perlu tinjauan engineer')
    .replace(/BUKAN DED TERVALIDASI/gi, 'Perlu tinjauan engineer')
    .replace(/SKEMATIK/gi, 'Skematik');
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
      .map(([key, value]) => `${fieldLabel(key)} = ${formatNumber(Number(value))}`)
      .join(' · ')
    : '';
  const det = outputs.detailing && typeof outputs.detailing === 'object'
    ? (outputs.detailing as Record<string, unknown>)
    : null;
  const detInfo = det && typeof det.development_length_tension_mm === 'number'
    ? `<br><small class="muted">Panjang penyaluran tulangan ${formatNumber(det.development_length_tension_mm, 0)} mm</small>`
    : '';
  const kind = member.design_kind || member.element || '';
  const issues = member.required_data?.length
    ? member.required_data.map(friendlyNeed).join(', ')
    : (member.issues?.length ? member.issues.map((item) => item.message || friendlyNeed(item.code || '')).join(', ') : '—');
  return `<tr>
    <td><strong>${escapeHtml(member.source_element_id || member.element || '—')}</strong>${kind ? `<br><small class="muted">${escapeHtml(DESIGN_KIND_LABEL[kind] || kind)}</small>` : ''}</td>
    <td>${statusPill(member.status)}</td>
    <td>${maxUtil !== null ? `${formatNumber(maxUtil * 100, 1)}%` : '—'}${demand ? `<br><small class="muted">${escapeHtml(demand)}</small>` : ''}${detInfo}</td>
    <td>${escapeHtml(issues)}</td>
    <td><small>${escapeHtml(member.standard_reference || '—')}</small></td>
  </tr>`;
}

function failureMessage(item: unknown): string {
  if (typeof item === 'string') return friendlyNeed(item);
  const record = item && typeof item === 'object' ? item as Record<string, unknown> : {};
  const message = record.message ?? record.error;
  if (typeof message === 'string' && message.trim()) return message;
  const code = record.code;
  if (typeof code === 'string' && code.trim()) return friendlyNeed(code);
  return JSON.stringify(item);
}

function renderResult(result: EngineeringPipelineResult): string {
  const statusMeta = result.status === 'completed_with_review_flags'
    ? { tone: 'success', label: 'Selesai — perlu tinjauan engineer' }
    : result.status === 'requires_data'
      ? { tone: 'warning', label: 'Perlu data — belum ada elemen terhitung' }
      : result.status === 'check_failed'
        ? { tone: 'danger', label: 'Ada temuan yang tidak lolos' }
        : { tone: 'neutral', label: statusLabel(result.status) };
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
          <h2>Hasil perhitungan</h2>
          <p>Angka dihitung dari data bangunan proyek. Hasil ini bukan pernyataan aman dan perlu ditinjau engineer.</p>
        </div>
        <span class="pill tone-${statusMeta.tone}">${escapeHtml(statusMeta.label)}</span>
      </div>
      <div class="detail-facts">
        ${Object.entries(STAGE_LABEL).map(([key, label]) => `<div class="fact"><span>${escapeHtml(label)}</span><strong>${statusPill(stages[key])}</strong></div>`).join('')}
        <div class="fact"><span>Riwayat perhitungan</span><strong>${result.engineering_record?.saved
          ? `Revisi ${formatNumber(Number(result.engineering_record.revision) || 0)} · ${result.engineering_record.stale ? 'perlu dihitung ulang' : 'tersimpan'}`
          : (result.engineering_record?.error ? 'gagal disimpan' : 'belum ada')}</strong></div>
        <div class="fact"><span>Elemen terhitung</span><strong>${counts ? `${formatNumber(Number(counts.calculated) || 0)} / ${formatNumber(Number(counts.total) || 0)}` : (result.has_calculated_elements ? 'ada' : '0')}</strong></div>
        <div class="fact"><span>Status gambar</span><strong>${escapeHtml(drawingBasisLabel(result.drawings?.drawing_basis?.document_status))}</strong></div>
      </div>
      ${result.required_data?.length ? `<p class="pill tone-warning">Masih ada data yang perlu dilengkapi</p>` : ''}
      ${result.engineering_record?.error ? `<p class="muted small">Riwayat perhitungan gagal disimpan: ${escapeHtml(result.engineering_record.error)}</p>` : ''}
      ${result.safety_verified === false ? `<p class="muted small">${icon('i-info')} Status keselamatan: belum diverifikasi engineer dan belum menjadi sertifikasi standar. Wajib ditinjau engineer.</p>` : ''}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Data bangunan &amp; hubungan ruang</h2><p>Data yang sama dipakai untuk denah, gambar kerja, volume, dan biaya.</p></div></div>
      <div class="detail-facts">
        <div class="fact"><span>Jumlah lantai</span><strong>${formatNumber(Number(summary.levels) || 0)}</strong></div>
        <div class="fact"><span>Grid X × Y</span><strong>${formatNumber(Number(summary.grid_x) || 0)} × ${formatNumber(Number(summary.grid_y) || 0)}</strong></div>
        <div class="fact"><span>Kolom</span><strong>${formatNumber(Number(summary.columns) || 0)}</strong></div>
        <div class="fact"><span>Balok</span><strong>${formatNumber(Number(summary.beams) || 0)}</strong></div>
        <div class="fact"><span>Bahan / penampang</span><strong>${formatNumber(Number(summary.materials) || 0)} / ${formatNumber(Number(summary.sections) || 0)}</strong></div>
        <div class="fact"><span>Benturan</span><strong>${coord.counts?.total ?? 0} (${coord.counts?.error ?? 0} masalah)</strong></div>
        <div class="fact"><span>Data layanan kurang</span><strong>${coord.mep?.required_data?.length ?? 0} data</strong></div>
      </div>
      <h3>Benturan tata ruang</h3>
      ${conflictList(coord.conflicts)}
    </section>

    <section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Hitung kekuatan &amp; ukuran tulangan</h2><p>Hasil hitung dan ukuran tulangan dipisah; angka tidak berasal dari penjelasan AI.</p></div></div>
      ${analysis ? `
        <p><strong>Status hitung:</strong> ${statusPill(analysis.status)}${analysis.analysis_input?.combination_plan ? ` · kombinasi beban: ${escapeHtml((analysis.analysis_input.combination_plan.combinations_used || []).join(', ') || '—')}` : ''}</p>
        ${analysis.solver_error ? `<p class="pill tone-danger">${escapeHtml(analysis.solver_error.message || 'Perhitungan kekuatan gagal dijalankan.')}</p>` : ''}
        ${analysis.validation?.counts ? `<p class="muted small">Pemeriksaan: ${analysis.validation.counts.fail ?? 0} gagal · ${analysis.validation.counts.warning ?? 0} perhatian · ${analysis.validation.counts.info ?? 0} info</p>` : ''}
      ` : '<p class="muted">Perhitungan kekuatan belum dijalankan. Lengkapi bahan, ukuran penampang, tumpuan, beban, dan pilih bidang rangka di bagian data struktur.</p>'}
      ${members.length ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Elemen</th><th>Status</th><th>Pemakaian / beban / tulangan</th><th>Data kurang / temuan</th><th>Acuan</th></tr></thead>
        <tbody>${members.slice(0, 200).map(memberRow).join('')}</tbody>
      </table></div>${members.length > 200 ? `<p class="muted small">… ${members.length - 200} elemen lain tidak ditampilkan di tabel; semuanya tersimpan pada riwayat perhitungan.</p>` : ''}` : '<p class="muted">Belum ada elemen yang dihitung.</p>'}
      ${design?.summary ? `<p class="muted small">Ringkasan: ${Object.entries(design.summary).map(([key, value]) => `${escapeHtml(fieldLabel(key))} = ${formatNumber(Number(value) || 0)}`).join(' · ')}</p>` : ''}
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Gambar kerja &amp; biaya</h2></div></div>
      <p><strong>Gambar kerja:</strong> ${statusPill(result.drawings?.status)} ${result.drawings?.sheet_count != null ? `· ${formatNumber(Number(result.drawings.sheet_count) || 0)} lembar` : ''}</p>
      ${result.drawings?.status === 'synchronized' ? `<button class="btn btn-secondary" type="button" data-eng-download-drawings>${icon('i-download')} Unduh gambar kerja (PDF)</button>` : (result.drawings?.error ? `<p class="muted small">${escapeHtml(result.drawings.error)}</p>` : '')}
      ${result.cost ? `<p><strong>RAB:</strong> ${statusPill(result.cost.status)} ${result.cost.total != null ? `· ${money(Number(result.cost.total) || 0)}` : ''}</p>` : ''}
      <p class="muted small">Bila data bangunan, denah, atau parameter berubah, hitung ulang agar gambar, volume, dan biaya tetap sesuai.</p>
    </section>

    <section class="card panel" data-anim>
      <div class="panel-head"><div><h2>Data yang belum lengkap</h2></div></div>
      ${listItems(result.required_data, 'Semua data yang dibutuhkan untuk tahap ini sudah tersedia.')}
      ${result.failures?.length ? `<h3>Bagian yang gagal diproses</h3><ul class="finding-list">${result.failures.map((item: unknown) => `<li>${escapeHtml(failureMessage(item))}</li>`).join('')}</ul>` : ''}
    </section>

    ${narration ? `<section class="card panel span-2" data-anim>
      <div class="panel-head"><div><h2>Penjelasan AI (opsional)</h2><p>Bukan sumber angka. Hanya menjelaskan hasil perhitungan.</p></div>${statusPill(narration.status)}</div>
      ${narration.narration ? `<p>${escapeHtml(narration.narration)}</p>
        ${narration.source_of_truth === false ? `<p class="muted small">Sumber angka tetap hasil perhitungan. ${narration.verified_numbers === false ? `Angka yang tidak cocok: ${escapeHtml((narration.unverified_numbers || []).join(', '))}` : 'Semua angka penjelasan cocok dengan hasil perhitungan.'}</p>` : ''}`
      : `<p class="muted">${escapeHtml(narration.error || 'Penjelasan tidak tersedia; hasil perhitungan tetap lengkap.')}</p>`}
    </section>` : ''}
  `;
}

function renderModel(model: EngineeringModel | null): string {
  if (!model) return '<p class="muted">Ringkasan data bangunan belum dimuat.</p>';
  const summary = model.summary || {};
  return `<div class="detail-facts">
    <div class="fact"><span>Status data</span><strong>${statusPill(model.status)}</strong></div>
    <div class="fact"><span>Jumlah lantai</span><strong>${formatNumber(Number(summary.levels) || 0)}</strong></div>
    <div class="fact"><span>Grid X × Y</span><strong>${formatNumber(Number(summary.grid_x) || 0)} × ${formatNumber(Number(summary.grid_y) || 0)}</strong></div>
    <div class="fact"><span>Kolom / balok</span><strong>${formatNumber(Number(summary.columns) || 0)} / ${formatNumber(Number(summary.beams) || 0)}</strong></div>
    <div class="fact"><span>Bahan / penampang</span><strong>${formatNumber(Number(summary.materials) || 0)} / ${formatNumber(Number(summary.sections) || 0)}</strong></div>
  </div>
  ${(model.required_data || []).length ? `<p class="muted small">Data yang belum ada: ${escapeHtml((model.required_data || []).map(friendlyNeed).join(', '))}</p>` : ''}`;
}

function renderSavedSummary(draft: EngineeringInputDraft | null): string {
  if (!draft) return '<p class="muted">Data tersimpan belum dimuat.</p>';
  const geo = draft.geometry || {};
  const counts = geo.counts || {};
  const frames = geo.frames || [];
  const savedLabel = draft.saved
    ? `Sudah tersimpan${draft.updated_at ? ` · ${escapeHtml(String(draft.updated_at))}` : ''}`
    : 'Belum ada data tersimpan';
  return `
    <div class="detail-facts">
      <div class="fact"><span>Data tersimpan</span><strong>${savedLabel}</strong></div>
      <div class="fact"><span>Denah proyek</span><strong>${formatNumber(Number(counts.levels) || 0)} lantai · ${formatNumber(Number(counts.columns) || 0)} kolom · ${formatNumber(Number(counts.beams) || 0)} balok</strong></div>
      <div class="fact"><span>Pilihan bidang rangka</span><strong>${formatNumber(frames.length)}</strong></div>
    </div>`;
}

function renderRecord(record: EngineeringRecordSummary | null): string {
  if (!record || !record.present) {
    return '<p class="muted">Belum ada hasil perhitungan tersimpan. Lengkapi data struktur lalu jalankan perhitungan.</p>';
  }
  const counts = record.counts || {};
  const reasons = record.stale_reasons || [];
  const reasonLabel = reasons.map((reason) => (reason === 'geometry_changed' ? 'denah berubah' : reason === 'input_changed' ? 'data struktur berubah' : reason)).join(', ');
  return `
    <div class="detail-facts">
      <div class="fact"><span>Revisi</span><strong>#${formatNumber(Number(record.revision) || 0)}</strong></div>
      <div class="fact"><span>Status</span><strong>${statusPill(record.status)}</strong></div>
      <div class="fact"><span>Kesesuaian data</span><strong>${record.stale ? pill('stale', `perlu dihitung ulang${reasonLabel ? ` — ${reasonLabel}` : ''}`) : pill('provided', 'sudah sesuai')}</strong></div>
      <div class="fact"><span>Elemen terhitung</span><strong>${formatNumber(Number(counts.calculated) || 0)} / ${formatNumber(Number(counts.total) || 0)}</strong></div>
      <div class="fact"><span>Belum lengkap</span><strong>${formatNumber(Number(counts.requires_data) || 0)}</strong></div>
      <div class="fact"><span>Tidak lolos</span><strong>${formatNumber(Number(counts.design_check_failed) || 0)}</strong></div>
      <div class="fact"><span>Dibuat</span><strong>${escapeHtml(String(record.generated_at || '—'))}</strong></div>
    </div>
    <p class="muted small">Status gambar: ${escapeHtml(drawingBasisLabel(record.drawing_basis))} · hasil yang belum sesuai atau belum memiliki elemen terhitung tidak dipakai ke gambar kerja.</p>
    <button class="btn btn-secondary" type="button" data-eng-download-drawings>${icon('i-download')} Unduh gambar kerja (PDF)</button>`;
}

function bindDownload(root: HTMLElement, projectId: number): void {
  root.querySelectorAll<HTMLButtonElement>('[data-eng-download-drawings]').forEach((button) => {
    button.addEventListener('click', async () => {
      setBusy(button, true, 'Menyiapkan…');
      try {
        const blob = await api.downloadDrawings(projectId);
        downloadBlob(blob, `Gambar-Kerja-${projectId}.pdf`);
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
  let currentDraft: EngineeringInputDraft | null = null;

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
            <p>Isi nilai yang benar-benar diketahui engineer: mutu bahan, ukuran penampang, tumpuan, beban, dan daya dukung tanah. Jangan menebak data yang belum tersedia.</p>
          </div>
          <div class="row-actions">
            <button class="btn btn-secondary" type="button" data-eng-save>${icon('i-check')} Simpan data</button>
          </div>
        </div>
        <div data-eng-draft>${skeleton(1)}</div>
        ${renderEngineeringForm()}
        <details>
          <summary>Ringkasan data bangunan (opsional)</summary>
          <div data-eng-model>${skeleton(1)}</div>
        </details>
        <label class="check"><input type="checkbox" name="engineering_narrate"> <span>Tambahkan penjelasan ringkas (tidak menjadi sumber angka)</span></label>
      </section>

      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>2. Hitung struktur</h2>
            <p>Sistem membaca data tersimpan, menghitung, dan menandai bagian yang belum memiliki data.</p>
          </div>
          <button class="btn btn-primary" type="button" data-eng-run>${icon('i-play')} Hitung &amp; buat gambar</button>
        </div>
      </section>

      <section class="card panel span-2" data-anim>
        <div class="panel-head">
          <div>
            <h2>3. Lihat &amp; unduh gambar kerja</h2>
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
  const modelBox = qs<HTMLElement>('[data-eng-model]', host)!;
  const draftBox = qs<HTMLElement>('[data-eng-draft]', host)!;
  const recordBox = qs<HTMLElement>('[data-eng-record]', host)!;
  const resultBox = qs<HTMLElement>('[data-eng-result]', host)!;
  const exampleButton = qs<HTMLButtonElement>('[data-eng-download-example]', host)!;
  const exampleHelp = qs<HTMLElement>('[data-eng-example-help]', host)!;
  const formRoot = qs<HTMLElement>('[data-eng-form]', host)!;
  const narrateInput = qs<HTMLInputElement>('input[name="engineering_narrate"]', host)!;

  const loadModel = () => api.engineeringModel(projectId).then((model) => {
    if (disposed) return;
    modelBox.innerHTML = renderModel(model);
  }).catch((error) => {
    if (disposed) return;
    modelBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat data bangunan.');
  });

  const loadDraft = (fillForm = true) => api.engineeringInput(projectId).then((draft) => {
    if (disposed) return;
    currentDraft = draft;
    draftBox.innerHTML = renderSavedSummary(draft);
    if (fillForm) populateEngineeringForm(formRoot, draft);
  }).catch((error) => {
    if (disposed) return;
    draftBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat data tersimpan.');
  });

  const loadRecord = () => api.engineeringRecord(projectId).then((record) => {
    if (disposed) return;
    recordBox.innerHTML = renderRecord(record);
    bindDownload(recordBox, projectId);
    if (record.result) {
      resultBox.innerHTML = renderResult(record.result);
      bindDownload(resultBox, projectId);
    } else {
      resultBox.innerHTML = '';
    }
    const ready = Boolean(record.present && !record.stale && (record.counts?.calculated || 0) > 0);
    exampleButton.disabled = !ready;
    exampleButton.setAttribute('aria-disabled', ready ? 'false' : 'true');
    exampleHelp.textContent = ready
      ? 'Contoh uji dapat dibuka. Contoh ini terpisah dan tidak masuk ke project atau perhitungan ini.'
      : 'Contoh baru dapat dibuka setelah data disimpan dan perhitungan dijalankan.';
  }).catch((error) => {
    if (disposed) return;
    recordBox.innerHTML = errorState(error instanceof Error ? error.message : 'Gagal memuat riwayat perhitungan.');
  });

  void loadModel();
  void loadDraft(true);
  void loadRecord();

  exampleButton.addEventListener('click', async () => {
    setBusy(exampleButton, true, 'Menyiapkan contoh…');
    try {
      const blob = await api.engineeringExampleDrawing();
      downloadBlob(blob, 'CONTOH-UJI-Gambar-Kerja.pdf');
      toast('Contoh uji berlabel telah diunduh.', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal mengunduh contoh gambar.', 'error');
    } finally {
      if (!disposed) setBusy(exampleButton, false);
      // setBusy(false) mengaktifkan kembali tombol; pulihkan gate sesuai record.
      if (!disposed) {
        api.engineeringRecord(projectId).then((record) => {
          if (disposed) return;
          const ready = Boolean(record.present && !record.stale && (record.counts?.calculated || 0) > 0);
          exampleButton.disabled = !ready;
          exampleButton.setAttribute('aria-disabled', ready ? 'false' : 'true');
        }).catch(() => {});
      }
    }
  });

  async function saveForm(silent = false): Promise<boolean> {
    let body: Record<string, unknown>;
    try {
      body = buildEngineeringInput(formRoot, currentDraft, currentDraft?.input || null);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Data belum lengkap atau tidak valid.', 'error');
      return false;
    }
    if (!engineeringInputHasContent(body) && !currentDraft?.saved) {
      if (!silent) toast('Belum ada data yang diisi.', 'warning');
      return true;
    }
    setBusy(saveButton, true, 'Menyimpan…');
    try {
      const draft = await api.saveEngineeringInput(projectId, body);
      if (disposed) return false;
      currentDraft = draft;
      draftBox.innerHTML = renderSavedSummary(draft);
      if (!silent) {
        populateEngineeringForm(formRoot, draft);
        toast('Data struktur proyek disimpan.', 'success');
      }
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menyimpan data struktur.', 'error');
      return false;
    } finally {
      if (!disposed) setBusy(saveButton, false);
    }
  }

  saveButton.addEventListener('click', async () => {
    await saveForm(false);
  });

  runButton.addEventListener('click', async () => {
    let shouldSave = Boolean(currentDraft?.saved);
    if (!shouldSave) {
      try {
        const body = buildEngineeringInput(formRoot, currentDraft, currentDraft?.input || null);
        shouldSave = engineeringInputHasContent(body);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Data belum lengkap atau tidak valid.', 'error');
        return;
      }
    }
    if (shouldSave) {
      const saved = await saveForm(true);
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
      resultBox.innerHTML = `<div class="card">${emptyState('Perhitungan struktur gagal dijalankan', error instanceof Error ? error.message : 'Terjadi kesalahan.')}</div>`;
    } finally {
      if (!disposed) setBusy(runButton, false);
    }
  });
}

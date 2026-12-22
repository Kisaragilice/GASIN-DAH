import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import type { QualityLevel, RoomRequirement, WizardField, WizardForm } from '../types.js';
import {
  escapeHtml, formatNumber, icon, qs, qsa, setBusy, toast,
} from '../utils.js';
import { pageHeader } from '../components/ui.js';
import { onRouteCleanup } from '../lifecycle.js';

/**
 * Proyek baru: prompt bebas -> form dinamis dari backend -> buat proyek.
 *
 * Form tidak punya input anggaran (sistem yang menghitung RAB), tidak dibatasi
 * kategori bangunan tetap, dan tidak memaksa pengguna mengisi ulang apa pun
 * yang sudah disebut di prompt.
 */

type Step = 0 | 1 | 2;

const STEPS = ['Lahan & jenis', 'Kebutuhan ruang', 'Kualitas & prioritas'];

const QUALITY_LABEL: Record<QualityLevel, string> = {
  hemat: 'Hemat',
  standar: 'Standar',
  premium: 'Premium',
};

const GROUP_LABEL: Record<string, string> = {
  struktur: 'Struktur', dinding: 'Dinding', atap: 'Atap', mep: 'MEP',
};

/** Kelompok field -> langkah wizard. Field tanpa pemetaan masuk langkah 0. */
const FIELD_STEP: Record<string, Step> = {
  occupants: 1,
  rooms: 1,
  quality_mix: 2,
  style: 2,
  priorities: 2,
  timeline_enabled: 2,
  notes: 2,
};

const EXAMPLE_PROMPTS = [
  'Rumah 2 lantai 10x12 di Bandung, 3 kamar tidur, material premium untuk struktur',
  'Ruko 3 lantai di Yogyakarta untuk usaha kuliner',
  'Sekolah dasar 2 lantai, 6 ruang kelas, anggaran efisien',
];

let step: Step = 0;
let form: WizardForm | null = null;

const EMPTY_VALUES: WizardForm['values'] = {
  name: '',
  location: '',
  building_type: '',
  length: 0,
  width: 0,
  land_area: 0,
  floors: 1,
  occupants: 1,
  rooms: [],
  quality_mix: {},
  style: '',
  priorities: [],
  timeline_enabled: false,
  notes: '',
};

export async function renderProjectNew(container: HTMLElement, route: RouteInfo): Promise<void> {
  step = 0;
  form = null;
  const prefill = route.query.get('prefill') ?? '';

  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Proyek baru',
    title: 'Ceritakan rencanamu',
    subtitle: 'Tulis kebutuhan dalam bahasa bebas. Sistem menyusun form sesuai jenis bangunan; anggaran dihitung dari RAB.',
    actions: `<a class="btn btn-ghost" href="/projects">${icon('i-chev-left')} Kembali ke proyek</a>`,
  })}
    <section class="card prompt-card" data-anim>
      <form class="prompt-form" id="prompt-form">
        <label class="prompt-input">
          ${icon('i-sparkles')}
          <textarea id="prompt-text" rows="2" maxlength="2000" placeholder="Contoh: rumah 2 lantai 10x12 di Bandung, 3 kamar tidur, dapur besar">${escapeHtml(prefill)}</textarea>
        </label>
        <button class="btn btn-primary" type="submit" id="prompt-submit">Susun form ${icon('i-arrow-right')}</button>
      </form>
      <div class="prompt-examples">
        <span>Contoh:</span>
        ${EXAMPLE_PROMPTS.map((text) => `<button type="button" class="prompt-example" data-example="${escapeHtml(text)}">${escapeHtml(text)}</button>`).join('')}
      </div>
      <p class="field-note">${icon('i-info')} Form diisi otomatis dari teks Anda berdasarkan data — bukan tebakan. Semua nilai bisa diubah sebelum proyek dibuat.</p>
    </section>

    <div id="wizard-host" aria-live="polite"></div>`;

  const promptTextarea = qs<HTMLTextAreaElement>('#prompt-text', container);
  const autoGrowPrompt = (): void => {
    if (!promptTextarea) return;
    promptTextarea.style.height = 'auto';
    const maxHeight = Math.min(180, Math.round(window.innerHeight * 0.4));
    promptTextarea.style.height = `${Math.min(promptTextarea.scrollHeight, maxHeight)}px`;
  };

  qs<HTMLFormElement>('#prompt-form', container)?.addEventListener('submit', (event) => {
    event.preventDefault();
    void generate(container);
  });
  promptTextarea?.addEventListener('input', autoGrowPrompt);
  qsa<HTMLButtonElement>('[data-example]', container).forEach((button) => {
    button.addEventListener('click', () => {
      if (promptTextarea) promptTextarea.value = button.dataset.example ?? '';
      autoGrowPrompt();
      promptTextarea?.focus();
    });
  });
  autoGrowPrompt();

  onRouteCleanup(() => { step = 0; form = null; });

  await generate(container, prefill);
}

/** Minta backend menyusun skema form dari teks prompt lalu render wizard. */
async function generate(container: HTMLElement, fallbackPrompt = ''): Promise<void> {
  const host = qs<HTMLElement>('#wizard-host', container);
  const textarea = qs<HTMLTextAreaElement>('#prompt-text', container);
  const button = qs<HTMLButtonElement>('#prompt-submit', container);
  if (!host) return;

  const prompt = (textarea?.value ?? fallbackPrompt).trim();
  setBusy(button, true, 'Menyusun…');
  try {
    // Jenis bangunan yang sudah dipilih ikut dikirim agar regenerasi tidak
    // menghapus penyesuaian pengguna.
    const generated = await api.planningForm(prompt, form?.values.building_type);
    form = generated;
    step = 0;
    renderWizard(container, generated);
    toast(
      generated.detected.length
        ? `Form disesuaikan dari: ${generated.detected.join(', ')}.`
        : 'Form default disiapkan. Sesuaikan sesuai kebutuhanmu.',
      'success',
    );
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Gagal menyusun form.', 'error');
  } finally {
    setBusy(button, false);
  }
}

function renderWizard(container: HTMLElement, wizard: WizardForm): void {
  const host = qs<HTMLElement>('#wizard-host', container);
  if (!host) return;

  host.innerHTML = `
    <div class="wizard-grid">
      <section class="card wizard-card" data-anim>
        <ol class="wizard-steps" id="wizard-steps">
          ${STEPS.map((label, index) => `<li data-step-dot="${index}"><i>${index + 1}</i><span>${label}</span></li>`).join('')}
        </ol>
        <form id="project-form" class="form-stack" novalidate>${renderFields(wizard)}</form>
        <p class="form-error" id="wizard-error" role="alert"></p>
        <footer class="wizard-foot">
          <button class="btn btn-ghost" type="button" id="wizard-back">${icon('i-chev-left')} Kembali</button>
          <span class="wizard-hint" id="wizard-hint"></span>
          <button class="btn btn-primary" type="button" id="wizard-next"></button>
        </footer>
      </section>
      <aside class="card wizard-summary" data-anim>
        <h2>Ringkasan</h2>
        <dl class="fact-list" id="wizard-summary"></dl>
        <div class="summary-note">${icon('i-bot')} RAB dihitung sistem dari kebutuhan ruang dan kualitas material — kamu tidak perlu mengisi anggaran.</div>
      </aside>
    </div>`;

  bindWizard(container);
  paintStep(container);
  updateSummary(container);
}

/* ------------------------------ Fields ------------------------------ */

function renderFields(wizard: WizardForm): string {
  return wizard.fields.map((field) => `
    <fieldset class="form-panel" data-step="${FIELD_STEP[field.key] ?? 0}">
      ${renderField(field, wizard)}
    </fieldset>`).join('');
}

function renderField(field: WizardField, wizard: WizardForm): string {
  const value = (wizard.values as unknown as Record<string, unknown>)[field.key];

  switch (field.type) {
    case 'number':
      return `<label class="field"><span>${escapeHtml(field.label)}</span>
        <input type="number" name="${field.key}" value="${Number(value) || ''}"
          ${field.min !== undefined ? `min="${field.min}"` : ''} ${field.max !== undefined ? `max="${field.max}"` : ''}
          step="${field.step ?? 1}" ${field.required ? 'required' : ''}>
        ${field.hint ? `<small class="field-note">${escapeHtml(field.hint)}</small>` : ''}
      </label>`;

    case 'textarea':
      return `<label class="field"><span>${escapeHtml(field.label)}</span>
        <textarea name="${field.key}" rows="3" maxlength="${field.max ?? 500}" placeholder="Opsional…">${escapeHtml(String(value ?? ''))}</textarea>
      </label>`;

    case 'toggle':
      return `<label class="switch-field"><input type="checkbox" name="${field.key}" ${value !== false ? 'checked' : ''}>
        <span><strong>${escapeHtml(field.label)}</strong>${field.hint ? `<small>${escapeHtml(field.hint)}</small>` : ''}</span>
      </label>`;

    case 'rooms':
      return renderRoomsField(field, wizard);

    case 'quality_mix':
      return renderQualityField(field, wizard);

    case 'multi':
      return `<div class="field"><span>${escapeHtml(field.label)}</span>
        <div class="chip-group">
          ${(field.options ?? []).map((option) => {
        const optionValue = typeof option === 'string' ? option : option.key;
        const label = typeof option === 'string' ? option : option.label;
        const checked = Array.isArray(value) && (value as string[]).includes(optionValue);
        return `<label class="chip-check"><input type="checkbox" name="${field.key}" value="${escapeHtml(optionValue)}" ${checked ? 'checked' : ''}><span>${escapeHtml(label)}</span></label>`;
      }).join('')}
        </div>
      </div>`;

    default:
      // Teks bebas + saran: jenis bangunan & gaya tidak dibatasi daftar tetap.
      return `<label class="field"><span>${escapeHtml(field.label)}</span>
        <input type="text" name="${field.key}" value="${escapeHtml(String(value ?? ''))}"
          maxlength="${field.max ?? 120}" ${field.required ? 'required' : ''}
          ${field.suggestions?.length ? `list="suggest-${field.key}"` : ''}>
        ${field.suggestions?.length ? `<datalist id="suggest-${field.key}">${field.suggestions.map((option) => `<option value="${escapeHtml(option)}"></option>`).join('')}</datalist>` : ''}
        ${field.hint ? `<small class="field-note">${escapeHtml(field.hint)}</small>` : ''}
      </label>`;
  }
}

function renderRoomsField(field: WizardField, wizard: WizardForm): string {
  const rooms = wizard.values.rooms ?? [];
  const options = (field.options ?? []).map((option) => (typeof option === 'string'
    ? { key: option, label: option }
    : option));

  return `<div class="field rooms-field">
    <span>${escapeHtml(field.label)}</span>
    <div class="room-rows" id="room-rows">
      ${rooms.map((room) => roomRow(room, options)).join('')}
    </div>
    <div class="room-add">
      <select id="room-add-key" aria-label="Tambah jenis ruang">
        ${options.map((option) => `<option value="${escapeHtml(option.key)}">${escapeHtml(option.label)}</option>`).join('')}
        <option value="__custom">Ruang lain (tulis sendiri)…</option>
      </select>
      <input type="text" id="room-add-label" placeholder="Nama ruang" hidden maxlength="60" aria-label="Nama ruang baru">
      <button class="btn btn-secondary btn-sm" type="button" id="room-add">${icon('i-plus')} Tambah</button>
    </div>
    <p class="field-note">${icon('i-info')} Ruang mengikuti jenis bangunan dan dapat ditambah, diubah, atau dihapus. Pilih "Lt." untuk menugaskan ruang ke lantai tertentu — denah tiap lantai mengikuti penugasan ini.</p>
  </div>`;
}

function roomRow(room: RoomRequirement, options: Array<{ key: string; label: string }>): string {
  const label = room.label || options.find((option) => option.key === room.key)?.label || room.key;
  const floors = Math.max(1, Math.min(8, Number(form?.values.floors) || 1));
  const floorOptions = Array.from({ length: floors }, (_, index) => index + 1);
  return `<div class="room-row" data-room="${escapeHtml(room.key)}">
    <input type="text" name="room_label" value="${escapeHtml(label)}" maxlength="60" aria-label="Nama ruang">
    <input type="number" name="room_count" value="${Number(room.count) || 1}" min="1" max="20" step="1" aria-label="Jumlah ${escapeHtml(label)}">
    <input type="number" name="room_area" value="${Number(room.area) || ''}" min="1" max="500" step="0.5" placeholder="luas m²" aria-label="Luas ${escapeHtml(label)} per unit">
    <select name="room_floor" aria-label="Lantai ${escapeHtml(label)}">
      ${floorOptions.map((floor) => `<option value="${floor}" ${(Number(room.floor) || 1) === floor ? 'selected' : ''}>Lt. ${floor}</option>`).join('')}
    </select>
    <button type="button" class="icon-btn" data-room-remove aria-label="Hapus ${escapeHtml(label)}">${icon('i-x')}</button>
  </div>`;
}

function renderQualityField(field: WizardField, wizard: WizardForm): string {
  const mix = wizard.values.quality_mix ?? {};
  return `<div class="field"><span>${escapeHtml(field.label)}</span>
    <div class="quality-grid">
      ${(field.groups ?? []).map((group) => `<div class="quality-row">
        <span>${escapeHtml(group.label)}</span>
        <div class="segmented" role="group" aria-label="Kualitas ${escapeHtml(group.label)}">
          ${['hemat', 'standar', 'premium'].map((level) => {
    const active = (mix[group.key] ?? 'standar') === level;
    return `<button type="button" class="seg ${active ? 'active' : ''}" data-quality="${escapeHtml(group.key)}" data-level="${level}" aria-pressed="${active}">${QUALITY_LABEL[level as QualityLevel]}</button>`;
  }).join('')}
        </div>
      </div>`).join('')}
    </div>
    <p class="field-note">${icon('i-info')} Setiap kelompok pekerjaan boleh berbeda; kombinasi tersimpan apa adanya.</p>
  </div>`;
}

/* ------------------------------ Behaviour ------------------------------ */

function paintStep(container: HTMLElement): void {
  qsa<HTMLElement>('[data-step]', container).forEach((panel) => {
    panel.hidden = Number(panel.dataset.step) !== step;
  });
  qsa<HTMLElement>('[data-step-dot]', container).forEach((dot) => {
    const index = Number(dot.dataset.stepDot);
    dot.classList.toggle('active', index === step);
    dot.classList.toggle('done', index < step);
  });
  const back = qs<HTMLButtonElement>('#wizard-back', container);
  const next = qs<HTMLButtonElement>('#wizard-next', container);
  const hint = qs('#wizard-hint', container);
  if (back) back.disabled = step === 0;
  if (next) {
    next.innerHTML = step === STEPS.length - 1
      ? `Buat &amp; analisis ${icon('i-check')}`
      : `Lanjut ${icon('i-chev-right')}`;
  }
  if (hint) hint.textContent = `Langkah ${step + 1} dari ${STEPS.length}`;
}

function showError(container: HTMLElement, message: string): void {
  const node = qs('#wizard-error', container);
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('show', Boolean(message));
}

/** Baca seluruh nilai form, termasuk ruang dinamis dan kombinasi kualitas. */
function readValues(container: HTMLElement): WizardForm['values'] {
  const node = qs<HTMLFormElement>('#project-form', container);
  if (!node) return EMPTY_VALUES;
  const data = new FormData(node);

  const rooms: RoomRequirement[] = qsa<HTMLElement>('.room-row', container).map((row) => {
    const floor = Number(qs<HTMLSelectElement>('select[name="room_floor"]', row)?.value) || 1;
    return {
      key: row.dataset.room ?? 'custom',
      label: (qs<HTMLInputElement>('input[name="room_label"]', row)?.value ?? '').trim(),
      count: Math.max(1, Number(qs<HTMLInputElement>('input[name="room_count"]', row)?.value) || 1),
      area: Number(qs<HTMLInputElement>('input[name="room_area"]', row)?.value) || undefined,
      // floor 1 = default; field hanya dikirim bila pengguna menugaskan lantai lain.
      floor: floor > 1 ? floor : undefined,
    };
  });

  const quality: Record<string, QualityLevel> = {};
  qsa<HTMLButtonElement>('[data-quality].active', container).forEach((button) => {
    const group = button.dataset.quality;
    const level = button.dataset.level as QualityLevel | undefined;
    if (group && level) quality[group] = level;
  });

  return {
    name: String(data.get('name') ?? '').trim(),
    location: String(data.get('location') ?? '').trim(),
    building_type: String(data.get('building_type') ?? '').trim(),
    length: Number(data.get('length')) || 0,
    width: Number(data.get('width')) || 0,
    land_area: Number(data.get('land_area')) || 0,
    floors: Number(data.get('floors')) || 1,
    occupants: Number(data.get('occupants')) || 1,
    rooms,
    quality_mix: quality,
    style: String(data.get('style') ?? '').trim(),
    priorities: data.getAll('priorities').map((entry) => String(entry)),
    timeline_enabled: data.get('timeline_enabled') === 'on',
    notes: String(data.get('notes') ?? '').trim(),
  };
}

function updateSummary(container: HTMLElement): void {
  const values = readValues(container);
  const summary = qs('#wizard-summary', container);
  if (!summary) return;
  if (form) form.values = { ...form.values, ...values };
  const area = values.land_area || (values.length * values.width);
  const roomCount = values.rooms.reduce((sum, room) => sum + (room.count || 0), 0);
  summary.innerHTML = `
    <div><dt>Jenis</dt><dd>${escapeHtml(values.building_type || '—')}</dd></div>
    <div><dt>Lahan</dt><dd>${area ? `${formatNumber(area)} m²` : '—'}</dd></div>
    <div><dt>Lantai</dt><dd>${values.floors} lantai</dd></div>
    <div><dt>Ruang</dt><dd>${roomCount} ruang</dd></div>
    <div><dt>Kualitas</dt><dd>${Object.entries(values.quality_mix).map(([group, level]) => `${escapeHtml(GROUP_LABEL[group] ?? group)} ${QUALITY_LABEL[level]}`).join(' · ') || '—'}</dd></div>
    <div><dt>Prioritas</dt><dd>${values.priorities.map((item) => escapeHtml(item)).join(', ') || '—'}</dd></div>
    <div><dt>Timeline</dt><dd>${values.timeline_enabled ? 'Disertakan' : 'Tidak disertakan'}</dd></div>`;
}

function validateStep(container: HTMLElement): boolean {
  const values = readValues(container);
  if (step === 0) {
    if (values.name.length < 2) { showError(container, 'Nama proyek minimal 2 karakter.'); return false; }
    if (!values.location) { showError(container, 'Lokasi wajib diisi.'); return false; }
    if (!values.length || !values.width) { showError(container, 'Panjang dan lebar lahan wajib diisi.'); return false; }
    if (!values.floors || values.floors < 1) { showError(container, 'Jumlah lantai minimal 1.'); return false; }
  }
  if (step === 1 && values.rooms.length === 0) {
    showError(container, 'Tambahkan minimal satu ruang agar RAB dapat dihitung.');
    return false;
  }
  showError(container, '');
  return true;
}

function bindWizard(container: HTMLElement): void {
  const formNode = qs<HTMLFormElement>('#project-form', container);
  formNode?.addEventListener('input', () => updateSummary(container));
  formNode?.addEventListener('change', () => updateSummary(container));

  // Luas lahan mengikuti panjang × lebar sampai pengguna mengubahnya manual.
  const areaInput = qs<HTMLInputElement>('input[name="land_area"]', container);
  const lengthInput = qs<HTMLInputElement>('input[name="length"]', container);
  const widthInput = qs<HTMLInputElement>('input[name="width"]', container);
  const syncArea = () => {
    if (!areaInput || areaInput.dataset.manual === '1') return;
    const length = Number(lengthInput?.value) || 0;
    const width = Number(widthInput?.value) || 0;
    if (length > 0 && width > 0) areaInput.value = String(Math.round(length * width * 100) / 100);
  };
  areaInput?.addEventListener('input', () => { areaInput.dataset.manual = areaInput.value.trim() ? '1' : ''; });
  lengthInput?.addEventListener('input', syncArea);
  widthInput?.addEventListener('input', syncArea);
  formNode?.addEventListener('submit', (event) => {
    // Enter di field tidak boleh melewati validasi langkah.
    event.preventDefault();
    advance(container);
  });

  // Kualitas: segmented per kelompok, kombinasi diperbolehkan.
  qsa<HTMLButtonElement>('[data-quality]', container).forEach((button) => {
    button.addEventListener('click', () => {
      const group = button.dataset.quality ?? '';
      qsa<HTMLButtonElement>(`[data-quality="${CSS.escape(group)}"]`, container).forEach((sibling) => {
        const active = sibling === button;
        sibling.classList.toggle('active', active);
        sibling.setAttribute('aria-pressed', String(active));
      });
      updateSummary(container);
    });
  });

  // Jumlah lantai berubah: sesuaikan pilihan lantai pada tiap baris ruang.
  const floorsInput = qs<HTMLInputElement>('input[name="floors"]', container);
  floorsInput?.addEventListener('change', () => {
    const maxFloor = Math.max(1, Math.min(8, Number(floorsInput.value) || 1));
    qsa<HTMLSelectElement>('select[name="room_floor"]', container).forEach((select) => {
      const current = Number(select.value) || 1;
      select.innerHTML = Array.from({ length: maxFloor }, (_, index) => index + 1)
        .map((floor) => `<option value="${floor}" ${Math.min(current, maxFloor) === floor ? 'selected' : ''}>Lt. ${floor}</option>`)
        .join('');
    });
  });

  // Ruang dinamis.
  const addKey = qs<HTMLSelectElement>('#room-add-key', container);
  const addLabel = qs<HTMLInputElement>('#room-add-label', container);
  addKey?.addEventListener('change', () => {
    if (addLabel) {
      addLabel.hidden = addKey.value !== '__custom';
      if (addKey.value === '__custom') addLabel.focus();
    }
  });
  qs('#room-add', container)?.addEventListener('click', () => {
    const rows = qs('#room-rows', container);
    if (!rows || !addKey) return;
    if (qsa('.room-row', container).length >= 30) {
      showError(container, 'Maksimal 30 jenis ruang.');
      return;
    }
    const custom = addKey.value === '__custom';
    const label = custom
      ? (addLabel?.value.trim() || 'Ruang baru')
      : (addKey.selectedOptions[0]?.textContent ?? addKey.value);
    rows.insertAdjacentHTML('beforeend', roomRow({
      key: custom ? `custom_${Date.now()}` : addKey.value,
      label,
      count: 1,
    }, []));
    if (addLabel) { addLabel.value = ''; addLabel.hidden = true; }
    bindRoomRows(container);
    updateSummary(container);
  });

  bindRoomRows(container);

  qs('#wizard-next', container)?.addEventListener('click', () => advance(container));
  qs('#wizard-back', container)?.addEventListener('click', () => {
    if (step === 0) return;
    step = (step - 1) as Step;
    paintStep(container);
    showError(container, '');
  });
}

function advance(container: HTMLElement): void {
  if (!validateStep(container)) return;
  if (step < STEPS.length - 1) {
    step = (step + 1) as Step;
    paintStep(container);
    updateSummary(container);
    return;
  }
  void submitProject(container);
}

function bindRoomRows(container: HTMLElement): void {
  qsa<HTMLButtonElement>('[data-room-remove]', container).forEach((button) => {
    if (button.dataset.bound === '1') return;
    button.dataset.bound = '1';
    button.addEventListener('click', () => {
      button.closest('.room-row')?.remove();
      updateSummary(container);
    });
  });
}

async function submitProject(container: HTMLElement): Promise<void> {
  const values = readValues(container);
  if (form) form.values = { ...form.values, ...values };

  if (!values.name || !values.location || !values.length || !values.width) {
    toast('Lengkapi nama, lokasi, dan dimensi lahan.', 'warning');
    return;
  }

  const button = qs<HTMLButtonElement>('#wizard-next', container);
  setBusy(button, true, 'Membuat proyek…');
  try {
    const project = await api.createProject({
      name: values.name,
      location: values.location,
      // Tanpa budget_limit: RAB dihitung sistem dari kebutuhan ruang.
      land_info: {
        length: values.length,
        width: values.width,
        area: values.land_area || (values.length * values.width),
        location: values.location,
      },
      building_requirements: {
        building_type: values.building_type || undefined,
        floors: values.floors,
        occupants: values.occupants,
        rooms: values.rooms,
        quality: dominantQuality(values.quality_mix),
        quality_mix: values.quality_mix,
        style: values.style || undefined,
        priorities: values.priorities,
        timeline_enabled: values.timeline_enabled,
        notes: values.notes || undefined,
      },
    });
    toast(`Proyek “${project.name}” dibuat. Analisis dijadwalkan.`, 'success');
    await api.analyze(project.id, { mode: 'auto' }).catch(() => null);
    navigate(`/projects/${project.id}?tab=ringkasan`);
  } catch (error) {
    toast(error instanceof Error ? error.message : 'Gagal membuat proyek.', 'error');
    setBusy(button, false);
  }
}

/** Tingkat dominan untuk pembaca lama yang hanya mengenal satu nilai kualitas. */
function dominantQuality(mix: Record<string, QualityLevel>): QualityLevel {
  const counts: Record<QualityLevel, number> = { hemat: 0, standar: 0, premium: 0 };
  Object.values(mix).forEach((level) => { counts[level] = (counts[level] ?? 0) + 1; });
  const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  return (ranked[0]?.[0] ?? 'standar') as QualityLevel;
}

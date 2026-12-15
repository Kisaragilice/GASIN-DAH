import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import {
  escapeHtml, formatNumber, icon, qs, qsa, setBusy, toast,
} from '../utils.js';
import { pageHeader } from '../components/ui.js';

interface WizardModel {
  name: string;
  location: string;
  length: number;
  width: number;
  floors: number;
  quality: 'hemat' | 'standar' | 'premium';
  occupants: number;
  bedrooms: number;
  bathrooms: number;
  style: string;
  extraRoom: string;
  priority: string;
  notes: string;
  budgetMillions: number;
}

let step = 0;

const DEFAULT_MODEL: WizardModel = {
  name: 'Rumah Minimalis 2 Lantai',
  location: 'Bogor, Jawa Barat',
  length: 12,
  width: 10,
  floors: 2,
  quality: 'standar',
  occupants: 4,
  bedrooms: 3,
  bathrooms: 2,
  style: 'Minimalis',
  extraRoom: 'Musholla',
  priority: 'Kualitas struktur',
  notes: '',
  budgetMillions: 450,
};

const STEPS = ['Data lahan', 'Kebutuhan ruang', 'Anggaran'];

export async function renderProjectNew(container: HTMLElement, route: RouteInfo): Promise<void> {
  step = 0;
  const model = parsePrefill(route.query.get('prefill'));

  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Proyek baru',
    title: 'Mulai dari lahanmu',
    subtitle: 'Tiga langkah singkat sebelum agen mulai bekerja. Semua data disimpan ke proyek nyata.',
    actions: `<a class="btn btn-ghost" href="/projects">${icon('i-chev-left')} Kembali ke proyek</a>`,
  })}
    <div class="wizard-grid">
      <section class="card wizard-card" data-anim>
        <ol class="wizard-steps" id="wizard-steps">
          ${STEPS.map((label, index) => `<li data-step-dot="${index}" class="${index === 0 ? 'active' : ''}"><i>${index + 1}</i><span>${label}</span></li>`).join('')}
        </ol>

        <form id="project-form" class="form-stack" novalidate>
          <fieldset class="form-panel" data-step="0">
            <legend>Data lahan</legend>
            <div class="field-row">
              <label class="field"><span>Nama proyek</span><input type="text" name="name" value="${escapeHtml(model.name)}" required minlength="2"></label>
              <label class="field"><span>Lokasi</span><input type="text" name="location" value="${escapeHtml(model.location)}" required></label>
            </div>
            <div class="field-row">
              <label class="field"><span>Panjang lahan (m)</span><input type="number" name="length" value="${model.length}" min="1" step="0.5" required></label>
              <label class="field"><span>Lebar lahan (m)</span><input type="number" name="width" value="${model.width}" min="1" step="0.5" required></label>
            </div>
            <div class="field-row">
              <label class="field"><span>Jumlah lantai</span>
                <select name="floors">${[1, 2, 3].map((n) => `<option value="${n}" ${n === model.floors ? 'selected' : ''}>${n} lantai</option>`).join('')}</select>
              </label>
              <label class="field"><span>Kualitas material</span>
                <select name="quality">
                  <option value="hemat" ${model.quality === 'hemat' ? 'selected' : ''}>Hemat</option>
                  <option value="standar" ${model.quality === 'standar' ? 'selected' : ''}>Standar</option>
                  <option value="premium" ${model.quality === 'premium' ? 'selected' : ''}>Premium</option>
                </select>
              </label>
            </div>
            <p class="field-note">${icon('i-target')} Area lahan <strong id="area-preview">${formatNumber(model.length * model.width)} m²</strong> dihitung otomatis.</p>
          </fieldset>

          <fieldset class="form-panel" data-step="1" hidden>
            <legend>Kebutuhan ruang</legend>
            <div class="field-row">
              <label class="field"><span>Jumlah penghuni</span><input type="number" name="occupants" value="${model.occupants}" min="1" max="20" required></label>
              <label class="field"><span>Kamar tidur</span><input type="number" name="bedrooms" value="${model.bedrooms}" min="1" max="10"></label>
            </div>
            <div class="field-row">
              <label class="field"><span>Kamar mandi</span><input type="number" name="bathrooms" value="${model.bathrooms}" min="1" max="10"></label>
            </div>
            <div class="field-row">
              <label class="field"><span>Gaya</span>
                <select name="style">${['Minimalis', 'Tropis modern', 'Skandinavia'].map((value) => `<option ${value === model.style ? 'selected' : ''}>${value}</option>`).join('')}</select>
              </label>
              <label class="field"><span>Ruang tambahan</span>
                <select name="extraRoom">${['Musholla', 'Workspace', 'Rooftop'].map((value) => `<option ${value === model.extraRoom ? 'selected' : ''}>${value}</option>`).join('')}</select>
              </label>
            </div>
            <p class="field-note">${icon('i-sparkles')} Agen akan menyusun 3+ alternatif zonasi dari data ini.</p>
          </fieldset>

          <fieldset class="form-panel" data-step="2" hidden>
            <legend>Anggaran</legend>
            <div class="field-row">
              <label class="field"><span>Budget total (juta Rp)</span><input type="number" name="budgetMillions" value="${model.budgetMillions}" min="50" required></label>
              <label class="field"><span>Prioritas</span>
                <select name="priority">${['Kualitas struktur', 'Kecepatan', 'Biaya'].map((value) => `<option ${value === model.priority ? 'selected' : ''}>${value}</option>`).join('')}</select>
              </label>
            </div>
            <label class="field"><span>Catatan untuk agen</span><textarea name="notes" rows="3" placeholder="Opsional…">${escapeHtml(model.notes)}</textarea></label>
            <p class="field-note">${icon('i-check-circle')} Keputusan kritis akan meminta approval-mu setelah analisis.</p>
          </fieldset>

          <p class="form-error" id="wizard-error" role="alert"></p>

          <footer class="wizard-foot">
            <button class="btn btn-ghost" type="button" id="wizard-back" disabled>${icon('i-chev-left')} Kembali</button>
            <span class="wizard-hint" id="wizard-hint">Langkah 1 dari 3</span>
            <button class="btn btn-primary" type="button" id="wizard-next">Lanjut ${icon('i-chev-right')}</button>
          </footer>
        </form>
      </section>

      <aside class="card wizard-summary" data-anim>
        <h2>Ringkasan</h2>
        <dl class="fact-list">
          <div><dt>Lahan</dt><dd id="sum-area">${formatNumber(model.length * model.width)} m²</dd></div>
          <div><dt>Lantai</dt><dd id="sum-floors">${model.floors} lantai</dd></div>
          <div><dt>Ruang</dt><dd id="sum-rooms">${model.bedrooms} KT · ${model.bathrooms} KM</dd></div>
          <div><dt>Kualitas</dt><dd id="sum-quality">${escapeHtml(model.quality)}</dd></div>
          <div><dt>Budget</dt><dd id="sum-budget">Rp${formatNumber(model.budgetMillions)} jt</dd></div>
        </dl>
        <div class="summary-note">${icon('i-bot')} Setelah dibuat, analisis 4 agen berjalan otomatis. Kamu bisa memantau progres di halaman detail proyek.</div>
      </aside>
    </div>`;

  bindWizard(container, model);
  paintStep(container);
}

function parsePrefill(prompt: string | null): WizardModel {
  const model = { ...DEFAULT_MODEL };
  if (!prompt) return model;
  const areaMatch = prompt.match(/(\d+(?:[.,]\d+)?)\s*m(?:2|²|eter)/i);
  const budgetMatch = prompt.match(/budget[^\d]*(\d+(?:[.,]\d+)?)\s*(juta|jt|miliar|m)/i)
    ?? prompt.match(/(\d+(?:[.,]\d+)?)\s*(juta|jt|miliar)/i);
  const locationMatch = prompt.match(/\bdi\s+([A-Za-zÀ-ÿ.' ]+?)(?:,|\s+budget|\s+\d|$)/i);
  const bedMatch = prompt.match(/(\d+)\s*kamar tidur/i);
  const floorMatch = prompt.match(/(\d+)\s*lantai/i);
  const styleMatch = prompt.match(/(minimalis|tropis modern|skandinavia)/i);

  if (areaMatch) {
    const area = Number(areaMatch[1].replace(',', '.'));
    if (area > 0) {
      const length = Math.max(6, Math.round(Math.sqrt(area * 1.2)));
      model.length = length;
      model.width = Math.max(4, Math.round(area / length));
    }
  }
  if (budgetMatch) {
    let value = Number(budgetMatch[1].replace(',', '.'));
    if (/miliar/i.test(budgetMatch[2])) value *= 1000;
    if (Number.isFinite(value) && value >= 50) model.budgetMillions = Math.round(value);
  }
  if (locationMatch) model.location = locationMatch[1].trim().replace(/[.,]$/, '');
  if (bedMatch) model.bedrooms = Math.min(10, Math.max(1, Number(bedMatch[1])));
  if (floorMatch) model.floors = Math.min(3, Math.max(1, Number(floorMatch[1])));
  if (styleMatch) model.style = styleMatch[1].replace(/^./, (ch) => ch.toUpperCase());
  model.name = `Rumah ${model.style} ${model.location.split(',')[0]}`.trim();
  return model;
}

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
  if (next) next.innerHTML = step === STEPS.length - 1
    ? `Buat &amp; analisis ${icon('i-check')}`
    : `Lanjut ${icon('i-chev-right')}`;
  if (hint) hint.textContent = `Langkah ${step + 1} dari ${STEPS.length}`;
}

function readForm(container: HTMLElement, model: WizardModel): WizardModel {
  const form = qs<HTMLFormElement>('#project-form', container);
  if (!form) return model;
  const data = new FormData(form);
  return {
    name: String(data.get('name') || '').trim(),
    location: String(data.get('location') || '').trim(),
    length: Number(data.get('length')) || 0,
    width: Number(data.get('width')) || 0,
    floors: Number(data.get('floors')) || 1,
    quality: String(data.get('quality') || 'standar') as WizardModel['quality'],
    occupants: Number(data.get('occupants')) || 4,
    bedrooms: Number(data.get('bedrooms')) || 3,
    bathrooms: Number(data.get('bathrooms')) || 2,
    style: String(data.get('style') || 'Minimalis'),
    extraRoom: String(data.get('extraRoom') || ''),
    priority: String(data.get('priority') || ''),
    notes: String(data.get('notes') || '').trim(),
    budgetMillions: Number(data.get('budgetMillions')) || 0,
  };
}

function updateSummary(container: HTMLElement, model: WizardModel): void {
  const area = model.length * model.width;
  const set = (id: string, text: string): void => {
    const node = qs(id, container);
    if (node) node.textContent = text;
  };
  set('#area-preview', `${formatNumber(area)} m²`);
  set('#sum-area', `${formatNumber(area)} m²`);
  set('#sum-floors', `${model.floors} lantai`);
  set('#sum-rooms', `${model.bedrooms} KT · ${model.bathrooms} KM`);
  set('#sum-quality', model.quality);
  set('#sum-budget', `Rp${formatNumber(model.budgetMillions)} jt`);
}

function bindWizard(container: HTMLElement, model: WizardModel): void {
  const form = qs<HTMLFormElement>('#project-form', container);
  const error = qs('#wizard-error', container);

  const showError = (message: string): void => {
    if (!error) return;
    error.textContent = message;
    error.classList.toggle('show', Boolean(message));
  };

  const validateStep = (): boolean => {
    const current = readForm(container, model);
    if (step === 0) {
      if (current.name.length < 2) { showError('Nama proyek minimal 2 karakter.'); return false; }
      if (!current.location) { showError('Lokasi wajib diisi.'); return false; }
      if (!current.length || !current.width) { showError('Panjang dan lebar lahan wajib diisi.'); return false; }
    }
    if (step === 2) {
      if (!current.budgetMillions || current.budgetMillions < 50) { showError('Budget minimal Rp50 juta.'); return false; }
    }
    showError('');
    return true;
  };

  qs('#wizard-next', container)?.addEventListener('click', () => {
    if (!validateStep()) return;
    if (step < STEPS.length - 1) {
      step += 1;
      paintStep(container);
      updateSummary(container, readForm(container, model));
      return;
    }
    void submitProject(container, model);
  });

  qs('#wizard-back', container)?.addEventListener('click', () => {
    if (step === 0) return;
    step -= 1;
    paintStep(container);
  });

  form?.addEventListener('input', () => {
    updateSummary(container, readForm(container, model));
  });
  form?.addEventListener('change', () => {
    updateSummary(container, readForm(container, model));
  });
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitProject(container, model);
  });
}

async function submitProject(container: HTMLElement, model: WizardModel): Promise<void> {
  const data = readForm(container, model);
  if (!data.name || !data.location || !data.length || !data.width || !data.budgetMillions) {
    toast('Lengkapi data lahan dan anggaran.', 'warning');
    return;
  }

  const button = qs<HTMLButtonElement>('#wizard-next', container);
  setBusy(button, true, 'Membuat proyek…');
  try {
    const project = await api.createProject({
      name: data.name,
      location: data.location,
      budget_limit: Math.round(data.budgetMillions * 1000000),
      land_info: {
        length: data.length,
        width: data.width,
        area: data.length * data.width,
        location: data.location,
      },
      building_requirements: {
        occupants: data.occupants,
        floors: data.floors,
        bedrooms: data.bedrooms,
        bathrooms: data.bathrooms,
        style: data.style,
        quality: data.quality,
        extra_room: data.extraRoom,
        priority: data.priority,
        notes: data.notes || undefined,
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

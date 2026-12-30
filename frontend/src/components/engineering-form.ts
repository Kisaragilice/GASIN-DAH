import type { EngineeringInputDraft } from '../types.js';
import { escapeHtml } from '../utils.js';

/**
 * Formulir input struktur yang ramah pengguna untuk tab Rekayasa.
 *
 * Semua nilai yang ditampilkan berasal dari input pengguna atau data yang
 * sudah tersimpan. Tidak ada dimensi, mutu bahan, beban, atau parameter desain
 * yang diisi otomatis. Nilai ramah pengguna (MPa, cm, m) diubah ke satuan
 * internal backend (kPa, m, mm) saat disimpan. Data lama yang tidak diedit
 * lewat formulir dipertahankan agar tidak hilang.
 */

type FieldElement = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Rec = Record<string, unknown>;

const FIELD_LABELS: Record<string, string> = {
  mat_fc_mpa: 'Mutu beton fc',
  mat_fy_mpa: 'Mutu baja tulangan fy',
  mat_E_mpa: 'Modulus elastisitas beton E',
  mat_density: 'Berat jenis beton',
  col_width_cm: 'Lebar kolom',
  col_depth_cm: 'Tinggi kolom',
  beam_width_cm: 'Lebar balok',
  beam_depth_cm: 'Tinggi balok',
  slab_thickness_cm: 'Tebal pelat',
  found_L_m: 'Panjang pondasi',
  found_B_m: 'Lebar pondasi',
  found_thickness_cm: 'Tebal pondasi',
  load_D: 'Beban mati',
  load_L: 'Beban hidup',
  cover_cm: 'Selimut beton',
  bar_mm: 'Diameter tulangan utama',
  stirrup_mm: 'Diameter sengkang',
  col_Pu_kN: 'Beban aksial kolom',
  col_Mu_kN_m: 'Momen kolom',
  col_Vu_kN: 'Geser kolom',
  beam_Mu_kN_m: 'Momen balok',
  beam_Vu_kN: 'Geser balok',
  slab_span_m: 'Bentang pelat',
  slab_dead_kN_m2: 'Beban mati pelat',
  slab_live_kN_m2: 'Beban hidup pelat',
  found_service_axial_kN: 'Beban aksial layan pondasi',
  found_factored_axial_kN: 'Beban aksial rencana pondasi',
  found_factored_moment_kN_m: 'Momen rencana pondasi',
  found_factored_shear_kN: 'Geser rencana pondasi',
  found_soil_bearing_kPa: 'Daya dukung tanah',
};

const POSITIVE_FIELDS = new Set([
  'mat_fc_mpa', 'mat_fy_mpa', 'mat_E_mpa', 'mat_density',
  'col_width_cm', 'col_depth_cm', 'beam_width_cm', 'beam_depth_cm', 'slab_thickness_cm',
  'found_L_m', 'found_B_m', 'found_thickness_cm', 'cover_cm', 'bar_mm', 'stirrup_mm',
  'slab_span_m', 'found_soil_bearing_kPa',
]);

const SUPPORT_TYPES: Record<string, { ux: boolean; uy: boolean; rz: boolean }> = {
  fixed: { ux: true, uy: true, rz: true },
  pinned: { ux: true, uy: true, rz: false },
  roller: { ux: false, uy: true, rz: false },
};

function asRecord(value: unknown): Rec {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Rec : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function clone<T extends Rec>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function numberOrUndefined(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const num = Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function scaled(value: number, factor: number, digits = 4): number {
  return Number((value * factor).toFixed(digits));
}

function field(root: HTMLElement, name: string): FieldElement | null {
  return root.querySelector<FieldElement>(`[name="${name}"]`);
}

function setField(root: HTMLElement, name: string, value: unknown): void {
  const input = field(root, name);
  if (!input || value === undefined || value === null || value === '') return;
  if (typeof value === 'number') input.value = String(Math.round(value * 10000) / 10000);
  else input.value = String(value);
}

function readNumber(root: HTMLElement, name: string): number | undefined {
  const input = field(root, name);
  if (!input) return undefined;
  const raw = input.value.trim().replace(',', '.');
  if (!raw) return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`${FIELD_LABELS[name] || name} harus berupa angka.`);
  }
  if (POSITIVE_FIELDS.has(name) && num <= 0) {
    throw new Error(`${FIELD_LABELS[name] || name} harus lebih dari 0.`);
  }
  if (num < 0) {
    throw new Error(`${FIELD_LABELS[name] || name} tidak boleh negatif.`);
  }
  return num;
}

function readSelect(root: HTMLElement, name: string): string {
  const input = field(root, name);
  return input ? input.value.trim() : '';
}

function defaultSectionId(assignments: Record<string, unknown>, kind: string): string | null {
  const value = assignments[kind];
  if (typeof value === 'string') return value;
  const record = asRecord(value);
  return typeof record.default === 'string' ? record.default : null;
}

function findSection(sections: unknown[], id: string | null): Rec | null {
  if (!id) return null;
  for (const item of sections) {
    const section = asRecord(item);
    if (section.id === id) return section;
  }
  return null;
}

function pickExtras(input: Rec | null): Rec {
  if (!input) return {};
  const out: Rec = {};
  for (const key of ['members', 'design_elements', 'mep', 'specifications']) {
    const value = input[key];
    if (Array.isArray(value) && value.length) out[key] = value;
    else if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length) out[key] = value;
  }
  return out;
}

function frameOptionLabel(frame: NonNullable<NonNullable<EngineeringInputDraft['geometry']>['frames']>[number]): string {
  const direction = frame.axis === 'x' ? 'Arah X' : 'Arah Y';
  const beams = frame.beam_count ? `${frame.beam_count} balok` : 'balok belum tersedia';
  const columns = frame.column_count ? `${frame.column_count} kolom` : 'kolom belum tersedia';
  const spans = frame.spans_m?.length ? ` · bentang ${frame.spans_m.join(' / ')} m` : '';
  return `${direction} — garis ${frame.line} (${columns}, ${beams}${spans})`;
}

export function renderEngineeringForm(): string {
  return `
    <div class="eng-form" data-eng-form>
      <div class="eng-form-section">
        <h3>1. Kekuatan bahan</h3>
        <p class="muted small">Masukkan nilai dari gambar rencana atau data engineer. Biarkan kosong jika belum diketahui.</p>
        <div class="field-grid">
          <label class="field"><span>Mutu beton fc (MPa)</span><input type="number" name="mat_fc_mpa" min="0" step="any" inputmode="decimal" placeholder="contoh: 25"></label>
          <label class="field"><span>Mutu baja tulangan fy (MPa)</span><input type="number" name="mat_fy_mpa" min="0" step="any" inputmode="decimal" placeholder="contoh: 420"></label>
          <label class="field"><span>Modulus elastisitas beton E (MPa)</span><input type="number" name="mat_E_mpa" min="0" step="any" inputmode="decimal" placeholder="contoh: 23500"></label>
          <label class="field"><span>Berat jenis beton (kN/m³)</span><input type="number" name="mat_density" min="0" step="any" inputmode="decimal" placeholder="contoh: 24"></label>
        </div>
      </div>

      <div class="eng-form-section">
        <h3>2. Ukuran penampang</h3>
        <p class="muted small">Ukuran kolom dan balok dalam sentimeter (cm). Ukuran pondasi dalam meter (m).</p>
        <div class="field-grid">
          <label class="field"><span>Lebar kolom (cm)</span><input type="number" name="col_width_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 30"></label>
          <label class="field"><span>Tinggi kolom (cm)</span><input type="number" name="col_depth_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 30"></label>
          <label class="field"><span>Lebar balok (cm)</span><input type="number" name="beam_width_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 30"></label>
          <label class="field"><span>Tinggi balok (cm)</span><input type="number" name="beam_depth_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 50"></label>
          <label class="field"><span>Tebal pelat (cm)</span><input type="number" name="slab_thickness_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 12"></label>
          <label class="field"><span>Panjang pondasi (m)</span><input type="number" name="found_L_m" min="0" step="any" inputmode="decimal" placeholder="contoh: 1,5"></label>
          <label class="field"><span>Lebar pondasi (m)</span><input type="number" name="found_B_m" min="0" step="any" inputmode="decimal" placeholder="contoh: 1,5"></label>
          <label class="field"><span>Tebal pondasi (cm)</span><input type="number" name="found_thickness_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 35"></label>
        </div>
      </div>

      <div class="eng-form-section">
        <h3>3. Rangka, tumpuan, dan beban</h3>
        <p class="muted small">Bagian ini untuk memeriksa kekuatan rangka. Boleh dikosongkan jika hanya ingin menghitung ukuran tulangan dari gaya yang sudah diketahui.</p>
        <label class="field">
          <span>Bidang rangka yang diperiksa</span>
          <select name="frame_select"><option value="">Belum dipilih</option></select>
        </label>
        <div class="field-row">
          <label class="field">
            <span>Jenis tumpuan di dasar bangunan</span>
            <select name="support_type">
              <option value="">Belum dipilih</option>
              <option value="fixed">Jepit — menahan geser dan rotasi</option>
              <option value="pinned">Sendi — menahan geser, rotasi bebas</option>
              <option value="roller">Rol — hanya menahan arah vertikal</option>
              <option value="keep">Pertahankan tumpuan tersimpan</option>
            </select>
          </label>
        </div>
        <div class="field-grid">
          <label class="field"><span>Beban mati pada balok (kN/m)</span><input type="number" name="load_D" min="0" step="any" inputmode="decimal" placeholder="beban ke bawah"></label>
          <label class="field"><span>Beban hidup pada balok (kN/m)</span><input type="number" name="load_L" min="0" step="any" inputmode="decimal" placeholder="beban ke bawah"></label>
        </div>
      </div>

      <div class="eng-form-section">
        <h3>4. Kebutuhan tulangan</h3>
        <p class="muted small">Isi selimut beton, diameter tulangan, dan gaya/beban rencana tiap bagian.</p>
        <div class="field-grid">
          <label class="field"><span>Selimut beton (cm)</span><input type="number" name="cover_cm" min="0" step="any" inputmode="decimal" placeholder="contoh: 4"></label>
          <label class="field"><span>Diameter tulangan utama (mm)</span><input type="number" name="bar_mm" min="0" step="any" inputmode="decimal" placeholder="contoh: 16"></label>
          <label class="field"><span>Diameter sengkang (mm)</span><input type="number" name="stirrup_mm" min="0" step="any" inputmode="decimal" placeholder="contoh: 10"></label>
        </div>

        <h4>Kolom</h4>
        <div class="field-grid">
          <label class="field"><span>Beban aksial Pu (kN)</span><input type="number" name="col_Pu_kN" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Momen Mu (kN·m)</span><input type="number" name="col_Mu_kN_m" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Geser Vu (kN)</span><input type="number" name="col_Vu_kN" min="0" step="any" inputmode="decimal"></label>
        </div>

        <h4>Balok</h4>
        <div class="field-grid">
          <label class="field"><span>Momen Mu (kN·m)</span><input type="number" name="beam_Mu_kN_m" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Geser Vu (kN)</span><input type="number" name="beam_Vu_kN" min="0" step="any" inputmode="decimal"></label>
        </div>

        <h4>Pelat</h4>
        <div class="field-grid">
          <label class="field"><span>Bentang pelat (m)</span><input type="number" name="slab_span_m" min="0" step="any" inputmode="decimal" placeholder="contoh: 3"></label>
          <label class="field"><span>Beban mati pelat (kN/m²)</span><input type="number" name="slab_dead_kN_m2" min="0" step="any" inputmode="decimal" placeholder="contoh: 2,5"></label>
          <label class="field"><span>Beban hidup pelat (kN/m²)</span><input type="number" name="slab_live_kN_m2" min="0" step="any" inputmode="decimal" placeholder="contoh: 2"></label>
        </div>
        <label class="field">
          <span>Kondisi tumpuan pelat</span>
          <select name="slab_condition">
            <option value="">Belum dipilih</option>
            <option value="simply_supported">Ditumpu sederhana di kedua ujung</option>
            <option value="one_end_continuous">Menerus di salah satu ujung</option>
            <option value="both_ends_continuous">Menerus di kedua ujung</option>
            <option value="cantilever">Kantilever</option>
          </select>
        </label>

        <h4>Pondasi</h4>
        <div class="field-grid">
          <label class="field">
            <span>Jenis pondasi</span>
            <select name="found_type">
              <option value="">Belum dipilih</option>
              <option value="spread_footing">Telapak persegi</option>
              <option value="strip_footing">Fondasi memanjang</option>
            </select>
          </label>
          <label class="field"><span>Daya dukung tanah (kN/m²)</span><input type="number" name="found_soil_bearing_kPa" min="0" step="any" inputmode="decimal" placeholder="contoh: 150"></label>
          <label class="field"><span>Beban aksial layan (kN)</span><input type="number" name="found_service_axial_kN" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Beban aksial rencana (kN)</span><input type="number" name="found_factored_axial_kN" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Momen rencana (kN·m)</span><input type="number" name="found_factored_moment_kN_m" min="0" step="any" inputmode="decimal"></label>
          <label class="field"><span>Geser rencana (kN)</span><input type="number" name="found_factored_shear_kN" min="0" step="any" inputmode="decimal"></label>
        </div>
      </div>

      <details class="eng-advanced">
        <summary>Data khusus engineer (opsional)</summary>
        <p class="muted small">Hanya untuk data teknis tambahan yang belum ada di formulir, misalnya elemen khusus proyek. Biarkan kosong jika tidak diperlukan.</p>
        <label class="field">
          <span>Data tambahan format teknis</span>
          <textarea name="engineering_json" rows="6" spellcheck="false" placeholder="Biarkan kosong bila tidak ada data tambahan."></textarea>
        </label>
      </details>
    </div>`;
}

export function populateEngineeringForm(root: HTMLElement, draft: EngineeringInputDraft): void {
  const frameSelect = field(root, 'frame_select') as HTMLSelectElement | null;
  if (frameSelect) {
    const frames = draft.geometry?.frames || [];
    frameSelect.innerHTML = [
      '<option value="">Belum dipilih</option>',
      ...frames.map((frame) => `<option value="${escapeHtml(`${frame.axis}|${frame.line}`)}">${escapeHtml(frameOptionLabel(frame))}</option>`),
    ].join('');
  }

  const input = asRecord(draft.input);
  if (!Object.keys(input).length) return;
  const engineering = asRecord(input.engineering);
  const designParameters = asRecord(input.design_parameters ?? engineering.design_parameters);
  const common = asRecord(designParameters.common);
  const columns = asRecord(designParameters.columns);
  const beams = asRecord(designParameters.beams);
  const slabs = asRecord(designParameters.slabs);
  const foundations = asRecord(designParameters.foundations);

  const materials = asArray(engineering.materials).map(asRecord);
  const material = materials.find((item) => String(item.type || '').toLowerCase().includes('concrete')) || materials[0] || null;
  if (material) {
    const fc = numberOrUndefined(material.fc_kPa);
    const fy = numberOrUndefined(material.fy_kPa);
    const e = numberOrUndefined(material.E_kPa);
    const density = numberOrUndefined(material.density_kN_m3);
    if (fc !== undefined) setField(root, 'mat_fc_mpa', fc / 1000);
    if (fy !== undefined) setField(root, 'mat_fy_mpa', fy / 1000);
    if (e !== undefined) setField(root, 'mat_E_mpa', e / 1000);
    if (density !== undefined) setField(root, 'mat_density', density);
  }
  const commonFc = numberOrUndefined(common.fc_kPa);
  const commonFy = numberOrUndefined(common.fy_kPa);
  if (commonFc !== undefined && !field(root, 'mat_fc_mpa')?.value) setField(root, 'mat_fc_mpa', commonFc / 1000);
  if (commonFy !== undefined && !field(root, 'mat_fy_mpa')?.value) setField(root, 'mat_fy_mpa', commonFy / 1000);

  const assignments = asRecord(engineering.assignments);
  const sections = asArray(engineering.sections).map(asRecord);
  const columnSection = findSection(sections, defaultSectionId(assignments, 'columns'));
  const beamSection = findSection(sections, defaultSectionId(assignments, 'beams'));
  const slabSection = findSection(sections, defaultSectionId(assignments, 'slabs'));
  const foundationSection = findSection(sections, defaultSectionId(assignments, 'foundations'));

  const columnWidth = numberOrUndefined(columnSection?.width_m) ?? numberOrUndefined(columns.b_m);
  const columnDepth = numberOrUndefined(columnSection?.depth_m) ?? numberOrUndefined(columns.h_m);
  if (columnWidth !== undefined) setField(root, 'col_width_cm', columnWidth * 100);
  if (columnDepth !== undefined) setField(root, 'col_depth_cm', columnDepth * 100);
  const beamWidth = numberOrUndefined(beamSection?.width_m) ?? numberOrUndefined(beams.b_m);
  const beamDepth = numberOrUndefined(beamSection?.depth_m) ?? numberOrUndefined(beams.h_m);
  if (beamWidth !== undefined) setField(root, 'beam_width_cm', beamWidth * 100);
  if (beamDepth !== undefined) setField(root, 'beam_depth_cm', beamDepth * 100);
  const slabThickness = numberOrUndefined(slabSection?.thickness_m) ?? numberOrUndefined(slabs.thickness_m);
  if (slabThickness !== undefined) setField(root, 'slab_thickness_cm', slabThickness * 100);
  const foundationLength = numberOrUndefined(foundations.L_m) ?? numberOrUndefined(foundationSection?.depth_m);
  const foundationWidth = numberOrUndefined(foundations.B_m) ?? numberOrUndefined(foundationSection?.width_m);
  const foundationThickness = numberOrUndefined(foundations.thickness_m) ?? numberOrUndefined(foundationSection?.thickness_m);
  if (foundationLength !== undefined) setField(root, 'found_L_m', foundationLength);
  if (foundationWidth !== undefined) setField(root, 'found_B_m', foundationWidth);
  if (foundationThickness !== undefined) setField(root, 'found_thickness_cm', foundationThickness * 100);

  const cover = numberOrUndefined(common.cover_m);
  if (cover !== undefined) setField(root, 'cover_cm', cover * 100);
  const barDiameter = numberOrUndefined(common.bar_diameter_mm);
  if (barDiameter !== undefined) setField(root, 'bar_mm', barDiameter);
  const stirrupDiameter = numberOrUndefined(columns.tie_diameter_mm) ?? numberOrUndefined(beams.stirrup_diameter_mm) ?? numberOrUndefined(common.stirrup_diameter_mm);
  if (stirrupDiameter !== undefined) setField(root, 'stirrup_mm', stirrupDiameter);

  const columnValues: Array<[string, unknown]> = [
    ['col_Pu_kN', columns.Pu_kN], ['col_Mu_kN_m', columns.Mu_kN_m], ['col_Vu_kN', columns.Vu_kN],
  ];
  for (const [name, value] of columnValues) {
    const num = numberOrUndefined(value);
    if (num !== undefined) setField(root, name, num);
  }
  const beamValues: Array<[string, unknown]> = [['beam_Mu_kN_m', beams.Mu_kN_m], ['beam_Vu_kN', beams.Vu_kN]];
  for (const [name, value] of beamValues) {
    const num = numberOrUndefined(value);
    if (num !== undefined) setField(root, name, num);
  }
  const slabValues: Array<[string, unknown]> = [
    ['slab_span_m', slabs.span_m], ['slab_dead_kN_m2', slabs.dead_load_kN_m2], ['slab_live_kN_m2', slabs.live_load_kN_m2],
  ];
  for (const [name, value] of slabValues) {
    const num = numberOrUndefined(value);
    if (num !== undefined) setField(root, name, num);
  }
  if (typeof slabs.support_condition === 'string') setField(root, 'slab_condition', slabs.support_condition);

  if (typeof foundations.type === 'string') setField(root, 'found_type', foundations.type);
  const foundationValues: Array<[string, unknown]> = [
    ['found_soil_bearing_kPa', foundations.soil_bearing_kPa],
    ['found_service_axial_kN', foundations.service_axial_kN],
    ['found_factored_axial_kN', foundations.factored_axial_kN],
    ['found_factored_moment_kN_m', foundations.factored_moment_kN_m],
    ['found_factored_shear_kN', foundations.factored_shear_kN],
  ];
  for (const [name, value] of foundationValues) {
    const num = numberOrUndefined(value);
    if (num !== undefined) setField(root, name, num);
  }
  const foundationDensity = numberOrUndefined(foundations.concrete_density_kN_m3);
  if (foundationDensity !== undefined && !field(root, 'mat_density')?.value) setField(root, 'mat_density', foundationDensity);

  const frame = asRecord(input.frame);
  if (typeof frame.axis === 'string' && typeof frame.line === 'string') {
    const frameValue = `${frame.axis}|${frame.line}`;
    if (frameSelect) {
      if (![...frameSelect.options].some((option) => option.value === frameValue)) {
        frameSelect.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(frameValue)}">${escapeHtml(`${frame.axis === 'x' ? 'Arah X' : 'Arah Y'} — garis ${frame.line}`)}</option>`);
      }
      frameSelect.value = frameValue;
    }
  }

  const supports = asArray(engineering.supports).map(asRecord);
  if (supports.length) {
    const patterns = supports.map((item) => {
      const ux = item.ux === true;
      const uy = item.uy === true;
      const rz = item.rz === true;
      if (ux && uy && rz) return 'fixed';
      if (ux && uy && !rz) return 'pinned';
      if (!ux && uy && !rz) return 'roller';
      return 'custom';
    });
    const unique = [...new Set(patterns)];
    if (unique.length === 1 && unique[0] !== 'custom') setField(root, 'support_type', unique[0]);
    else setField(root, 'support_type', 'keep');
  } else {
    setField(root, 'support_type', '');
  }

  const loadCases = asRecord(engineering.load_cases);
  for (const [caseName, fieldName] of [['D', 'load_D'], ['L', 'load_L']] as const) {
    const elements = asArray(asRecord(loadCases[caseName]).elements).map(asRecord);
    for (const item of elements) {
      const wy = numberOrUndefined(item.wy_kN_per_m);
      if (wy !== undefined && wy !== 0) {
        setField(root, fieldName, Math.abs(wy));
        break;
      }
    }
  }

  const extras = pickExtras(input);
  const advanced = field(root, 'engineering_json') as HTMLTextAreaElement | null;
  if (advanced) {
    advanced.value = Object.keys(extras).length ? JSON.stringify(extras, null, 2) : '';
  }
}

/** Hapus nilai lama yang dikendalikan formulir, lalu isi hanya yang tersedia. */
function applyGroupFields(group: Rec, values: Record<string, unknown>): Rec {
  const out = clone(group);
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete out[key];
    else out[key] = value;
  }
  return out;
}

export function buildEngineeringInput(
  root: HTMLElement,
  draft: EngineeringInputDraft | null,
  existingInput: Rec | null,
): Rec {
  const existing = asRecord(existingInput);
  const existingEngineering = asRecord(existing.engineering);
  const existingDesign = asRecord(existing.design_parameters ?? existingEngineering.design_parameters);
  const existingMaterials = asArray(existingEngineering.materials).map(asRecord);
  const existingSections = asArray(existingEngineering.sections).map(asRecord);
  const existingAssignments = asRecord(existingEngineering.assignments);
  const existingSupports = asArray(existingEngineering.supports).map(asRecord);
  const existingLoadCases = asRecord(existingEngineering.load_cases);

  const fcMpa = readNumber(root, 'mat_fc_mpa');
  const fyMpa = readNumber(root, 'mat_fy_mpa');
  const EMpa = readNumber(root, 'mat_E_mpa');
  const density = readNumber(root, 'mat_density');

  // ----- Material (pertahankan material lain & field tambahan) -----
  const materials: Rec[] = existingMaterials.map((item) => clone(item));
  const materialIndex = existingMaterials.findIndex((item) => String(item.type || '').toLowerCase().includes('concrete'));
  const existingMaterial = materialIndex >= 0 ? existingMaterials[materialIndex] : (existingMaterials[0] || null);
  const hasMaterialValue = [fcMpa, fyMpa, EMpa, density].some((value) => value !== undefined);
  let materialId: string | null = existingMaterial && typeof existingMaterial.id === 'string' ? existingMaterial.id : null;
  if (hasMaterialValue || existingMaterial) {
    const targetIndex = existingMaterial ? (materialIndex >= 0 ? materialIndex : 0) : -1;
    const updated: Rec = existingMaterial ? clone(existingMaterial) : { id: 'beton-utama', type: 'concrete' };
    materialId = String(updated.id || 'beton-utama');
    updated.id = materialId;
    if (!updated.type) updated.type = 'concrete';
    if (fcMpa !== undefined) updated.fc_kPa = scaled(fcMpa, 1000, 3); else delete updated.fc_kPa;
    if (fyMpa !== undefined) updated.fy_kPa = scaled(fyMpa, 1000, 3); else delete updated.fy_kPa;
    if (EMpa !== undefined) updated.E_kPa = scaled(EMpa, 1000, 3); else delete updated.E_kPa;
    if (density !== undefined) updated.density_kN_m3 = density; else delete updated.density_kN_m3;
    if (targetIndex >= 0) materials[targetIndex] = updated;
    else materials.push(updated);
  }

  // ----- Penampang & pemetaan (pertahankan elemen khusus) -----
  const colWidthCm = readNumber(root, 'col_width_cm');
  const colDepthCm = readNumber(root, 'col_depth_cm');
  const beamWidthCm = readNumber(root, 'beam_width_cm');
  const beamDepthCm = readNumber(root, 'beam_depth_cm');
  const slabThicknessCm = readNumber(root, 'slab_thickness_cm');
  const foundLengthM = readNumber(root, 'found_L_m');
  const foundWidthM = readNumber(root, 'found_B_m');
  const foundThicknessCm = readNumber(root, 'found_thickness_cm');
  const foundationType = readSelect(root, 'found_type');

  const sections: Rec[] = existingSections.map((item) => clone(item));
  const assignments: Rec = clone(existingAssignments);

  const upsertSection = (
    kind: string,
    baseId: string,
    typeDefault: string,
    fields: Record<string, unknown>,
    overrideType = false,
  ): void => {
    const values = Object.entries(fields).filter(([, value]) => value !== undefined);
    let sectionId = defaultSectionId(existingAssignments, kind);
    let index = sectionId ? sections.findIndex((item) => item.id === sectionId) : -1;
    if (!values.length && index < 0) return;
    if (index < 0) {
      let candidate = baseId;
      let suffix = 2;
      while (sections.some((item) => item.id === candidate)) candidate = `${baseId}-${suffix++}`;
      sectionId = candidate;
      const created: Rec = { id: candidate, type: typeDefault };
      if (materialId) created.material_id = materialId;
      for (const [key, value] of values) created[key] = value;
      sections.push(created);
      index = sections.length - 1;
    } else {
      const updated = clone(sections[index]);
      for (const [key, value] of Object.entries(fields)) {
        if (value === undefined) delete updated[key];
        else updated[key] = value;
      }
      if (!updated.material_id && materialId) updated.material_id = materialId;
      if (overrideType || !updated.type) updated.type = typeDefault;
      sections[index] = updated;
    }
    const current = assignments[kind];
    if (current && typeof current === 'object' && !Array.isArray(current)) {
      assignments[kind] = { ...(current as Rec), default: sectionId };
    } else {
      assignments[kind] = sectionId;
    }
  };

  upsertSection('columns', 'kolom-utama', 'rectangular', {
    width_m: colWidthCm !== undefined ? scaled(colWidthCm, 0.01) : undefined,
    depth_m: colDepthCm !== undefined ? scaled(colDepthCm, 0.01) : undefined,
  });
  upsertSection('beams', 'balok-utama', 'rectangular', {
    width_m: beamWidthCm !== undefined ? scaled(beamWidthCm, 0.01) : undefined,
    depth_m: beamDepthCm !== undefined ? scaled(beamDepthCm, 0.01) : undefined,
  });
  upsertSection('slabs', 'pelat-utama', 'slab', {
    thickness_m: slabThicknessCm !== undefined ? scaled(slabThicknessCm, 0.01) : undefined,
  });
  upsertSection('foundations', 'pondasi-utama', foundationType || 'foundation', {
    width_m: foundWidthM,
    depth_m: foundLengthM,
    thickness_m: foundThicknessCm !== undefined ? scaled(foundThicknessCm, 0.01) : undefined,
  }, Boolean(foundationType));

  // ----- Rangka -----
  const selectedFrameValue = readSelect(root, 'frame_select');
  const frames = draft?.geometry?.frames || [];
  let frame: Rec | null = null;
  let selectedFrame: (typeof frames)[number] | null = null;
  if (selectedFrameValue) {
    const [axis, line] = selectedFrameValue.split('|');
    if ((axis === 'x' || axis === 'y') && line) {
      frame = { axis, line };
      selectedFrame = frames.find((item) => item.axis === axis && item.line === line) || null;
      const oldFrame = asRecord(existing.frame);
      if (oldFrame.axis === axis && oldFrame.line === line && Array.isArray(oldFrame.levels)) {
        frame.levels = oldFrame.levels;
      }
    }
  }

  // ----- Tumpuan -----
  const supportType = readSelect(root, 'support_type');
  let supports: Rec[] = existingSupports.map((item) => clone(item));
  const baseLevel = draft?.geometry?.levels?.[0];
  if (supportType === 'keep') {
    // biarkan tumpuan tersimpan apa adanya
  } else if (supportType && SUPPORT_TYPES[supportType]) {
    const support = SUPPORT_TYPES[supportType];
    const levelId = baseLevel?.id || (typeof supports[0]?.level_id === 'string' ? supports[0].level_id : null);
    if (levelId) {
      let updated = false;
      supports = supports.map((item) => {
        if (item.level_id !== levelId) return item;
        updated = true;
        return { ...item, ...support };
      });
      if (!updated) supports.push({ level_id: levelId, ...support });
    }
  } else {
    supports = [];
  }

  // ----- Beban -----
  const loadD = readNumber(root, 'load_D');
  const loadL = readNumber(root, 'load_L');
  const loadCases: Record<string, Rec> = {};
  for (const [name, value] of Object.entries(existingLoadCases)) {
    if (name === 'D' || name === 'L') continue;
    if (value && typeof value === 'object') loadCases[name] = clone(value as Rec);
  }
  const beamIds = selectedFrame?.beam_ids || [];
  const pushCase = (name: string, value: number | undefined): void => {
    if (value === undefined) return;
    if (!beamIds.length) {
      throw new Error('Pilih bidang rangka yang memiliki balok sebelum mengisi beban.');
    }
    const oldCase = asRecord(existingLoadCases[name]);
    loadCases[name] = {
      nodes: Array.isArray(oldCase.nodes) ? oldCase.nodes : [],
      elements: beamIds.map((elementId) => ({ element_id: elementId, wy_kN_per_m: -Math.abs(value) })),
    };
  };
  pushCase('D', loadD);
  pushCase('L', loadL);

  // ----- Parameter desain (pertahankan grup/field lain) -----
  const coverCm = readNumber(root, 'cover_cm');
  const barMm = readNumber(root, 'bar_mm');
  const stirrupMm = readNumber(root, 'stirrup_mm');
  const columnPu = readNumber(root, 'col_Pu_kN');
  const columnMu = readNumber(root, 'col_Mu_kN_m');
  const columnVu = readNumber(root, 'col_Vu_kN');
  const beamMu = readNumber(root, 'beam_Mu_kN_m');
  const beamVu = readNumber(root, 'beam_Vu_kN');
  const slabSpan = readNumber(root, 'slab_span_m');
  const slabDead = readNumber(root, 'slab_dead_kN_m2');
  const slabLive = readNumber(root, 'slab_live_kN_m2');
  const slabCondition = readSelect(root, 'slab_condition');
  const foundSoilBearing = readNumber(root, 'found_soil_bearing_kPa');
  const foundServiceAxial = readNumber(root, 'found_service_axial_kN');
  const foundFactoredAxial = readNumber(root, 'found_factored_axial_kN');
  const foundFactoredMoment = readNumber(root, 'found_factored_moment_kN_m');
  const foundFactoredShear = readNumber(root, 'found_factored_shear_kN');

  const designParameters: Rec = {};
  for (const [groupName, groupValue] of Object.entries(existingDesign)) {
    if (groupValue && typeof groupValue === 'object' && !Array.isArray(groupValue)) {
      designParameters[groupName] = clone(groupValue as Rec);
    } else {
      designParameters[groupName] = groupValue;
    }
  }

  const common = applyGroupFields(asRecord(designParameters.common), {
    fc_kPa: fcMpa !== undefined ? scaled(fcMpa, 1000, 3) : undefined,
    fy_kPa: fyMpa !== undefined ? scaled(fyMpa, 1000, 3) : undefined,
    cover_m: coverCm !== undefined ? scaled(coverCm, 0.01) : undefined,
    bar_diameter_mm: barMm,
  });
  const columns = applyGroupFields(asRecord(designParameters.columns), {
    Pu_kN: columnPu,
    Mu_kN_m: columnMu,
    Vu_kN: columnVu,
    tie_diameter_mm: stirrupMm,
    b_m: colWidthCm !== undefined ? scaled(colWidthCm, 0.01) : undefined,
    h_m: colDepthCm !== undefined ? scaled(colDepthCm, 0.01) : undefined,
  });
  const beams = applyGroupFields(asRecord(designParameters.beams), {
    Mu_kN_m: beamMu,
    Vu_kN: beamVu,
    stirrup_diameter_mm: stirrupMm,
    b_m: beamWidthCm !== undefined ? scaled(beamWidthCm, 0.01) : undefined,
    h_m: beamDepthCm !== undefined ? scaled(beamDepthCm, 0.01) : undefined,
  });
  const slabs = applyGroupFields(asRecord(designParameters.slabs), {
    span_m: slabSpan,
    dead_load_kN_m2: slabDead,
    live_load_kN_m2: slabLive,
    support_condition: slabCondition || undefined,
    thickness_m: slabThicknessCm !== undefined ? scaled(slabThicknessCm, 0.01) : undefined,
  });
  const foundations = applyGroupFields(asRecord(designParameters.foundations), {
    type: foundationType || undefined,
    B_m: foundWidthM,
    L_m: foundLengthM,
    thickness_m: foundThicknessCm !== undefined ? scaled(foundThicknessCm, 0.01) : undefined,
    soil_bearing_kPa: foundSoilBearing,
    service_axial_kN: foundServiceAxial,
    factored_axial_kN: foundFactoredAxial,
    factored_moment_kN_m: foundFactoredMoment,
    factored_shear_kN: foundFactoredShear,
    concrete_density_kN_m3: density,
  });

  if (Object.keys(common).length) designParameters.common = common; else delete designParameters.common;
  if (Object.keys(columns).length) designParameters.columns = columns; else delete designParameters.columns;
  if (Object.keys(beams).length) designParameters.beams = beams; else delete designParameters.beams;
  if (Object.keys(slabs).length) designParameters.slabs = slabs; else delete designParameters.slabs;
  if (Object.keys(foundations).length) designParameters.foundations = foundations; else delete designParameters.foundations;
  const hasDesignParameters = Object.keys(designParameters).length > 0;

  const engineering: Rec = {
    materials,
    sections,
    assignments,
    supports,
  };
  if (Object.keys(loadCases).length) engineering.load_cases = loadCases;
  if (existingEngineering.loads && typeof existingEngineering.loads === 'object') engineering.loads = clone(existingEngineering.loads as Rec);
  if (hasDesignParameters) engineering.design_parameters = designParameters;

  const body: Rec = {
    frame,
    engineering,
    design_parameters: hasDesignParameters ? designParameters : null,
    members: [],
    design_elements: [],
    mep: {},
    specifications: [],
  };

  // Data tambahan engineer: gabungkan dengan data lama, hanya kenali field resmi.
  const existingExtras = pickExtras(existing);
  for (const key of Object.keys(existingExtras)) {
    if (key === 'mep') body.mep = existingExtras[key];
    else if (key === 'specifications') body.specifications = existingExtras[key];
    else if (key === 'members') body.members = existingExtras[key];
    else if (key === 'design_elements') body.design_elements = existingExtras[key];
  }
  const advanced = field(root, 'engineering_json') as HTMLTextAreaElement | null;
  const raw = advanced?.value.trim() || '';
  if (raw) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`Data khusus engineer tidak dapat dibaca: ${error instanceof Error ? error.message : 'format tidak valid'}`);
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Data khusus engineer harus berupa objek.');
    }
    const extras = parsed as Rec;
    if (extras.members !== undefined) body.members = extras.members;
    if (extras.design_elements !== undefined) body.design_elements = extras.design_elements;
    if (extras.mep !== undefined) body.mep = extras.mep;
    if (extras.specifications !== undefined) body.specifications = extras.specifications;
  }

  return body;
}

export function engineeringInputHasContent(body: Rec): boolean {
  const engineering = asRecord(body.engineering);
  const hasEngineering = ['materials', 'sections', 'supports'].some((key) => asArray(engineering[key]).length > 0)
    || Object.keys(asRecord(engineering.assignments)).length > 0
    || Object.keys(asRecord(engineering.load_cases)).length > 0
    || Boolean(body.frame)
    || Boolean(body.design_parameters);
  const hasExtras = ['members', 'design_elements'].some((key) => asArray(body[key]).length > 0)
    || Object.keys(asRecord(body.mep)).length > 0
    || asArray(body.specifications).length > 0;
  return hasEngineering || hasExtras;
}

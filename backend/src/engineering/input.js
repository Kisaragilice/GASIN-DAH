/**
 * Draft input engineering proyek + daftar kebutuhan data yang actionable.
 *
 * Draft hanya memuat geometri yang benar-benar ada di Building Model proyek
 * (level, grid, ID elemen, bentang, jumlah elemen, opsi rangka). Tidak ada
 * material, penampang, beban, daya dukung tanah, atau parameter desain yang
 * diisi otomatis — semuanya harus diberikan eksplisit oleh pengguna.
 */
import { buildProjectEngineeringModel } from './building-model.js';

function uniqueRounded(values, digits = 3) {
  const factor = 10 ** digits;
  const set = new Set();
  for (const value of values) {
    const num = Number(value);
    if (!Number.isFinite(num)) continue;
    set.add(Math.round(num * factor) / factor);
  }
  return [...set].sort((a, b) => a - b);
}

function hasItems(value) {
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value && typeof value === 'object' && Object.keys(value).length);
}

/**
 * @param {object} params
 * @param {object} params.project proyek tersimpan
 * @param {Array} params.floors denah tersimpan
 * @param {object} [params.savedInput] input tersimpan (bila ada)
 */
export function buildEngineeringInputDraft({ project = null, floors = [], savedInput = null } = {}) {
  const input = savedInput && typeof savedInput === 'object' ? savedInput : {};
  const engineering = input.engineering && typeof input.engineering === 'object' ? input.engineering : {};
  const designParameters = input.design_parameters ?? engineering.design_parameters ?? null;
  const model = project
    ? buildProjectEngineeringModel({ project, floors, engineering })
    : null;

  const levels = (model?.levels || []).map((level) => ({
    id: level.id,
    floor_index: level.floor_index ?? null,
    elevation_m: level.elevation_m,
    height_m: level.height_m ?? null,
  }));
  const gridX = model?.grid?.x || [];
  const gridY = model?.grid?.y || [];
  const elements = model?.elements || { columns: [], beams: [], slabs: [], foundations: [] };

  const frames = [];
  for (const line of gridY) {
    const frameColumns = (elements.columns || []).filter((item) => item.grid_y === line.id);
    const frameBeams = (elements.beams || []).filter((item) => item.orient === 'x' && item.fixed_grid === line.id);
    if (frameColumns.length || frameBeams.length) {
      frames.push({
        axis: 'x',
        line: line.id,
        level_ids: levels.map((level) => level.id),
        column_count: frameColumns.length,
        beam_count: frameBeams.length,
        column_ids: frameColumns.map((item) => item.id),
        beam_ids: frameBeams.map((item) => item.id),
        spans_m: uniqueRounded(frameBeams.map((item) => item.length_m)),
        heights_m: uniqueRounded(frameColumns.map((item) => item.length_m)),
      });
    }
  }
  for (const line of gridX) {
    const frameColumns = (elements.columns || []).filter((item) => item.grid_x === line.id);
    const frameBeams = (elements.beams || []).filter((item) => item.orient === 'y' && item.fixed_grid === line.id);
    if (frameColumns.length || frameBeams.length) {
      frames.push({
        axis: 'y',
        line: line.id,
        level_ids: levels.map((level) => level.id),
        column_count: frameColumns.length,
        beam_count: frameBeams.length,
        column_ids: frameColumns.map((item) => item.id),
        beam_ids: frameBeams.map((item) => item.id),
        spans_m: uniqueRounded(frameBeams.map((item) => item.length_m)),
        heights_m: uniqueRounded(frameColumns.map((item) => item.length_m)),
      });
    }
  }

  const baseLevel = levels[0] || null;
  const designParamsPresent = designParameters && typeof designParameters === 'object';
  const common = designParamsPresent && designParameters.common ? designParameters.common : {};

  const groups = [];
  const pushGroup = (id, label, items, provided = false) => {
    groups.push({
      id,
      label,
      status: provided ? 'provided' : (items.some((item) => item.required) ? 'missing' : 'optional'),
      items,
    });
  };

  const materials = Array.isArray(engineering.materials) ? engineering.materials : [];
  pushGroup('materials', 'Material (beton/baja)', [
    { field: 'materials[].id', required: true, note: 'ID unik, mis. C25' },
    { field: 'materials[].type', required: true, note: 'concrete / steel' },
    { field: 'materials[].E_kPa', required: true, note: 'modulus elastis (kPa), mis. 23500000 untuk fc 25 MPa' },
    { field: 'materials[].fc_kPa / fy_kPa', required: true, note: 'kuat tekan/tarik (kPa) untuk desain SNI' },
    { field: 'materials[].density_kN_m3', required: true, note: 'berat jenis, mis. 24' },
  ], materials.length > 0);

  const sections = Array.isArray(engineering.sections) ? engineering.sections : [];
  pushGroup('sections', 'Penampang elemen', [
    { field: 'sections[].id', required: true, note: 'ID unik, mis. K30x30' },
    { field: 'sections[].material_id', required: true, note: 'harus merujuk materials[].id' },
    { field: 'sections[].width_m / depth_m', required: true, note: 'dimensi kolom/balok; A_m2 & I_m4 diturunkan dari dimensi eksplisit' },
    { field: 'sections[].thickness_m', required: true, note: 'tebal pelat (atau depth_m)' },
  ], sections.length > 0);

  const assignments = engineering.assignments && typeof engineering.assignments === 'object' ? engineering.assignments : {};
  pushGroup('assignments', 'Pemetaan penampang ke elemen', [
    { field: 'assignments.columns', required: true, note: `default section untuk ${(elements.columns || []).length} kolom` },
    { field: 'assignments.beams', required: true, note: `default section untuk ${(elements.beams || []).length} balok` },
    { field: 'assignments.slabs', required: true, note: `default section untuk ${(elements.slabs || []).length} pelat` },
    { field: 'assignments.foundations', required: true, note: `default section untuk ${(elements.foundations || []).length} pondasi` },
  ], hasItems(assignments));

  const frame = input.frame && input.frame.axis ? input.frame : null;
  pushGroup('frame', 'Rangka bidang 2D untuk analisis', [
    { field: 'frame.axis', required: true, note: "pilih 'x' atau 'y'" },
    { field: 'frame.line', required: true, note: 'ID grid tegak lurus arah rangka (tersedia di geometry.frames)' },
    { field: 'frame.levels (opsional)', required: false, note: 'default semua level berurutan' },
  ], Boolean(frame));

  const supports = Array.isArray(engineering.supports) ? engineering.supports : [];
  pushGroup('supports', 'Tumpuan (ux/uy/rz eksplisit)', [
    { field: 'supports[].level_id', required: true, note: baseLevel ? `level dasar: ${baseLevel.id}` : 'level dasar' },
    { field: 'supports[].grid_x / grid_y', required: false, note: 'kosongkan untuk semua node pada level; isi untuk node tertentu' },
    { field: 'supports[].ux, uy, rz', required: true, note: 'boolean eksplisit; tidak ada default otomatis' },
  ], supports.length > 0);

  const loadCases = engineering.load_cases && typeof engineering.load_cases === 'object' ? engineering.load_cases : {};
  const loads = engineering.loads && typeof engineering.loads === 'object' ? engineering.loads : null;
  const hasLoads = hasItems(loads?.nodes) || hasItems(loads?.elements)
    || Object.values(loadCases).some((item) => hasItems(item?.nodes) || hasItems(item?.elements));
  pushGroup('loads', 'Beban eksplisit (D, L, Lr, W, E)', [
    { field: 'load_cases.D / load_cases.L', required: true, note: 'beban nodal (Fx_kN/Fy_kN) atau elemen (wy_kN_per_m, nyatakan tanda gravitasi)' },
    { field: 'loads (opsional)', required: false, note: 'beban tunggal tanpa kombinasi' },
  ], hasLoads);

  const memberCount = (elements.columns || []).length + (elements.beams || []).length
    + (elements.slabs || []).length + (elements.foundations || []).length;
  pushGroup('design_parameters', 'Parameter desain beton bertulang', [
    { field: 'common.fc_kPa, fy_kPa', required: true, note: 'kuat bahan bila tidak ada di materials' },
    { field: 'common.cover_m, bar_diameter_mm, stirrup_diameter_mm', required: true, note: 'selimut dan diameter tulangan' },
    { field: 'columns: b_m, h_m, tie_diameter_mm', required: true, note: 'dimensi penampang bila tidak ada di sections' },
    { field: 'beams: b_m, h_m, span_m (opsional, diambil dari model)', required: true, note: 'bentang dibaca dari geometri elemen' },
    { field: 'columns/beams Mu_kN_m, Vu_kN[, Pu_kN]', required: false, note: 'bila memakai analisis solver, demand diambil dari envelope gaya' },
    { field: 'slabs: span_m, thickness_m, dead_load_kN_m2, live_load_kN_m2, support_condition', required: true, note: 'support_condition: simply_supported|one_end_continuous|both_ends_continuous|cantilever' },
    { field: 'slabs: width_m / support_width_m (opsional)', required: false, note: 'untuk panjang potong tulangan pelat' },
    { field: 'foundations: type, service_axial_kN, factored_axial_kN, factored_moment_kN_m, factored_shear_kN, soil_bearing_kPa, concrete_density_kN_m3', required: true, note: 'type: spread_footing|strip_footing|pile_cap; B_m/L_m/thickness_m eksplisit' },
  ], Boolean(designParamsPresent && (common.fc_kPa || common.cover_m)));

  const requiredData = [];
  if (!materials.length) requiredData.push('materials (E_kPa, fc_kPa, fy_kPa, density)');
  if (!sections.length) requiredData.push('sections (dimensi/penampang eksplisit)');
  if (!hasItems(assignments)) requiredData.push('assignments (columns/beams/slabs/foundations)');
  if (!frame) requiredData.push('frame (axis, line)');
  if (!supports.length) requiredData.push('supports (ux/uy/rz eksplisit)');
  if (!hasLoads) requiredData.push('loads/load_cases (D, L, ... eksplisit)');
  if (!designParamsPresent) requiredData.push('design_parameters (fc, fy, selimut, tulangan, beban rencana/fondasi)');
  else if (!common.fc_kPa || !common.cover_m) requiredData.push('design_parameters.common (fc_kPa, cover_m, bar_diameter_mm)');

  const geometry = {
    project_id: project?.id ?? null,
    project_name: project?.name ?? null,
    levels,
    grid: { x: gridX, y: gridY },
    counts: {
      levels: levels.length,
      grid_x: gridX.length,
      grid_y: gridY.length,
      columns: (elements.columns || []).length,
      beams: (elements.beams || []).length,
      slabs: (elements.slabs || []).length,
      foundations: (elements.foundations || []).length,
      design_members: memberCount,
    },
    frames,
    sample_elements: {
      columns: (elements.columns || []).slice(0, 6).map((item) => item.id),
      beams: (elements.beams || []).slice(0, 6).map((item) => item.id),
      slabs: (elements.slabs || []).map((item) => item.id),
      foundations: (elements.foundations || []).slice(0, 6).map((item) => item.id),
    },
    spans_m: uniqueRounded((elements.beams || []).map((item) => item.length_m)),
    column_heights_m: uniqueRounded((elements.columns || []).map((item) => item.length_m)),
    slab_area_m2: (elements.slabs || []).map((item) => ({ id: item.id, floor_index: item.floor_index, area_m2: item.area_m2 })),
  };

  return {
    saved: Boolean(savedInput),
    input: savedInput || null,
    geometry,
    groups,
    required_data: requiredData,
    completeness: {
      required_groups: groups.filter((group) => group.status === 'missing').map((group) => group.id),
      complete: requiredData.length === 0,
    },
    note: 'Draft ini hanya memuat geometri proyek. Nilai material, penampang, tumpuan, beban, daya dukung tanah, dan parameter desain wajib diisi eksplisit oleh pengguna; tidak ada nilai yang dikarang.',
  };
}

/** Ringkasan input untuk disimpan di record/metadata. */
export function summarizeEngineeringInput(input = {}) {
  const engineering = input.engineering && typeof input.engineering === 'object' ? input.engineering : {};
  const designParameters = input.design_parameters ?? engineering.design_parameters ?? null;
  return {
    has_materials: Array.isArray(engineering.materials) && engineering.materials.length > 0,
    has_sections: Array.isArray(engineering.sections) && engineering.sections.length > 0,
    has_assignments: hasItems(engineering.assignments),
    has_supports: Array.isArray(engineering.supports) && engineering.supports.length > 0,
    has_loads: hasItems(engineering.loads) || hasItems(engineering.load_cases),
    has_design_parameters: Boolean(designParameters && typeof designParameters === 'object'),
    has_frame: Boolean(input.frame && input.frame.axis),
    member_count: Array.isArray(input.members) ? input.members.length : 0,
    design_element_count: Array.isArray(input.design_elements) ? input.design_elements.length : 0,
  };
}

/**
 * Engineering Building Model — SATU sumber data geometri dan elemen bangunan
 * untuk Structural Engine, Design/Validation, Drawing Engine, dan Cost Engine.
 *
 * Prinsip:
 * - Geometri (level, grid, ruang) diturunkan dari model bangunan arsitektur
 *   yang sudah ada (`construction/building-model.js`) agar tidak ada dua
 *   sumber koordinat yang saling bertentangan. Mode `explicit` dipakai untuk
 *   prototipe rangka mandiri tanpa data proyek.
 * - Material, penampang, tumpuan, dan beban TIDAK dikarang. Nilai hanya
 *   berasal dari input eksplisit; yang belum tersedia dibiarkan `null` dan
 *   dicatat di `required_data`.
 * - Satuan eksplisit SI: m, kN, kN*m, kPa (kN/m2), m2, m4, kN/m.
 */
import { buildBuildingModel } from '../construction/building-model.js';
import { EngineeringError } from './errors.js';
import { UNITS, finiteOrNull, positiveOrNull, round } from './units.js';

export const ENGINEERING_MODEL_SCHEMA = 'gasin-dah.engineering-building-model/1';
export const ASSIGNMENT_KINDS = ['columns', 'beams', 'slabs', 'foundations'];

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function normalizeMaterial(raw, index) {
  if (!raw || typeof raw !== 'object') {
    throw new EngineeringError(422, 'INVALID_MATERIAL', `materials[${index}] harus objek`);
  }
  const id = text(raw.id);
  if (!id) throw new EngineeringError(422, 'INVALID_MATERIAL', `materials[${index}].id wajib diisi`);
  const material = {
    id,
    type: text(raw.type) || 'unspecified',
    E_kPa: positiveOrNull(raw.E_kPa),
    nu: finiteOrNull(raw.nu),
    fc_kPa: positiveOrNull(raw.fc_kPa),
    fy_kPa: positiveOrNull(raw.fy_kPa),
    density_kN_m3: positiveOrNull(raw.density_kN_m3),
    source: 'input',
    notes: text(raw.notes) || null,
  };
  if (material.E_kPa === null) {
    material.missing_parameters = ['E_kPa'];
  }
  return material;
}

function normalizeSection(raw, index) {
  if (!raw || typeof raw !== 'object') {
    throw new EngineeringError(422, 'INVALID_SECTION', `sections[${index}] harus objek`);
  }
  const id = text(raw.id);
  if (!id) throw new EngineeringError(422, 'INVALID_SECTION', `sections[${index}].id wajib diisi`);
  const width = positiveOrNull(raw.width_m);
  const depth = positiveOrNull(raw.depth_m);
  let A = positiveOrNull(raw.A_m2);
  let I = positiveOrNull(raw.I_m4);
  const derived = [];
  // Turunan hanya dari dimensi eksplisit yang diberikan pengguna.
  if (A === null && width !== null && depth !== null) {
    A = round(width * depth);
    derived.push('A_m2');
  }
  if (I === null && width !== null && depth !== null) {
    I = round((width * depth ** 3) / 12);
    derived.push('I_m4');
  }
  const section = {
    id,
    type: text(raw.type) || 'unspecified',
    material_id: text(raw.material_id) || null,
    width_m: width,
    depth_m: depth,
    thickness_m: positiveOrNull(raw.thickness_m),
    A_m2: A,
    I_m4: I,
    derived,
    source: 'input',
    notes: text(raw.notes) || null,
  };
  const missing = [];
  if (!section.material_id) missing.push('material_id');
  if (section.A_m2 === null) missing.push('A_m2');
  if (section.I_m4 === null) missing.push('I_m4');
  if (missing.length) section.missing_parameters = missing;
  return section;
}

function normalizeAssignment(value) {
  if (typeof value === 'string' && value.trim()) {
    return { default: value.trim(), elements: {} };
  }
  if (value && typeof value === 'object') {
    const byElement = {};
    if (value.elements && typeof value.elements === 'object') {
      for (const [key, sectionId] of Object.entries(value.elements)) {
        if (text(sectionId)) byElement[key] = text(sectionId);
      }
    }
    return { default: text(value.default) || null, elements: byElement };
  }
  return { default: null, elements: {} };
}

export function normalizeAssignments(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const kind of ASSIGNMENT_KINDS) out[kind] = normalizeAssignment(input[kind]);
  return out;
}

function resolveSectionFor(kind, elementId, assignments, sectionsById) {
  const assignment = assignments[kind] || { default: null, elements: {} };
  const sectionId = assignment.elements[elementId] || assignment.default || null;
  if (!sectionId) {
    return {
      section_id: null,
      material_id: null,
      status: 'requires_section',
      required_data: [`section assignment (${kind})`],
    };
  }
  const section = sectionsById.get(sectionId);
  if (!section) {
    return {
      section_id: sectionId,
      material_id: null,
      status: 'unknown_section',
      required_data: [`section definition '${sectionId}'`],
    };
  }
  return {
    section_id: sectionId,
    material_id: section.material_id || null,
    status: section.material_id ? 'defined' : 'requires_material',
    required_data: section.material_id ? [] : [`material_id for section '${sectionId}'`],
  };
}

function broadcastGrid(raw, fallbackPrefix) {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, index) => {
    if (typeof item === 'number') {
      return { id: `${fallbackPrefix}${index + 1}`, coordinate_m: round(item, 4) };
    }
    if (!item || typeof item !== 'object') return null;
    const coordinate = finiteOrNull(item.coordinate_m ?? item.coord ?? item.coordinate);
    const id = text(item.id ?? item.label) || `${fallbackPrefix}${index + 1}`;
    if (coordinate === null) return null;
    return { id, coordinate_m: round(coordinate, 4) };
  }).filter(Boolean);
}

function normalizeSupport(raw, index) {
  if (!raw || typeof raw !== 'object') {
    throw new EngineeringError(422, 'INVALID_SUPPORT', `supports[${index}] harus objek`);
  }
  const levelId = text(raw.level_id);
  if (!levelId) throw new EngineeringError(422, 'INVALID_SUPPORT', `supports[${index}].level_id wajib diisi`);
  const booleans = {};
  for (const dof of ['ux', 'uy', 'rz']) {
    if (typeof raw[dof] !== 'boolean') {
      throw new EngineeringError(422, 'INVALID_SUPPORT', `supports[${index}].${dof} wajib boolean eksplisit`);
    }
    booleans[dof] = raw[dof];
  }
  if (!booleans.ux && !booleans.uy && !booleans.rz) {
    throw new EngineeringError(422, 'INVALID_SUPPORT', `supports[${index}] tidak mengunci DOF apa pun`);
  }
  return {
    level_id: levelId,
    grid_x: text(raw.grid_x) || null,
    grid_y: text(raw.grid_y) || null,
    ux: booleans.ux,
    uy: booleans.uy,
    rz: booleans.rz,
  };
}

function normalizeNodeLoad(raw, index) {
  if (!raw || typeof raw !== 'object') {
    throw new EngineeringError(422, 'INVALID_LOAD', `loads.nodes[${index}] harus objek`);
  }
  const levelId = text(raw.level_id);
  if (!levelId) throw new EngineeringError(422, 'INVALID_LOAD', `loads.nodes[${index}].level_id wajib diisi`);
  const load = {
    level_id: levelId,
    grid_x: text(raw.grid_x) || null,
    grid_y: text(raw.grid_y) || null,
    Fx_kN: finiteOrNull(raw.Fx_kN) ?? 0,
    Fy_kN: finiteOrNull(raw.Fy_kN) ?? 0,
    Mz_kN_m: finiteOrNull(raw.Mz_kN_m) ?? 0,
  };
  if (!load.Fx_kN && !load.Fy_kN && !load.Mz_kN_m) {
    throw new EngineeringError(422, 'INVALID_LOAD', `loads.nodes[${index}] bernilai nol semua`);
  }
  return load;
}

function normalizeElementLoad(raw, index) {
  if (!raw || typeof raw !== 'object') {
    throw new EngineeringError(422, 'INVALID_LOAD', `loads.elements[${index}] harus objek`);
  }
  const elementId = text(raw.element_id);
  if (!elementId) throw new EngineeringError(422, 'INVALID_LOAD', `loads.elements[${index}].element_id wajib diisi`);
  return {
    element_id: elementId,
    wx_kN_per_m: finiteOrNull(raw.wx_kN_per_m) ?? 0,
    wy_kN_per_m: finiteOrNull(raw.wy_kN_per_m) ?? 0,
  };
}

function normalizeLoadSet(loadsRaw) {
  const raw = loadsRaw && typeof loadsRaw === 'object' ? loadsRaw : {};
  return {
    nodes: (Array.isArray(raw.nodes) ? raw.nodes : []).map(normalizeNodeLoad),
    elements: (Array.isArray(raw.elements) ? raw.elements : []).map(normalizeElementLoad),
  };
}

function normalizeAnalysisData(raw) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const supportsRaw = Array.isArray(input.supports) ? input.supports : [];
  const loadCasesRaw = input.load_cases && typeof input.load_cases === 'object' ? input.load_cases : {};
  const loadCases = {};
  for (const [name, value] of Object.entries(loadCasesRaw)) {
    if (!['D', 'L', 'Lr', 'W', 'E'].includes(name)) {
      throw new EngineeringError(422, 'INVALID_LOAD_CASE', `load_cases.${name} tidak dikenal (didukung: D, L, Lr, W, E)`);
    }
    if (!value || typeof value !== 'object') {
      throw new EngineeringError(422, 'INVALID_LOAD_CASE', `load_cases.${name} harus objek { nodes, elements }`);
    }
    loadCases[name] = normalizeLoadSet(value);
  }
  return {
    supports: supportsRaw.map(normalizeSupport),
    loads: normalizeLoadSet(input.loads),
    load_cases: loadCases,
  };
}

function materialMap(materials) {
  return new Map(materials.map((material) => [material.id, material]));
}

function sectionMap(sections) {
  return new Map(sections.map((section) => [section.id, section]));
}

function uniqueById(list, kind) {
  const seen = new Set();
  return list.filter((item) => {
    if (seen.has(item.id)) {
      throw new EngineeringError(422, `DUPLICATE_${kind.toUpperCase()}`, `${kind} duplikat: ${item.id}`);
    }
    seen.add(item.id);
    return true;
  });
}

function validateGrid(grid, axis) {
  if (grid.length < 1) {
    throw new EngineeringError(422, 'INSUFFICIENT_GRID', `Grid ${axis} butuh minimal 1 garis`, { axis, count: grid.length });
  }
  uniqueById(grid, `grid_${axis}`);
}

function validateLevels(levels) {
  if (levels.length < 2) {
    throw new EngineeringError(422, 'INSUFFICIENT_LEVELS', 'Minimal 2 level struktur (dasar dan atas) untuk rangka');
  }
  uniqueById(levels, 'level');
  for (let i = 1; i < levels.length; i += 1) {
    if (!(levels[i].elevation_m > levels[i - 1].elevation_m)) {
      throw new EngineeringError(422, 'LEVEL_ORDER_INVALID', `Elevasi ${levels[i].id} harus lebih tinggi dari ${levels[i - 1].id}`);
    }
  }
}

function generateElements({ levels, gridX, gridY, assignments, materials, sections }) {
  const sectionsById = sectionMap(sections);
  const materialsById = materialMap(materials);
  const issues = [];
  const requiredData = new Set();

  const assign = (kind, id) => {
    const resolved = resolveSectionFor(kind, id, assignments, sectionsById);
    if (resolved.section_id && resolved.material_id && !materialsById.has(resolved.material_id)) {
      resolved.status = 'unknown_material';
      resolved.required_data = [`material definition '${resolved.material_id}'`];
    }
    resolved.required_data.forEach((item) => requiredData.add(item));
    return resolved;
  };

  const nodes = [];
  for (const level of levels) {
    for (const gx of gridX) {
      for (const gy of gridY) {
        nodes.push({
          id: `N-${level.id}-${gx.id}-${gy.id}`,
          level_id: level.id,
          grid_x: gx.id,
          grid_y: gy.id,
          x_m: gx.coordinate_m,
          y_m: gy.coordinate_m,
          z_m: level.elevation_m,
        });
      }
    }
  }

  const columns = [];
  for (let levelIndex = 0; levelIndex < levels.length - 1; levelIndex += 1) {
    const bottom = levels[levelIndex];
    const top = levels[levelIndex + 1];
    for (const gx of gridX) {
      for (const gy of gridY) {
        const id = `C-${bottom.id}-${gx.id}-${gy.id}`;
        const resolved = assign('columns', id);
        const member = {
          id,
          category: 'column',
          level_bottom_id: bottom.id,
          level_top_id: top.id,
          floor_index: bottom.floor_index ?? null,
          grid_x: gx.id,
          grid_y: gy.id,
          node_bottom: `N-${bottom.id}-${gx.id}-${gy.id}`,
          node_top: `N-${top.id}-${gx.id}-${gy.id}`,
          x_m: gx.coordinate_m,
          y_m: gy.coordinate_m,
          z_bottom_m: bottom.elevation_m,
          z_top_m: top.elevation_m,
          length_m: round(top.elevation_m - bottom.elevation_m, 4),
          ...resolved,
        };
        columns.push(member);
      }
    }
  }

  const beams = [];
  for (let levelIndex = 1; levelIndex < levels.length; levelIndex += 1) {
    const level = levels[levelIndex];
    for (const gy of gridY) {
      for (let i = 1; i < gridX.length; i += 1) {
        const start = gridX[i - 1];
        const end = gridX[i];
        const id = `B-${level.id}-X-${gy.id}-${start.id}-${end.id}`;
        const resolved = assign('beams', id);
        beams.push({
          id,
          category: 'beam',
          level_id: level.id,
          floor_index: level.floor_index ?? null,
          orient: 'x',
          fixed_grid: gy.id,
          grid_x_start: start.id,
          grid_x_end: end.id,
          grid_y: gy.id,
          node_i: `N-${level.id}-${start.id}-${gy.id}`,
          node_j: `N-${level.id}-${end.id}-${gy.id}`,
          start_m: start.coordinate_m,
          end_m: end.coordinate_m,
          elevation_m: level.elevation_m,
          length_m: round(end.coordinate_m - start.coordinate_m, 4),
          ...resolved,
        });
      }
    }
    for (const gx of gridX) {
      for (let i = 1; i < gridY.length; i += 1) {
        const start = gridY[i - 1];
        const end = gridY[i];
        const id = `B-${level.id}-Y-${gx.id}-${start.id}-${end.id}`;
        const resolved = assign('beams', id);
        beams.push({
          id,
          category: 'beam',
          level_id: level.id,
          floor_index: level.floor_index ?? null,
          orient: 'y',
          fixed_grid: gx.id,
          grid_y_start: start.id,
          grid_y_end: end.id,
          grid_x: gx.id,
          node_i: `N-${level.id}-${gx.id}-${start.id}`,
          node_j: `N-${level.id}-${gx.id}-${end.id}`,
          start_m: start.coordinate_m,
          end_m: end.coordinate_m,
          elevation_m: level.elevation_m,
          length_m: round(end.coordinate_m - start.coordinate_m, 4),
          ...resolved,
        });
      }
    }
  }

  const slabs = [];
  for (let levelIndex = 1; levelIndex < levels.length; levelIndex += 1) {
    const level = levels[levelIndex];
    if (level.floor_index === null || level.floor_index === undefined) continue;
    const id = `S-L${level.floor_index}`;
    const resolved = assign('slabs', id);
    const section = resolved.section_id ? sectionsById.get(resolved.section_id) : null;
    const area = levels[levelIndex].footprint_area_m2 ?? null;
    slabs.push({
      id,
      category: 'slab',
      level_id: level.id,
      floor_index: level.floor_index,
      area_m2: area,
      thickness_m: section?.thickness_m ?? section?.depth_m ?? null,
      ...resolved,
    });
  }

  const foundations = [];
  const baseLevel = levels[0];
  for (const gx of gridX) {
    for (const gy of gridY) {
      const id = `F-${gx.id}-${gy.id}`;
      const resolved = assign('foundations', id);
      const section = resolved.section_id ? sectionsById.get(resolved.section_id) : null;
      foundations.push({
        id,
        category: 'foundation',
        level_id: baseLevel.id,
        column_id: `C-${baseLevel.id}-${gx.id}-${gy.id}`,
        grid_x: gx.id,
        grid_y: gy.id,
        x_m: gx.coordinate_m,
        y_m: gy.coordinate_m,
        z_m: baseLevel.elevation_m,
        type: section?.foundation_type || section?.type || null,
        size_m: section?.width_m !== null && section?.width_m !== undefined && section?.depth_m !== null && section?.depth_m !== undefined
          ? { width: section.width_m, depth: section.depth_m }
          : null,
        ...resolved,
      });
    }
  }

  const elementKinds = [
    ['columns', columns],
    ['beams', beams],
    ['slabs', slabs],
    ['foundations', foundations],
  ];
  for (const [kind, list] of elementKinds) {
    for (const item of list) {
      if (item.status !== 'defined') {
        issues.push({
          severity: 'warning',
          code: 'ELEMENT_DATA_INCOMPLETE',
          message: `Elemen ${item.id} (${kind}) belum lengkap: status ${item.status}.`,
          element: item.id,
          required_data: item.required_data,
        });
      }
    }
  }

  return {
    nodes,
    elements: { columns, beams, slabs, foundations },
    issues,
    required_data: [...requiredData],
  };
}

function baseMetadata({ sourceType, project = null, architecture = null }) {
  return {
    source_type: sourceType,
    project_id: project?.id ?? null,
    project_name: project?.name ?? null,
    architectural_model_used: Boolean(architecture),
    generated_at: new Date().toISOString(),
    note: 'Building Model engineering — geometri dari sumber arsitektur yang sama; parameter struktur hanya dari input eksplisit.',
  };
}

function validateModelReferences(model) {
  const issues = [...(model.issues || [])];
  const materialIds = new Set(model.materials.map((item) => item.id));
  const sectionIds = new Set(model.sections.map((item) => item.id));
  for (const material of model.materials) {
    if (material.E_kPa === null) {
      issues.push({
        severity: 'warning',
        code: 'MATERIAL_PARAMETER_MISSING',
        message: `Material ${material.id} belum memiliki E_kPa eksplisit.`,
        material: material.id,
        required_data: ['E_kPa'],
      });
    }
  }
  for (const section of model.sections) {
    if (section.material_id && !materialIds.has(section.material_id)) {
      issues.push({
        severity: 'warning',
        code: 'UNKNOWN_MATERIAL_REFERENCE',
        message: `Section ${section.id} merujuk material tak dikenal '${section.material_id}'.`,
        section: section.id,
      });
    }
    if (section.A_m2 === null || section.I_m4 === null) {
      issues.push({
        severity: 'warning',
        code: 'SECTION_PARAMETER_MISSING',
        message: `Section ${section.id} belum memiliki A_m2/I_m4 eksplisit.`,
        section: section.id,
        required_data: section.missing_parameters || [],
      });
    }
  }
  for (const kind of ASSIGNMENT_KINDS) {
    for (const element of model.elements[kind]) {
      if (element.section_id && !sectionIds.has(element.section_id)) {
        issues.push({
          severity: 'warning',
          code: 'UNKNOWN_SECTION_REFERENCE',
          message: `Elemen ${element.id} merujuk section tak dikenal '${element.section_id}'.`,
          element: element.id,
        });
      }
    }
  }
  return issues;
}

function summarize(model) {
  const required = new Set(model.required_data);
  for (const issue of model.issues) {
    if (issue.severity === 'warning') {
      (issue.required_data || []).forEach((item) => required.add(item));
    }
  }
  if (!model.materials.length) required.add('materials (E_kPa eksplisit)');
  if (!model.sections.length) required.add('sections (A_m2/I_m4 atau dimensi eksplisit)');
  if (!model.supports.length) required.add('supports (tumpuan: ux/uy/rz eksplisit)');
  const hasCaseLoads = Object.values(model.load_cases || {}).some((item) => item.nodes.length || item.elements.length);
  if (!model.loads.nodes.length && !model.loads.elements.length && !hasCaseLoads) required.add('loads (beban eksplisit)');
  model.required_data = [...required];
  model.summary = {
    levels: model.levels.length,
    grid_x: model.grid.x.length,
    grid_y: model.grid.y.length,
    rooms: model.rooms.length,
    materials: model.materials.length,
    sections: model.sections.length,
    columns: model.elements.columns.length,
    beams: model.elements.beams.length,
    slabs: model.elements.slabs.length,
    foundations: model.elements.foundations.length,
    nodes: model.nodes.length,
    supports: model.supports.length,
    nodal_loads: model.loads.nodes.length,
    element_loads: model.loads.elements.length,
    load_cases: Object.keys(model.load_cases || {}),
  };
  model.validation = {
    issues: model.issues,
    counts: {
      warning: model.issues.filter((item) => item.severity === 'warning').length,
      error: model.issues.filter((item) => item.severity === 'error').length,
    },
    engineering_validated: false,
    note: 'Model engineering belum tervalidasi terhadap SNI; kelengkapan data dilaporkan di required_data.',
  };
  model.status = model.required_data.length ? 'requires_data' : 'ready_for_analysis';
  return model;
}

function createModel({ source, meta, levels, gridX, gridY, rooms = [], engineering }) {
  validateLevels(levels);
  validateGrid(gridX, 'x');
  validateGrid(gridY, 'y');

  const materials = uniqueById(
    (Array.isArray(engineering.materials) ? engineering.materials : []).map(normalizeMaterial),
    'material',
  );
  const sections = uniqueById(
    (Array.isArray(engineering.sections) ? engineering.sections : []).map(normalizeSection),
    'section',
  );
  const assignments = normalizeAssignments(engineering.assignments);
  const analysisData = normalizeAnalysisData(engineering);
  const generated = generateElements({ levels, gridX, gridY, assignments, materials, sections });

  const model = {
    schema: ENGINEERING_MODEL_SCHEMA,
    schema_version: 1,
    units: { ...UNITS },
    source,
    metadata: meta,
    levels,
    grid: { x: gridX, y: gridY },
    rooms,
    materials,
    sections,
    assignments,
    elements: generated.elements,
    nodes: generated.nodes,
    supports: analysisData.supports,
    loads: analysisData.loads,
    load_cases: analysisData.load_cases,
    issues: generated.issues,
    required_data: [...generated.required_data],
    limitations: [
      'Analisis solver tahap ini hanya rangka bidang 2D elastis linier.',
      'Dimensi penampang, tulangan, dan kapasitas elemen belum didesain.',
    ],
  };
  model.issues = validateModelReferences(model);
  return summarize(model);
}

/** Bangun Engineering Building Model dari proyek + denah tersimpan. */
export function buildProjectEngineeringModel({ project, floors, engineering = {} }) {
  const architectural = buildBuildingModel({ project, floors });
  if (!architectural.floors.length) {
    throw new EngineeringError(422, 'NO_FLOORS', 'Proyek belum memiliki denah lantai untuk Building Model');
  }
  const archLevels = architectural.architecture.levels;
  const structuralLevels = architectural.floors.map((floor, index) => {
    const info = archLevels.find((item) => item.floor_index === floor.floor_index) || archLevels[index];
    return {
      id: `L${floor.floor_index}`,
      floor_index: floor.floor_index,
      elevation_m: round(info.base, 4),
      top_elevation_m: round(info.top, 4),
      height_m: round(info.top - info.base, 4),
      is_roof: false,
      footprint_area_m2: round(floor.width_m * floor.depth_m, 4),
    };
  });
  const lastTop = structuralLevels[structuralLevels.length - 1].top_elevation_m;
  if (!structuralLevels.some((level) => Math.abs(level.elevation_m - lastTop) < 1e-6)) {
    structuralLevels.push({
      id: 'LR',
      floor_index: null,
      elevation_m: lastTop,
      top_elevation_m: null,
      height_m: null,
      is_roof: true,
      footprint_area_m2: null,
    });
  }

  const gridX = architectural.architecture.grid.x.map((axis) => ({
    id: axis.label,
    coordinate_m: round(axis.coord, 4),
  }));
  const gridY = architectural.architecture.grid.y.map((axis) => ({
    id: axis.label,
    coordinate_m: round(axis.coord, 4),
  }));
  const rooms = [];
  for (const floor of architectural.floors) {
    for (const room of floor.rooms) {
      rooms.push({
        id: `L${floor.floor_index}:${room.key}`,
        floor_index: floor.floor_index,
        label: room.label,
        category: room.category,
        x_m: room.x,
        y_m: room.y,
        width_m: room.width,
        depth_m: room.depth,
        area_m2: room.area,
        area_source: room.area_source,
      });
    }
  }

  // Teruskan temuan geometri arsitektur sebagai issue model engineering.
  const geometryIssues = (architectural.validation?.issues || [])
    .filter((issue) => issue.severity === 'error' || issue.severity === 'warning')
    .map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      source: 'architectural_model',
    }));

  const model = createModel({
    source: {
      type: 'project_floors',
      architecture_source: 'backend/src/construction/building-model.js',
      project_id: project?.id ?? null,
      floor_count: architectural.floors.length,
      geometry_generated_at: architectural.meta.generated_at,
    },
    meta: baseMetadata({ sourceType: 'project_floors', project, architecture: architectural }),
    levels: structuralLevels,
    gridX,
    gridY,
    rooms,
    engineering,
  });
  model.issues = [...geometryIssues, ...model.issues];
  return summarize(model);
}

export { summarize as summarizeBuildingModelState };

/** Bangun Engineering Building Model eksplisit (prototipe rangka mandiri). */
export function buildExplicitEngineeringModel(input) {
  if (!input || typeof input !== 'object') {
    throw new EngineeringError(422, 'INVALID_MODEL', 'Input model eksplisit harus objek');
  }
  const levelsRaw = Array.isArray(input.levels) ? input.levels : [];
  if (levelsRaw.length < 2) {
    throw new EngineeringError(422, 'INSUFFICIENT_LEVELS', 'levels minimal 2 (dasar dan atas)');
  }
  const levels = levelsRaw.map((raw, index) => {
    const id = text(raw?.id) || `L${index + 1}`;
    const elevation = finiteOrNull(raw?.elevation_m);
    if (elevation === null) {
      throw new EngineeringError(422, 'INVALID_LEVEL', `levels[${index}].elevation_m wajib angka`);
    }
    return {
      id,
      floor_index: raw?.floor_index ?? null,
      elevation_m: round(elevation, 4),
      top_elevation_m: null,
      height_m: null,
      is_roof: index === levelsRaw.length - 1,
      footprint_area_m2: null,
    };
  });
  for (let i = 0; i < levels.length - 1; i += 1) {
    const height = round(levels[i + 1].elevation_m - levels[i].elevation_m, 4);
    levels[i].top_elevation_m = levels[i + 1].elevation_m;
    levels[i].height_m = height;
  }
  const gridInput = input.grid && typeof input.grid === 'object' ? input.grid : {};
  const gridX = broadcastGrid(gridInput.x, 'X');
  const gridY = broadcastGrid(gridInput.y, 'Y');
  const rooms = Array.isArray(input.rooms) ? input.rooms : [];

  const model = createModel({
    source: {
      type: 'explicit',
      name: text(input.name) || null,
      architecture_source: null,
    },
    meta: baseMetadata({ sourceType: 'explicit' }),
    levels,
    gridX,
    gridY,
    rooms,
    engineering: input,
  });
  model.source.name = text(input.name) || null;
  return model;
}

/** Ringkasan Building Model untuk disertakan di respons analisis. */
export function summarizeEngineeringModel(model) {
  return {
    schema: model.schema,
    schema_version: model.schema_version,
    status: model.status,
    units: model.units,
    source: model.source,
    metadata: model.metadata,
    levels: model.levels,
    grid: model.grid,
    materials_count: model.materials.length,
    sections_count: model.sections.length,
    summary: model.summary,
    required_data: model.required_data,
    validation: model.validation,
  };
}

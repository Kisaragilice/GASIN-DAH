/**
 * Bridge murni Engineering Engine -> Drawing Engine.
 *
 * Modul ini TIDAK menjalankan solver, tidak memanggil desain, dan tidak
 * menghitung ulang. Nilai dimensi/tulangan hanya disalin dari hasil desain
 * dengan `status === 'calculated'`. Elemen lain tetap didaftar dengan status
 * `requires_data` / `not_designed` dan nilai null (tidak ada angka karangan).
 */

function finiteOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function roundOrNull(value, digits = 3) {
  const num = finiteOrNull(value);
  if (num === null) return null;
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

function selectDesignMember(byElement, elementId) {
  const list = byElement.get(elementId) || [];
  if (!list.length) return null;
  return list.find((item) => item?.status === 'calculated') || list[list.length - 1];
}

function indexDesignMembers(design) {
  const map = new Map();
  const members = Array.isArray(design?.members) ? design.members : [];
  for (const member of members) {
    const id = member?.source_element_id || member?.element_id || null;
    if (!id) continue;
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(member);
  }
  return map;
}

function elementCommon({ design, requiredStatus = 'requires_data' }) {
  const status = design?.status || requiredStatus;
  const calculated = status === 'calculated';
  return {
    calculated,
    status,
    design_kind: design?.design_kind || design?.element || null,
    required_data: Array.isArray(design?.required_data) ? design.required_data : [],
    issues: (design?.issues || []).map((issue) => ({
      severity: issue.severity || 'warning',
      code: issue.code || 'DESIGN_ISSUE',
      message: issue.message || '',
    })),
    standard_reference: design?.standard_reference || null,
    source: calculated ? 'design_engine' : (design ? 'design_engine_incomplete' : 'not_designed'),
  };
}

function maxUtilization(values) {
  const nums = values.map(finiteOrNull).filter((value) => value !== null);
  return nums.length ? roundOrNull(Math.max(...nums), 4) : null;
}

function columnEntry(model, element, design, floorsCount) {
  const common = elementCommon({ design });
  const outputs = common.calculated ? (design.outputs || {}) : null;
  const inputs = common.calculated ? (design.inputs || {}) : null;
  const reinforcement = outputs ? {
    longitudinal: {
      bars_count: finiteOrNull(outputs.reinforcement?.bars_count),
      bar_diameter_mm: finiteOrNull(outputs.reinforcement?.bar_diameter_mm),
      area_mm2: roundOrNull(outputs.Ag_mm2, 0),
      rho: finiteOrNull(outputs.reinforcement?.rho),
    },
    tie: {
      diameter_mm: finiteOrNull(outputs.reinforcement?.tie_diameter_mm),
      legs: finiteOrNull(outputs.reinforcement?.tie_legs),
      spacing_mm: finiteOrNull(outputs.shear?.spacing_adopted_mm),
    },
    cover_m: finiteOrNull(inputs?.cover_m),
  } : null;
  return {
    element_id: element.id,
    tag: element.id,
    kind: 'column',
    floor_index: element.floor_index ?? null,
    level_bottom_id: element.level_bottom_id || null,
    level_top_id: element.level_top_id || null,
    grid_x: element.grid_x,
    grid_y: element.grid_y,
    length_m: roundOrNull(element.length_m),
    ...common,
    section_m: outputs ? {
      b_m: finiteOrNull(inputs?.b_m),
      h_m: finiteOrNull(inputs?.h_m),
      length_m: roundOrNull(element.length_m),
    } : null,
    material: outputs ? {
      material_id: element.material_id || null,
      section_id: element.section_id || null,
      fc_kPa: finiteOrNull(inputs?.fc_kPa),
      fy_kPa: finiteOrNull(inputs?.fy_kPa),
    } : null,
    reinforcement,
    utilization: outputs ? maxUtilization([outputs.axial_flexure?.utilization, outputs.shear?.utilization]) : null,
    outputs: outputs ? {
      phiMn_at_Pu_kN_m: finiteOrNull(outputs.axial_flexure?.phiMn_at_Pu_kN_m),
      phiPn_max_kN: finiteOrNull(outputs.axial_flexure?.phiPn_max_kN),
      shear_phiVn_kN: finiteOrNull(outputs.shear?.phiVn_kN),
    } : null,
    floors_count: floorsCount,
  };
}

function beamEntry(model, element, design, topFloor) {
  const common = elementCommon({ design });
  const outputs = common.calculated ? (design.outputs || {}) : null;
  const inputs = common.calculated ? (design.inputs || {}) : null;
  const floorIndex = element.floor_index ?? topFloor;
  const reinforcement = outputs ? {
    flexure: {
      bars_count: finiteOrNull(outputs.flexure?.bars?.bars_count),
      bar_diameter_mm: finiteOrNull(outputs.flexure?.bars?.bar_diameter_mm),
      as_provided_mm2: finiteOrNull(outputs.flexure?.bars?.as_provided_mm2),
      as_required_mm2: finiteOrNull(outputs.flexure?.as_required_mm2),
    },
    stirrup: {
      diameter_mm: finiteOrNull(inputs?.stirrup_diameter_mm),
      spacing_mm: finiteOrNull(outputs.shear?.spacing_adopted_mm),
      legs: finiteOrNull(outputs.shear?.stirrup_legs),
    },
    cover_m: finiteOrNull(inputs?.cover_m),
  } : null;
  return {
    element_id: element.id,
    tag: element.id,
    kind: 'beam',
    floor_index: floorIndex,
    level_id: element.level_id || null,
    orient: element.orient,
    grid_a: element.orient === 'x' ? element.grid_x_start : element.grid_y_start,
    grid_b: element.orient === 'x' ? element.grid_x_end : element.grid_y_end,
    fixed_grid: element.orient === 'x' ? element.grid_y : element.grid_x,
    length_m: roundOrNull(element.length_m),
    ...common,
    section_m: outputs ? {
      b_m: finiteOrNull(inputs?.b_m),
      h_m: finiteOrNull(inputs?.h_m),
      length_m: roundOrNull(element.length_m),
    } : null,
    material: outputs ? {
      material_id: element.material_id || null,
      section_id: element.section_id || null,
      fc_kPa: finiteOrNull(inputs?.fc_kPa),
      fy_kPa: finiteOrNull(inputs?.fy_kPa),
    } : null,
    reinforcement,
    utilization: outputs ? maxUtilization([outputs.flexure?.utilization, outputs.shear?.utilization]) : null,
    outputs: outputs ? {
      phiMn_kN_m: finiteOrNull(outputs.flexure?.phiMn_kN_m),
      phiVn_kN: finiteOrNull(outputs.shear?.phiVn_kN),
    } : null,
  };
}

function slabEntry(model, element, design) {
  const common = elementCommon({ design });
  const outputs = common.calculated ? (design.outputs || {}) : null;
  const inputs = common.calculated ? (design.inputs || {}) : null;
  return {
    element_id: element.id,
    tag: element.id,
    kind: 'slab',
    floor_index: element.floor_index ?? null,
    level_id: element.level_id || null,
    area_m2: roundOrNull(element.area_m2),
    ...common,
    section_m: outputs ? {
      thickness_m: roundOrNull((finiteOrNull(outputs.thickness_mm) ?? 0) / 1000),
    } : null,
    material: outputs ? {
      material_id: element.material_id || null,
      section_id: element.section_id || null,
      fc_kPa: finiteOrNull(inputs?.fc_kPa),
      fy_kPa: finiteOrNull(inputs?.fy_kPa),
    } : null,
    reinforcement: outputs ? {
      flexure: {
        bar_diameter_mm: finiteOrNull(outputs.flexure?.bar_diameter_mm),
        spacing_mm: finiteOrNull(outputs.flexure?.spacing_adopted_mm),
        bars_count: finiteOrNull(outputs.flexure?.bars?.bars_count),
        as_provided_mm2_per_m: finiteOrNull(outputs.flexure?.as_provided_mm2_per_m),
      },
      cover_m: finiteOrNull(inputs?.cover_m),
    } : null,
    utilization: outputs ? maxUtilization([outputs.flexure?.utilization]) : null,
    outputs: outputs ? {
      Mu_pos_kN_m_per_m: finiteOrNull(outputs.moment?.Mu_pos_kN_m_per_m),
      Mu_neg_kN_m_per_m: finiteOrNull(outputs.moment?.Mu_neg_kN_m_per_m),
      phiMn_kN_m_per_m: finiteOrNull(outputs.flexure?.phiMn_kN_m_per_m),
    } : null,
  };
}

function foundationEntry(model, element, design) {
  const common = elementCommon({ design });
  const outputs = common.calculated ? (design.outputs || {}) : null;
  const inputs = common.calculated ? (design.inputs || {}) : null;
  return {
    element_id: element.id,
    tag: element.id,
    kind: 'foundation',
    floor_index: 1,
    grid_x: element.grid_x,
    grid_y: element.grid_y,
    type: outputs?.foundation_type || null,
    ...common,
    section_m: outputs ? {
      width_m: finiteOrNull(outputs.dimensions_m?.B_m),
      length_m: finiteOrNull(outputs.dimensions_m?.L_m),
      thickness_m: finiteOrNull(outputs.dimensions_m?.H_m),
    } : null,
    material: outputs ? {
      material_id: element.material_id || null,
      section_id: element.section_id || null,
      fc_kPa: finiteOrNull(inputs?.fc_kPa),
      fy_kPa: finiteOrNull(inputs?.fy_kPa),
    } : null,
    reinforcement: outputs ? {
      flexure: {
        bar_diameter_mm: finiteOrNull(outputs.flexure?.bars_per_m?.bar_diameter_mm),
        spacing_mm: finiteOrNull(outputs.flexure?.spacing_adopted_mm),
        bars_count: finiteOrNull(outputs.flexure?.bars_per_m?.bars_count),
        as_required_mm2_per_m: finiteOrNull(outputs.flexure?.as_required_mm2_per_m),
      },
      cover_m: finiteOrNull(inputs?.cover_m),
    } : null,
    bearing_kPa: outputs ? {
      allowed: finiteOrNull(outputs.soil?.qa_kPa),
      service: finiteOrNull(outputs.soil?.q_service_kPa),
      ok: outputs.soil?.ok === true,
    } : null,
    utilization: outputs ? maxUtilization([outputs.flexure?.utilization]) : null,
  };
}

function sloofEntry(member, index) {
  const common = elementCommon({ design: member });
  const outputs = common.calculated ? (member.outputs || {}) : null;
  const inputs = common.calculated ? (member.inputs || {}) : null;
  const elementId = member.source_element_id || member.element_id || `SL-UNLINKED-${index + 1}`;
  const reinforcement = outputs ? {
    flexure: {
      bars_count: finiteOrNull(outputs.flexure?.bars?.bars_count),
      bar_diameter_mm: finiteOrNull(outputs.flexure?.bars?.bar_diameter_mm),
      as_provided_mm2: finiteOrNull(outputs.flexure?.bars?.as_provided_mm2),
      as_required_mm2: finiteOrNull(outputs.flexure?.as_required_mm2),
    },
    stirrup: {
      diameter_mm: finiteOrNull(inputs?.stirrup_diameter_mm),
      spacing_mm: finiteOrNull(outputs.shear?.spacing_adopted_mm),
      legs: finiteOrNull(outputs.shear?.stirrup_legs),
    },
    cover_m: finiteOrNull(inputs?.cover_m),
  } : null;
  return {
    element_id: elementId,
    tag: elementId,
    kind: 'sloof',
    floor_index: 1,
    level_id: member.level_id || null,
    length_m: roundOrNull(inputs?.span_m ?? member.span_m ?? null),
    ...common,
    section_m: outputs ? {
      b_m: finiteOrNull(inputs?.b_m),
      h_m: finiteOrNull(inputs?.h_m),
      length_m: roundOrNull(inputs?.span_m ?? null),
    } : null,
    material: outputs ? {
      material_id: member.material_id || null,
      section_id: member.section_id || null,
      fc_kPa: finiteOrNull(inputs?.fc_kPa),
      fy_kPa: finiteOrNull(inputs?.fy_kPa),
    } : null,
    reinforcement,
    utilization: outputs ? maxUtilization([outputs.flexure?.utilization, outputs.shear?.utilization]) : null,
    outputs: outputs ? {
      phiMn_kN_m: finiteOrNull(outputs.flexure?.phiMn_kN_m),
      phiVn_kN: finiteOrNull(outputs.shear?.phiVn_kN),
    } : null,
  };
}

function scheduleKey(kind, item) {
  if (!item.calculated) return null;
  const section = item.section_m || {};
  const material = item.material || {};
  const reinforcement = item.reinforcement || {};
  if (kind === 'columns') {
    return [
      item.design_kind, section.b_m, section.h_m,
      material.fc_kPa, material.fy_kPa,
      reinforcement.longitudinal?.bars_count,
      reinforcement.longitudinal?.bar_diameter_mm,
      reinforcement.tie?.diameter_mm, reinforcement.tie?.spacing_mm,
      reinforcement.cover_m,
    ].join('|');
  }
  if (kind === 'beams' || kind === 'sloof') {
    return [
      item.design_kind, section.b_m, section.h_m,
      material.fc_kPa, material.fy_kPa,
      reinforcement.flexure?.bars_count,
      reinforcement.flexure?.bar_diameter_mm,
      reinforcement.stirrup?.diameter_mm, reinforcement.stirrup?.spacing_mm,
      reinforcement.cover_m,
    ].join('|');
  }
  if (kind === 'slabs') {
    return [
      item.design_kind, section.thickness_m,
      material.fc_kPa, material.fy_kPa,
      reinforcement.flexure?.bar_diameter_mm, reinforcement.flexure?.spacing_mm,
      reinforcement.cover_m,
    ].join('|');
  }
  return [
    item.design_kind, item.type, section.width_m, section.length_m, section.thickness_m,
    material.fc_kPa, material.fy_kPa,
    reinforcement.flexure?.bar_diameter_mm, reinforcement.flexure?.spacing_mm,
    reinforcement.cover_m,
  ].join('|');
}

function buildSchedules(elements) {
  const schedules = {};
  for (const key of ['columns', 'beams', 'slabs', 'foundations', 'sloof']) {
    const groups = new Map();
    const uncalculated = [];
    for (const item of elements[key]) {
      if (!item.calculated) {
        uncalculated.push({ element_id: item.element_id, status: item.status, required_data: item.required_data });
        continue;
      }
      const groupKey = scheduleKey(key, item);
      if (!groups.has(groupKey)) {
        groups.set(groupKey, {
          key: groupKey,
          element_kind: key,
          design_kind: item.design_kind,
          section_m: item.section_m,
          material: item.material,
          reinforcement: item.reinforcement,
          type: item.type || null,
          count: 0,
          tags: [],
          floor_indexes: [],
        });
      }
      const group = groups.get(groupKey);
      group.count += 1;
      group.tags.push(item.tag);
      if (item.floor_index !== null && item.floor_index !== undefined && !group.floor_indexes.includes(item.floor_index)) {
        group.floor_indexes.push(item.floor_index);
      }
    }
    schedules[key] = [...groups.values()].map((group) => ({
      ...group,
      floor_indexes: [...group.floor_indexes].sort((a, b) => a - b),
    }));
    schedules[key].uncalculated = uncalculated;
  }
  return schedules;
}

function countElements(elements) {
  const counts = {
    total: 0,
    calculated: 0,
    requires_data: 0,
    design_check_failed: 0,
    section_insufficient: 0,
    not_designed: 0,
  };
  for (const list of Object.values(elements)) {
    for (const item of list) {
      counts.total += 1;
      if (item.status === 'calculated') counts.calculated += 1;
      else if (Object.prototype.hasOwnProperty.call(counts, item.status)) counts[item.status] += 1;
      else counts.requires_data += 1;
    }
  }
  return counts;
}

/**
 * @param {object} params
 * @param {object} params.model Engineering Building Model (tersimpan)
 * @param {object} params.design hasil desain (record.design)
 * @param {Array} params.floors denah (untuk fallback jumlah lantai)
 * @param {Array} params.specifications
 */
export function buildDrawingBridge({
  model = null,
  design = null,
  floors = [],
  specifications = [],
  revision = null,
  stale = false,
  generatedAt = null,
} = {}) {
  const elementsModel = model?.elements || { columns: [], beams: [], slabs: [], foundations: [] };
  const byElement = indexDesignMembers(design);
  const floorsCount = Math.max(
    1,
    Array.isArray(floors) ? floors.length : 0,
    ...(model?.levels || []).map((level) => Number(level.floor_index) || 0),
  );
  const designMembers = Array.isArray(design?.members) ? design.members : [];
  // Sloof tidak memiliki elemen tersendiri di Engineering Building Model; hanya
  // elemen eksplisit berjenis rc_sloof dari record desain yang diekspos. Tidak
  // ada sloof yang dikarang dari balok atau geometri arsitektur.
  const sloofDesigns = designMembers.filter((member) => (member?.design_kind || member?.element) === 'rc_sloof');
  const elements = {
    columns: (elementsModel.columns || []).map((el) => columnEntry(model, el, selectDesignMember(byElement, el.id), floorsCount)),
    beams: (elementsModel.beams || []).map((el) => beamEntry(model, el, selectDesignMember(byElement, el.id), floorsCount)),
    slabs: (elementsModel.slabs || []).map((el) => slabEntry(model, el, selectDesignMember(byElement, el.id))),
    foundations: (elementsModel.foundations || []).map((el) => foundationEntry(model, el, selectDesignMember(byElement, el.id))),
    sloof: sloofDesigns.map((member, index) => sloofEntry(member, index)),
  };
  const counts = countElements(elements);
  const failures = counts.design_check_failed + counts.section_insufficient;
  const status = failures > 0
    ? 'check_failed'
    : (counts.calculated > 0
      ? (counts.calculated === counts.total ? 'calculated' : 'partial')
      : (counts.total > 0 ? 'requires_data' : 'not_designed'));

  const schedules = buildSchedules(elements);
  const issues = [];
  if (stale) {
    issues.push({
      severity: 'warning',
      code: 'ENGINEERING_RECORD_STALE',
      message: 'Record engineering lebih lama dari geometri denah saat ini; hasil desain tidak diterapkan pada gambar sampai pipeline dijalankan ulang.',
    });
  }
  if (failures > 0) {
    issues.push({
      severity: 'error',
      code: 'DESIGN_CHECK_FAILED',
      message: `${failures} elemen gagal pemeriksaan desain (design_check_failed/section_insufficient).`,
    });
  }
  if (counts.total && counts.calculated < counts.total) {
    issues.push({
      severity: 'warning',
      code: 'DESIGN_INCOMPLETE',
      message: `${counts.total - counts.calculated} dari ${counts.total} elemen belum memiliki hasil desain lengkap (requires_data/not_designed).`,
    });
  }
  if (counts.calculated > 0 && !stale) {
    issues.push({
      severity: 'info',
      code: 'DESIGN_DERIVED_DRAWING',
      message: `${counts.calculated} elemen memakai dimensi/tulangan dari hasil desain deterministik; tetap perlu tinjauan engineer, bukan DED tervalidasi.`,
    });
  }

  return {
    schema: 'gasin-dah.drawing-bridge/1',
    revision,
    stale: Boolean(stale),
    status,
    generated_at: generatedAt || new Date().toISOString(),
    design_generated_at: design?.generated_at || null,
    grid: {
      x: (model?.grid?.x || []).map((axis) => ({ id: axis.id, coordinate_m: axis.coordinate_m })),
      y: (model?.grid?.y || []).map((axis) => ({ id: axis.id, coordinate_m: axis.coordinate_m })),
    },
    levels: (model?.levels || []).map((level) => ({
      id: level.id,
      floor_index: level.floor_index ?? null,
      elevation_m: level.elevation_m,
      top_elevation_m: level.top_elevation_m ?? null,
      height_m: level.height_m ?? null,
    })),
    elements,
    schedules,
    specifications: Array.isArray(specifications) ? specifications : [],
    counts,
    issues,
    safety_verified: false,
    standard_compliance: 'not_certified',
    note: 'Nilai dimensi/tulangan hanya berasal dari hasil desain deterministik berstatus calculated; elemen lain ditandai belum tersedia. Bukan DED tervalidasi.',
  };
}

export { finiteOrNull as bridgeFiniteOrNull };

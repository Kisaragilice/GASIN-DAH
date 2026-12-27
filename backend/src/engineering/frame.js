/**
 * Pemilihan rangka bidang 2D dari Engineering Building Model.
 *
 * Prototipe tahap ini hanya menganalisis SATU rangka bidang pada satu garis
 * grid (bidang vertikal searah sumbu X atau Y denah). Semua node, elemen,
 * material, penampang, tumpuan, dan beban diambil dari Building Model —
 * tidak ada geometri baru yang dibuat di sini.
 */
import { EngineeringError } from './errors.js';
import { round } from './units.js';

function text(value) {
  return value === null || value === undefined ? '' : String(value).trim();
}

function indexLevels(model, requested) {
  const all = model.levels;
  if (!Array.isArray(requested) || !requested.length) return all;
  const requestedIds = [...new Set(requested.map(text).filter(Boolean))];
  const indices = requestedIds.map((id) => all.findIndex((level) => level.id === id));
  const unknown = requestedIds.filter((id, i) => indices[i] < 0);
  if (unknown.length) {
    throw new EngineeringError(422, 'UNKNOWN_FRAME_LEVEL', `Level tidak dikenal: ${unknown.join(', ')}`, {
      available: all.map((level) => level.id),
    });
  }
  const sorted = [...indices].sort((a, b) => a - b);
  const lo = sorted[0];
  const hi = sorted[sorted.length - 1];
  if (sorted.length < 2) {
    throw new EngineeringError(422, 'INSUFFICIENT_FRAME_LEVELS', 'Rangka butuh minimal 2 level terpilih');
  }
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i] !== lo + i) {
      throw new EngineeringError(422, 'NON_CONTIGUOUS_FRAME_LEVELS', 'Level rangka harus berurutan tanpa melompati level');
    }
  }
  if (hi - lo + 1 !== requestedIds.length) {
    throw new EngineeringError(422, 'NON_CONTIGUOUS_FRAME_LEVELS', 'Level rangka harus berurutan tanpa melompati level');
  }
  return all.slice(lo, hi + 1);
}

export function selectFrame(model, options = {}) {
  const frame = options?.frame;
  if (!frame || typeof frame !== 'object') {
    throw new EngineeringError(422, 'FRAME_SELECTION_REQUIRED', 'Pilih rangka dengan { frame: { axis, line } }');
  }
  const axis = text(frame.axis).toLowerCase();
  if (axis !== 'x' && axis !== 'y') {
    throw new EngineeringError(422, 'INVALID_FRAME_AXIS', "frame.axis harus 'x' atau 'y'");
  }
  const line = text(frame.line);
  const alongGrid = axis === 'x' ? model.grid.x : model.grid.y;
  const fixedGrid = axis === 'x' ? model.grid.y : model.grid.x;
  const fixedAxisName = axis === 'x' ? 'grid_y' : 'grid_x';
  const alongAxisName = axis === 'x' ? 'grid_x' : 'grid_y';
  if (!fixedGrid.some((item) => item.id === line)) {
    throw new EngineeringError(422, 'INVALID_FRAME_LINE', `Garis ${fixedAxisName} '${line}' tidak ada di Building Model`, {
      available: fixedGrid.map((item) => item.id),
    });
  }

  const levels = indexLevels(model, frame.levels);
  const levelIndex = new Map(levels.map((level, index) => [level.id, index]));
  const nodeById = new Map(model.nodes.map((node) => [node.id, node]));

  const nodeIdFor = (levelId, alongId) => {
    if (axis === 'x') return `N-${levelId}-${alongId}-${line}`;
    return `N-${levelId}-${line}-${alongId}`;
  };

  const frameNodeIds = new Set();
  const nodes = [];
  for (const level of levels) {
    for (const along of alongGrid) {
      const buildingNodeId = nodeIdFor(level.id, along.id);
      const buildingNode = nodeById.get(buildingNodeId);
      if (!buildingNode) {
        throw new EngineeringError(422, 'FRAME_NODE_MISSING', `Node Building Model tidak ditemukan: ${buildingNodeId}`);
      }
      frameNodeIds.add(buildingNodeId);
      nodes.push({
        id: buildingNodeId,
        x_m: round(along.coordinate_m, 6),
        y_m: round(level.elevation_m, 6),
        level_id: level.id,
        grid_along: along.id,
        grid_line: line,
        building_node: {
          x_m: buildingNode.x_m,
          y_m: buildingNode.y_m,
          z_m: buildingNode.z_m,
        },
      });
    }
  }
  const nodeIdsOnLevel = new Map();
  for (const node of nodes) {
    if (!nodeIdsOnLevel.has(node.level_id)) nodeIdsOnLevel.set(node.level_id, new Set());
    nodeIdsOnLevel.get(node.level_id).add(node.id);
  }

  const columnSelection = model.elements.columns.filter((column) => {
    if (axis === 'x' && column.grid_y !== line) return false;
    if (axis === 'y' && column.grid_x !== line) return false;
    const bottom = levelIndex.get(column.level_bottom_id);
    const top = levelIndex.get(column.level_top_id);
    return bottom !== undefined && top !== undefined && top === bottom + 1;
  });

  const beamSelection = model.elements.beams.filter((beam) => {
    if (beam.orient !== axis) return false;
    if (beam.fixed_grid !== line) return false;
    if (!levelIndex.has(beam.level_id)) return false;
    return frameNodeIds.has(beam.node_i) && frameNodeIds.has(beam.node_j);
  });

  const selectedElements = [
    ...columnSelection.map((column) => ({ source: column, kind: 'column' })),
    ...beamSelection.map((beam) => ({ source: beam, kind: 'beam' })),
  ];
  if (!selectedElements.length) {
    throw new EngineeringError(422, 'EMPTY_FRAME', 'Tidak ada elemen kolom/balok pada rangka yang dipilih');
  }

  const sectionMap = new Map(model.sections.map((section) => [section.id, section]));
  const materialMap = new Map(model.materials.map((material) => [material.id, material]));
  const missingData = [];
  const elements = [];
  const materialIds = new Set();
  const sectionIds = new Set();

  for (const { source, kind } of selectedElements) {
    const sectionId = source.section_id;
    const section = sectionId ? sectionMap.get(sectionId) : null;
    const materialId = source.material_id || section?.material_id || null;
    const material = materialId ? materialMap.get(materialId) : null;
    const missing = [];
    if (!sectionId) missing.push('section assignment');
    else if (!section) missing.push(`section definition '${sectionId}'`);
    else {
      if (section.A_m2 === null || section.A_m2 === undefined) missing.push(`sections['${sectionId}'].A_m2`);
      if (section.I_m4 === null || section.I_m4 === undefined) missing.push(`sections['${sectionId}'].I_m4`);
    }
    if (!materialId) missing.push('material assignment');
    else if (!material) missing.push(`material definition '${materialId}'`);
    else if (material.E_kPa === null || !(material.E_kPa > 0)) missing.push(`materials['${materialId}'].E_kPa`);

    if (missing.length) {
      missingData.push({ element_id: source.id, kind, missing });
      continue;
    }
    materialIds.add(materialId);
    sectionIds.add(sectionId);
    elements.push({
      id: source.id,
      type: kind,
      node_i: source.node_i ?? source.node_bottom,
      node_j: source.node_j ?? source.node_top,
      section_id: sectionId,
      material_id: materialId,
      length_m: source.length_m ?? null,
    });
  }

  if (missingData.length) {
    throw new EngineeringError(
      422,
      'INCOMPLETE_FRAME_DATA',
      'Data material/penampang untuk elemen rangka belum lengkap; tidak ada nilai yang dikarang.',
      {
        required_data: [...new Set(missingData.flatMap((item) => item.missing))],
        elements: missingData,
      },
    );
  }

  /* ------------------------------- Tumpuan -------------------------------- */
  const supportsByNode = new Map();
  for (const support of model.supports) {
    if (!levelIndex.has(support.level_id)) continue;
    if (axis === 'x' && support.grid_y && support.grid_y !== line) continue;
    if (axis === 'y' && support.grid_x && support.grid_x !== line) continue;
    let targets;
    if (axis === 'x' && support.grid_x) {
      targets = [nodeIdFor(support.level_id, support.grid_x)].filter((id) => frameNodeIds.has(id));
      if (!targets.length) {
        throw new EngineeringError(422, 'SUPPORT_NODE_NOT_FOUND', `Tumpuan merujuk node yang tidak ada di rangka: ${support.level_id}/${support.grid_x}`);
      }
    } else if (axis === 'y' && support.grid_y) {
      targets = [nodeIdFor(support.level_id, support.grid_y)].filter((id) => frameNodeIds.has(id));
      if (!targets.length) {
        throw new EngineeringError(422, 'SUPPORT_NODE_NOT_FOUND', `Tumpuan merujuk node yang tidak ada di rangka: ${support.level_id}/${support.grid_y}`);
      }
    } else {
      targets = [...(nodeIdsOnLevel.get(support.level_id) || [])];
    }
    for (const nodeId of targets) {
      const current = supportsByNode.get(nodeId) || { node_id: nodeId, ux: false, uy: false, rz: false };
      current.ux = current.ux || support.ux;
      current.uy = current.uy || support.uy;
      current.rz = current.rz || support.rz;
      supportsByNode.set(nodeId, current);
    }
  }
  const supports = [...supportsByNode.values()];
  if (!supports.length) {
    throw new EngineeringError(
      422,
      'MISSING_SUPPORTS',
      'Tumpuan untuk rangka belum didefinisikan; isi supports eksplisit (ux/uy/rz per node/level).',
      { required_data: ['supports'], frame: { axis, line, levels: levels.map((level) => level.id) } },
    );
  }

  /* -------------------------------- Beban --------------------------------- */
  const warnings = [];
  const selectedElementIds = new Set(elements.map((element) => element.id));
  const allElementIds = new Set([
    ...model.elements.columns.map((item) => item.id),
    ...model.elements.beams.map((item) => item.id),
  ]);
  const resolveLoads = (loadSet) => {
    const nodalLoads = [];
    for (const load of loadSet?.nodes || []) {
      if (!levelIndex.has(load.level_id)) continue;
      if (axis === 'x' && load.grid_y && load.grid_y !== line) continue;
      if (axis === 'y' && load.grid_x && load.grid_x !== line) continue;
      const alongCoordinate = axis === 'x' ? load.grid_x : load.grid_y;
      if (!alongCoordinate) {
        throw new EngineeringError(
          422,
          'LOAD_GRID_REQUIRED',
          `Beban nodal membutuhkan ${alongAxisName} pada rangka sumbu ${axis}`,
        );
      }
      const nodeId = nodeIdFor(load.level_id, alongCoordinate);
      if (!frameNodeIds.has(nodeId)) {
        throw new EngineeringError(422, 'LOAD_NODE_NOT_FOUND', `Beban merujuk node yang tidak ada di rangka: ${nodeId}`);
      }
      nodalLoads.push({
        node_id: nodeId,
        Fx_kN: load.Fx_kN,
        Fy_kN: load.Fy_kN,
        Mz_kN_m: load.Mz_kN_m,
      });
    }
    const elementLoads = [];
    for (const load of loadSet?.elements || []) {
      if (!selectedElementIds.has(load.element_id)) {
        if (allElementIds.has(load.element_id)) {
          throw new EngineeringError(422, 'ELEMENT_LOAD_NOT_ON_FRAME', `Beban elemen ${load.element_id} berada di luar rangka terpilih`);
        }
        throw new EngineeringError(422, 'LOAD_ELEMENT_NOT_FOUND', `Beban elemen merujuk elemen tidak dikenal: ${load.element_id}`);
      }
      elementLoads.push({ ...load });
    }
    return { nodes: nodalLoads, elements: elementLoads };
  };
  const primaryLoads = resolveLoads(model.loads);
  const loadCases = {};
  for (const [name, loadSet] of Object.entries(model.load_cases || {})) {
    loadCases[name] = resolveLoads(loadSet);
  }
  const hasAnyCaseLoad = Object.values(loadCases).some((item) => item.nodes.length || item.elements.length);
  if (!primaryLoads.nodes.length && !primaryLoads.elements.length && !hasAnyCaseLoad) {
    warnings.push('Belum ada beban pada rangka terpilih; hasil analisis akan bernilai nol.');
  }

  const usedMaterials = [...materialIds].map((id) => {
    const material = materialMap.get(id);
    return {
      id: material.id,
      type: material.type,
      E_kPa: material.E_kPa,
      nu: material.nu,
      source: material.source,
    };
  });
  const usedSections = [...sectionIds].map((id) => {
    const section = sectionMap.get(id);
    return {
      id: section.id,
      type: section.type,
      material_id: section.material_id,
      A_m2: section.A_m2,
      I_m4: section.I_m4,
      width_m: section.width_m,
      depth_m: section.depth_m,
      derived: section.derived,
      source: section.source,
    };
  });

  return {
    frame: {
      model_type: 'planar_frame_2d',
      axis,
      line,
      level_ids: levels.map((level) => level.id),
      along_grid_ids: alongGrid.map((item) => item.id),
      building_model_schema: model.schema,
    },
    nodes,
    elements,
    materials: usedMaterials,
    sections: usedSections,
    supports,
    loads: primaryLoads,
    load_cases: loadCases,
    warnings,
  };
}

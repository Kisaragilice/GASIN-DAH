/**
 * Pemetaan otomatis elemen Engineering Building Model -> spesifikasi desain.
 *
 * Modul murni: hanya menyusun input dari data yang benar-benar tersedia
 * (penampang/material/geometri model dan parameter desain eksplisit). Tidak
 * ada nilai default yang dikarang; field yang belum ada dibiarkan tidak
 * diisi sehingga Design Engine mengembalikan `requires_data`.
 */

function cleanInputs(source) {
  const out = {};
  for (const [key, value] of Object.entries(source || {})) {
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

function materialType(material) {
  return String(material?.type || '').toLowerCase();
}

function sectionType(section) {
  return String(section?.type || '').toLowerCase();
}

function isSteel(material, section) {
  const text = `${materialType(material)} ${sectionType(section)}`;
  return /steel|baja|wf|h-beam|profile/.test(text);
}

function sectionFor(model, id) {
  if (!id) return null;
  return (model?.sections || []).find((item) => item.id === id) || null;
}

function materialFor(model, materialId) {
  if (!materialId) return null;
  return (model?.materials || []).find((item) => item.id === materialId) || null;
}

function parametersFor(designParameters, group, elementId) {
  const root = designParameters && typeof designParameters === 'object' ? designParameters : {};
  const common = root.common && typeof root.common === 'object' ? root.common : {};
  const groupParams = root[group] && typeof root[group] === 'object' ? root[group] : {};
  const elementParams = root.elements && typeof root.elements === 'object'
    && root.elements[elementId] && typeof root.elements[elementId] === 'object'
    ? root.elements[elementId]
    : {};
  return { ...common, ...groupParams, ...elementParams };
}

function baseConcreteInputs(material, params) {
  return cleanInputs({
    fc_kPa: material?.fc_kPa ?? params.fc_kPa,
    fy_kPa: material?.fy_kPa ?? params.fy_kPa,
  });
}

function mapColumn(model, element, params) {
  const section = sectionFor(model, element.section_id);
  const material = materialFor(model, element.material_id || section?.material_id);
  const steel = isSteel(material, section);
  if (steel) {
    return {
      element_id: element.id,
      kind: 'steel_column',
      inputs: cleanInputs({
        E_kPa: material?.E_kPa ?? params.E_kPa,
        Fy_kPa: material?.fy_kPa ?? params.Fy_kPa,
        Fu_kPa: params.Fu_kPa,
        A_m2: section?.A_m2 ?? params.A_m2,
        Ix_m4: section?.I_m4 ?? params.Ix_m4,
        L_m: element.length_m,
        ...params,
      }),
    };
  }
  return {
    element_id: element.id,
    kind: 'rc_column',
    inputs: cleanInputs({
      ...baseConcreteInputs(material, params),
      b_m: section?.width_m ?? params.b_m,
      h_m: section?.depth_m ?? params.h_m,
      Lu_m: element.length_m,
      ...params,
    }),
  };
}

function mapBeam(model, element, params) {
  const section = sectionFor(model, element.section_id);
  const material = materialFor(model, element.material_id || section?.material_id);
  const steel = isSteel(material, section);
  if (steel) {
    return {
      element_id: element.id,
      kind: 'steel_beam',
      inputs: cleanInputs({
        E_kPa: material?.E_kPa ?? params.E_kPa,
        Fy_kPa: material?.fy_kPa ?? params.Fy_kPa,
        A_m2: section?.A_m2 ?? params.A_m2,
        Ix_m4: section?.I_m4 ?? params.Ix_m4,
        span_m: element.length_m,
        ...params,
      }),
    };
  }
  return {
    element_id: element.id,
    kind: 'rc_beam',
    inputs: cleanInputs({
      ...baseConcreteInputs(material, params),
      b_m: section?.width_m ?? params.b_m,
      h_m: section?.depth_m ?? params.h_m,
      span_m: element.length_m,
      ...params,
    }),
  };
}

function mapSlab(model, element, params) {
  const section = sectionFor(model, element.section_id);
  const material = materialFor(model, element.material_id || section?.material_id);
  const steel = isSteel(material, section);
  if (steel) {
    return {
      element_id: element.id,
      kind: 'steel_beam',
      inputs: cleanInputs({
        E_kPa: material?.E_kPa ?? params.E_kPa,
        Fy_kPa: material?.fy_kPa ?? params.Fy_kPa,
        A_m2: section?.A_m2 ?? params.A_m2,
        span_m: params.span_m,
        ...params,
      }),
    };
  }
  return {
    element_id: element.id,
    kind: 'rc_slab',
    inputs: cleanInputs({
      ...baseConcreteInputs(material, params),
      thickness_m: section?.thickness_m ?? element.thickness_m ?? params.thickness_m,
      ...params,
    }),
  };
}

function mapFoundation(model, element, params) {
  const section = sectionFor(model, element.section_id);
  const material = materialFor(model, element.material_id || section?.material_id);
  const column = (model?.elements?.columns || []).find((item) => item.id === element.column_id) || null;
  const columnSection = sectionFor(model, column?.section_id);
  return {
    element_id: element.id,
    kind: 'rc_foundation',
    inputs: cleanInputs({
      ...baseConcreteInputs(material, params),
      column_b_m: columnSection?.width_m ?? params.column_b_m,
      column_h_m: columnSection?.depth_m ?? params.column_h_m,
      type: params.type ?? element.type ?? undefined,
      ...params,
    }),
  };
}

/**
 * Bentuk daftar member desain otomatis untuk elemen model yang belum
 * dicakup `existingMembers`. Hanya dipanggil bila pengguna memberikan
 * `design_parameters` (parameter desain eksplisit).
 */
export function buildAutoDesignMembers({ model, designParameters = null, existingMembers = [] } = {}) {
  if (!designParameters || typeof designParameters !== 'object') return [];
  const covered = new Set(
    (Array.isArray(existingMembers) ? existingMembers : [])
      .map((item) => item?.element_id)
      .filter(Boolean),
  );
  const out = [];
  const elements = model?.elements || {};
  const push = (member) => {
    if (!member?.element_id || covered.has(member.element_id)) return;
    out.push(member);
  };
  for (const element of elements.columns || []) {
    push(mapColumn(model, element, parametersFor(designParameters, 'columns', element.id)));
  }
  for (const element of elements.beams || []) {
    push(mapBeam(model, element, parametersFor(designParameters, 'beams', element.id)));
  }
  for (const element of elements.slabs || []) {
    push(mapSlab(model, element, parametersFor(designParameters, 'slabs', element.id)));
  }
  for (const element of elements.foundations || []) {
    push(mapFoundation(model, element, parametersFor(designParameters, 'foundations', element.id)));
  }
  return out;
}

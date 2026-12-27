/**
 * Beban eksplisit dan kombinasi pembebanan SNI 1727:2020.
 *
 * Tidak ada beban mati/hidup/angin/gempa yang dikarang. Semua nilai load case
 * harus diberikan pengguna. Kombinasi di bawah hanya mengalikan load case yang
 * tersedia; kombinasi yang membutuhkan case yang belum ada dilaporkan dilewati.
 */
import { DESIGN_CODES, r } from './standards.js';

export const LOAD_COMBINATIONS = Object.freeze([
  { id: '1.4D', factors: { D: 1.4 } },
  { id: '1.2D+1.6L', factors: { D: 1.2, L: 1.6 } },
  { id: '1.2D+1.6L+0.5Lr', factors: { D: 1.2, L: 1.6, Lr: 0.5 } },
  { id: '1.2D+1.6Lr', factors: { D: 1.2, Lr: 1.6 } },
  { id: '1.2D+1.6Lr+1.0L', factors: { D: 1.2, Lr: 1.6, L: 1.0 } },
  { id: '1.2D+1.6Lr+0.5W', factors: { D: 1.2, Lr: 1.6, W: 0.5 } },
  { id: '1.2D+1.0W+1.0L+0.5Lr', factors: { D: 1.2, W: 1.0, L: 1.0, Lr: 0.5 } },
  { id: '1.2D+1.0W+1.0L', factors: { D: 1.2, W: 1.0, L: 1.0 } },
  { id: '1.2D+1.0E+1.0L', factors: { D: 1.2, E: 1.0, L: 1.0 } },
  { id: '0.9D+1.0W', factors: { D: 0.9, W: 1.0 } },
  { id: '0.9D+1.0E', factors: { D: 0.9, E: 1.0 } },
]);

const CASE_FIELDS = new Set(['D', 'L', 'Lr', 'W', 'E']);

export function normalizeLoadCases(raw) {
  if (!raw || typeof raw !== 'object') return { cases: {}, errors: ['load_cases harus objek { D: {nodes, elements}, ... }'] };
  const cases = {};
  const errors = [];
  for (const [name, value] of Object.entries(raw)) {
    if (!CASE_FIELDS.has(name)) {
      errors.push(`load case '${name}' tidak dikenal (didukung: ${[...CASE_FIELDS].join(', ')})`);
      continue;
    }
    if (!value || typeof value !== 'object') {
      errors.push(`load_cases.${name} harus objek { nodes, elements }`);
      continue;
    }
    cases[name] = {
      nodes: Array.isArray(value.nodes) ? value.nodes : [],
      elements: Array.isArray(value.elements) ? value.elements : [],
    };
  }
  return { cases, errors };
}

export function availableCombinations(caseNames) {
  const available = new Set(caseNames);
  const usable = [];
  const skipped = [];
  for (const combo of LOAD_COMBINATIONS) {
    const missing = Object.keys(combo.factors).filter((name) => !available.has(name));
    if (missing.length) {
      skipped.push({ id: combo.id, missing_cases: missing });
      continue;
    }
    usable.push(combo);
  }
  return { usable, skipped };
}

function combineNumberMap(list, factors, keyOf) {
  const out = new Map();
  for (const [caseName, data] of Object.entries(list)) {
    const factor = factors[caseName] ?? 0;
    if (!factor) continue;
    for (const item of data || []) {
      const key = keyOf(item);
      const current = out.get(key) || {};
      for (const [field, value] of Object.entries(item)) {
        if (typeof value === 'number' && field !== 'index') {
          current[field] = (current[field] || 0) + factor * value;
        }
      }
      out.set(key, current);
    }
  }
  return out;
}

function combineNodalLoads(cases, factors) {
  const map = new Map();
  for (const [name, data] of Object.entries(cases)) {
    const factor = factors[name] ?? 0;
    if (!factor) continue;
    for (const load of data.nodes || []) {
      const key = load.node_id;
      const current = map.get(key) || { node_id: key, Fx_kN: 0, Fy_kN: 0, Mz_kN_m: 0 };
      for (const field of ['Fx_kN', 'Fy_kN', 'Mz_kN_m']) current[field] += factor * (Number(load[field]) || 0);
      map.set(key, current);
    }
  }
  return [...map.values()];
}

function combineElementLoads(cases, factors) {
  const map = new Map();
  for (const [name, data] of Object.entries(cases)) {
    const factor = factors[name] ?? 0;
    if (!factor) continue;
    for (const load of data.elements || []) {
      const key = load.element_id;
      const current = map.get(key) || { element_id: key, wx_kN_per_m: 0, wy_kN_per_m: 0 };
      for (const field of ['wx_kN_per_m', 'wy_kN_per_m']) current[field] += factor * (Number(load[field]) || 0);
      map.set(key, current);
    }
  }
  return [...map.values()];
}

export function combineNodalLoadCases(cases, factors) {
  return combineNodalLoads(cases, factors);
}

export function combineElementLoadCases(cases, factors) {
  return combineElementLoads(cases, factors);
}

export function combineCaseResults(cases, factors) {
  const resultNames = Object.keys(Object.values(cases)[0]?.results ? Object.fromEntries(Object.keys(cases).map((k) => [k, { results: cases[k].results }])) : {});
  void resultNames;
  const first = cases[Object.keys(cases)[0]];
  const reactions = combineNumberMap(
    Object.fromEntries(Object.entries(cases).map(([name, data]) => [name, data.results?.reactions || []])),
    factors,
    (item) => item.node_id,
  );
  const displacements = combineNumberMap(
    Object.fromEntries(Object.entries(cases).map(([name, data]) => [name, data.results?.displacements || []])),
    factors,
    (item) => item.node_id,
  );
  const elementMap = new Map();
  for (const [name, data] of Object.entries(cases)) {
    const factor = factors[name] ?? 0;
    if (!factor) continue;
    for (const item of data.results?.element_forces || []) {
      const id = item.element_id;
      const current = elementMap.get(id) || {
        element_id: id,
        node_i: item.node_i,
        node_j: item.node_j,
        local_end_forces: [
          { node_id: item.node_i, N_kN: 0, V_kN: 0, M_kN_m: 0 },
          { node_id: item.node_j, N_kN: 0, V_kN: 0, M_kN_m: 0 },
        ],
      };
      for (let end = 0; end < 2; end += 1) {
        for (const field of ['N_kN', 'V_kN', 'M_kN_m']) {
          current.local_end_forces[end][field] += factor * (Number(item.local_end_forces?.[end]?.[field]) || 0);
        }
      }
      elementMap.set(id, current);
    }
  }
  // Equilibrium linear combination from case equilibrium.
  const equilibriumFields = ['applied_Fx_kN', 'applied_Fy_kN', 'reaction_Fx_kN', 'reaction_Fy_kN', 'residual_Fx_kN', 'residual_Fy_kN'];
  const equilibrium = {};
  for (const field of equilibriumFields) {
    equilibrium[field] = Object.entries(cases).reduce((sum, [name, data]) => sum + (factors[name] || 0) * (Number(data.results?.equilibrium?.[field]) || 0), 0);
  }
  equilibrium.note = 'Kombinasi linier dari kesetimbangan tiap load case; momen puntir tidak diperiksa.';
  const reactionItems = [...reactions.values()].map((item) => ({ node_id: item.node_id, Fx_kN: r(item.Fx_kN, 6), Fy_kN: r(item.Fy_kN, 6), Mz_kN_m: r(item.Mz_kN_m, 6) }));
  const displacementItems = [...displacements.values()].map((item) => ({ node_id: item.node_id, ux_m: r(item.ux_m, 8), uy_m: r(item.uy_m, 8), rz_rad: r(item.rz_rad, 8) }));
  const elementForces = [...elementMap.values()].map((item) => ({
    ...item,
    local_end_forces: item.local_end_forces.map((end) => ({ ...end, N_kN: r(end.N_kN, 6), V_kN: r(end.V_kN, 6), M_kN_m: r(end.M_kN_m, 6) })),
  }));
  return {
    reactions: reactionItems,
    displacements: displacementItems,
    element_forces: elementForces,
    equilibrium: Object.fromEntries(Object.entries(equilibrium).map(([k, v]) => [k, typeof v === 'number' ? r(v, 6) : v])),
  };
}

export function envelopeResults(combinationResults) {
  const list = Object.values(combinationResults);
  if (!list.length) return null;
  const first = list[0];
  const reactions = first.reactions.map((item, index) => {
    let maxAbs = -1; let chosen = null; let governing = null;
    for (const [comboId, comboResult] of Object.entries(combinationResults)) {
      const candidate = comboResult.reactions[index];
      const mag = Math.max(Math.abs(candidate.Fx_kN), Math.abs(candidate.Fy_kN), Math.abs(candidate.Mz_kN_m));
      if (mag > maxAbs) { maxAbs = mag; chosen = candidate; governing = comboId; }
    }
    return { ...chosen, governing_combination: governing };
  });
  const displacements = first.displacements.map((item, index) => {
    let maxAbs = -1; let chosen = null; let governing = null;
    for (const [comboId, comboResult] of Object.entries(combinationResults)) {
      const candidate = comboResult.displacements[index];
      const mag = Math.max(Math.abs(candidate.ux_m), Math.abs(candidate.uy_m), Math.abs(candidate.rz_rad));
      if (mag > maxAbs) { maxAbs = mag; chosen = candidate; governing = comboId; }
    }
    return { ...chosen, governing_combination: governing };
  });
  const elementForces = first.element_forces.map((item, index) => {
    const endResults = [0, 1].map((endIndex) => {
      let maxAbs = -1; let chosen = null; let governing = null;
      for (const [comboId, comboResult] of Object.entries(combinationResults)) {
        const candidate = comboResult.element_forces[index].local_end_forces[endIndex];
        const mag = Math.max(Math.abs(candidate.N_kN), Math.abs(candidate.V_kN), Math.abs(candidate.M_kN_m));
        if (mag > maxAbs) { maxAbs = mag; chosen = candidate; governing = comboId; }
      }
      return { ...chosen, governing_combination: governing };
    });
    return {
      element_id: item.element_id,
      node_i: item.node_i,
      node_j: item.node_j,
      governing_combination: endResults[0].governing_combination || endResults[1].governing_combination,
      local_end_forces: endResults,
    };
  });
  return {
    reactions,
    displacements,
    element_forces: elementForces,
    equilibrium: first.equilibrium,
    note: 'Envelope nilai absolut maksimum per node/elemen dari semua kombinasi yang tersedia.',
  };
}

export const loadMetadata = {
  code: DESIGN_CODES.loads,
  combinations: LOAD_COMBINATIONS,
};

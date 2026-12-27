/**
 * Analisis rangka batang bidang 2D elastis linier (pin-jointed) deterministik.
 *
 * Modul kecil ini dipakai khusus untuk rangka atap (kuda-kuda) dengan geometri
 * eksplisit. Rangka bangunan utama tetap memakai OpenSeesPy di service
 * terisolasi. Hasil di sini adalah gaya aksial elastis linier; bukan desain
 * atau bukti kepatuhan SNI.
 */

function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(M[row][col]) > Math.abs(M[pivot][col])) pivot = row;
    }
    if (Math.abs(M[pivot][col]) < 1e-12) {
      return { ok: false, reason: `Matriks kekakuan singular pada DOF ${col} (model tidak stabil/bermekanisme).` };
    }
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let j = col; j <= n; j += 1) M[col][j] /= div;
    for (let row = 0; row < n; row += 1) {
      if (row === col) continue;
      const factor = M[row][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let j = col; j <= n; j += 1) M[row][j] -= factor * M[col][j];
    }
  }
  return { ok: true, x: M.map((row) => row[n]) };
}

/**
 * @param {object} input
 * @param {Array<{id:string,x_m:number,y_m:number}>} input.nodes
 * @param {Array<{id:string,node_i:string,node_j:string,A_m2:number,E_kPa:number}>} input.elements
 * @param {Array<{node_id:string,ux?:boolean,uy?:boolean}>} input.supports
 * @param {Array<{node_id:string,Fx_kN?:number,Fy_kN?:number}>} input.loads
 */
export function analyzeTruss2D(input) {
  const nodes = input.nodes || [];
  const elements = input.elements || [];
  const supports = input.supports || [];
  const loads = input.loads || [];
  if (nodes.length < 2 || !elements.length) {
    return { status: 'invalid', error: 'Rangka batang membutuhkan minimal 2 node dan 1 elemen.' };
  }
  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]));
  const dof = nodes.length * 2;
  const K = Array.from({ length: dof }, () => new Array(dof).fill(0));
  const F = new Array(dof).fill(0);
  const fixed = new Array(dof).fill(false);

  for (const support of supports) {
    const idx = nodeIndex.get(support.node_id);
    if (idx === undefined) return { status: 'invalid', error: `Tumpuan merujuk node tak dikenal: ${support.node_id}` };
    if (support.ux) fixed[idx * 2] = true;
    if (support.uy) fixed[idx * 2 + 1] = true;
  }
  for (const load of loads) {
    const idx = nodeIndex.get(load.node_id);
    if (idx === undefined) return { status: 'invalid', error: `Beban merujuk node tak dikenal: ${load.node_id}` };
    F[idx * 2] += Number(load.Fx_kN || 0);
    F[idx * 2 + 1] += Number(load.Fy_kN || 0);
  }

  const geometry = [];
  for (const element of elements) {
    const i = nodeIndex.get(element.node_i);
    const j = nodeIndex.get(element.node_j);
    if (i === undefined || j === undefined) return { status: 'invalid', error: `Elemen ${element.id} merujuk node tak dikenal.` };
    const a = nodes[i];
    const b = nodes[j];
    const dx = Number(b.x_m) - Number(a.x_m);
    const dy = Number(b.y_m) - Number(a.y_m);
    const length = Math.hypot(dx, dy);
    if (!(length > 1e-9)) return { status: 'invalid', error: `Elemen ${element.id} panjang nol.` };
    const c = dx / length;
    const s = dy / length;
    const A = Number(element.A_m2);
    const E = Number(element.E_kPa); // kPa = kN/m2
    if (!(A > 0) || !(E > 0)) return { status: 'invalid', error: `Elemen ${element.id} butuh A_m2 dan E_kPa > 0.` };
    const k = (A * E) / length; // kN/m
    const ke = [
      [c * c, c * s, -c * c, -c * s],
      [c * s, s * s, -c * s, -s * s],
      [-c * c, -c * s, c * c, c * s],
      [-c * s, -s * s, c * s, s * s],
    ];
    const dofs = [i * 2, i * 2 + 1, j * 2, j * 2 + 1];
    for (let r = 0; r < 4; r += 1) {
      for (let col = 0; col < 4; col += 1) {
        K[dofs[r]][dofs[col]] += k * ke[r][col];
      }
    }
    geometry.push({ element, i, j, c, s, length, k, dofs });
  }

  const free = [];
  for (let d = 0; d < dof; d += 1) if (!fixed[d]) free.push(d);
  if (!free.length) return { status: 'invalid', error: 'Semua DOF terkunci; tidak ada DOF bebas.' };
  const Kff = free.map((r) => free.map((c) => K[r][c]));
  const Ff = free.map((d) => F[d]);
  const solved = solveLinearSystem(Kff, Ff);
  if (!solved.ok) {
    return { status: 'invalid', error: solved.reason, mechanism: true };
  }
  const u = new Array(dof).fill(0);
  free.forEach((d, idx) => { u[d] = solved.x[idx]; });

  const memberForces = geometry.map(({ element, c, s, length, k, dofs }) => {
    const [ui, vi, uj, vj] = dofs.map((d) => u[d]);
    const elongation = (uj - ui) * c + (vj - vi) * s;
    const axialTension = k * elongation; // kN, tension positive
    return {
      element_id: element.id,
      group: element.group || null,
      length_m: Math.round(length * 10000) / 10000,
      axial_force_kN: Math.round(axialTension * 10000) / 10000,
      tension_kN: Math.max(0, axialTension),
      compression_kN: Math.max(0, -axialTension),
    };
  });

  // Reaksi = K u - F pada DOF terkunci.
  const reactions = [];
  for (const node of nodes) {
    const idx = nodeIndex.get(node.id);
    let rx = 0;
    let ry = 0;
    let restrained = false;
    for (const [comp, offset] of [['Fx_kN', 0], ['Fy_kN', 1]]) {
      const d = idx * 2 + offset;
      if (!fixed[d]) continue;
      restrained = true;
      let sum = 0;
      for (let col = 0; col < dof; col += 1) sum += K[d][col] * u[col];
      const reaction = sum - F[d];
      if (offset === 0) rx = reaction;
      else ry = reaction;
    }
    if (restrained) reactions.push({ node_id: node.id, Fx_kN: Math.round(rx * 10000) / 10000, Fy_kN: Math.round(ry * 10000) / 10000 });
  }
  const appliedFx = loads.reduce((sum, item) => sum + Number(item.Fx_kN || 0), 0);
  const appliedFy = loads.reduce((sum, item) => sum + Number(item.Fy_kN || 0), 0);
  const reactionFx = reactions.reduce((sum, item) => sum + item.Fx_kN, 0);
  const reactionFy = reactions.reduce((sum, item) => sum + item.Fy_kN, 0);
  const displacements = nodes.map((node, idx) => ({
    node_id: node.id,
    ux_m: u[idx * 2],
    uy_m: u[idx * 2 + 1],
  }));
  const maxDisplacement = displacements.reduce((m, item) => Math.max(m, Math.abs(item.ux_m), Math.abs(item.uy_m)), 0);
  return {
    status: 'completed',
    method: 'direct_stiffness_plane_truss_linear_elastic',
    nodes: nodes.length,
    elements: elements.length,
    reactions,
    displacements,
    member_forces: memberForces,
    max_displacement_m: maxDisplacement,
    equilibrium: {
      applied_Fx_kN: Math.round(appliedFx * 10000) / 10000,
      applied_Fy_kN: Math.round(appliedFy * 10000) / 10000,
      reaction_Fx_kN: Math.round(reactionFx * 10000) / 10000,
      reaction_Fy_kN: Math.round(reactionFy * 10000) / 10000,
      residual_Fx_kN: Math.round((appliedFx + reactionFx) * 10000) / 10000 || 0,
      residual_Fy_kN: Math.round((appliedFy + reactionFy) * 10000) / 10000 || 0,
    },
    note: 'Analisis elastis linier rangka batang bidang; bukan desain anggota dan bukan verifikasi SNI.',
  };
}

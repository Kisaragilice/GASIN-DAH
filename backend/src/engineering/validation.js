/**
 * Validation Engine foundation — pemeriksaan teknis deterministik.
 *
 * Batasan penting: modul ini memeriksa kelengkapan input, konsistensi model,
 * dan kewajaran numerik hasil solver. Ia TIDAK membuktikan struktur aman,
 * TIDAK memeriksa kapasitas penampang, dan TIDAK menyatakan kepatuhan SNI.
 */

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function check(id, status, message, details = null) {
  return details ? { id, status, message, details } : { id, status, message };
}

export function validateAnalysisInput(model, frameInput) {
  const checks = [];
  const geometryErrors = (model.validation?.issues || []).filter((issue) => issue.severity === 'error');
  checks.push(check(
    'model_geometry',
    geometryErrors.length ? 'warning' : 'pass',
    geometryErrors.length
      ? `Building Model memiliki ${geometryErrors.length} temuan geometri arsitektur; grid struktur tetap dipakai, perbaiki denah untuk hasil gambar yang akurat.`
      : 'Tidak ada temuan geometri error pada Building Model.',
    geometryErrors.length ? geometryErrors.slice(0, 10) : null,
  ));

  checks.push(check(
    'model_units',
    model.units?.length === 'm' && model.units?.force === 'kN' && model.units?.stress === 'kPa' ? 'pass' : 'fail',
    'Satuan eksplisit SI: m, kN, kN*m, kPa, m2, m4.',
  ));

  checks.push(check(
    'frame_elements_complete',
    frameInput.elements.every((element) => element.section_id && element.material_id) ? 'pass' : 'fail',
    `${frameInput.elements.length} elemen rangka memiliki section dan material eksplisit.`,
  ));

  checks.push(check(
    'frame_supports',
    frameInput.supports.length > 0 ? 'pass' : 'fail',
    `${frameInput.supports.length} node rangka memiliki tumpuan.`,
  ));

  const hasLoad = frameInput.loads.nodes.length > 0 || frameInput.loads.elements.length > 0;
  checks.push(check(
    'frame_loads',
    hasLoad ? 'pass' : 'warning',
    hasLoad
      ? `${frameInput.loads.nodes.length} beban nodal dan ${frameInput.loads.elements.length} beban elemen diberikan.`
      : 'Tidak ada beban pada rangka; hasil akan nol.',
  ));

  checks.push(check(
    'stability_not_checked',
    'info',
    'Stabilitas statis, mekanisme, dan rasio kekakuan tidak diverifikasi mendalam pada prototipe ini; periksa model oleh engineer.',
  ));

  const failures = checks.filter((item) => item.status === 'fail');
  const warnings = checks.filter((item) => item.status === 'warning');
  return {
    stage: 'input',
    status: failures.length ? 'invalid' : 'ok',
    checks,
    counts: { fail: failures.length, warning: warnings.length, info: checks.filter((item) => item.status === 'info').length },
    safety_verified: false,
    engineering_design_validation: 'not_performed',
    standard_compliance: 'not_evaluated',
    note: 'Validasi input hanya memeriksa kelengkapan/format; bukan pernyataan keamanan atau kepatuhan SNI.',
  };
}

export function validateAnalysisResult(result, frameInput, solverResult) {
  const checks = [];
  checks.push(check(
    'solver_execution',
    solverResult?.status === 'completed' ? 'pass' : 'fail',
    solverResult?.status === 'completed'
      ? 'Solver OpenSeesPy menyelesaikan analisis statis linier.'
      : `Solver gagal: ${solverResult?.error?.message || 'tanpa pesan error'}`,
  ));
  if (solverResult?.status !== 'completed') {
    return finish(checks);
  }

  const results = result.results || {};
  const reactions = Array.isArray(results.reactions) ? results.reactions : [];
  const displacements = Array.isArray(results.displacements) ? results.displacements : [];
  const elementForces = Array.isArray(results.element_forces) ? results.element_forces : [];

  const countsOk = reactions.length === frameInput.nodes.length
    && displacements.length === frameInput.nodes.length
    && elementForces.length === frameInput.elements.length;
  checks.push(check(
    'result_completeness',
    countsOk ? 'pass' : 'fail',
    countsOk
      ? 'Reaksi, perpindahan, dan gaya elemen lengkap untuk semua node/elemen.'
      : `Jumlah hasil tidak cocok: reaksi ${reactions.length}/${frameInput.nodes.length}, perpindahan ${displacements.length}/${frameInput.nodes.length}, gaya elemen ${elementForces.length}/${frameInput.elements.length}.`,
  ));

  const numericOk = reactions.every((item) => finite(item.Fx_kN) && finite(item.Fy_kN) && finite(item.Mz_kN_m))
    && displacements.every((item) => finite(item.ux_m) && finite(item.uy_m) && finite(item.rz_rad))
    && elementForces.every((item) => Array.isArray(item.local_end_forces)
      && item.local_end_forces.every((end) => finite(end.N_kN) && finite(end.V_kN) && finite(end.M_kN_m)));
  checks.push(check(
    'result_finite',
    numericOk ? 'pass' : 'fail',
    numericOk ? 'Semua keluaran numerik berhingga.' : 'Ada keluaran numerik tidak berhingga/NaN.',
  ));

  const equilibrium = results.equilibrium;
  if (equilibrium) {
    const scaleX = Math.max(1, Math.abs(Number(equilibrium.applied_Fx_kN) || 0));
    const scaleY = Math.max(1, Math.abs(Number(equilibrium.applied_Fy_kN) || 0));
    const residualX = Math.abs(Number(equilibrium.residual_Fx_kN) || 0);
    const residualY = Math.abs(Number(equilibrium.residual_Fy_kN) || 0);
    const tolX = Math.max(1e-3, 1e-3 * scaleX);
    const tolY = Math.max(1e-3, 1e-3 * scaleY);
    const equilibriumOk = residualX <= tolX && residualY <= tolY;
    checks.push(check(
      'global_force_equilibrium',
      equilibriumOk ? 'pass' : 'fail',
      equilibriumOk
        ? 'Resultan gaya global (Fx, Fy) seimbang dalam toleransi 0,1%.'
        : `Residual gaya global melebihi toleransi: Fx=${residualX.toFixed(4)} kN (tol ${tolX.toFixed(4)}), Fy=${residualY.toFixed(4)} kN (tol ${tolY.toFixed(4)}).`,
      { residual_Fx_kN: residualX, residual_Fy_kN: residualY, tolerance_Fx_kN: tolX, tolerance_Fy_kN: tolY },
    ));
  } else {
    checks.push(check('global_force_equilibrium', 'warning', 'Ringkasan kesetimbangan global tidak tersedia dari solver.'));
  }

  checks.push(check(
    'capacity_and_sni_not_checked',
    'info',
    'Kapasitas penampang, tulangan, stabilitas, dan kepatuhan SNI tidak diperiksa oleh hasil solver.',
  ));
  return finish(checks);
}

function finish(checks) {
  const failures = checks.filter((item) => item.status === 'fail');
  const warnings = checks.filter((item) => item.status === 'warning');
  return {
    stage: 'post_analysis',
    status: failures.length ? 'failed_checks' : 'passed_with_limitations',
    checks,
    counts: { fail: failures.length, warning: warnings.length, info: checks.filter((item) => item.status === 'info').length },
    safety_verified: false,
    engineering_design_validation: 'not_performed',
    standard_compliance: 'not_evaluated',
    note: 'Lulus pemeriksaan numerik/konsistensi hasil solver BUKAN pernyataan struktur aman atau memenuhi SNI.',
  };
}

export function validationCapabilities() {
  return {
    implemented: [
      'kelengkapan data model dan elemen rangka',
      'referensi material/penampang',
      'kelengkapan jumlah hasil solver',
      'keluaran numerik berhingga',
      'keseimbangan gaya global sederhana (Fx, Fy)',
    ],
    not_implemented: [
      'pemeriksaan kapasitas lentur/geser/aksial',
      'pemeriksaan stabilitas dan mekanisme global',
      'pemeriksaan drift/deflection terhadap batas layan',
      'pemeriksaan detailing dan kepatuhan SNI',
    ],
    safety_claim: false,
    note: 'Validation Engine tahap awal belum menyatakan struktur aman atau memenuhi SNI.',
  };
}

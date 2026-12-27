import test from 'node:test';
import assert from 'node:assert/strict';
import * as eng from '../src/engineering/index.js';
import { buildFloorPlans } from '../src/construction/floors.js';
import { buildBuildingModel } from '../src/construction/building-model.js';

const beamInput = {
  b_m: 0.3, h_m: 0.5, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
  bar_diameter_mm: 16, stirrup_diameter_mm: 10, Mu_kN_m: 120, Vu_kN: 80,
  span_m: 6, service_load_kN_m: 20, deflection_limit_ratio: 240,
};

const steelBeamInput = {
  E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.005, Ix_m4: 0.00004,
  Sx_m3: 0.0004, Zx_m3: 0.00048, ry_m: 0.025, rts_m: 0.03,
  J_m4: 1.5e-7, Cw_m6: 1e-6, depth_m: 0.25, bf_m: 0.125, tf_m: 0.009,
  tw_m: 0.006, ho_m: 0.241, Lb_m: 1.5, Mu_kN_m: 80, Vu_kN: 60,
  span_m: 6, service_load_kN_m: 10, deflection_limit_ratio: 240,
};

const slabInput = {
  span_m: 3, thickness_m: 0.12, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.02,
  bar_diameter_mm: 10, dead_load_kN_m2: 2.5, live_load_kN_m2: 2,
  support_condition: 'simply_supported', deflection_limit_ratio: 240,
};

const foundationInput = {
  type: 'spread_footing', column_b_m: 0.3, column_h_m: 0.3, fc_kPa: 25000,
  fy_kPa: 420000, cover_m: 0.05, bar_diameter_mm: 16, service_axial_kN: 600,
  factored_axial_kN: 800, factored_moment_kN_m: 60, factored_shear_kN: 20,
  soil_bearing_kPa: 150, concrete_density_kN_m3: 24, B_m: 2.5, L_m: 2.5,
  thickness_m: 0.35,
};

function projectFixture() {
  return {
    id: 1,
    name: 'Proyek Koordinasi Uji',
    land_info: { length: 12, width: 10, area: 120, kdb: 0.6 },
    building_requirements: {
      floors: 2,
      building_type: 'Rumah Tinggal',
      rooms: [
        { key: 'tamu', label: 'Ruang Tamu', count: 1, area: 20, floor: 1 },
        { key: 'dapur', label: 'Dapur', count: 1, area: 9, floor: 1 },
        { key: 'kamar_tidur', label: 'Kamar Tidur', count: 2, area: 12, floor: 2 },
        { key: 'kamar_mandi', label: 'Kamar Mandi', count: 1, floor: 2 },
      ],
    },
  };
}

/* ------------------------------ Beton bertulang --------------------------- */

test('RC beam: lentur, geser, detail sengkang, lendutan, dan status SNI tanpa klaim aman', () => {
  const result = eng.designRcBeam(beamInput);
  assert.equal(result.status, 'calculated');
  assert.equal(result.element, 'rc_beam');
  assert.equal(result.safety_verified, false);
  assert.equal(result.requires_engineer_review, true);
  assert.equal(result.standard_compliance, 'not_certified');
  assert.ok(result.standard_reference.includes('SNI 2847'));
  assert.ok(result.outputs.flexure.phiMn_kN_m >= beamInput.Mu_kN_m);
  assert.ok(result.outputs.flexure.utilization <= 1);
  assert.ok(result.outputs.shear.spacing_adopted_mm > 0);
  assert.ok(result.outputs.shear.spacing_adopted_mm <= result.outputs.shear.max_spacing_mm);
  assert.equal(result.outputs.deflection.status, 'calculated');
  assert.equal(result.outputs.deflection.ok, true);
  assert.equal(result.outputs.deflection.limit_basis, 'L/240');

  const missing = eng.designRcBeam({ b_m: 0.3 });
  assert.equal(missing.status, 'requires_data');
  assert.ok(missing.required_data.includes('input.h_m'));
  assert.equal(missing.outputs, null);

  const tooSmall = eng.designRcBeam({ ...beamInput, b_m: 0.2, h_m: 0.3, Mu_kN_m: 300, Vu_kN: 300 });
  assert.equal(tooSmall.status, 'section_insufficient');
  assert.ok(tooSmall.issues.some((item) => item.code === 'FLEXURE_SECTION_INSUFFICIENT'));

  const shearFail = eng.designRcBeam({ ...beamInput, Vu_kN: 3000 });
  assert.equal(shearFail.status, 'design_check_failed');

  const deflFail = eng.designRcBeam({
    ...beamInput, span_m: 20, service_load_kN_m: 60, deflection_limit_ratio: 1000,
  });
  assert.equal(deflFail.status, 'design_check_failed');
  assert.ok(deflFail.issues.some((item) => item.code === 'DEFLECTION_EXCEEDED'));
});

test('RC column: kurva P-M, pencarian tulangan 1–8%, kelangsingan, dan geser', () => {
  const auto = eng.designRcColumn({
    b_m: 0.35, h_m: 0.35, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
    bar_diameter_mm: 19, tie_diameter_mm: 10, Pu_kN: 500, Mu_kN_m: 60,
    Vu_kN: 40, Lu_m: 3.5,
  });
  assert.equal(auto.status, 'calculated');
  assert.ok(auto.outputs.reinforcement.rho >= 0.01 && auto.outputs.reinforcement.rho <= 0.08);
  assert.ok(auto.outputs.reinforcement.rho_ok);
  assert.ok(auto.outputs.axial_flexure.phiMn_at_Pu_kN_m > 0);
  assert.equal(auto.outputs.slenderness.slender, true);
  assert.ok(auto.outputs.slenderness.delta_ns >= 1);
  assert.ok(auto.outputs.shear.phiVn_kN >= 40);
  assert.equal(auto.safety_verified, false);

  const insufficient = eng.designRcColumn({
    b_m: 0.3, h_m: 0.3, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
    bar_diameter_mm: 19, tie_diameter_mm: 10, Pu_kN: 5000, Mu_kN_m: 100, Vu_kN: 40,
  });
  assert.equal(insufficient.status, 'section_insufficient');
  assert.ok(insufficient.issues.some((item) => item.code === 'COLUMN_CAPACITY_INSUFFICIENT'));

  const badRho = eng.designRcColumn({
    b_m: 0.4, h_m: 0.4, fc_kPa: 25000, fy_kPa: 420000, cover_m: 0.04,
    bar_diameter_mm: 19, tie_diameter_mm: 10, Pu_kN: 100, Mu_kN_m: 10, Vu_kN: 10,
    bars_count: 2,
  });
  assert.equal(badRho.status, 'design_check_failed');
  assert.equal(badRho.outputs.reinforcement.rho_ok, false);
  assert.ok(badRho.issues.some((item) => item.code === 'COLUMN_REINFORCEMENT_RATIO_OUT_OF_RANGE'));
});

test('RC slab dan tangga: koefisien momen, susut, geser, lendutan, geometri', () => {
  const slab = eng.designRcSlab(slabInput);
  assert.equal(slab.status, 'calculated');
  assert.ok(slab.outputs.flexure.as_provided_mm2_per_m >= slab.outputs.flexure.as_required_mm2_per_m);
  assert.ok(slab.outputs.flexure.spacing_adopted_mm <= slab.outputs.flexure.max_primary_spacing_mm);
  assert.equal(slab.outputs.deflection.ok, true);
  assert.equal(slab.outputs.shear.ok, true);
  assert.equal(slab.safety_verified, false);

  const thin = eng.designRcSlab({ ...slabInput, thickness_m: 0.06 });
  assert.equal(thin.status, 'section_insufficient');

  const continuous = eng.designRcSlab({ ...slabInput, support_condition: 'both_ends_continuous' });
  assert.equal(continuous.status, 'calculated');
  assert.ok(continuous.outputs.moment.Mu_neg_kN_m_per_m > 0);

  const stairBase = {
    floor_height_m: 1.8, riser_m: 0.18, tread_m: 0.28, waist_thickness_m: 0.12,
    landing_length_m: 1.2, width_m: 1.2, fc_kPa: 25000, fy_kPa: 420000,
    cover_m: 0.02, bar_diameter_mm: 10, live_load_kN_m2: 3,
    finish_load_kN_m2: 1, concrete_density_kN_m3: 24, deflection_limit_ratio: 240,
  };
  const stair = eng.designRcStair(stairBase);
  assert.equal(stair.status, 'calculated');
  assert.equal(stair.outputs.geometry.steps, 10);
  assert.equal(stair.outputs.geometry.treads, 9);
  assert.ok(stair.outputs.geometry.flight_inclined_m > stair.outputs.geometry.flight_horizontal_m);
  assert.ok(stair.outputs.reinforcement.main_flight);
  assert.equal(stair.outputs.flight.status, 'calculated');
  assert.equal(stair.outputs.landing.status, 'calculated');

  const slenderStair = eng.designRcStair({ ...stairBase, floor_height_m: 3.2 });
  assert.equal(slenderStair.status, 'design_check_failed');
  assert.ok(slenderStair.issues.some((item) => item.code === 'SLAB_DEFLECTION_EXCEEDED'));
});

test('Fondasi dangkal: daya dukung, momen layan, lentur, geser, pons, pile cap tanpa data karangan', () => {
  const ok = eng.designRcShallowFoundation(foundationInput);
  assert.equal(ok.status, 'calculated');
  assert.equal(ok.outputs.soil.ok, true);
  assert.ok(ok.outputs.flexure.utilization <= 1);
  assert.equal(ok.outputs.shear.one_way.ok, true);
  assert.equal(ok.outputs.shear.punching.ok, true);
  assert.ok(ok.standard_reference.includes('SNI 8460'));

  const softSoil = eng.designRcShallowFoundation({ ...foundationInput, soil_bearing_kPa: 60 });
  assert.equal(softSoil.status, 'design_check_failed');
  assert.ok(softSoil.issues.some((item) => item.code === 'SOIL_BEARING_EXCEEDED'));

  const momentFail = eng.designRcShallowFoundation({
    ...foundationInput, service_moment_kN_m: 2000,
  });
  assert.ok(momentFail.issues.some((item) => item.code === 'SOIL_BEARING_MOMENT_EXCEEDED'));

  const missingThickness = eng.designRcShallowFoundation({ ...foundationInput, thickness_m: undefined });
  assert.equal(missingThickness.status, 'requires_data');
  assert.ok(missingThickness.required_data.includes('foundation.thickness_m'));

  const pileMissing = eng.designRcShallowFoundation({ ...foundationInput, type: 'pile_cap', thickness_m: undefined });
  assert.equal(pileMissing.status, 'requires_data');
  assert.ok(pileMissing.required_data.includes('foundation.pile_capacity_kN'));
  assert.ok(pileMissing.required_data.includes('foundation.thickness_m'));

  const pileOk = eng.designRcShallowFoundation({
    ...foundationInput, type: 'pile_cap', pile_capacity_kN: 300,
    thickness_m: 0.6, B_m: 3, L_m: 3,
  });
  assert.equal(pileOk.status, 'calculated');
  assert.equal(pileOk.outputs.pile_count_required, 2);
  assert.equal(pileOk.outputs.capacity_ratio, 1);

  const pileOver = eng.designRcShallowFoundation({
    ...foundationInput, type: 'pile_cap', pile_capacity_kN: 300,
    pile_count: 1, thickness_m: 0.6, B_m: 3, L_m: 3,
  });
  assert.equal(pileOver.status, 'design_check_failed');
  assert.ok(pileOver.issues.some((item) => item.code === 'PILE_CAPACITY_INSUFFICIENT'));
});

/* --------------------------------- Baja ----------------------------------- */

test('Baja: balok lentur/LTB/geser/lendutan, kolom interaksi H1, tarik/tekan, sambungan', () => {
  const beam = eng.designSteelBeam(steelBeamInput);
  assert.equal(beam.status, 'calculated');
  assert.ok(beam.outputs.flexure.phiMn_kN_m > 80);
  assert.ok(beam.outputs.flexure.utilization <= 1);
  assert.ok(beam.outputs.shear.phiVn_kN > 60);
  assert.equal(beam.outputs.deflection.status, 'calculated');
  assert.equal(beam.outputs.deflection.ok, true);
  assert.ok(beam.standard_reference.includes('SNI 1729'));
  assert.equal(beam.safety_verified, false);

  const noLimit = eng.designSteelBeam({ ...steelBeamInput, deflection_limit_ratio: undefined });
  assert.equal(noLimit.status, 'requires_data');
  assert.ok(noLimit.outputs.deflection.status === 'requires_limit');
  assert.equal(noLimit.outputs.deflection.ok, undefined);

  const noLoad = eng.designSteelBeam({ ...steelBeamInput, span_m: undefined, service_load_kN_m: undefined });
  assert.equal(noLoad.status, 'requires_data');
  assert.ok(noLoad.required_data.some((item) => item.includes('service_load_kN_m')));

  const beamFail = eng.designSteelBeam({ ...steelBeamInput, Mu_kN_m: 500, Vu_kN: 1000 });
  assert.equal(beamFail.status, 'design_check_failed');
  assert.ok(beamFail.issues.some((item) => item.code === 'STEEL_FLEXURE_CAPACITY_EXCEEDED'));

  const deflFail = eng.designSteelBeam({ ...steelBeamInput, deflection_limit_ratio: 2000 });
  assert.equal(deflFail.status, 'design_check_failed');
  assert.ok(deflFail.issues.some((item) => item.code === 'STEEL_DEFLECTION_EXCEEDED'));

  const column = eng.designSteelColumn({
    E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.005, rx_m: 0.06, ry_m: 0.03,
    Kx: 1, Ky: 1, Lx_m: 4, Ly_m: 4, Pu_kN: 300, Mu_kN_m: 20,
    phiMnx_kN_m: 80, phiMny_kN_m: 30,
  });
  assert.equal(column.status, 'calculated');
  assert.ok(column.outputs.compression.phiPn_kN > 300);
  assert.equal(column.outputs.compression.controlling_axis, 'y');
  assert.ok(column.outputs.combined.interaction > 0 && column.outputs.combined.interaction <= 1);

  const columnMissingMomentCapacity = eng.designSteelColumn({
    E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.005, rx_m: 0.06, ry_m: 0.03,
    Kx: 1, Ky: 1, Lx_m: 4, Ly_m: 4, Pu_kN: 300, Mu_kN_m: 20,
  });
  assert.equal(columnMissingMomentCapacity.status, 'requires_data');
  assert.ok(columnMissingMomentCapacity.required_data.some((item) => item.includes('phiMnx_kN_m')));

  const tension = eng.designSteelTensionMember({
    E_kPa: 200000000, Fy_kPa: 240000, Fu_kPa: 370000, A_m2: 0.001,
    Ae_m2: 0.0008, Pu_kN: 100,
  });
  assert.equal(tension.status, 'calculated');
  assert.ok(tension.outputs.phiPn_kN >= 100);

  const tensionFail = eng.designSteelTensionMember({
    E_kPa: 200000000, Fy_kPa: 240000, Fu_kPa: 370000, A_m2: 0.001,
    Ae_m2: 0.0008, Pu_kN: 1000,
  });
  assert.equal(tensionFail.status, 'design_check_failed');

  const compression = eng.designSteelCompressionMember({
    E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.001, r_min_m: 0.02, K: 1,
    L_m: 3, Pu_kN: 50,
  });
  assert.equal(compression.status, 'calculated');
  assert.ok(compression.outputs.phiPn_kN >= 50);

  const compressionFail = eng.designSteelCompressionMember({
    E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.001, r_min_m: 0.02, K: 1,
    L_m: 3, Pu_kN: 100,
  });
  assert.equal(compressionFail.status, 'design_check_failed');

  const bolts = eng.designSteelConnection({
    type: 'bolts', bolt_diameter_mm: 16, bolt_count: 4, shear_planes: 1,
    bolt_fu_kPa: 400000, plate_thickness_mm: 8, plate_fu_kPa: 370000,
    edge_distance_mm: 30, Vu_kN: 60, Tu_kN: 0,
  });
  assert.equal(bolts.status, 'calculated');
  assert.ok(bolts.outputs.group.shear_kN > 60);
  assert.ok(bolts.outputs.shear_utilization <= 1);

  const boltsFail = eng.designSteelConnection({
    type: 'bolts', bolt_diameter_mm: 16, bolt_count: 2, shear_planes: 1,
    bolt_fu_kPa: 400000, plate_thickness_mm: 8, plate_fu_kPa: 370000,
    edge_distance_mm: 30, Vu_kN: 500, Tu_kN: 0,
  });
  assert.equal(boltsFail.status, 'design_check_failed');

  const weld = eng.designSteelConnection({
    type: 'weld', weld_size_mm: 6, weld_length_m: 0.15, Fexx_kPa: 490000,
    weld_count: 2, Vu_kN: 100, Tu_kN: 0,
  });
  assert.equal(weld.status, 'calculated');
  assert.ok(weld.outputs.phiRn_kN >= 100);

  const weldTension = eng.designSteelConnection({
    type: 'weld', weld_size_mm: 6, weld_length_m: 0.15, Fexx_kPa: 490000,
    weld_count: 2, Vu_kN: 50, Tu_kN: 20,
  });
  assert.equal(weldTension.status, 'requires_engineer_check');
  assert.ok(weldTension.required_data.length > 0);

  const missing = eng.designSteelConnection({ type: 'bolts' });
  assert.equal(missing.status, 'requires_data');
  assert.ok(missing.required_data.includes('input.bolt_diameter_mm'));

  const columnNoData = eng.designSteelColumn({});
  assert.equal(columnNoData.status, 'requires_data');
  assert.ok(columnNoData.required_data.length > 0);
});

/* ---------------------------- Atap dan rangka batang ---------------------- */

const purlinInput = {
  span_m: 4, spacing_m: 1.2, dead_load_kN_m2: 0.2, live_load_kN_m2: 0.5,
  wind_uplift_kN_m2: 0.4, E_kPa: 200000000, Fy_kPa: 240000, A_m2: 0.001,
  Ix_m4: 0.000001, Sx_m3: 0.00003, Zx_m3: 0.00004, ry_m: 0.02,
  rts_m: 0.025, J_m4: 1e-8, Cw_m6: 1e-8, depth_m: 0.1, bf_m: 0.06,
  tf_m: 0.003, tw_m: 0.003, ho_m: 0.097, Lb_m: 1.2, deflection_limit_ratio: 200,
};

const trussInput = {
  E_kPa: 200000000, Fy_kPa: 240000, span_m: 6, rise_m: 1.5, panels: 4,
  spacing_m: 3, dead_load_kN_m2: 0.2, live_load_kN_m2: 0.4,
  members: {
    top_chord: { A_m2: 0.0012, Ae_m2: 0.001, r_min_m: 0.02 },
    bottom_chord: { A_m2: 0.001, Ae_m2: 0.00085, r_min_m: 0.02 },
    web_vertical: { A_m2: 0.0006, Ae_m2: 0.0005, r_min_m: 0.012 },
    web_diagonal: { A_m2: 0.0006, Ae_m2: 0.0005, r_min_m: 0.012 },
  },
  deflection_limit_ratio: 240,
};

test('Gording atap: kombinasi gravitasi dan uplift, identifikasi kasus menentukan, batas lendutan', () => {
  const purlin = eng.designSteelPurlin(purlinInput);
  assert.equal(purlin.status, 'calculated');
  assert.ok(purlin.outputs.cases.some((item) => item.name === '1.2D+1.6L'));
  assert.ok(purlin.outputs.cases.some((item) => item.name === '0.9D-1.0W_uplift'));
  assert.ok(purlin.outputs.governing_case);
  assert.equal(purlin.outputs.deflection.ok, true);
  assert.equal(purlin.safety_verified, false);

  const missing = eng.designSteelPurlin({ span_m: 4 });
  assert.equal(missing.status, 'requires_data');
  assert.ok(missing.required_data.includes('input.dead_load_kN_m2'));

  const noLimit = eng.designSteelPurlin({ ...purlinInput, deflection_limit_ratio: undefined });
  assert.equal(noLimit.status, 'requires_data');
  assert.ok(noLimit.issues.some((item) => item.code === 'DEFLECTION_LIMIT_MISSING'));

  const strongUplift = eng.designSteelPurlin({ ...purlinInput, wind_uplift_kN_m2: 5 });
  assert.equal(strongUplift.outputs.governing_case, '0.9D-1.0W_uplift');
});

test('Kuda-kuda atap: analisis rangka batang 2D deterministik, keseimbangan, dan kapasitas batang', () => {
  const truss = eng.designRoofTruss(trussInput);
  assert.equal(truss.status, 'calculated');
  assert.equal(truss.outputs.geometry.panels, 4);
  assert.equal(truss.outputs.geometry.nodes, 8);
  assert.ok(truss.outputs.member_envelope.length > 0);
  assert.ok(truss.outputs.groups.top_chord.max_compression.force_kN > 0);
  assert.ok(truss.outputs.groups.bottom_chord.max_tension.force_kN > 0);
  assert.equal(truss.outputs.groups.top_chord.compression_check.outputs.ok, true);
  assert.equal(truss.outputs.groups.bottom_chord.tension_check.outputs.ok, true);
  assert.equal(truss.outputs.serviceability.ok, true);
  assert.equal(truss.outputs.cases[0].equilibrium.residual_Fx_kN, 0);
  assert.equal(truss.outputs.cases[0].equilibrium.residual_Fy_kN, 0);
  const case0 = truss.outputs.cases[0];
  const appliedFy = -2.64 * 6;
  const reactionFy = case0.reactions.reduce((sum, item) => sum + item.Fy_kN, 0);
  assert.ok(Math.abs(reactionFy + appliedFy) < 0.05);
  assert.equal(truss.safety_verified, false);

  const missingMembers = eng.designRoofTruss({ ...trussInput, members: undefined });
  assert.equal(missingMembers.status, 'requires_data');
  assert.ok(missingMembers.required_data.some((item) => item.includes('members.')));
  assert.ok(missingMembers.outputs.required_members.length === 4);

  const missingLoad = eng.designRoofTruss({ ...trussInput, dead_load_kN_m2: undefined });
  assert.equal(missingLoad.status, 'requires_data');
  assert.ok(missingLoad.required_data.includes('input.dead_load_kN_m2'));

  // Rangka sederhana: satu segitiga dengan beban puncak; cek keseimbangan & mekanisme.
  const triangle = eng.analyzeTruss2D({
    nodes: [
      { id: 'A', x_m: 0, y_m: 0 },
      { id: 'B', x_m: 4, y_m: 0 },
      { id: 'C', x_m: 2, y_m: 2 },
    ],
    elements: [
      { id: 'AB', node_i: 'A', node_j: 'B', A_m2: 0.001, E_kPa: 200000000 },
      { id: 'AC', node_i: 'A', node_j: 'C', A_m2: 0.001, E_kPa: 200000000 },
      { id: 'BC', node_i: 'B', node_j: 'C', A_m2: 0.001, E_kPa: 200000000 },
    ],
    supports: [
      { node_id: 'A', ux: true, uy: true },
      { node_id: 'B', uy: true },
    ],
    loads: [{ node_id: 'C', Fy_kN: -10 }],
  });
  assert.equal(triangle.status, 'completed');
  assert.ok(Math.abs(triangle.reactions.reduce((sum, item) => sum + item.Fy_kN, 0) - 10) < 1e-4);
  assert.ok(triangle.equilibrium.residual_Fy_kN === 0);

  const mechanism = eng.analyzeTruss2D({
    nodes: [{ id: 'A', x_m: 0, y_m: 0 }, { id: 'B', x_m: 2, y_m: 0 }],
    elements: [{ id: 'AB', node_i: 'A', node_j: 'B', A_m2: 0.001, E_kPa: 200000000 }],
    supports: [{ node_id: 'A', ux: true, uy: true }],
    loads: [{ node_id: 'B', Fy_kN: -10 }],
  });
  assert.equal(mechanism.status, 'invalid');
  assert.equal(mechanism.mechanism, true);
});

/* -------------------------- Beban & kombinasi SNI ------------------------- */

test('Load cases: kombinasi SNI 1727 tersedia/dilewati eksplisit, superposisi, dan envelope', () => {
  const available = eng.availableCombinations(['D', 'L']);
  assert.ok(available.usable.some((item) => item.id === '1.4D'));
  assert.ok(available.usable.some((item) => item.id === '1.2D+1.6L'));
  assert.ok(available.skipped.some((item) => item.id === '1.2D+1.0W+1.0L' && item.missing_cases.includes('W')));

  const nodal = eng.combineNodalLoadCases({
    D: { nodes: [{ node_id: 'N1', Fx_kN: 0, Fy_kN: -10 }], elements: [] },
    L: { nodes: [{ node_id: 'N1', Fx_kN: 0, Fy_kN: -5 }], elements: [] },
  }, { D: 1.2, L: 1.6 });
  assert.equal(nodal.length, 1);
  assert.ok(Math.abs(nodal[0].Fy_kN - (-20)) < 1e-9);

  const cases = {
    D: {
      results: {
        reactions: [{ node_id: 'N1', Fx_kN: -10, Fy_kN: 10, Mz_kN_m: 0 }],
        displacements: [{ node_id: 'N1', ux_m: 0.001, uy_m: 0, rz_rad: 0 }],
        element_forces: [{ element_id: 'E1', node_i: 'N1', node_j: 'N2', local_end_forces: [{ N_kN: 5, V_kN: 2, M_kN_m: 10 }, { N_kN: -5, V_kN: -2, M_kN_m: -10 }] }],
        equilibrium: { applied_Fx_kN: 10, applied_Fy_kN: -10, reaction_Fx_kN: -10, reaction_Fy_kN: 10, residual_Fx_kN: 0, residual_Fy_kN: 0 },
      },
    },
    L: {
      results: {
        reactions: [{ node_id: 'N1', Fx_kN: 0, Fy_kN: 20, Mz_kN_m: 0 }],
        displacements: [{ node_id: 'N1', ux_m: 0.002, uy_m: 0, rz_rad: 0 }],
        element_forces: [{ element_id: 'E1', node_i: 'N1', node_j: 'N2', local_end_forces: [{ N_kN: 0, V_kN: 1, M_kN_m: 5 }, { N_kN: 0, V_kN: -1, M_kN_m: -5 }] }],
        equilibrium: { applied_Fx_kN: 0, applied_Fy_kN: -20, reaction_Fx_kN: 0, reaction_Fy_kN: 20, residual_Fx_kN: 0, residual_Fy_kN: 0 },
      },
    },
  };
  const combo = eng.combineCaseResults(cases, { D: 1.2, L: 1.6 });
  assert.ok(Math.abs(combo.reactions[0].Fx_kN - (-12)) < 0.01);
  assert.ok(Math.abs(combo.reactions[0].Fy_kN - 44) < 0.01);
  assert.ok(Math.abs(combo.displacements[0].ux_m - 0.0044) < 1e-6);
  assert.ok(Math.abs(combo.element_forces[0].local_end_forces[0].M_kN_m - 20) < 0.01);

  const envelope = eng.envelopeResults({
    '1.4D': eng.combineCaseResults(cases, { D: 1.4 }),
    '1.2D+1.6L': combo,
  });
  assert.equal(envelope.element_forces[0].governing_combination, '1.2D+1.6L');
  assert.ok(envelope.element_forces[0].local_end_forces[0].governing_combination === '1.2D+1.6L');
  assert.ok(Math.abs(envelope.element_forces[0].local_end_forces[0].M_kN_m - 20) < 0.01);
});

/* ---------------------------- Koordinasi & pipeline ----------------------- */

test('Koordinasi arsitektur-struktur-MEP: konflik nyata, data MEP kurang, kapasitas listrik', () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const engineeringModel = eng.buildProjectEngineeringModel({ project, floors });
  const arch = buildBuildingModel({ project, floors });

  const generated = eng.analyzeCoordination({
    project, floors, architecturalModel: arch, engineeringModel,
  });
  assert.equal(generated.engine, 'coordination-engine');
  assert.equal(generated.conflicts.some((item) => item.code === 'COLUMN_OPENING_CONFLICT'), false);

  // Bukaan sintetis yang tepat menabrak kolom grid harus terdeteksi sebagai error.
  const col = engineeringModel.elements.columns[0];
  const gx = engineeringModel.grid.x.find((item) => item.id === col.grid_x).coordinate_m;
  const gy = engineeringModel.grid.y.find((item) => item.id === col.grid_y).coordinate_m;
  const conflictArch = {
    ...arch,
    floors: arch.floors.map((floor, index) => (index === 0 ? {
      ...floor,
      windows: [...floor.windows, {
        kind: 'window', orient: 'h', coord: gy, center: gx, width: 1.5,
        a: gx - 0.75, b: gx + 0.75, exterior: true, room: floor.rooms[0].key,
      }],
    } : floor)),
  };
  const withColumnConflict = eng.analyzeCoordination({
    project, floors, architecturalModel: conflictArch, engineeringModel,
  });
  assert.equal(withColumnConflict.engine, 'coordination-engine');
  assert.ok(withColumnConflict.conflicts.some((item) => item.code === 'COLUMN_OPENING_CONFLICT'));
  assert.equal(withColumnConflict.counts.error > 0, true);
  assert.ok(withColumnConflict.required_data.some((item) => item.includes('mep.electrical_points')));
  assert.equal(withColumnConflict.safety_verified, false);

  const floor1 = floors[0];
  const room = floor1.rooms[0];
  const dryRoom = floor1.rooms.find((item) => item.category === 'living');
  const pointInside = {
    id: 'E1', floor_index: 1, room_key: room.key,
    x_m: room.x + 0.2, y_m: room.y + 0.2, mounting_height_m: 1.2,
  };
  const mepComplete = {
    electrical_points: [
      pointInside,
      { id: 'E2', floor_index: 99, x_m: 1, y_m: 1, mounting_height_m: 1 },
      { id: 'E3', floor_index: 1, room_key: room.key, x_m: room.x + 0.3, y_m: room.y + 0.3, mounting_height_m: 10 },
    ],
    plumbing_fixtures: [
      { id: 'P1', floor_index: 1, room_key: 'tidak_ada' },
      { id: 'P2', floor_index: 1, room_key: dryRoom.key, type: 'toilet' },
    ],
    shafts: [
      { id: 'S1', floor_index: 1, x_m: 0, y_m: 0, width_m: 0.3, depth_m: 0.3 },
      { id: 'S2', floor_index: 1, x_m: 100, y_m: 0, width_m: 0.3, depth_m: 0.3 },
    ],
    electrical_load: { connected_load_kVA: 30, supply_capacity_kVA: 20 },
  };
  const withMep = eng.analyzeCoordination({
    project, floors, architecturalModel: arch, engineeringModel: null, mep: mepComplete,
    specifications: [{ category: 'material', item: 'Beton K-250', value: 'fc 25 MPa' }],
  });
  const codes = withMep.conflicts.map((item) => item.code);
  assert.ok(codes.includes('MEP_FLOOR_UNKNOWN'));
  assert.ok(codes.includes('MEP_ABOVE_CEILING'));
  assert.ok(codes.includes('MEP_ROOM_UNKNOWN'));
  assert.ok(codes.includes('WET_FIXTURE_OUTSIDE_WET_ROOM'));
  assert.ok(codes.includes('SHAFT_OUT_OF_BOUNDS'));
  assert.ok(codes.includes('ELECTRICAL_CAPACITY_EXCEEDED'));
  assert.equal(withMep.mep.electrical_load.ok, false);
  assert.equal(withMep.mep.electrical_load.utilization, 1.5);
  assert.equal(withMep.specifications.length, 1);
});

test('Pipeline: desain elemen, gambar kerja tersinkron, narasi opsional tidak dipercaya buta', async () => {
  const project = projectFixture();
  const floors = buildFloorPlans(project, 2);
  const model = eng.buildProjectEngineeringModel({
    project, floors,
    engineering: {
      materials: [{ id: 'C30', type: 'concrete', E_kPa: 25000000 }],
      sections: [{ id: 'B300', type: 'rectangular', material_id: 'C30', width_m: 0.3, depth_m: 0.3 }],
      assignments: { columns: 'B300', beams: 'B300' },
      supports: [{ level_id: 'L1', grid_x: 'A', ux: true, uy: true, rz: true }],
      loads: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -10 }] },
    },
  });
  const columnId = model.elements.columns[0].id;
  const fakeSolver = async () => ({
    success: true,
    status: 'completed',
    solver: { name: 'openseespy', version: 'stub-pipeline' },
    results: {
      reactions: model.elements.columns.map((_, index) => ({ node_id: `N${index}`, Fx_kN: 0, Fy_kN: 0, Mz_kN_m: 0 })),
      displacements: [],
      element_forces: [{
        element_id: columnId,
        node_i: 'N0',
        node_j: 'N1',
        local_end_forces: [
          { N_kN: -100, V_kN: 20, M_kN_m: 30 },
          { N_kN: -100, V_kN: -20, M_kN_m: -30 },
        ],
      }],
      equilibrium: { applied_Fx_kN: 0, applied_Fy_kN: 0, reaction_Fx_kN: 0, reaction_Fy_kN: 0, residual_Fx_kN: 0, residual_Fy_kN: 0 },
    },
    warnings: [],
    limitations: [],
  });

  const fakeLlm = {
    model: 'fake-qwen',
    async chat() {
      return {
        message: { content: 'Kolom dihitung dengan gaya 12345 kN dan aman.' },
        usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
      };
    },
  };

  const result = await eng.runEngineeringPipeline({
    project,
    floors,
    engineering: {
      materials: [{ id: 'C30', type: 'concrete', E_kPa: 25000000 }],
      sections: [{ id: 'B300', type: 'rectangular', material_id: 'C30', width_m: 0.3, depth_m: 0.3 }],
      assignments: { columns: 'B300', beams: 'B300' },
      supports: [{ level_id: 'L1', grid_x: 'A', ux: true, uy: true, rz: true }],
      loads: { nodes: [{ level_id: 'L2', grid_x: 'A', Fy_kN: -10 }] },
    },
    frame: { axis: 'x', line: '1' },
    members: [{
      element_id: columnId,
      kind: 'rc_column',
      inputs: {
        b_m: 0.35, h_m: 0.35, fc_kPa: 25000, fy_kPa: 420000,
        cover_m: 0.04, bar_diameter_mm: 19, tie_diameter_mm: 10,
        Lu_m: 3.5,
      },
    }],
    narrate: true,
    llm: fakeLlm,
    solverDeps: { analyzeFrameWithSolver: fakeSolver },
  });

  assert.equal(result.engine, 'engineering-pipeline');
  assert.equal(result.stage_status.analysis, 'completed');
  assert.equal(result.stage_status.design, 'calculated');
  assert.equal(result.design.status, 'calculated');
  assert.equal(result.design.members[0].status, 'calculated');
  assert.equal(result.design.members[0].source_element_id, columnId);
  assert.equal(result.design.members[0].demand_source, 'analysis_result.element_forces');
  assert.equal(result.design.members[0].safety_verified, false);
  assert.equal(result.stage_status.drawings, 'synchronized');
  assert.ok(result.drawings.sheet_count > 0);
  assert.equal(result.safety_verified, false);
  assert.equal(result.standard_compliance, 'not_certified');
  assert.equal(result.narration.status, 'ok');
  assert.equal(result.narration.source_of_truth, false);
  assert.equal(result.narration.verified_numbers, false);
  assert.ok(result.narration.unverified_numbers.includes('12345'));

  const failedNarration = await eng.explainEngineeringPipeline(result, {
    llm: { model: 'fake', async chat() { throw new Error('AI mati'); } },
  });
  assert.equal(failedNarration.status, 'failed');
  assert.equal(failedNarration.narration, null);

  const designOnly = await eng.runEngineeringPipeline({
    project,
    floors,
    designElements: [{ kind: 'steel_beam', inputs: {} }],
  });
  assert.equal(designOnly.stage_status.analysis, 'not_run');
  assert.equal(designOnly.design.members[0].status, 'requires_data');
  assert.equal(designOnly.safety_verified, false);
});

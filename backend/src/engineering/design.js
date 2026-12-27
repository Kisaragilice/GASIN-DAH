/**
 * Design Engine foundation — sengaja DIPISAH dari analisis struktur.
 *
 * Hasil solver (reaksi, perpindahan, gaya elemen) hanyalah input bagi tahap
 * desain. Modul desain belum diimplementasikan pada tahap ini; katalog di
 * bawah mencatat data yang nanti wajib tersedia agar tidak ada parameter
 * standar/tulangan yang dikarang diam-diam.
 */
import { EngineeringError } from './errors.js';

export const DESIGN_SEPARATION_NOTE = 'Analisis struktur (OpenSeesPy) terpisah dari desain elemen. Hasil solver tidak otomatis menjadi desain tulangan/profil yang memenuhi SNI.';

const DESIGN_MODULES = [
  {
    id: 'rc.beam.flexure',
    domain: 'beton_bertulang',
    title: 'Balok beton bertulang — lentur',
    status: 'not_implemented',
    required_solver_outputs: ['M_kN_m per kombinasi beban'],
    required_inputs: ['dimensi b/h', 'mutu beton f\'c', 'mutu baja fy', 'selimut beton', 'kombinasi beban desain'],
    standard_reference: 'SNI 2847 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'rc.beam.shear',
    domain: 'beton_bertulang',
    title: 'Balok beton bertulang — geser/torsi',
    status: 'not_implemented',
    required_solver_outputs: ['V_kN dan T_kN_m per kombinasi beban'],
    required_inputs: ['dimensi b/h', 'f\'c', 'fy', 'selimut beton', 'kombinasi beban desain'],
    standard_reference: 'SNI 2847 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'rc.column.axial_flexure',
    domain: 'beton_bertulang',
    title: 'Kolom beton bertulang — aksial + lentur',
    status: 'not_implemented',
    required_solver_outputs: ['P_kN, M_kN_m, V_kN per kombinasi beban'],
    required_inputs: ['dimensi b/h', 'f\'c', 'fy', 'selimut beton', 'panjang tak terkekang', 'kombinasi beban desain'],
    standard_reference: 'SNI 2847 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'rc.slab.flexure',
    domain: 'beton_bertulang',
    title: 'Pelat beton bertulang',
    status: 'not_implemented',
    required_solver_outputs: ['momen pelat per arah (butuh model pelat/3D)'],
    required_inputs: ['tebal pelat', 'f\'c', 'fy', 'selimut beton', 'beban terfaktor', 'kondisi tumpuan'],
    standard_reference: 'SNI 2847 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'foundation.shallow',
    domain: 'fondasi',
    title: 'Fondasi dangkal (telapak/sumuran)',
    status: 'not_implemented',
    required_solver_outputs: ['reaksi dasar P_kN, V_kN, M_kN_m per kombinasi beban'],
    required_inputs: ['daya dukung tanah izin/desain', 'dimensi & kedalaman fondasi', 'mutu beton/baja', 'kombinasi beban'],
    standard_reference: 'SNI 8460/SNI 2847 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'foundation.deep',
    domain: 'fondasi',
    title: 'Fondasi dalam (tiang/pancang)',
    status: 'not_implemented',
    required_solver_outputs: ['reaksi dasar dan kombinasi gaya'],
    required_inputs: ['data tanah/boring', 'kapasitas tiang', 'dimensi & jumlah tiang', 'mutu material'],
    standard_reference: 'SNI 8460 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'steel.beam',
    domain: 'baja',
    title: 'Balok baja — lentur/geser',
    status: 'not_implemented',
    required_solver_outputs: ['M_kN_m, V_kN per kombinasi beban'],
    required_inputs: ['profil baja', 'fy/fu', 'panjang tak terkekang', 'kombinasi beban desain'],
    standard_reference: 'SNI 1729 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'steel.column',
    domain: 'baja',
    title: 'Kolom baja — tekan + lentur',
    status: 'not_implemented',
    required_solver_outputs: ['P_kN, M_kN_m per kombinasi beban'],
    required_inputs: ['profil baja', 'fy', 'panjang efektif (K)', 'kondisi tumpuan', 'kombinasi beban desain'],
    standard_reference: 'SNI 1729 (belum diimplementasikan/diverifikasi)',
  },
  {
    id: 'steel.connection',
    domain: 'baja',
    title: 'Sambungan baja',
    status: 'not_implemented',
    required_solver_outputs: ['gaya sambungan per kombinasi beban'],
    required_inputs: ['jenis sambungan', 'baut/las', 'mutu baja', 'gaya desain'],
    standard_reference: 'SNI 1729 (belum diimplementasikan/diverifikasi)',
  },
];

export function getDesignCapabilities() {
  return {
    separation_of_analysis_and_design: true,
    implemented: [],
    modules: DESIGN_MODULES.map((item) => ({ ...item })),
    note: DESIGN_SEPARATION_NOTE,
  };
}

export function requestDesign(kind) {
  const module = DESIGN_MODULES.find((item) => item.id === kind);
  if (!module) {
    throw new EngineeringError(404, 'UNKNOWN_DESIGN_MODULE', `Modul desain tidak dikenal: ${kind}`, {
      available: DESIGN_MODULES.map((item) => item.id),
    });
  }
  throw new EngineeringError(501, 'DESIGN_NOT_IMPLEMENTED', `Desain '${kind}' belum diimplementasikan pada tahap ini.`, {
    module: module.id,
    required_solver_outputs: module.required_solver_outputs,
    required_inputs: module.required_inputs,
    standard_reference: module.standard_reference,
    note: DESIGN_SEPARATION_NOTE,
  });
}

export function listDesignModules() {
  return DESIGN_MODULES.map((item) => ({ ...item }));
}

export function buildDesignRecord(designResult = null) {
  return {
    status: designResult ? designResult.status : 'not_performed',
    implemented: false,
    separate_from_analysis: true,
    safety_verified: false,
    standard_compliance: 'not_evaluated',
    note: DESIGN_SEPARATION_NOTE,
  };
}

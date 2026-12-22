/**
 * Fase 4 — Compatibility layer.
 *
 * Menjembatani empat specialist Fase 4 ke kontrak agen lama yang masih dipakai
 * orkestrator (`AGENTS`), `routes/misc.js` (`/api/meta/agents`), dan
 * `routes/projects.js` (`computeCostEstimate`, `computeOptimization`).
 *
 * Yang dipertahankan: nama agen, urutan, `ctx.facts` (house/cost/optimization/qa),
 * field yang dibaca frontend (`total_estimate`, `breakdown`, `zonations`,
 * `potential_savings`, `compliance_status`, `quality_score`, ...).
 *
 * Yang DIHAPUS: jalur LLM mengarang angka. Agen lama sekarang memakai data
 * deterministik dari `specialists/`, dan LLM hanya menjelaskan.
 */
import { runHousePlanning, computeHousePlanning } from './house-planning.js';
import { runCostEstimation, computeCostEstimation } from './cost-estimation.js';
import { runBudgetOptimization, computeBudgetOptimization } from './budget-optimization.js';
import { runQualityAssurance, computeQualityAssurance } from './quality-assurance.js';
import { SPECIALIST_STATUS } from './runtime.js';
import { listWorkCatalog, findWorkByWbs, resolveCostParameters } from './knowledge.js';
import { toPlanningRooms } from '../../planning/prompt-to-form.js';
import { describeIssues, summarizeIssueCodes } from '../../construction/issue-guide.js';

const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

function projectInputs(project) {
  const land = project.land_info || {};
  const building = project.building_requirements || {};
  const landArea = Number(land.area) || (Number(land.length) * Number(land.width)) || 120;
  const floors = Math.max(1, Number(building.floors) || 1);
  return {
    land,
    building,
    landArea,
    floors,
    bedrooms: Math.max(1, Number(building.bedrooms) || 3),
    bathrooms: Math.max(1, Number(building.bathrooms) || 2),
    occupants: Math.max(1, Number(building.occupants) || 4),
    buildingType: building.building_type || null,
    priorities: Array.isArray(building.priorities) ? building.priorities : [],
    qualityMix: building.quality_mix || null,
    timelineEnabled: building.timeline_enabled !== false,
    style: building.style || 'Minimalis',
    quality: building.quality || 'standar',
    location: project.location || land.location || 'lokasi proyek',
    budgetLimit: Number(project.budget_limit) || 0,
  };
}

/**
 * Data proyek untuk take-off RAB.
 *
 * Tanpa ini, RAB proyek 1 lantai 80 m2 dan ruko 4 lantai menghasilkan total
 * yang sama, karena `computeCostEstimation({})` memakai volume RAB referensi.
 * Luas bangunan diambil dari override (hasil analisis) atau diturunkan dari
 * lahan × lantai; `null` berarti luas tidak diketahui.
 */
export function projectTakeoffInput(project, buildingAreaOverride = null) {
  const inputs = projectInputs(project);
  const area = Number(buildingAreaOverride) > 0 ? Number(buildingAreaOverride) : null;
  if (!area) return null;
  const rooms = Array.isArray(inputs.building.rooms) ? inputs.building.rooms : null;
  return {
    building_area: round(area, 2),
    floors: inputs.floors,
    land_area: inputs.landArea,
    ...(Number(inputs.land.length) > 0 && Number(inputs.land.width) > 0
      ? { length: Number(inputs.land.length), width: Number(inputs.land.width) }
      : {}),
    bathrooms: inputs.bathrooms,
    ...(rooms && rooms.length > 0
      ? {
        rooms: rooms.map((room) => ({
          type: String(room.type || room.key || 'ruang'),
          count: Math.max(1, Number(room.count) || 1),
          ...(Number(room.area) > 0 ? { area: Number(room.area) } : {}),
        })),
      }
      : {}),
    ...(Number(inputs.building.ceiling_height_m) > 0
      ? { ceiling_height: Number(inputs.building.ceiling_height_m) }
      : {}),
    ...(inputs.qualityMix && typeof inputs.qualityMix === 'object'
      ? { quality_mix: inputs.qualityMix }
      : {}),
  };
}

/**
 * Sumber `knowledge.db` untuk jalur lama. Orkestrator tidak menyediakannya,
 * jadi dibuka lewat knowledge engine singleton.
 */
let knowledgeDbPromise = null;
let knowledgeDbError = null;
async function getKnowledgeDb() {
  if (knowledgeDbPromise) return knowledgeDbPromise;
  knowledgeDbPromise = (async () => {
    const { getKnowledgeEngine } = await import('../../knowledge/retrieve.js');
    const engine = await getKnowledgeEngine();
    return engine.db || null;
  })().catch((error) => {
    // Jangan menelan penyebabnya: specialist akan melaporkan `unavailable`
    // dan pesan aslinya dibutuhkan untuk diagnosis.
    knowledgeDbError = error;
    return null;
  });
  return knowledgeDbPromise;
}

/* ------------------------------------------------------------------ */
/* 1. House Planning                                                   */
/* ------------------------------------------------------------------ */

/**
 * Bentuk hasil specialist -> bentuk lama yang dibaca UI:
 * `zonations[]`, `building_area`, `feasibility`, `recommendations`, `phases`.
 */
export function toLegacyHousePlan(envelope, { landArea, floors, location }) {
  const result = envelope.result || {};
  const rooms = Array.isArray(result.rooms) ? result.rooms : [];
  const netArea = Number(result.net_area) || 0;
  const buildingArea = Number(result.building_area) || 0;

  // Zona dibentuk dari hasil specialist (bukan preset tetap).
  const zones = Array.isArray(result.zones) ? result.zones : [];
  const zonations = zones.map((zone, index) => {
    const zoneRooms = rooms.filter((room) => zone.rooms.includes(room.name));
    const zoneArea = zoneRooms.reduce((sum, room) => sum + (Number(room.subtotal_area) || 0), 0);
    return {
      id: zone.id,
      name: zone.name,
      area: `${round(zoneArea, 1)} m2 (bersih)`,
      building_area: round(zoneArea * 1.15, 1),
      footprint_area: round((zoneArea * 1.15) / floors, 1),
      rooms: zone.rooms,
      suitability: null,
      pros: zoneRooms.map((room) => `${room.name}: ${room.area} m2`),
      cons: [],
      basis: 'pembagian zona dari program ruang, bukan penilaian arsitektur',
      recommended: index === 0,
    };
  });

  const feasibility = result.land
    ? {
      status: result.land.footprint_to_land_ratio > 1
        ? 'INFEASIBLE'
        : (result.land.footprint_to_land_ratio > 0.6 ? 'NEEDS_REVIEW' : 'FEASIBLE_BY_AREA'),
      kdb: result.land.footprint_to_land_ratio,
      kdb_limit: result.land.kdb_limit,
      footprint_area: result.land.footprint_area,
      land_area: result.land.area,
      note: result.land.kdb_limit_note,
    }
    : {
      status: 'UNKNOWN',
      kdb: null,
      note: 'Luas lahan belum tersedia.',
    };

  return {
    agent: 'house_planning',
    status: envelope.status,
    land_area: landArea ?? null,
    building_area: buildingArea,
    net_area: netArea,
    floors,
    location,
    rooms,
    zonations,
    recommended_zone_id: zonations[0]?.id || null,
    feasibility,
    relationships: result.relationships || [],
    phases: ['persiapan', 'struktur', 'fasing', 'finishing'],
    recommendations: [
      ...(envelope.next_actions || []),
      ...rooms.map((room) => `${room.name}: ${room.area} m2 (${room.area_basis})`),
    ],
    assumptions: envelope.assumptions,
    missing_information: envelope.missing_information,
    warnings: envelope.warnings,
    sources: envelope.sources,
    // Ringkasan specialist tetap tersedia untuk UI yang ingin menampilkannya.
    specialist: {
      status: envelope.status,
      summary: envelope.summary,
      narration: envelope.narration,
      llm: envelope.llm,
      calculations: envelope.calculations,
    },
    confidence: envelope.status === SPECIALIST_STATUS.COMPLETE ? 0.9
      : (envelope.status === SPECIALIST_STATUS.PARTIAL ? 0.6 : 0.2),
  };
}

async function housePlanningAgent(ctx) {
  const inputs = projectInputs(ctx.project);
  const db = await getKnowledgeDb();
  const envelope = await runHousePlanning({
    input: {
      occupants: inputs.occupants,
      land: inputs.land.length || inputs.land.width || inputs.land.area
        ? {
          ...(Number(inputs.land.length) > 0 ? { length: Number(inputs.land.length) } : {}),
          ...(Number(inputs.land.width) > 0 ? { width: Number(inputs.land.width) } : {}),
          ...(Number(inputs.land.area) > 0 ? { area: Number(inputs.land.area) } : {}),
        }
        : undefined,
      floors: inputs.floors,
      // Ruang dari form pengguna dipakai apa adanya; bila kosong, specialist
      // menurunkan program ruang sendiri dan menandainya sebagai asumsi.
      rooms: toPlanningRooms(inputs.building.rooms),
    },
    db,
    narrate: false,
  });
  return toLegacyHousePlan(envelope, {
    landArea: inputs.landArea,
    floors: inputs.floors,
    location: inputs.location,
  });
}

/* ------------------------------------------------------------------ */
/* 2. Cost Estimation                                                  */
/* ------------------------------------------------------------------ */

/**
 * Bentuk specialist -> bentuk lama: `total_estimate`, `breakdown{}` dengan kunci
 * yang dibaca UI, `items[]`.
 *
 * `breakdown` kini memakai bagian pekerjaan dari sumber (bukan kategori
 * karangan seperti "mep"/"kontingensi"). Kunci lama tetap ada agar UI tidak
 * rusak, tetapi nilainya `null` bila sumber memang tidak memisahkannya.
 */
export function toLegacyCostEstimate(envelope) {
  const result = envelope.result || {};
  const bySection = result.by_section || [];
  const lines = Array.isArray(result.lines) ? result.lines : [];

  // `kontingensi` TIDAK ada di struktur sumber, jadi tetap null: bukan nol,
  // dan bukan angka karangan 8% seperti pada implementasi sebelumnya.
  const breakdown = { struktur: null, finishing: null, atap: null, mep: null, kontingensi: null };
  const sectionTotals = {};
  for (const entry of bySection) {
    const section = entry.section || {};
    const label = typeof section === 'string' ? section : (section.name || section.code || 'Lainnya');
    sectionTotals[label] = round(Number(entry.subtotal) || 0, 2);
  }
  // Petakan bagian sumber ke kunci lama HANYA bila namanya benar-benar cocok.
  // Bagian yang tidak masuk kategori mana pun tetap terhitung di total, dan
  // terlihat utuh di `breakdown_by_source_section`.
  const normalize = (text) => String(text || '').toLowerCase();
  for (const [label, total] of Object.entries(sectionTotals)) {
    const name = normalize(label);
    if (name.includes('struktural') || name.includes('struktur') || name.includes('pondasi')) {
      breakdown.struktur = (breakdown.struktur || 0) + total;
    } else if (name.includes('finishing') || name.includes('dinding') || name.includes('lantai')
      || name.includes('plafond') || name.includes('pintu')) {
      breakdown.finishing = (breakdown.finishing || 0) + total;
    } else if (name.includes('atap')) {
      breakdown.atap = (breakdown.atap || 0) + total;
    } else if (name.includes('listrik') || name.includes('sanitasi')) {
      breakdown.mep = (breakdown.mep || 0) + total;
    }
  }

  const items = lines
    .filter((line) => line.total !== null && line.total !== undefined)
    .map((line) => ({
      item: line.name || line.wbs_code,
      category: line.wbs_code ? `wbs_${String(line.wbs_code).split('.')[0]}` : null,
      quantity: line.volume,
      unit: line.unit,
      unit_price: line.unit_price,
      total: line.total,
      source: 'AHSP + harga dasar proyek referensi',
    }));

  // Baris lengkap (termasuk unavailable/partial) untuk export Excel dan tabel
  // detail RAB. `trace` per komponen tidak ikut disimpan agar ukuran JSON
  // analysis_results tidak membengkak; ringkasan komponen kurang sudah cukup.
  const fullLines = lines.map((line) => ({
    wbs_code: line.wbs_code ?? null,
    work_code: line.work_code ?? null,
    name: line.name ?? null,
    volume: line.volume ?? null,
    unit: line.unit ?? null,
    volume_basis: line.volume_basis ?? null,
    volume_formula: line.volume_formula ?? null,
    unit_price: line.unit_price ?? null,
    total: line.total ?? null,
    status: line.status ?? null,
    issues: Array.isArray(line.issues) ? line.issues : [],
    // Terjemahan kode temuan untuk UI/export: label, penjelasan, solusi.
    issue_details: describeIssues(line.issues),
    partial_reason: line.partial_reason ?? null,
    missing_price_count: line.missing_price_count ?? 0,
    missing_components: Array.isArray(line.missing_components) ? line.missing_components : [],
    price_status: line.price_status ?? 'unknown',
    price_year: line.price_year ?? null,
    source_variance: line.source_variance ?? null,
  }));

  return {
    agent: 'cost_estimation',
    status: envelope.status,
    // Luas bangunan yang dipakai take-off. Sebelumnya field ini hanya terisi
    // bila pemanggil memberi override, sehingga UI menampilkan 0 m2.
    building_area: result.takeoff?.building_area ?? null,
    total_estimate: result.grand_total ?? result.total ?? null,
    subtotal_calculated: result.subtotal_calculated ?? null,
    breakdown,
    breakdown_by_source_section: sectionTotals,
    items,
    lines: fullLines,
    documents: result.documents ?? [],
    documents_summary: result.documents_summary ?? null,
    unresolved: result.unresolved ?? [],
    catalog_size: result.catalog_size ?? null,
    source_inconsistent: result.source_inconsistent ?? 0,
    tax_rate: result.tax_rate ?? null,
    overhead_rate: result.overhead_rate_in_unit_price ?? null,
    price_status: 'unknown',
    price_year: null,
    price_note: 'Harga proyek referensi; tahun berlaku tidak tercatat, bukan harga pasar terkini.',
    counts: result.counts ?? null,
    // Dari mana volume berasal. `project_takeoff` = RAB milik proyek ini;
    // `reference_catalog` = volume RAB gedung sekolah referensi (total tidak
    // bergantung pada proyek pengguna).
    volume_source: result.volume_source ?? null,
    takeoff: result.takeoff ?? null,
    // Rekap harga satuan dasar (bahan/upah/alat) dari komponen AHSP; dipakai
    // sheet "Rekap Harga Dasar" dan panel rekap di UI. Angka dari calculator.
    basic_prices: result.basic_prices ?? null,
    // Ringkasan kode temuan beserta arti & solusinya (untuk UI/export).
    issue_summary: summarizeIssueCodes(fullLines),
    assumptions: envelope.assumptions,
    missing_information: envelope.missing_information,
    warnings: envelope.warnings,
    sources: envelope.sources,
    specialist: {
      status: envelope.status,
      summary: envelope.summary,
      narration: envelope.narration,
      llm: envelope.llm,
      calculations: envelope.calculations,
    },
    confidence: envelope.status === SPECIALIST_STATUS.COMPLETE ? 0.85
      : (envelope.status === SPECIALIST_STATUS.PARTIAL ? 0.55 : 0.15),
  };
}

/**
 * Ekspor lama: `computeCostEstimate(project, callTool, buildingAreaOverride)`.
 * `callTool` dipertahankan di signature agar pemanggil lama tidak berubah, tapi
 * tidak lagi dipakai untuk menghitung: angka dari `construction/`.
 */
export async function computeCostEstimate(project, callTool, buildingAreaOverride) {
  void callTool; // sengaja tidak dipakai: angka tidak lagi dari kalkulator seed
  const db = await getKnowledgeDb();
  const takeoff = projectTakeoffInput(project, buildingAreaOverride);
  const envelope = await computeCostEstimation(
    takeoff ? { project: takeoff } : {},
    { db },
  );

  const legacy = toLegacyCostEstimate(envelope);
  if (Number(buildingAreaOverride) > 0) {
    legacy.building_area = Number(buildingAreaOverride);
  }
  return legacy;
}

async function costEstimationAgent(ctx) {
  // Luas bangunan diambil dari hasil House Planning pada analisis yang sama
  // (`ctx.facts.house.building_area`), supaya RAB memakai volume proyek.
  const area = Number(ctx?.facts?.house?.building_area) || null;
  const takeoff = ctx?.project ? projectTakeoffInput(ctx.project, area) : null;
  const documents = Array.isArray(ctx?.documents) && ctx.documents.length > 0
    ? ctx.documents
    : undefined;
  const envelope = await computeCostEstimation(
    {
      apply_tax: false,
      ...(takeoff ? { project: takeoff } : {}),
      ...(documents ? { documents } : {}),
    },
    { db: await getKnowledgeDb() },
  );
  return toLegacyCostEstimate(envelope);
}

/* ------------------------------------------------------------------ */
/* 3. Budget Optimization                                              */
/* ------------------------------------------------------------------ */

/**
 * Bentuk specialist -> bentuk lama: `potential_savings`, `savings_pct`,
 * `suggestions[].{area,original,optimized,savings,reason}`.
 *
 * `suggestions` sekarang HANYA berisi skenario yang terhitung. Bila belum ada
 * skenario, daftar kosong dan `potential_savings: null` — bukan nol.
 */
export function toLegacyOptimization(envelope) {
  const result = envelope.result || {};
  const scenarios = Array.isArray(result.scenarios) ? result.scenarios : [];

  const suggestions = scenarios
    .filter((item) => typeof item.savings === 'number' && item.savings > 0)
    .map((item) => ({
      area: item.name || item.wbs_code,
      original: item.changes?.volume
        ? `volume ${item.changes.volume.from} ${item.unit || ''}`.trim()
        : (item.baseline_total !== null ? `biaya Rp${item.baseline_total}` : 'baseline'),
      optimized: item.changes?.volume
        ? `volume ${item.changes.volume.to} ${item.unit || ''}`.trim()
        : (item.scenario_total !== null ? `biaya Rp${item.scenario_total}` : 'skenario'),
      savings: item.savings,
      reason: item.reason,
      validated: item.validated,
      note: item.validated_note,
    }));

  const computed = result.total_savings_computed;
  const baselineTotal = result.baseline?.total ?? null;

  return {
    agent: 'budget_optimization',
    status: envelope.status,
    potential_savings: typeof computed === 'number' ? Math.max(0, computed) : null,
    savings_pct: typeof computed === 'number' && baselineTotal
      ? round((Math.max(0, computed) / baselineTotal) * 100, 2)
      : null,
    savings_validated: false,
    savings_note: 'Angka dari selisih perhitungan tool; kesetaraan teknis belum tervalidasi.',
    suggestions,
    scenarios,
    top_contributors: result.top_contributors || [],
    alternative_candidates: result.alternative_candidates || [],
    baseline: result.baseline || null,
    budget: result.budget || null,
    supplier_comparison: [],
    assumptions: envelope.assumptions,
    missing_information: envelope.missing_information,
    warnings: envelope.warnings,
    sources: envelope.sources,
    specialist: {
      status: envelope.status,
      summary: envelope.summary,
      narration: envelope.narration,
      llm: envelope.llm,
      calculations: envelope.calculations,
    },
    confidence: envelope.status === SPECIALIST_STATUS.COMPLETE ? 0.8
      : (envelope.status === SPECIALIST_STATUS.PARTIAL ? 0.5 : 0.15),
  };
}

/**
 * Ekspor lama: `computeOptimization(project, rab, callTool)`.
 * `rab` lama tidak lagi dipakai sebagai dasar angka; baseline dihitung ulang
 * dari katalog supaya hanya ada satu jalur perhitungan.
 */
export async function computeOptimization(project, rab, callTool) {
  void callTool;
  void rab;
  const db = await getKnowledgeDb();
  const envelope = await computeBudgetOptimization({}, { db });
  return toLegacyOptimization(envelope);
}

async function budgetOptimizationAgent(ctx) {
  const db = await getKnowledgeDb();
  const envelope = await computeBudgetOptimization({}, { db });
  return toLegacyOptimization(envelope);
}

/* ------------------------------------------------------------------ */
/* 4. Quality Assurance                                               */
/* ------------------------------------------------------------------ */

export function toLegacyQa(envelope) {
  const result = envelope.result || {};
  const findings = Array.isArray(result.findings) ? result.findings : [];
  const counts = result.findings_by_severity || {};

  // Petakan severity Fase 4 -> format lama yang dibaca UI (lowercase).
  const issues = findings.map((finding) => ({
    code: finding.code,
    severity: String(finding.severity || '').toLowerCase(),
    risk: finding.risk || null,
    message: finding.message,
    recommendation: finding.recommendation || null,
    user_action: finding.user_action || null,
    evidence: finding.evidence,
    category: finding.category,
  }));

  // UI lama memakai `compliance_status`; nilai ini HANYA soal konsistensi data,
  // bukan kepatuhan regulasi (yang tidak dinilai).
  const compliance_status = counts.Critical > 0 ? 'FAILED'
    : (counts.High > 0 ? 'NEEDS_REVIEW' : 'NO_BLOCKING_FINDINGS');

  return {
    agent: 'quality_assurance',
    status: envelope.status,
    compliance_status,
    compliance_scope: 'konsistensi data RAB; kepatuhan regulasi TIDAK dinilai',
    quality_score: counts.Critical > 0 ? 0.3 : (counts.High > 0 ? 0.6 : 0.85),
    issues,
    checks: [
      { name: 'Konsistensi volume x harga', findings: findings.filter((f) => f.code === 'TOTAL_CELL_MISMATCH').length },
      { name: 'Skala volume/harga', findings: findings.filter((f) => f.code === 'VOLUME_PRICE_SCALE_MISMATCH').length },
      { name: 'Kelengkapan analisis', findings: findings.filter((f) => f.code === 'WORK_INCOMPLETE_ANALYSIS').length },
      { name: 'Keterlacakan AHSP', findings: findings.filter((f) => f.code === 'AHSP_REFERENCE_MISSING').length },
    ],
    risks: findings
      .filter((f) => ['Critical', 'High'].includes(f.severity))
      .map((f) => ({
        code: f.code,
        level: String(f.severity).toLowerCase(),
        risk: f.risk || f.message,
        message: f.message,
        mitigation: f.recommendation || 'Tinjau bukti temuan dan perbaiki data sumber.',
        user_action: f.user_action || null,
      })),
    recommendations: [
      ...(envelope.next_actions || []),
      'Keamanan struktur dan kepatuhan regulasi tidak dinilai; diperlukan review tenaga ahli.',
    ],
    findings_by_severity: counts,
    documents: result.documents ?? [],
    claims: result.claims ?? [],
    checked_rows: result.checked_rows ?? null,
    not_assessed: result.not_assessed || [],
    assumptions: envelope.assumptions,
    missing_information: envelope.missing_information,
    warnings: envelope.warnings,
    sources: envelope.sources,
    specialist: {
      status: envelope.status,
      summary: envelope.summary,
      narration: envelope.narration,
      llm: envelope.llm,
      calculations: envelope.calculations,
    },
    confidence: envelope.status === SPECIALIST_STATUS.COMPLETE ? 0.75
      : (envelope.status === SPECIALIST_STATUS.PARTIAL ? 0.5 : 0.15),
  };
}

async function qualityAssuranceAgent(ctx) {
  const inputs = projectInputs(ctx.project);
  const documents = Array.isArray(ctx?.documents) && ctx.documents.length > 0
    ? ctx.documents
    : undefined;
  const costLines = Array.isArray(ctx?.facts?.cost?.lines) ? ctx.facts.cost.lines : [];
  const claims = costLines.length > 0
    ? costLines.slice(0, 50).map((line) => ({
      wbs_code: line.wbs_code,
      name: line.name,
      volume: line.volume,
      unit: line.unit,
      unit_price: line.unit_price,
      total: line.total,
      status: line.status,
      issues: line.issues,
      missing_price_count: line.missing_price_count,
      missing_components: line.missing_components,
      volume_basis: line.volume_basis,
      source: 'project_takeoff',
    }))
    : undefined;
  const envelope = await computeQualityAssurance({
    planning: {
      building_area: ctx.facts?.house?.building_area,
      land_area: inputs.landArea,
      floors: inputs.floors,
      rooms: ctx.facts?.house?.rooms,
    },
    budget_limit: inputs.budgetLimit || undefined,
    ...(documents ? { documents } : {}),
    ...(claims ? { claims } : {}),
  }, { db: await getKnowledgeDb() });
  return toLegacyQa(envelope);
}

/* ------------------------------------------------------------------ */
/* Definisi agen (kontrak lama dipertahankan)                          */
/* ------------------------------------------------------------------ */

const JSON_RULE = 'Balas HANYA dengan satu objek JSON valid tanpa markdown, tanpa penjelasan di luar JSON.';

/**
 * System prompt agen lama.
 *
 * PENTING: prompt TIDAK LAGI meminta model menghitung atau mengarang angka.
 * Model hanya menarasikan fakta yang sudah dihitung sistem.
 */
export const AGENTS = [
  {
    name: 'house_planning',
    label: 'House Planning Agent',
    description: 'Menyusun program ruang, kebutuhan luas, zona, dan kelayakan tapak dari data proyek.',
    tools: [],
    systemPrompt: `Anda adalah House Planning Agent untuk proyek rumah di Indonesia.
Program ruang, luas, zona, dan kelayakan tapak SUDAH dihitung sistem dan diberikan sebagai fakta.
Anda hanya menjelaskan hasil itu: jangan menghitung ulang luas, jangan mengarang standar teknis atau regulasi.
${JSON_RULE}`,
    fallback: housePlanningAgent,
  },
  {
    name: 'cost_estimation',
    label: 'Cost Estimation Agent',
    description: 'Menyusun RAB dari koefisien AHSP dan harga dasar, dengan status kelengkapan.',
    tools: [],
    systemPrompt: `Anda adalah Cost Estimation Agent.
RAB, harga satuan AHSP, dan total SUDAH dihitung sistem lewat construction tools dan diberikan sebagai fakta.
Anda hanya menjelaskan rincian biaya dan sumbernya.
Jangan menghitung, menaksir, membulatkan ulang, atau mengarang harga/koefisien/persentase.
Jika sebuah nilai tidak tersedia, katakan tidak tersedia.
${JSON_RULE}`,
    fallback: costEstimationAgent,
  },
  {
    name: 'budget_optimization',
    label: 'Budget Optimization Agent',
    description: 'Menghitung dampak skenario alternatif terhadap biaya dan menandai yang belum tervalidasi.',
    tools: [],
    systemPrompt: `Anda adalah Budget Optimization Agent.
Baseline dan skenario SUDAH dihitung sistem. Anda hanya menjelaskan dampak dan risikonya.
Jangan menghitung penghematan sendiri. Bedakan penghematan terhitung dari yang belum tervalidasi teknis.
${JSON_RULE}`,
    fallback: budgetOptimizationAgent,
  },
  {
    name: 'quality_assurance',
    label: 'Quality Assurance Agent',
    description: 'Memeriksa konsistensi data, keterlacakan sumber, dan kelengkapan perhitungan.',
    tools: [],
    systemPrompt: `Anda adalah Quality Assurance Agent.
Temuan SUDAH dihasilkan sistem beserta buktinya. Anda hanya menjelaskan temuan.
Jangan menyatakan bangunan aman secara struktural dan jangan menyatakan kepatuhan regulasi tanpa referensi.
${JSON_RULE}`,
    fallback: qualityAssuranceAgent,
  },
];

export function getAgent(name) {
  return AGENTS.find((agent) => agent.name === name);
}

/** Tidak ada tool yang diberikan ke LLM: angka tidak boleh dari loop tool. */
export function agentTools(agent) {
  void agent;
  return [];
}

export function buildAgentUserPrompt(agent, ctx) {
  const inputs = projectInputs(ctx.project);
  return JSON.stringify({
    project: {
      id: ctx.project.id,
      name: ctx.project.name,
      location: inputs.location,
      budget_limit: inputs.budgetLimit,
      land_info: inputs.land,
      building_requirements: inputs.building,
    },
    // Fakta hasil tool, bukan instruksi menghitung.
    calculated_facts: ctx.facts,
    instruction: `Jelaskan hasil ${agent.label} berdasarkan calculated_facts. Jangan mengubah atau menambah angka.`,
  });
}

export { projectInputs, listWorkCatalog, findWorkByWbs, resolveCostParameters };

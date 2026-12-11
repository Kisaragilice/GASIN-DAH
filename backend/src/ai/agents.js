import { TOOLS } from './tools.js';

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
    style: building.style || 'Minimalis',
    quality: building.quality || 'standar',
    location: project.location || land.location || 'lokasi proyek',
    budgetLimit: Number(project.budget_limit) || 0,
  };
}

/* ------------------------------------------------------------------ */
/* Deterministic fallbacks                                             */
/* ------------------------------------------------------------------ */

async function housePlanningFallback(ctx) {
  const { land, landArea, floors, bedrooms, bathrooms, style, location } = projectInputs(ctx.project);
  const length = Number(land.length) || Math.sqrt(landArea * 1.2);
  const width = Number(land.width) || landArea / length;

  const area = await ctx.callTool('calculateArea', { length, width });
  const footprint = Math.min(landArea * 0.6, landArea * 0.55);
  const zoning = await ctx.callTool('checkZoningRules', {
    land_area: area.area,
    footprint_area: footprint,
    floors,
    location,
  });
  const layout = await ctx.callTool('generateLayout', {
    land_area: area.area,
    floors,
    bedrooms,
    bathrooms,
    style,
  });
  const recommended = layout.alternatives.find((alt) => alt.id === layout.recommended_id) || layout.alternatives[0];
  const optimization = await ctx.callTool('optimizeSpace', { layout: recommended });

  return {
    agent: 'house_planning',
    land_area: area.area,
    building_area: recommended.building_area,
    footprint_area: recommended.footprint_area,
    recommended_zone_id: layout.recommended_id,
    zonations: layout.alternatives,
    feasibility: zoning,
    space_optimization: optimization,
    phases: ['persiapan', 'struktur', 'fasing', 'finishing'],
    recommendations: [
      ...zoning.recommendations,
      ...optimization.suggestions.map((item) => item.action),
    ],
    confidence: round(zoning.feasibility_score * 0.6 + recommended.recommendation_score * 0.4, 2),
  };
}

async function costEstimationFallback(ctx) {
  return computeCostEstimate(ctx.project, ctx.callTool, ctx.facts.house?.building_area);
}

export async function computeCostEstimate(project, callTool, buildingAreaOverride) {
  const inputs = projectInputs(project);
  const buildingArea = Number(buildingAreaOverride) || Number(inputs.house?.building_area) || round(inputs.landArea * 0.55 * inputs.floors, 1);
  const quantity = await callTool('calculateMaterialQuantity', {
    building_area: buildingArea,
    quality: inputs.quality,
  });

  const items = [];
  for (const item of quantity.items) {
    const price = await callTool('lookupMaterialPrice', {
      material: item.material,
      location: inputs.location,
      quantity: item.quantity,
    });
    items.push({
      item: price.matched_name || item.material,
      category: item.category,
      quantity: item.quantity,
      unit: price.unit || item.unit,
      unit_price: price.unit_price,
      total: Math.round(item.quantity * price.unit_price),
      source: price.source,
    });
  }

  const structureLabor = await callTool('estimateLaborCost', {
    building_area: buildingArea,
    work_type: 'struktur',
    location: inputs.location,
  });
  const finishingLabor = await callTool('estimateLaborCost', {
    building_area: buildingArea,
    work_type: 'finishing',
    location: inputs.location,
  });

  const categoryTotals = { struktur: 0, finishing: 0, atap: 0 };
  for (const item of items) {
    const key = categoryTotals[item.category] !== undefined ? item.category : 'finishing';
    categoryTotals[key] += item.total;
  }
  categoryTotals.struktur += structureLabor.total;
  categoryTotals.finishing += finishingLabor.total;

  const mep = Math.round(buildingArea * 350000);
  const subtotal = categoryTotals.struktur + categoryTotals.finishing + categoryTotals.atap + mep;
  const contingency = Math.round(subtotal * 0.08);
  const totalEstimate = subtotal + contingency;

  const inflation = await callTool('applyInflation', {
    base_price: totalEstimate,
    months_ahead: 6,
    annual_rate: 0.042,
  });

  const breakdown = {
    struktur: Math.round(categoryTotals.struktur),
    finishing: Math.round(categoryTotals.finishing),
    atap: Math.round(categoryTotals.atap),
    mep,
    kontingensi: contingency,
  };

  return {
    agent: 'cost_estimation',
    building_area: buildingArea,
    total_estimate: Math.round(totalEstimate),
    breakdown,
    items,
    labor: {
      struktur: structureLabor,
      finishing: finishingLabor,
    },
    inflation_projection: inflation,
    assumptions: [
      'Harga material dari katalog internal (dapat diganti API supplier).',
      'Upah tenaga kerja rata-rata regional, belum termasuk lembur.',
      'MEP dihitung 350.000/m² dan kontingensi 8%.',
    ],
    confidence: 0.86,
  };
}

async function budgetOptimizationFallback(ctx) {
  return computeOptimization(ctx.project, ctx.facts.cost, ctx.callTool);
}

export async function computeOptimization(project, rab, callTool) {
  const location = project.location || 'lokasi proyek';

  const suppliers = [];
  for (const material of ['Semen Portland 50 kg', 'Besi Beton 10 mm', 'Bata Merah']) {
    suppliers.push(await callTool('compareSupplierPrices', { material, location }));
  }

  const savings = await callTool('identifyCostSavings', { rab });
  const roi = await callTool('calculateROI', {
    investment: Math.max(1000000, Math.round(savings.potential_savings * 0.25)),
    expected_savings: savings.potential_savings,
    annual_savings: savings.potential_savings,
  });

  return {
    agent: 'budget_optimization',
    potential_savings: savings.potential_savings,
    savings_pct: savings.savings_pct,
    suggestions: savings.suggestions,
    supplier_comparison: suppliers,
    roi,
    confidence: 0.83,
  };
}

async function qualityAssuranceFallback(ctx) {
  const inputs = projectInputs(ctx.project);
  const house = ctx.facts.house || {};
  const cost = ctx.facts.cost || {};
  const buildingArea = Number(house.building_area) || round(inputs.landArea * 0.55 * inputs.floors, 1);
  const budgetRatio = inputs.budgetLimit > 0 && cost.total_estimate
    ? round(cost.total_estimate / inputs.budgetLimit, 2)
    : 1;

  const validation = await ctx.callTool('validateSpecifications', {
    building_area: buildingArea,
    land_area: inputs.landArea,
    bedrooms: inputs.bedrooms,
    bathrooms: inputs.bathrooms,
    floors: inputs.floors,
    ceiling_height_m: inputs.building.ceiling_height_m || 2.8,
    ventilation_ratio: inputs.building.ventilation_ratio || 0.12,
  });

  const compliance = await ctx.callTool('checkCompliance', {
    land_area: inputs.landArea,
    building_area: buildingArea,
    floors: inputs.floors,
    location: inputs.location,
    building_type: 'rumah tinggal',
    ventilation_ratio: inputs.building.ventilation_ratio || 0.12,
    issues: validation.issues,
  });

  const report = await ctx.callTool('generateInspectionReport', {
    project_name: ctx.project.name,
    findings: validation.issues,
  });

  const risk = await ctx.callTool('riskAssessment', {
    location: inputs.location,
    floors: inputs.floors,
    budget_ratio: budgetRatio,
  });

  return {
    agent: 'quality_assurance',
    compliance_status: compliance.compliance_status,
    checks: compliance.checks,
    issues: validation.issues,
    report,
    risks: risk.risks,
    overall_risk: risk.overall_level,
    recommendations: [
      ...validation.issues.map((issue) => issue.message),
      ...risk.risks.map((item) => item.mitigation),
    ],
    quality_score: validation.quality_score,
    confidence: round(validation.quality_score * 0.7 + (compliance.compliance_status === 'PASSED' ? 0.3 : 0.1), 2),
  };
}

/* ------------------------------------------------------------------ */
/* Agent definitions                                                   */
/* ------------------------------------------------------------------ */

const JSON_RULE = 'Balas HANYA dengan satu objek JSON valid tanpa markdown, tanpa penjelasan di luar JSON.';

export const AGENTS = [
  {
    name: 'house_planning',
    label: 'House Planning Agent',
    tools: ['calculateArea', 'checkZoningRules', 'generateLayout', 'optimizeSpace'],
    systemPrompt: `Anda adalah House Planning Agent untuk proyek rumah di Indonesia.
Tugas: analisis lahan, cek zonasi, dan hasilkan 3+ alternatif tata ruang.
WAJIB memanggil tool sebelum menyimpulkan. Jangan mengarang angka; gunakan hasil tool.
${JSON_RULE}
Skema output:
{"zonations":[{"id":"zone-1","name":"...","area":"...","suitability":0.9,"pros":["..."],"cons":["..."]}],
 "recommended_zone_id":"zone-1","building_area":120,"feasibility":{"status":"FEASIBLE","kdb":0.5},
 "recommendations":["..."],"phases":["persiapan","struktur","fasing","finishing"],"confidence":0.9}`,
    fallback: housePlanningFallback,
  },
  {
    name: 'cost_estimation',
    label: 'Cost Estimation Agent',
    tools: ['lookupMaterialPrice', 'calculateMaterialQuantity', 'estimateLaborCost', 'applyInflation'],
    systemPrompt: `Anda adalah Cost Estimation Agent. Hitung RAB detail dari hasil perencanaan.
WAJIB memakai tool untuk kuantitas material, harga, dan upah. Jangan mengarang harga.
${JSON_RULE}
Skema output:
{"total_estimate":450000000,"breakdown":{"struktur":150000000,"finishing":200000000,"atap":30000000,"mep":40000000,"kontingensi":30000000},
 "items":[{"item":"Semen","quantity":50,"unit":"sak","unit_price":65000,"total":3250000}],
 "assumptions":["..."],"confidence":0.85}`,
    fallback: costEstimationFallback,
  },
  {
    name: 'budget_optimization',
    label: 'Budget Optimization Agent',
    tools: ['compareSupplierPrices', 'identifyCostSavings', 'calculateROI'],
    systemPrompt: `Anda adalah Budget Optimization Agent. Bandingkan supplier dan cari penghematan.
Gunakan tool; setiap saran harus punya angka penghematan dari tool.
${JSON_RULE}
Skema output:
{"potential_savings":18500000,"savings_pct":5.5,
 "suggestions":[{"area":"Struktur","original":"...","optimized":"...","savings":8500000,"reason":"..."}],
 "supplier_comparison":[...],"roi":{"roi_percent":120,"payback_months":3},"confidence":0.85}`,
    fallback: budgetOptimizationFallback,
  },
  {
    name: 'quality_assurance',
    label: 'Quality Assurance Agent',
    tools: ['validateSpecifications', 'checkCompliance', 'generateInspectionReport', 'riskAssessment'],
    systemPrompt: `Anda adalah Quality Assurance Agent. Validasi spesifikasi, kepatuhan, dan risiko.
Gunakan tool; tandai temuan kritis yang memerlukan approval manusia.
${JSON_RULE}
Skema output:
{"compliance_status":"PASSED","quality_score":0.92,"issues":[{"code":"...","severity":"warning","message":"..."}],
 "checks":[...],"risks":[...],"recommendations":["..."],"confidence":0.9}`,
    fallback: qualityAssuranceFallback,
  },
];

export function getAgent(name) {
  return AGENTS.find((agent) => agent.name === name);
}

export function agentTools(agent) {
  return agent.tools
    .filter((name) => Boolean(TOOLS[name]))
    .map((name) => ({
      type: 'function',
      function: {
        name,
        description: TOOLS[name].description,
        parameters: TOOLS[name].parameters,
      },
    }));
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
    previous_facts: ctx.facts,
    instruction: `Jalankan tugas ${agent.label}. Panggil tool yang relevan, lalu akhiri dengan JSON sesuai skema.`,
  });
}

export { projectInputs };

/**
 * Tool registry deterministik.
 * Semua perhitungan penting dilakukan di kode, bukan oleh LLM, sehingga
 * model 4B tetap bisa dipakai sebagai planner/penjelas tanpa risiko aritmetika.
 */

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const round = (value, digits = 0) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};
const num = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};
const list = (value) => (Array.isArray(value) ? value : []);

const MATERIAL_COEFFICIENTS = [
  { name: 'Semen Portland 50 kg', unit: 'sak', category: 'struktur', perM2: 0.4 },
  { name: 'Pasir Beton', unit: 'm3', category: 'struktur', perM2: 0.055 },
  { name: 'Batu Split', unit: 'm3', category: 'struktur', perM2: 0.07 },
  { name: 'Besi Beton 10 mm', unit: 'batang', category: 'struktur', perM2: 0.6 },
  { name: 'Beton Ready Mix K-250', unit: 'm3', category: 'struktur', perM2: 0.12 },
  { name: 'Bata Merah', unit: 'buah', category: 'finishing', perM2: 2.3 * 60 },
  { name: 'Keramik 60x60', unit: 'm2', category: 'finishing', perM2: 1.1 },
  { name: 'Cat Tembok', unit: 'pail', category: 'finishing', perM2: 2.3 / 30 },
  { name: 'Gypsum Board', unit: 'lembar', category: 'finishing', perM2: 0.9 / 2.88 },
  { name: 'Kusen Aluminium', unit: 'm2', category: 'finishing', perM2: 0.08 },
  { name: 'Atap Metal', unit: 'm2', category: 'atap', perM2: 0.58 },
  { name: 'Baja Ringan', unit: 'm2', category: 'atap', perM2: 0.58 },
];

const LABOR_RATES = {
  persiapan: { personDaysPerM2: 1.0, dailyWage: 150000 },
  struktur: { personDaysPerM2: 4.5, dailyWage: 180000 },
  finishing: { personDaysPerM2: 3.2, dailyWage: 160000 },
  mep: { personDaysPerM2: 1.5, dailyWage: 175000 },
};

const QUALITY_FACTOR = { hemat: 0.88, standar: 1, premium: 1.25 };

function findMaterial(db, material) {
  return db.prepare(
    `SELECT * FROM materials
     WHERE lower(name) LIKE '%' || lower(?) || '%'
     ORDER BY unit_price ASC LIMIT 1`
  ).get(String(material || '').trim());
}

function findMaterialByExactish(db, name) {
  return db.prepare('SELECT * FROM materials WHERE lower(name) = lower(?) LIMIT 1').get(name)
    || findMaterial(db, name);
}

/* ------------------------------------------------------------------ */
/* House Planning                                                      */
/* ------------------------------------------------------------------ */

function calculateArea(args = {}) {
  const length = Math.max(1, num(args.length, 12));
  const width = Math.max(1, num(args.width, 10));
  const area = round(length * width, 2);
  return {
    length,
    width,
    area,
    perimeter: round(2 * (length + width), 2),
    unit: 'm2',
  };
}

function checkZoningRules(args = {}) {
  const landArea = Math.max(1, num(args.land_area, 120));
  const floors = clamp(num(args.floors, 1), 1, 3);
  const footprint = num(args.footprint_area, landArea * 0.55);
  const buildingArea = footprint * floors;

  const kdb = footprint / landArea;
  const klb = buildingArea / landArea;
  const kdh = Math.max(0, 1 - kdb);

  const limits = { kdb_max: 0.6, klb_max: 1.2, kdh_min: 0.2, front_setback_m: 3, side_setback_m: 1.5, rear_setback_m: 2 };
  const checks = {
    coverage_ok: kdb <= limits.kdb_max + 1e-9,
    floor_area_ok: klb <= limits.klb_max + 1e-9,
    green_space_ok: kdh >= limits.kdh_min - 1e-9,
  };

  const passed = Object.values(checks).filter(Boolean).length;
  const score = round(passed / 3, 2);
  const recommendations = [];

  if (!checks.coverage_ok) recommendations.push(`KDB (maksimal 60% lahan tertutup bangunan) ${round(kdb * 100, 1)}% melebihi batas; kurangi footprint atau tambah lantai.`);
  if (!checks.floor_area_ok) recommendations.push(`KLB (total luas lantai maksimal 1,2 kali lahan) ${round(klb, 2)} melebihi batas; redistribusi luas bangunan.`);
  if (!checks.green_space_ok) recommendations.push(`KDH (area hijau minimal 20%) ${round(kdh * 100, 1)}% di bawah batas; sisakan area hijau.`);
  if (checks.coverage_ok && checks.floor_area_ok) recommendations.push('Zonasi dasar memenuhi asumsi KDB/KLB; lanjutkan ke denah alternatif.');

  return {
    location: args.location || 'lokasi proyek',
    land_area: landArea,
    footprint_area: round(footprint, 2),
    building_area: round(buildingArea, 2),
    floors,
    kdb: round(kdb, 3),
    klb: round(klb, 3),
    kdh: round(kdh, 3),
    limits,
    checks,
    feasibility_score: score,
    status: score === 1 ? 'FEASIBLE' : score >= 0.67 ? 'FEASIBLE_WITH_NOTES' : 'NEEDS_REVISION',
    recommendations,
  };
}

function generateLayout(args = {}) {
  const landArea = Math.max(1, num(args.land_area, 120));
  const floors = clamp(num(args.floors, 2), 1, 3);
  const bedrooms = clamp(num(args.bedrooms, 3), 1, 6);
  const bathrooms = clamp(num(args.bathrooms, 2), 1, 4);
  const style = args.style || 'Minimalis';

  const presets = [
    { id: 'zone-1', name: 'Kompak Vertikal', coverage: 0.55, score: 0.9, pros: ['Sirkulasi efisien', 'Biaya struktur terkendali'], cons: ['Taman lebih kecil'] },
    { id: 'zone-2', name: 'Ruang Terbuka Luas', coverage: 0.45, score: 0.84, pros: ['Cahaya alami maksimal', 'Area hijau luas'], cons: ['Luas bangunan lebih kecil'] },
    { id: 'zone-3', name: 'Optimal Keluarga', coverage: 0.6, score: 0.87, pros: ['Ruang keluarga lebih lega', 'Kamar sesuai kebutuhan'], cons: ['Mendekati batas KDB'] },
  ];

  const alternatives = presets.map((preset) => {
    const footprint = landArea * preset.coverage;
    const buildingArea = footprint * floors;
    const zoneSpecs = [
      ['Ruang Tamu', 0.15, 0.94],
      ['Dapur & Ruang Makan', 0.18, 0.93],
      ['Kamar Tidur Utama', 0.14, 0.95],
      ...Array.from({ length: Math.max(0, bedrooms - 1) }, (_, i) => [`Kamar Tidur ${i + 2}`, 0.09, 0.9]),
      ...Array.from({ length: bathrooms }, (_, i) => [`Kamar Mandi ${i + 1}`, 0.045, 0.88]),
      ['Ruang Keluarga', 0.14, 0.91],
      ['Carport', 0.07, 0.85],
      ['Taman & Sirkulasi', 0.05, 0.8],
    ];

    const totalWeight = zoneSpecs.reduce((sum, [, weight]) => sum + weight, 0);
    const zones = zoneSpecs.map(([name, weight, suitability]) => ({
      name,
      area_m2: round((weight / totalWeight) * buildingArea, 1),
      suitability,
    }));

    return {
      id: preset.id,
      name: preset.name,
      style,
      floors,
      land_area: landArea,
      footprint_area: round(footprint, 1),
      building_area: round(buildingArea, 1),
      coverage: round(preset.coverage, 2),
      bedrooms,
      bathrooms,
      recommendation_score: preset.score,
      zones,
      pros: preset.pros,
      cons: preset.cons,
    };
  });

  const recommended = [...alternatives].sort((a, b) => b.recommendation_score - a.recommendation_score)[0];

  return {
    alternatives,
    recommended_id: recommended.id,
    recommended: recommended.name,
    total_alternatives: alternatives.length,
  };
}

function optimizeSpace(args = {}) {
  const layout = args.layout || {};
  const zones = list(layout.zones);
  const suggestions = [];

  if (!zones.some((zone) => /kerja|workspace|studio/i.test(zone.name))) {
    suggestions.push({ area: 'Ruang keluarga', action: 'Sisipkan workspace 2,5 m² dekat jendela.', impact: 'Produktivitas +', savings_m2: 0 });
  }
  if (num(layout.coverage, 0.55) < 0.5) {
    suggestions.push({ area: 'Taman', action: 'Tambahkan taman produktif di sisa lahan.', impact: 'Kualitas hunian +' });
  }
  suggestions.push({ area: 'Sirkulasi', action: 'Pertahankan koridor minimum 0,9 m untuk akses universal.', impact: 'Keamanan +' });
  suggestions.push({ area: 'Ventilasi', action: 'Pastikan bukaan minimal 10% luas lantai pada tiap ruang utama.', impact: 'Kesehatan +' });

  return {
    suggestions,
    efficiency_gain_pct: round(4 + suggestions.length * 1.5, 1),
    circulation_width_m: 0.9,
  };
}

/* ------------------------------------------------------------------ */
/* Cost Estimation                                                     */
/* ------------------------------------------------------------------ */

function calculateMaterialQuantity(args = {}) {
  const buildingArea = Math.max(20, num(args.building_area, 100));
  const quality = args.quality || 'standar';
  const factor = QUALITY_FACTOR[quality] ?? 1;

  const items = MATERIAL_COEFFICIENTS.map((material) => ({
    material: material.name,
    unit: material.unit,
    category: material.category,
    quantity: round(buildingArea * material.perM2 * (material.category === 'struktur' ? factor : 1), 2),
  }));

  return {
    building_area: round(buildingArea, 1),
    quality,
    items,
    wall_area_m2: round(buildingArea * 2.3, 1),
    roof_area_m2: round(buildingArea * 0.58, 1),
  };
}

function lookupMaterialPrice(args = {}, ctx) {
  const desired = args.material || 'Semen Portland 50 kg';
  const db = ctx.db;
  const row = findMaterial(db, desired);

  if (!row) {
    return {
      material: desired,
      matched_name: desired,
      unit: args.unit || 'unit',
      unit_price: 100000,
      category: 'lainnya',
      source: 'estimasi_default',
      note: 'Harga tidak ditemukan di katalog; memakai estimasi default.',
    };
  }

  const quantity = num(args.quantity, 0);
  return {
    material: desired,
    matched_name: row.name,
    unit: row.unit,
    unit_price: row.unit_price,
    category: row.category,
    location: args.location || row.location,
    quantity: quantity || undefined,
    total: quantity ? Math.round(quantity * row.unit_price) : undefined,
    source: 'katalog_material',
  };
}

function estimateLaborCost(args = {}) {
  const buildingArea = Math.max(10, num(args.building_area, 100));
  const workType = LABOR_RATES[args.work_type] ? args.work_type : 'struktur';
  const rate = LABOR_RATES[workType];
  const complexity = clamp(num(args.complexity, 1), 0.8, 1.4);
  const personDays = round(buildingArea * rate.personDaysPerM2 * complexity, 1);
  const total = Math.round(personDays * rate.dailyWage);

  return {
    work_type: workType,
    building_area: buildingArea,
    person_days: personDays,
    daily_wage: rate.dailyWage,
    total,
    location: args.location || 'lokasi proyek',
  };
}

function applyInflation(args = {}) {
  const basePrice = Math.max(0, num(args.base_price, 0));
  const months = clamp(num(args.months_ahead, 6), 0, 60);
  const annualRate = clamp(num(args.annual_rate, 0.042), 0, 0.3);
  const projected = basePrice * (1 + annualRate) ** (months / 12);
  return {
    base_price: round(basePrice),
    months_ahead: months,
    annual_rate: annualRate,
    projected_price: round(projected),
    increase: round(projected - basePrice),
  };
}

/* ------------------------------------------------------------------ */
/* Budget Optimization                                                 */
/* ------------------------------------------------------------------ */

function compareSupplierPrices(args = {}, ctx) {
  const material = args.material || 'Semen Portland 50 kg';
  const rows = ctx.db.prepare(
    `SELECT supplier_name, unit_price, location, lead_days
     FROM suppliers
     WHERE lower(material_name) LIKE '%' || lower(?) || '%'
     ORDER BY unit_price ASC`
  ).all(material);

  if (!rows.length) {
    const catalog = findMaterial(ctx.db, material);
    const base = catalog?.unit_price ?? 100000;
    return {
      material,
      suppliers: [
        { supplier: 'Pemasok Lokal A', unit_price: base, location: args.location || 'lokal', lead_days: 3 },
        { supplier: 'Pemasok Lokal B', unit_price: Math.round(base * 1.04), location: args.location || 'lokal', lead_days: 2 },
      ],
      cheapest: 'Pemasok Lokal A',
      note: 'Data supplier spesifik belum tersedia; memakai estimasi lokal.',
      max_savings_per_unit: 0,
    };
  }

  const prices = rows.map((row) => row.unit_price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);

  return {
    material,
    suppliers: rows.map((row) => ({
      supplier: row.supplier_name,
      unit_price: row.unit_price,
      location: row.location,
      lead_days: row.lead_days,
    })),
    cheapest: rows[0].supplier_name,
    cheapest_price: min,
    highest_price: max,
    max_savings_per_unit: max - min,
    savings_pct: max > 0 ? round(((max - min) / max) * 100, 1) : 0,
  };
}

function identifyCostSavings(args = {}) {
  const rab = args.rab || args.estimate || {};
  const breakdown = rab.breakdown || {};
  const total = num(rab.total_estimate, 0);
  const structure = num(breakdown.struktur, num(breakdown.structure, 0));
  const finishing = num(breakdown.finishing, 0);
  const roof = num(breakdown.atap, 0);

  const suggestions = [];
  if (structure > 0) {
    suggestions.push({
      area: 'Pekerjaan struktur',
      original: 'Beton K-300',
      optimized: 'Beton K-250 untuk area non-struktural',
      savings: Math.round(structure * 0.06 / 100000) * 100000,
      reason: 'Kebutuhan beban area non-struktural cukup dengan K-250.',
    });
  }
  if (roof > 0) {
    suggestions.push({
      area: 'Atap',
      original: 'Atap metal premium',
      optimized: 'Atap metal standar bergaransi',
      savings: Math.round(roof * 0.08 / 100000) * 100000,
      reason: 'Spesifikasi standar tetap memenuhi umur layan 15 tahun.',
    });
  }
  if (finishing > 0) {
    suggestions.push({
      area: 'Finishing',
      original: 'Material impor',
      optimized: 'Material lokal setara',
      savings: Math.round(finishing * 0.05 / 100000) * 100000,
      reason: 'Produk lokal setara dengan harga 5% lebih rendah.',
    });
  }

  const potential = suggestions.reduce((sum, item) => sum + item.savings, 0);
  return {
    potential_savings: potential,
    savings_pct: total > 0 ? round((potential / total) * 100, 1) : 0,
    suggestions,
    total_estimate: total,
  };
}

function calculateROI(args = {}) {
  const investment = Math.max(0, num(args.investment, 0));
  const expectedSavings = Math.max(0, num(args.expected_savings, 0));
  const annualSavings = num(args.annual_savings, expectedSavings);
  const roi = investment > 0 ? round(((annualSavings - investment) / investment) * 100, 1) : null;
  const payback = annualSavings > 0 ? round((investment / annualSavings) * 12, 1) : null;

  return {
    investment,
    expected_savings: expectedSavings,
    annual_savings: annualSavings,
    roi_percent: roi,
    payback_months: payback,
    verdict: roi !== null && roi >= 0 ? 'LAYAK' : 'PERLU_TINJAU',
  };
}

/* ------------------------------------------------------------------ */
/* Quality Assurance                                                   */
/* ------------------------------------------------------------------ */

function validateSpecifications(args = {}) {
  const buildingArea = Math.max(20, num(args.building_area, 100));
  const landArea = Math.max(20, num(args.land_area, 120));
  const bedrooms = Math.max(1, num(args.bedrooms, 3));
  const bathrooms = Math.max(1, num(args.bathrooms, 2));
  const floors = clamp(num(args.floors, 1), 1, 3);
  const ceiling = num(args.ceiling_height_m, 2.8);
  const ventilation = num(args.ventilation_ratio, 0.12);

  const issues = [];
  const bedroomArea = (buildingArea * 0.32) / bedrooms;
  if (bedroomArea < 9) {
    issues.push({ code: 'BEDROOM_MIN_AREA', severity: 'warning', message: `Rata-rata kamar tidur ${round(bedroomArea, 1)} m², di bawah standar 9 m².` });
  }
  if (bathrooms < Math.ceil(bedrooms / 2)) {
    issues.push({ code: 'BATHROOM_RATIO', severity: 'warning', message: `Jumlah kamar mandi ${bathrooms} kurang untuk ${bedrooms} kamar tidur.` });
  }
  if (ventilation < 0.1) {
    issues.push({ code: 'VENTILATION', severity: 'critical', message: `Rasio ventilasi ${round(ventilation * 100, 1)}% di bawah minimum 10%.` });
  }
  if (ceiling < 2.7) {
    issues.push({ code: 'CEILING_HEIGHT', severity: 'warning', message: `Tinggi plafon ${ceiling} m di bawah rekomendasi 2,7 m.` });
  }
  if (floors > 2) {
    issues.push({ code: 'STRUCTURAL_REVIEW', severity: 'critical', message: 'Bangunan lebih dari 2 lantai memerlukan review struktur khusus.' });
  }
  if (buildingArea > landArea * 1.2) {
    issues.push({ code: 'KLB_EXCEEDED', severity: 'critical', message: 'Luas bangunan melampaui KLB (total luas lantai maksimal 1,2 kali lahan).' });
  }

  const critical = issues.filter((issue) => issue.severity === 'critical').length;
  const score = round(clamp(1 - critical * 0.2 - (issues.length - critical) * 0.05, 0, 1), 2);

  return { issues, quality_score: score, checked_at: new Date().toISOString() };
}

function checkCompliance(args = {}) {
  const landArea = Math.max(1, num(args.land_area, 120));
  const buildingArea = Math.max(1, num(args.building_area, 100));
  const floors = Math.max(1, num(args.floors, 1));
  const footprint = buildingArea / floors;
  const kdb = footprint / landArea;
  const klb = buildingArea / landArea;
  const issues = list(args.issues);

  const checks = [
    { name: 'KDB maksimum 60%', value: round(kdb * 100, 1) + '%', pass: kdb <= 0.6 },
    { name: 'KLB maksimum 1,2', value: round(klb, 2), pass: klb <= 1.2 },
    { name: 'Ventilasi minimum 10%', value: args.ventilation_ratio ? `${round(num(args.ventilation_ratio) * 100, 1)}%` : '12% (asumsi)', pass: num(args.ventilation_ratio, 0.12) >= 0.1 },
    { name: 'Tidak ada temuan kritis', value: `${issues.filter((i) => i.severity === 'critical').length} temuan`, pass: issues.every((i) => i.severity !== 'critical') },
  ];

  const failed = checks.filter((check) => !check.pass).length;
  return {
    location: args.location || 'lokasi proyek',
    building_type: args.building_type || 'rumah tinggal',
    compliance_status: failed === 0 ? 'PASSED' : failed === checks.length ? 'FAILED' : 'WARNING',
    checks,
    kdb: round(kdb, 3),
    klb: round(klb, 3),
  };
}

function generateInspectionReport(args = {}) {
  const findings = list(args.findings);
  const critical = findings.filter((finding) => finding.severity === 'critical').length;
  return {
    report_id: `QA-${Date.now().toString(36).toUpperCase()}`,
    generated_at: new Date().toISOString(),
    project_name: args.project_name || 'Proyek Rumah Tumbuh',
    status: critical > 0 ? 'PERLU_PERBAIKAN' : findings.length > 0 ? 'CATATAN_MINOR' : 'LOLOS',
    total_findings: findings.length,
    critical_findings: critical,
    findings,
    conclusion: critical > 0
      ? 'Perbaiki temuan kritis sebelum melanjutkan ke konstruksi.'
      : 'Spesifikasi memenuhi standar dasar; lanjutkan dengan pengawasan berkala.',
  };
}

function riskAssessment(args = {}) {
  const location = String(args.location || '').toLowerCase();
  const floors = num(args.floors, 1);
  const budgetRatio = num(args.budget_ratio, 1);
  const risks = [];

  if (location.includes('bogor') || location.includes('bandung') || location.includes('surabaya')) {
    risks.push({ risk: 'Curah hujan tinggi', level: 'sedang', mitigation: 'Gunakan lapis kedap air dan drainase memadai.' });
  }
  if (floors > 1) {
    risks.push({ risk: 'Beban struktur bertingkat', level: 'sedang', mitigation: 'Review struktur oleh engineer sebelum cor.' });
  }
  if (budgetRatio > 1) {
    risks.push({ risk: 'Anggaran melebihi batas', level: 'tinggi', mitigation: 'Terapkan saran optimasi biaya.' });
  }
  if (!risks.length) {
    risks.push({ risk: 'Tidak ada risiko dominan', level: 'rendah', mitigation: 'Pertahankan pengawasan standar.' });
  }

  return { risks, overall_level: risks.some((r) => r.level === 'tinggi') ? 'tinggi' : 'sedang' };
}

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

const schema = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });

export const TOOLS = {
  calculateArea: {
    description: 'Hitung luas dan keliling lahan dari panjang dan lebar (meter).',
    parameters: schema({ length: { type: 'number' }, width: { type: 'number' } }, ['length', 'width']),
    handler: calculateArea,
  },
  checkZoningRules: {
    description: 'Cek kelayakan zonasi (KDB, KLB, KDH) berdasarkan dimensi lahan dan bangunan.',
    parameters: schema({
      land_area: { type: 'number' }, footprint_area: { type: 'number' }, floors: { type: 'integer' }, location: { type: 'string' },
    }, ['land_area', 'floors']),
    handler: checkZoningRules,
  },
  generateLayout: {
    description: 'Buat 3 alternatif zonasi/tata ruang beserta kelebihan dan kekurangan.',
    parameters: schema({
      land_area: { type: 'number' }, floors: { type: 'integer' }, bedrooms: { type: 'integer' },
      bathrooms: { type: 'integer' }, style: { type: 'string' },
    }, ['land_area']),
    handler: generateLayout,
  },
  optimizeSpace: {
    description: 'Beri saran optimasi pemanfaatan ruang dari layout terpilih.',
    parameters: schema({ layout: { type: 'object' } }, ['layout']),
    handler: optimizeSpace,
  },

  lookupMaterialPrice: {
    description: 'Cari harga satuan material dari katalog database berdasarkan nama dan lokasi.',
    parameters: schema({ material: { type: 'string' }, location: { type: 'string' }, quantity: { type: 'number' } }, ['material']),
    handler: lookupMaterialPrice,
  },
  calculateMaterialQuantity: {
    description: 'Hitung kuantitas material berdasarkan luas bangunan dan kualitas.',
    parameters: schema({ building_area: { type: 'number' }, quality: { type: 'string' } }, ['building_area']),
    handler: calculateMaterialQuantity,
  },
  estimateLaborCost: {
    description: 'Estimasi biaya tenaga kerja berdasarkan jenis pekerjaan dan luas bangunan.',
    parameters: schema({
      building_area: { type: 'number' }, work_type: { type: 'string' }, location: { type: 'string' }, complexity: { type: 'number' },
    }, ['building_area']),
    handler: estimateLaborCost,
  },
  applyInflation: {
    description: 'Terapkan proyeksi inflasi harga untuk beberapa bulan ke depan.',
    parameters: schema({ base_price: { type: 'number' }, months_ahead: { type: 'integer' }, annual_rate: { type: 'number' } }, ['base_price']),
    handler: applyInflation,
  },

  compareSupplierPrices: {
    description: 'Bandingkan harga material dari beberapa supplier dan hitung potensi selisih.',
    parameters: schema({ material: { type: 'string' }, location: { type: 'string' } }, ['material']),
    handler: compareSupplierPrices,
  },
  identifyCostSavings: {
    description: 'Identifikasi area penghematan dari RAB yang sudah dihitung.',
    parameters: schema({ rab: { type: 'object' } }, ['rab']),
    handler: identifyCostSavings,
  },
  calculateROI: {
    description: 'Hitung ROI dan payback period dari investasi optimasi.',
    parameters: schema({ investment: { type: 'number' }, expected_savings: { type: 'number' }, annual_savings: { type: 'number' } }, ['investment', 'expected_savings']),
    handler: calculateROI,
  },

  validateSpecifications: {
    description: 'Validasi spesifikasi bangunan terhadap standar dasar hunian.',
    parameters: schema({
      building_area: { type: 'number' }, land_area: { type: 'number' }, bedrooms: { type: 'integer' },
      bathrooms: { type: 'integer' }, floors: { type: 'integer' }, ceiling_height_m: { type: 'number' }, ventilation_ratio: { type: 'number' },
    }, ['building_area']),
    handler: validateSpecifications,
  },
  checkCompliance: {
    description: 'Cek kepatuhan regulasi dasar (KDB, KLB, ventilasi, temuan kritis).',
    parameters: schema({
      land_area: { type: 'number' }, building_area: { type: 'number' }, floors: { type: 'integer' },
      location: { type: 'string' }, building_type: { type: 'string' }, ventilation_ratio: { type: 'number' }, issues: { type: 'array' },
    }, ['land_area', 'building_area']),
    handler: checkCompliance,
  },
  generateInspectionReport: {
    description: 'Susun laporan pemeriksaan terstruktur dari daftar temuan.',
    parameters: schema({ findings: { type: 'array' }, project_name: { type: 'string' } }, ['findings']),
    handler: generateInspectionReport,
  },
  riskAssessment: {
    description: 'Analisis risiko proyek berdasarkan lokasi, jumlah lantai, dan rasio anggaran.',
    parameters: schema({ location: { type: 'string' }, floors: { type: 'integer' }, budget_ratio: { type: 'number' } }),
    handler: riskAssessment,
  },
};

export function getToolSchema(name) {
  const tool = TOOLS[name];
  if (!tool) return null;
  return {
    type: 'function',
    function: { name, description: tool.description, parameters: tool.parameters },
  };
}

export async function executeTool(name, args, ctx = {}) {
  const tool = TOOLS[name];
  if (!tool) throw new Error(`Tool tidak dikenal: ${name}`);
  const started = Date.now();
  const result = await tool.handler(args || {}, ctx);
  return { result, durationMs: Date.now() - started };
}

export { MATERIAL_COEFFICIENTS, LABOR_RATES };

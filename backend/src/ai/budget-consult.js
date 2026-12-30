/**
 * Konsultasi anggaran deterministik.
 *
 * Saat pengguna menyebut nominal (mis. "100 juta"), modul ini:
 * 1. membaca nominal Rupiah dari pesan;
 * 2. memakai RAB deterministik (take-off + AHSP, bukan perkiraan LLM);
 * 3. menilai kecukupan terhadap data lahan/luas bangunan;
 * 4. menghitung skenario penyesuaian (rumah tumbuh bertahap / luas lebih
 *    kecil) lewat calculator RAB yang sama, bukan mengarang angka.
 *
 * Semua saran bersifat perencanaan awal; harga memakai acuan proyek referensi
 * yang tahun berlakunya tidak tercatat.
 */
import { computeCostEstimation } from './specialists/cost-estimation.js';
import { buildTakeoffProject } from './pipeline.js';

const BUDGET_UNIT_MULTIPLIER = {
  triliun: 1e12,
  trilyun: 1e12,
  miliar: 1e9,
  milyar: 1e9,
  juta: 1e6,
  jt: 1e6,
  ribu: 1e3,
  rb: 1e3,
  k: 1e3,
};

const round2 = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
};

const round3 = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? Math.round(num * 1000) / 1000 : null;
};

/** Angka finite yang tidak mengubah `null`/kosong menjadi 0. */
const finiteNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

export const formatIDR = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

/** Baca angka lokal Indonesia/umum: 1.500.000, 1,2, 1.5, 1.234,56. */
function parseLocalizedNumber(raw) {
  let text = String(raw || '').trim().replace(/\s/g, '');
  if (!text) return NaN;
  const hasDot = text.includes('.');
  const hasComma = text.includes(',');
  if (hasDot && hasComma) {
    const lastDot = text.lastIndexOf('.');
    const lastComma = text.lastIndexOf(',');
    if (lastComma > lastDot) return Number(text.replace(/\./g, '').replace(',', '.'));
    return Number(text.replace(/,/g, ''));
  }
  if (hasComma) {
    const parts = text.split(',');
    if (parts.length === 2 && parts[1].length <= 2) return Number(parts.join('.'));
    return Number(text.replace(/,/g, ''));
  }
  if (hasDot) {
    const parts = text.split('.');
    const allThousands = parts.length > 1 && parts.every((part, index) => index === 0 || part.length === 3);
    if (allThousands) return Number(parts.join(''));
    return Number(text);
  }
  return Number(text);
}

/**
 * Ambil nominal Rupiah pertama yang masuk akal dari teks bebas.
 * Contoh: "Rp 100.000.000", "100 juta", "Rp 150 jt", "1,2 miliar", "500rb".
 * Unit tunggal "m" tidak dianggap miliar agar tidak bermakna meter.
 */
export function parseBudgetNominal(text = '') {
  const source = String(text || '');
  if (!source.trim()) return null;
  const re = /\b(rp\.?\s*)?(\d+(?:[.,]\d+)*)\s*(triliun|trilyun|miliar|milyar|juta|jt|ribu|rb|k)?(?:an)?\b/gi;
  let fallback = null;
  for (const match of source.matchAll(re)) {
    const prefix = Boolean(match[1]);
    const rawNumber = match[2];
    const unit = (match[3] || '').toLowerCase();
    const base = parseLocalizedNumber(rawNumber);
    if (!Number.isFinite(base) || base <= 0) continue;
    const multiplier = unit ? BUDGET_UNIT_MULTIPLIER[unit] : 1;
    const amount = Math.round(base * multiplier);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const plausible = unit || prefix
      ? amount >= 100_000
      : amount >= 1_000_000;
    if (!plausible) continue;
    const result = {
      amount,
      raw: match[0].trim(),
      number: base,
      unit: unit || null,
      formatted: formatIDR(amount),
    };
    if (unit || prefix) return result;
    if (!fallback) fallback = result;
  }
  return fallback;
}

function positive(value) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function roomAdviceFromPlanning(planning) {
  const rooms = Array.isArray(planning?.rooms) ? planning.rooms : [];
  const advice = [];
  for (const room of rooms) {
    const count = Math.max(1, Number(room.count) || 1);
    const area = Number(room.area) || 0;
    if (room.type === 'bedroom' && count > 1 && area > 0) {
      const extra = round2(area * (count - 1));
      advice.push({
        action: 'tunda',
        room: room.name || 'Kamar tidur',
        area_m2: extra,
        description: `Tunda ${count - 1} kamar tidur tambahan (±${extra} m²) ke tahap berikutnya; pertahankan kamar utama pada tahap awal.`,
      });
    }
    if (room.type === 'garage' && area > 0) {
      const garageArea = round2(area * count);
      advice.push({
        action: 'tunda',
        room: room.name || 'Carport',
        area_m2: garageArea,
        description: `Carport/garasi (±${garageArea} m²) dapat ditunda atau dibuat terbuka pada tahap awal.`,
      });
    }
  }
  if (!advice.length && rooms.length) {
    const netArea = positive(planning?.net_area);
    advice.push({
      action: 'tinjau',
      room: 'Program ruang',
      area_m2: netArea ? round2(netArea) : null,
      description: 'Tinjau ulang luas tiap ruang bila anggaran belum cukup; perubahan luas harus dihitung ulang agar RAB mengikuti.',
    });
  }
  return advice;
}

async function computeScenario(db, projectInput, budgetLimit) {
  const envelope = await computeCostEstimation({
    project: projectInput,
    budget_limit: budgetLimit,
  }, { db });
  const total = finiteNumber(envelope.result?.grand_total) ?? finiteNumber(envelope.result?.total);
  return {
    total,
    result: envelope.result || {},
    status: envelope.status,
  };
}

async function findAffordableArea(db, baseProject, budget, currentTotal, currentArea) {
  const ceiling = currentArea;
  let target = Math.max(1, round2(currentArea * (budget / currentTotal)));
  let best = null;
  for (let iteration = 0; iteration < 6; iteration += 1) {
    const scenarioProject = { ...baseProject, building_area: target };
    const scenario = await computeScenario(db, scenarioProject, budget);
    if (scenario.total === null) break;
    best = {
      area: target,
      total: scenario.total,
      floors: scenarioProject.floors,
      result: scenario.result,
    };
    const ratio = budget / scenario.total;
    if (Math.abs(scenario.total - budget) / budget <= 0.02) break;
    const next = Math.min(ceiling, Math.max(1, round2(target * ratio)));
    if (Math.abs(next - target) < 0.5) break;
    target = next;
  }
  return best;
}

/**
 * Jalankan konsultasi anggaran.
 * `planning`/`cost` boleh diberikan dari pipeline yang baru berjalan agar
 * angka baseline identik dengan hasil tahap sebelumnya.
 */
export async function consultBudget({
  project = {},
  planning = null,
  cost = null,
  nominal = null,
  nominalSource = null,
  db,
} = {}) {
  const budget = positive(nominal) ?? positive(project?.budget_limit);
  if (!budget) return null;

  const assumptions = [];
  const warnings = [];
  const land = project?.land_info || {};
  const landArea = positive(land.area)
    ?? (positive(land.length) && positive(land.width)
      ? positive(land.length) * positive(land.width)
      : null);
  const baseProject = buildTakeoffProject({ project, planning: planning || {} });
  let baselineResult = cost && typeof cost === 'object' ? cost : null;
  let baselineEnvelope = null;

  if (!baselineResult) {
    baselineEnvelope = await computeCostEstimation({
      ...(baseProject ? { project: baseProject } : {}),
      budget_limit: budget,
    }, { db });
    baselineResult = baselineEnvelope.result || {};
  }

  const total = finiteNumber(baselineResult.grand_total) ?? finiteNumber(baselineResult.total);

  if (total === null) {
    return {
      engine: 'budget-consultation',
      status: 'unavailable',
      summary: `Anggaran ${formatIDR(budget)} belum dapat dinilai karena RAB belum dapat dihitung dari data proyek.`,
      budget: {
        nominal: budget,
        source: nominalSource || (nominal ? 'pesan' : 'batas anggaran proyek'),
        formatted: formatIDR(budget),
      },
      assessment: {
        status: 'unavailable',
        estimate: null,
        remaining: null,
        over_budget: null,
        utilization_pct: null,
      },
      land: { area_m2: landArea ?? null },
      suggestions: [],
      assumptions: [
        'Konsultasi tidak mengarang RAB: bila data volume belum cukup, statusnya unavailable.',
      ],
      warnings: ['RAB belum dapat dihitung; lengkapi data lahan/luas bangunan lalu coba lagi.'],
    };
  }

  const buildingArea = positive(baseProject?.building_area)
    ?? positive(baselineResult.takeoff?.building_area)
    ?? positive(planning?.building_area);
  const floors = positive(baseProject?.floors)
    ?? positive(planning?.floors)
    ?? positive(project?.building_requirements?.floors)
    ?? 1;
  const volumeSource = baselineResult.volume_source || (baseProject ? 'project_takeoff' : 'reference_catalog');
  if (volumeSource !== 'project_takeoff') {
    warnings.push(
      'Luas bangunan proyek belum tersedia; RAB yang dipakai adalah RAB proyek referensi (bukan volume proyek ini).',
    );
  }
  const footprint = buildingArea ? round2(buildingArea / floors) : (planning?.land?.footprint_area ?? null);
  const ratio = landArea && footprint ? round3(footprint / landArea) : null;
  const withinLand = landArea && footprint ? footprint <= landArea : null;
  const landAssessment = {
    area_m2: landArea ? round2(landArea) : null,
    length_m: positive(land.length),
    width_m: positive(land.width),
    footprint_m2: footprint,
    footprint_to_land_ratio: ratio,
    within_land: withinLand,
    kdb_limit: null,
    note: landArea
      ? (withinLand === false
        ? `Perkiraan tapak ${footprint} m² melebihi luas lahan ${round2(landArea)} m²; perlu tambahan lantai atau pengurangan luas.`
        : `Perkiraan tapak ${footprint} m² dari ${round2(landArea)} m² lahan (rasio ${ratio}). Batas KDB/KLB wilayah tidak tersedia sehingga tidak dinilai.`)
      : 'Luas lahan belum tersedia; kecukupan terhadap lahan tidak dapat dinilai.',
  };
  if (!landArea) warnings.push('Luas lahan belum tersedia; penilaian terhadap lahan dilewati.');
  if (withinLand === false) warnings.push(landAssessment.note);
  else if (ratio && ratio > 0.6) {
    warnings.push(`Rasio tapak terhadap lahan ${(ratio * 100).toFixed(1)}%; periksa ketentuan wilayah setempat.`);
  }

  const overBudget = total > budget;
  const remaining = round2(budget - total);
  const utilization = round2((total / budget) * 100);
  const costPerM2 = buildingArea ? round2(total / buildingArea) : null;
  const assessment = {
    status: overBudget ? 'insufficient' : 'sufficient',
    estimate: round2(total),
    remaining,
    over_budget: overBudget,
    utilization_pct: utilization,
    building_area_m2: buildingArea ? round2(buildingArea) : null,
    floors,
    cost_per_m2: costPerM2,
    volume_source: volumeSource,
  };

  const roomAdvice = roomAdviceFromPlanning(planning);
  const suggestions = [];

  if (!overBudget) {
    suggestions.push({
      kind: 'buffer',
      title: 'Anggaran cukup untuk rencana saat ini',
      description: `Estimasi ${formatIDR(total)} masih di bawah anggaran ${formatIDR(budget)} dengan sisa ${formatIDR(remaining)}. Harga memakai harga dasar proyek referensi yang tahun berlakunya tidak tercatat; sisihkan cadangan untuk perubahan harga atau desain.`,
      remaining,
      within_budget: true,
    });
    if (roomAdvice.length) {
      suggestions.push({
        kind: 'room_note',
        title: 'Catatan penyesuaian ruang (opsional)',
        description: 'Rencana saat ini sudah masuk anggaran. Bila ingin menekan biaya lebih lanjut, opsi ruang berikut dapat dipertimbangkan.',
        room_adjustments: roomAdvice,
        within_budget: true,
      });
    }
  } else {
    if (floors > 1 && baseProject && buildingArea) {
      const perFloorArea = Math.max(1, round2(buildingArea / floors));
      const phaseProject = { ...baseProject, floors: 1, building_area: perFloorArea };
      const phase = await computeScenario(db, phaseProject, budget);
      if (phase.total !== null) {
        const phaseRemaining = round2(budget - phase.total);
        const phaseWithin = phase.total <= budget;
        suggestions.push({
          kind: 'rumah_tumbuh',
          title: `Rumah tumbuh — bangun lantai 1 dulu (±${perFloorArea} m²)`,
          description: `Tahap 1 satu lantai seluas ${perFloorArea} m² diperkirakan ${formatIDR(phase.total)} (${phaseWithin ? `masih dalam anggaran, sisa ${formatIDR(phaseRemaining)}` : `masih melebihi anggaran sebesar ${formatIDR(Math.abs(phaseRemaining))}`}). Lantai berikutnya ditambahkan setelah dana tersedia dan dihitung ulang saat luas/lantai bertambah.`,
          scenario: { floors: 1, building_area_m2: perFloorArea },
          estimate_total: round2(phase.total),
          within_budget: phaseWithin,
          remaining: phaseRemaining,
          utilization_pct: round2((phase.total / budget) * 100),
          room_adjustments: roomAdvice,
        });
        assumptions.push(
          `Skenario rumah tumbuh dihitung ulang dengan calculator RAB yang sama untuk 1 lantai seluas ${perFloorArea} m².`,
        );
      }
    }

    if (baseProject && buildingArea && costPerM2) {
      const best = await findAffordableArea(db, baseProject, budget, total, buildingArea);
      if (best && best.area < buildingArea - 0.5) {
        const reductionPct = round2(((buildingArea - best.area) / buildingArea) * 100);
        const bestWithin = best.total <= budget;
        const netArea = positive(planning?.net_area);
        const smallerThanProgram = netArea ? best.area < netArea : false;
        const notes = [];
        if (smallerThanProgram) {
          notes.push(`Luas ini lebih kecil dari luas bersih program ruang saat ini (${round2(netArea)} m²), sehingga program ruang perlu dipangkas.`);
        }
        if (best.floors > 1) {
          notes.push(`Tapak per lantai menjadi ±${round2(best.area / best.floors)} m² untuk ${best.floors} lantai.`);
        }
        suggestions.push({
          kind: 'area_adjustment',
          title: `Sesuaikan luas bangunan ke sekitar ${round2(best.area)} m²`,
          description: `Dengan luas bangunan ${round2(best.area)} m² (turun ${reductionPct}% dari ${round2(buildingArea)} m²), estimasi RAB ${formatIDR(best.total)} (${bestWithin ? `masuk anggaran dengan sisa ${formatIDR(budget - best.total)}` : `masih melebihi anggaran sebesar ${formatIDR(best.total - budget)}`}). ${notes.join(' ')}`.trim(),
          scenario: { floors: best.floors, building_area_m2: round2(best.area) },
          estimate_total: round2(best.total),
          within_budget: bestWithin,
          remaining: round2(budget - best.total),
          utilization_pct: round2((best.total / budget) * 100),
          area_reduction_pct: reductionPct,
          room_adjustments: roomAdvice,
        });
      }
    }

    suggestions.push({
      kind: 'budget_gap',
      title: 'Cara menutup selisih anggaran',
      description: `Rencana saat ini melebihi anggaran sebesar ${formatIDR(total - budget)} (estimasi ${formatIDR(total)} untuk ${buildingArea ? `${round2(buildingArea)} m²` : 'luas saat ini'}). Tambah anggaran minimal sebesar selisih tersebut atau pangkas program ruang/luas bangunan, lalu hitung ulang agar RAB mengikuti.`,
      gap_amount: round2(total - budget),
      required_budget: round2(total),
      within_budget: false,
    });
  }

  assumptions.push(
    'Penilaian memakai RAB deterministik dari data proyek; harga satuan memakai acuan proyek referensi dengan tahun berlaku tidak tercatat.',
    'Batas KDB/KLB wilayah tidak tersedia; penilaian lahan hanya membandingkan perkiraan tapak dengan luas lahan.',
    'Saran ruang/rumah tumbuh adalah opsi perencanaan, bukan hasil desain arsitektur atau pernyataan aman.',
  );
  if (baselineEnvelope?.warnings?.length) warnings.push(...baselineEnvelope.warnings.slice(0, 5));

  let summary;
  if (overBudget) {
    const fitOption = suggestions.find((item) => item.within_budget);
    summary = `Anggaran ${formatIDR(budget)} belum cukup untuk rencana saat ini: estimasi RAB ${formatIDR(total)} (${utilization}% dari anggaran, kurang ${formatIDR(total - budget)}).`
      + (fitOption
        ? ` Opsi yang masuk anggaran: ${fitOption.title.toLowerCase()} (${formatIDR(fitOption.estimate_total)}).`
        : ' Belum ada skenario luas/lantai yang masuk anggaran pada data saat ini.');
  } else {
    summary = `Anggaran ${formatIDR(budget)} cukup untuk rencana saat ini: estimasi RAB ${formatIDR(total)} (${utilization}% dari anggaran, sisa ${formatIDR(remaining)}).`;
  }

  return {
    engine: 'budget-consultation',
    status: assessment.status,
    summary,
    budget: {
      nominal: budget,
      source: nominalSource || (nominal ? 'pesan' : 'batas anggaran proyek'),
      formatted: formatIDR(budget),
    },
    assessment,
    land: landAssessment,
    suggestions,
    assumptions,
    warnings: [...new Set(warnings)],
    limitations: [
      'RAB memakai harga dasar proyek referensi; tahun berlaku harga tidak tercatat sehingga bukan harga pasar terkini.',
      'Penilaian tidak menggantikan pemeriksaan engineer atau ketentuan KDB/KLB wilayah.',
    ],
  };
}

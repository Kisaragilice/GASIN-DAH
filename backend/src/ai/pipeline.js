/**
 * Fase 5 — AI Orchestrator (koordinasi antarspecialist).
 *
 * Lapisan ini MENGORDINASI, bukan menghitung:
 * - memilih specialist berdasarkan konteks proyek/permintaan;
 * - meneruskan hasil satu specialist ke specialist berikutnya (`planning` ->
 *   `cost` -> `optimization` -> `qa`);
 * - menjaga konteks percakapan (tabel `orchestrator_runs`);
 * - menangani kegagalan dan hasil `partial` tanpa menghilangkan hasil yang ada.
 *
 * Larangan yang dipegang:
 * - tidak ada RAG kedua: pengetahuan tetap dari Knowledge Engine;
 * - tidak ada kalkulator kedua: angka tetap dari `construction/` lewat
 *   specialist;
 * - specialist tetap bisa dipanggil sendiri (orchestrator tidak wajib).
 */
import { z } from 'zod';
import {
  SPECIALIST_STATUS, combineSpecialistStatus,
} from './specialists/runtime.js';
import {
  runHousePlanning, runCostEstimation, runBudgetOptimization, runQualityAssurance,
} from './specialists/index.js';
import { listWorkCatalog } from './specialists/knowledge.js';

/** Urutan ketergantungan: hasil tahap sebelumnya menjadi input tahap berikutnya. */
export const PIPELINE = Object.freeze(['house_planning', 'cost_estimation', 'budget_optimization', 'quality_assurance']);

/** Perintah yang dikenali dari teks bebas; dipakai memilih tahap. */
const INTENT_RULES = [
  { key: 'planning', words: ['ruang', 'zona', 'lahan', 'denah', 'tata letak', 'kamar', 'lantai', 'program ruang'] },
  { key: 'cost', words: ['rab', 'biaya', 'anggaran', 'harga', 'estimasi', 'material', 'ahsp', 'volume'] },
  { key: 'optimization', words: ['optimasi', 'optimalkan', 'hemat', 'penghematan', 'alternatif', 'efisiensi'] },
  { key: 'qa', words: ['periksa', 'qa', 'konsisten', 'validasi', 'audit', 'temuan', 'kelengkapan'] },
];

export const orchestratorInputSchema = z.object({
  /** Teks bebas pengguna. Bila ada, intent dideteksi dari sini. */
  message: z.string().max(2000).optional(),
  /** Pilih tahap eksplisit. Bila kosong, ditentukan dari `message`. */
  stages: z.array(z.enum(PIPELINE)).optional(),
  /** Jalankan semua tahap. */
  run_all: z.boolean().optional(),
  planning: z.record(z.string(), z.any()).optional(),
  cost: z.record(z.string(), z.any()).optional(),
  optimization: z.record(z.string(), z.any()).optional(),
  qa: z.record(z.string(), z.any()).optional(),
  /** Melanjutkan percakapan sebelumnya; konteks dimuat dari DB. */
  conversation_id: z.number().int().positive().optional(),
  narrate: z.boolean().optional(),
}).strict();

/* ------------------------------------------------------------------ */
/* Deteksi intent                                                      */
/* ------------------------------------------------------------------ */

/**
 * Tentukan tahap yang dibutuhkan. Urutan selalu mengikuti PIPELINE agar
 * dependensi tidak dilanggar (cost butuh planning, qa butuh sisanya).
 */
export function detectStages({ message, stages, run_all } = {}) {
  if (run_all) return [...PIPELINE];
  if (Array.isArray(stages) && stages.length > 0) {
    // Pertahankan urutan pipeline, buang duplikat.
    return PIPELINE.filter((stage) => stages.includes(stage));
  }

  const text = String(message || '').toLowerCase();
  if (!text.trim()) {
    // Tanpa petunjuk apa pun: cukup planning + cost, itu inti perencanaan.
    return ['house_planning', 'cost_estimation'];
  }

  const wanted = new Set();
  for (const rule of INTENT_RULES) {
    if (rule.words.some((word) => text.includes(word))) wanted.add(rule.key);
  }
  if (wanted.size === 0) return ['house_planning', 'cost_estimation'];

  // Biaya membutuhkan program ruang; izinkan planning tetap dijalankan.
  if (wanted.has('cost')) wanted.add('planning');
  // Optimasi membutuhkan RAB; QA membutuhkan hasil sebelumnya.
  if (wanted.has('optimization')) { wanted.add('planning'); wanted.add('cost'); }
  if (wanted.has('qa')) { wanted.add('planning'); wanted.add('cost'); }

  const map = {
    planning: 'house_planning',
    cost: 'cost_estimation',
    optimization: 'budget_optimization',
    qa: 'quality_assurance',
  };
  return PIPELINE.filter((stage) => wanted.has(Object.keys(map).find((key) => map[key] === stage)));
}

/* ------------------------------------------------------------------ */
/* Konteks percakapan                                                  */
/* ------------------------------------------------------------------ */

export function ensureConversationTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS orchestrator_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      project_id INTEGER,
      message TEXT,
      stages TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'running',
      context TEXT NOT NULL DEFAULT '{}',
      specialists TEXT NOT NULL DEFAULT '[]',
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_orchestrator_runs_user ON orchestrator_runs(user_id, id DESC)');
}

/** Konteks yang dibawa antar tahap dan antar percakapan. */
export function buildContext(project, previous) {
  const land = project?.land_info || {};
  const building = project?.building_requirements || {};
  return {
    ...(previous || {}),
    project: {
      id: project?.id ?? null,
      name: project?.name ?? null,
      location: project?.location ?? null,
      budget_limit: project?.budget_limit ?? null,
      land_info: land,
      building_requirements: building,
    },
  };
}

/**
 * Susun data proyek untuk take-off RAB.
 *
 * Luas bangunan diambil dari hasil house_planning bila ada (dihitung dari
 * program ruang), lalu dari luas lahan/tapak, lalu dari denah × lantai.
 * Tidak ada luas yang dikarang: bila semuanya kosong, `null` dikembalikan
 * dan specialist melaporkan bahwa RAB hanya bisa memakai volume referensi.
 */
export function buildTakeoffProject(context) {
  const project = context.project || {};
  const land = project.land_info || {};
  const building = project.building_requirements || {};
  const planning = context.planning || {};

  const floors = Number(building.floors) || Number(planning.floors) || 1;
  const landArea = Number(land.area)
    || (Number(land.length) > 0 && Number(land.width) > 0
      ? Number(land.length) * Number(land.width)
      : null);

  // Luas bangunan: hasil planning paling akurat (dari program ruang).
  const buildingArea = Number(planning.building_area)
    || (Number(landArea) ? Number(landArea) * 0.6 * floors : null);

  if (!buildingArea) return null;

  const bathrooms = Number(building.bathrooms)
    || (Array.isArray(building.rooms)
      ? building.rooms
        .filter((room) => /mandi|wc|toilet|bath/i.test(`${room.key || ''} ${room.type || ''} ${room.label || ''}`))
        .reduce((sum, room) => sum + (Number(room.count) || 1), 0)
      : null)
    || null;

  return {
    building_area: Number(Number(buildingArea).toFixed(2)),
    floors,
    ...(Number(landArea) ? { land_area: Number(landArea) } : {}),
    ...(Number(land.length) > 0 && Number(land.width) > 0
      ? { length: Number(land.length), width: Number(land.width) }
      : {}),
    ...(bathrooms ? { bathrooms } : {}),
    ...(Array.isArray(building.rooms) && building.rooms.length > 0
      ? {
        rooms: building.rooms.map((room) => ({
          type: String(room.type || room.key || 'ruang'),
          count: Number(room.count) || 1,
          ...(Number(room.area) > 0 ? { area: Number(room.area) } : {}),
        })),
      }
      : {}),
    ...(Number(building.ceiling_height_m) > 0 ? { ceiling_height: Number(building.ceiling_height_m) } : {}),
    ...(building.quality_mix && typeof building.quality_mix === 'object'
      ? { quality_mix: building.quality_mix }
      : {}),
  };
}

/**
 * Terjemahkan konteks proyek -> input tiap specialist.
 * Rantai: planning.rooms -> cost.items; cost.lines -> optimization baseline.
 */
function buildStageInput(stage, context, overrides = {}) {
  const project = context.project || {};
  const land = project.land_info || {};
  const building = project.building_requirements || {};

  if (stage === 'house_planning') {
    return {
      occupants: Number(building.occupants) || 4,
      floors: Number(building.floors) || 1,
      land: land.length || land.width
        ? { length: Number(land.length) || undefined, width: Number(land.width) || undefined }
        : (Number(land.area) ? { area: Number(land.area) } : undefined),
      ...overrides,
    };
  }

  if (stage === 'cost_estimation') {
    // Volume pekerjaan diturunkan dari data proyek + program ruang hasil
    // house_planning. Tanpa `project`, specialist memakai volume RAB
    // referensi (perilaku lama) — dan itu dilaporkan sebagai peringatan,
    // karena totalnya tidak lagi bergantung pada proyek pengguna.
    const items = Array.isArray(overrides.items) ? overrides.items : undefined;
    const takeoffProject = buildTakeoffProject(context);
    const documents = Array.isArray(context.documents) && context.documents.length > 0
      ? context.documents
      : undefined;
    return {
      budget_limit: Number(project.budget_limit) || undefined,
      ...(takeoffProject ? { project: takeoffProject } : {}),
      ...(documents ? { documents } : {}),
      ...overrides,
      ...(items ? { items } : {}),
    };
  }

  if (stage === 'budget_optimization') {
    const detailed = Array.isArray(context.baseline_items) && context.baseline_items.length > 0
      ? context.baseline_items
      : undefined;
    const codes = Array.isArray(context.baseline_wbs) && context.baseline_wbs.length > 0
      ? context.baseline_wbs
      : undefined;
    return {
      budget_limit: Number(project.budget_limit) || undefined,
      ...(detailed ? { baseline_details: detailed } : {}),
      ...(!detailed && codes ? { baseline_items: codes } : {}),
      ...overrides,
    };
  }

  if (stage === 'quality_assurance') {
    const planning = context.planning || {};
    const cost = context.cost || {};
    const documents = Array.isArray(context.documents) && context.documents.length > 0
      ? context.documents
      : undefined;
    return {
      planning: {
        building_area: planning.building_area ?? undefined,
        land_area: planning.land_area ?? undefined,
        floors: planning.floors ?? undefined,
        rooms: planning.rooms ?? undefined,
      },
      budget_limit: Number(project.budget_limit) || undefined,
      ...(documents ? { documents } : {}),
      ...overrides,
      // Klaim diambil dari hasil biaya agar QA memverifikasi angka yang
      // benar-benar dipakai, bukan angka baru. Sertakan `source` dan angka
      // baris agar QA memverifikasi aritmetika RAB proyek, bukan volume
      // katalog referensi.
      claims: overrides.claims ?? (Array.isArray(cost.lines)
        ? cost.lines
          .filter((line) => line.wbs_code && typeof line.volume === 'number')
          .slice(0, 50)
          .map((line) => ({
            wbs_code: line.wbs_code,
            name: line.name ?? null,
            volume: line.volume,
            unit: line.unit ?? null,
            unit_price: line.unit_price ?? null,
            total: line.total ?? null,
            status: line.status ?? null,
            missing_price_count: line.missing_price_count ?? 0,
            missing_components: line.missing_components ?? [],
            volume_basis: line.volume_basis ?? null,
            source: 'project_takeoff',
          }))
        : undefined),
    };
  }

  return overrides;
}

/* ------------------------------------------------------------------ */
/* Eksekusi                                                            */
/* ------------------------------------------------------------------ */

const RUNNERS = {
  house_planning: runHousePlanning,
  cost_estimation: runCostEstimation,
  budget_optimization: runBudgetOptimization,
  quality_assurance: runQualityAssurance,
};

/**
 * Jalankan pipeline. Setiap tahap menerima hasil tahap sebelumnya; kegagalan
 * satu tahap tidak menghentikan tahap lain yang tidak bergantung padanya,
 * tetapi dicatat dan dilaporkan.
 */
export async function runPipeline({
  stages = PIPELINE, context = {}, overrides = {}, db, llm, narrate = false, onStage = null,
} = {}) {
  const state = { ...context };
  const results = {};
  const failures = [];
  const skipped = [];
  const timeline = [];

  for (const stage of PIPELINE) {
    if (!stages.includes(stage)) { skipped.push(stage); continue; }

    // Dependensi: bila tahap prasyarat gagal, lanjutkan dengan data seadanya
    // tetapi catat alasannya (tidak menebak).
    const input = buildStageInput(stage, state, overrides[stage] || {});
    const started = Date.now();

    try {
      const envelope = await RUNNERS[stage]({ input, db, llm, narrate });
      results[stage] = envelope;
      const key = {
        house_planning: 'planning',
        cost_estimation: 'cost',
        budget_optimization: 'optimization',
        quality_assurance: 'qa',
      }[stage];
      state[key] = envelope.result;

      // Bawa pekerjaan terhitung BESERTA volumenya agar tahap berikutnya
      // memakai RAB yang sama. Sebelumnya hanya kode WBS yang diteruskan,
      // sehingga optimasi anggaran jatuh kembali ke volume katalog dan
      // baseline-nya berbeda dari RAB proyek.
      if (stage === 'cost_estimation' && Array.isArray(envelope.result?.lines)) {
        state.baseline_items = envelope.result.lines
          .filter((line) => line.wbs_code && typeof line.volume === 'number')
          .map((line) => ({
            wbs_code: line.wbs_code,
            work_code: line.work_code ?? null,
            name: line.name ?? null,
            volume: line.volume,
            unit: line.unit ?? null,
          }));
        state.baseline_wbs = state.baseline_items.map((line) => line.wbs_code);
      }

      timeline.push({
        stage,
        status: envelope.status,
        duration_ms: Date.now() - started,
        summary: envelope.summary,
      });
      if (onStage) onStage({ stage, envelope });
    } catch (error) {
      failures.push({ stage, error: error.message });
      results[stage] = null;
      timeline.push({
        stage, status: 'failed', duration_ms: Date.now() - started, summary: error.message,
      });
      if (onStage) onStage({ stage, error });
    }
  }

  return { results, context: state, failures, skipped, timeline };
}

/**
 * Ringkas hasil pipeline menjadi jawaban tingkat sistem.
 * Tidak menambah angka baru: hanya menyusun ulang fakta dari specialist.
 */
export function summarizePipeline({ results, failures, skipped } = {}) {
  const done = Object.entries(results).filter(([, envelope]) => envelope);
  const status = done.length === 0
    ? SPECIALIST_STATUS.UNAVAILABLE
    : combineSpecialistStatus(done.map(([, envelope]) => envelope.status));

  const parts = [];
  {
    const planning = results.house_planning;
    if (planning) {
      parts.push(`Luas bangunan ${planning.result.building_area} m2 untuk ${planning.result.occupants} penghuni.`);
    }
    const cost = results.cost_estimation;
    if (cost) {
      const total = cost.result.grand_total ?? cost.result.total;
      parts.push(total !== null && total !== undefined
        ? `RAB terhitung Rp${total} (${cost.result.counts?.complete ?? 0} baris lengkap, ${cost.result.counts?.unavailable ?? 0} belum).`
        : 'RAB belum dapat dihitung.');
    }
    const optimization = results.budget_optimization;
    if (optimization) {
      const scenarios = Array.isArray(optimization.result.scenarios) ? optimization.result.scenarios : [];
      if (scenarios.length > 0 && typeof optimization.result.total_savings_computed === 'number') {
        parts.push(`Selisih skenario Rp${optimization.result.total_savings_computed.toLocaleString('id-ID')} (belum tervalidasi teknis).`);
      } else {
        const top = (Array.isArray(optimization.result.top_contributors) ? optimization.result.top_contributors : [])
          .filter((item) => item?.name)
          .slice(0, 3)
          .map((item) => (
            typeof item.share_pct === 'number'
              ? `${item.name} (${String(item.share_pct).replace('.', ',')}% biaya)`
              : item.name
          ));
        parts.push(
          `Belum ada perubahan pekerjaan yang dipilih, jadi penghematan belum dapat dipastikan${top.length ? `; biaya terbesar ada pada ${top.join(', ')}` : ''}.`,
        );
      }
    }
    const qa = results.quality_assurance;
    if (qa) {
      const counts = qa.result.findings_by_severity || {};
      parts.push(`QA: ${counts.Critical || 0} Critical, ${counts.High || 0} High dari ${qa.result.checked_rows} baris.`);
    }
    parts.push('Semua angka dihitung dari data proyek dan tidak diubah oleh penjelasan AI.');
  }

  const missing = [...new Set(done.flatMap(([, envelope]) => envelope.missing_information || []))];
  const warnings = [...new Set(done.flatMap(([, envelope]) => envelope.warnings || []))];
  const nextActions = [...new Set(done.flatMap(([, envelope]) => envelope.next_actions || []))];
  const sources = [];
  const seen = new Set();
  for (const [, envelope] of done) {
    for (const source of envelope.sources || []) {
      const key = `${source.kind}:${source.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sources.push(source);
    }
  }

  return {
    status,
    summary: parts.join(' '),
    stages_run: done.map(([stage]) => stage),
    stages_skipped: skipped || [],
    failures,
    assumptions: [...new Set(done.flatMap(([, envelope]) => envelope.assumptions || []))],
    missing_information: missing,
    warnings,
    sources,
    next_actions: nextActions,
    specialists: Object.fromEntries(done.map(([stage, envelope]) => [stage, {
      status: envelope.status,
      summary: envelope.summary,
      llm: envelope.llm,
      calculations: envelope.calculations?.length ?? 0,
    }])),
  };
}

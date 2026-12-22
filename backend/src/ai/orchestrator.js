import { config } from '../config.js';
import { getDb } from '../db.js';
import { AGENTS } from './agents.js';
import { defaultLLM, estimateCost } from './llm.js';
import { executeTool } from './tools.js';
import { narrate, verifyNarrationNumbers } from './specialists/runtime.js';
import { getProjectDocuments, documentContextStats } from './documents.js';

const FACT_KEY = {
  house_planning: 'house',
  cost_estimation: 'cost',
  budget_optimization: 'optimization',
  quality_assurance: 'qa',
};

const parseJson = (value, fallback = null) => {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
};

export const safeJson = (value) => {
  try { return JSON.stringify(value); } catch { return JSON.stringify({ error: 'tidak dapat diserialisasi' }); }
};

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
const round = (value, digits = 2) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const formatIDR = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

/** Label manusia untuk status RAB; nilai tersimpan tetap berupa token. */
export const rabStatusLabel = (status) => ({
  approved: 'disetujui',
  changes_requested: 'perlu revisi',
  rejected: 'ditolak',
  pending_review: 'menunggu',
  pending: 'menunggu',
  unvalidated: 'belum divalidasi',
}[status] || status);

export function parseProject(row) {
  if (!row) return null;
  return {
    ...row,
    land_info: parseJson(row.land_info, {}),
    building_requirements: parseJson(row.building_requirements, {}),
  };
}

export function createAnalysis(projectId, mode = config.ai.mode) {
  const db = getDb();
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    const error = new Error('Proyek tidak ditemukan');
    error.status = 404;
    error.code = 'PROJECT_NOT_FOUND';
    throw error;
  }

  const result = db.prepare(
    `INSERT INTO analysis_results (project_id, status, mode, progress)
     VALUES (?, 'queued', ?, 0)`
  ).run(projectId, mode);

  return { id: Number(result.lastInsertRowid), project_id: Number(projectId), status: 'queued', mode };
}

/* ------------------------------------------------------------------ */
/* LLM agent loop                                                      */
/* ------------------------------------------------------------------ */

/**
 * Fase 4 — agen TIDAK lagi menyusun angka.
 *
 * Sebelumnya `runLlmAgent()` memberi model loop tool-calling dan menerima
 * `total_estimate` / `potential_savings` / `zonations` karangan model sebagai
 * hasil. Jalur itu dihapus: angka selalu dari `agents.js` (yang meneruskan ke
 * `construction/`), dan LLM hanya diminta narasi atas fakta yang sudah jadi.
 *
 * `mode: llm` kini berarti "narasi dihasilkan model", bukan "model menghitung".
 */
/** Catat satu langkah deterministik ke `tool_calls` agar jejak tetap terlihat di UI. */
function recordCalculation(ctx, { step, kind, value, unit, status }) {
  try {
    const insert = ctx.db.prepare(
      `INSERT INTO tool_calls (analysis_id, execution_id, agent_name, tool_name, arguments, status, duration_ms)
       VALUES (?, ?, ?, ?, ?, 'ok', 0)`
    ).run(ctx.analysisId, ctx.currentExecutionId, ctx.agentName, step, safeJson({ kind }));
    ctx.db.prepare(`UPDATE tool_calls SET result = ? WHERE id = ?`)
      .run(safeJson({ value, unit, status }), Number(insert.lastInsertRowid));
    ctx.toolTrace.push({ agent: ctx.agentName, tool: step, arguments: { kind }, status: 'ok', duration_ms: 0 });
  } catch {
    // Jejak gagal dicatat bukan alasan menggagalkan analisis.
  }
}

async function runAgentWithNarration(agent, ctx, llm, deadline) {
  const output = await agent.fallback(ctx);
  for (const entry of output.specialist?.calculations || []) recordCalculation(ctx, entry);

  // Periksa batas waktu SEBELUM memanggil model. Sebelumnya pemeriksaan ada
  // setelah panggilan, jadi tidak pernah mencegah timeout pada agen terakhir:
  // narasi yang sudah lewat anggaran tetap diminta dan memblokir analisis.
  let narration;
  if (Date.now() > deadline) {
    narration = { narration: null, ok: false, skipped: false, error: null };
  } else {
    narration = await narrate({ specialist: agent.name, envelope: {
      agent: agent.name,
      status: output.status || 'complete',
      summary: output.specialist?.summary || '',
      result: output,
      assumptions: output.assumptions || [],
      missing_information: output.missing_information || [],
      warnings: output.warnings || [],
      documents: Array.isArray(ctx.documents) ? ctx.documents : [],
    }, llm });
  }

  let mode = 'deterministic';
  let warning = null;
  if (narration.narration) {
    mode = 'llm';
    if (!narration.ok) {
      warning = `Narasi memuat angka tanpa sumber (${narration.unverified_numbers.join(', ')}); tidak dipakai sebagai sumber angka.`;
    }
  } else if (narration.error) {
    // Kegagalan LLM selalu dilaporkan, bukan didiamkan: hasil tetap lengkap
    // tetapi penyebab narasi tidak ada harus terlihat.
    warning = `Narasi LLM gagal: ${narration.error}`;
  } else {
    warning = 'Batas waktu analisis tercapai; narasi dilewati.';
  }

  // `failed` = LLM tidak bisa dipakai (koneksi/timeout/config). Hanya kondisi
  // ini yang menghentikan panggilan berikutnya. Narasi yang memuat angka asing
  // tetap disimpan sebagai penjelasan, tetapi ditandai dan tidak dipercaya.
  const failed = Boolean(narration.error) && !narration.skipped;
  return {
    output,
    narration,
    mode,
    warning,
    failed,
    usage: narration.usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

/* ------------------------------------------------------------------ */
/* Timeline & approvals                                                */
/* ------------------------------------------------------------------ */

function addDays(date, days) {
  const next = new Date(date.getTime() + days * 86400000);
  return next.toISOString().slice(0, 10);
}

export function buildTimeline({ project, cost, house }) {
  // Timeline bersifat opsional (Tahap 1). Fase tetap dihitung karena dipakai
  // untuk progres, tetapi `enabled: false` menandai pengguna tidak meminta
  // jadwal konstruksi sehingga UI tidak menampilkannya sebagai timeline resmi.
  const enabled = project?.building_requirements?.timeline_enabled !== false;
  const total = Number(cost?.total_estimate) || 300000000;
  const totalWeeks = clamp(Math.round(total / 22000000) + 6, 8, 48);
  const start = new Date();
  const progress = clamp(Number(project.progress) || 0, 0, 100);

  const blueprint = [
    { id: 'persiapan', name: 'Persiapan', weight: 0.08, tasks: ['Survei lahan', 'Perizinan', 'Mobilisasi'] },
    { id: 'struktur', name: 'Struktur', weight: 0.37, tasks: ['Pondasi', 'Kolom & balok', 'Plat lantai'] },
    { id: 'fasing', name: 'Fasing', weight: 0.25, tasks: ['Dinding', 'Plester & acian', 'Kusen'] },
    { id: 'finishing', name: 'Finishing', weight: 0.25, tasks: ['Keramik', 'Pengecatan', 'Instalasi MEP'] },
    { id: 'serah_terima', name: 'Serah Terima', weight: 0.05, tasks: ['Pembersihan', 'Punch list', 'Serah terima'] },
  ];

  let cursor = 0;
  const phases = blueprint.map((phase, index) => {
    const startWeek = Math.round(totalWeeks * cursor);
    cursor += phase.weight;
    const endWeek = Math.round(totalWeeks * cursor);
    const startDay = Math.round(startWeek * 7);
    const endDay = Math.round(endWeek * 7);
    const startPct = Math.round((startWeek / totalWeeks) * 100);
    const endPct = Math.round((endWeek / totalWeeks) * 100);
    const phaseProgress = clamp(Math.round(((progress - startPct) / Math.max(1, endPct - startPct)) * 100), 0, 100);

    return {
      id: phase.id,
      name: phase.name,
      order: index + 1,
      start_date: addDays(start, startDay),
      end_date: addDays(start, endDay),
      duration_weeks: Math.max(1, endWeek - startWeek),
      progress: phaseProgress,
      status: phaseProgress >= 100 ? 'completed' : phaseProgress > 0 ? 'active' : 'pending',
      tasks: phase.tasks.map((task, i) => ({
        name: task,
        done: phaseProgress >= ((i + 1) / phase.tasks.length) * 100,
      })),
    };
  });

  return {
    enabled,
    start_date: addDays(start, 0),
    end_date: addDays(start, totalWeeks * 7),
    total_weeks: totalWeeks,
    progress,
    current_phase: phases.find((phase) => phase.status === 'active')?.id || phases[0].id,
    phases,
    phases_from_planning: house?.phases || [],
  };
}

/**
 * Susun approval manusia beserta dampak nyata setiap opsi (Tahap 2).
 * Keputusan tidak mengubah angka RAB; ia mengubah status validasi RAB
 * (`rab_status`), status analisis, dan status proyek.
 */
function buildApprovals({ analysisId, project, cost, qa, documents = [] }) {
  const db = getDb();
  const approvals = [];
  const budgetLimit = Number(project.budget_limit) || 0;
  const totalEstimate = Number(cost?.total_estimate) || 0;
  const counts = cost?.counts || {};
  const docStats = documentContextStats(documents);
  const totalLines = (counts.complete ?? 0) + (counts.partial ?? 0) + (counts.unavailable ?? 0);

  // Approval lama dari analisis sebelumnya yang masih menunggu tidak boleh
  // menumpuk dan ditanyakan ulang. Tandai kedaluwarsa (bukan dihapus agar
  // riwayat audit tetap ada); hanya analisis terbaru yang punya approval aktif.
  db.prepare(
    `UPDATE approvals SET status = 'superseded'
     WHERE status = 'pending'
       AND analysis_id IN (SELECT id FROM analysis_results WHERE project_id = ? AND id <> ?)`
  ).run(project.id, analysisId);

  if (budgetLimit > 0 && totalEstimate > budgetLimit) {
    const over = totalEstimate - budgetLimit;
    const pct = round((totalEstimate / budgetLimit) * 100, 1);
    approvals.push({
      decision_type: 'budget_approval',
      title: `Anggaran terlampaui ${formatIDR(over)}`,
      description: `Perkiraan biaya ${formatIDR(totalEstimate)} melebihi batas ${formatIDR(budgetLimit)} (${pct}% dari anggaran). Tentukan apakah batas anggaran dinaikkan, lingkup dikurangi, atau RAB dihitung ulang.`,
      options: [
        {
          value: 'approve',
          label: `Naikkan anggaran ke ${formatIDR(totalEstimate)}`,
          description: `Terima kelebihan ${formatIDR(over)} sebagai batas anggaran baru proyek.`,
          impact: 'Batas anggaran proyek mengikuti RAB ini; proyek siap masuk pelaksanaan.',
          effect: { rab_status: 'approved', project_status: 'in_progress' },
        },
        {
          value: 'adjust',
          label: 'Kurangi lingkup agar muat anggaran',
          description: `Rapikan ruang/material agar total turun minimal ${formatIDR(over)}.`,
          impact: 'RAB ditandai perlu revisi dan belum dipakai sampai lingkup disesuaikan.',
          effect: { rab_status: 'changes_requested', project_status: 'waiting_approval' },
        },
        {
          value: 'reject',
          label: 'Tolak RAB ini',
          description: 'Tidak memakai perkiraan biaya ini; ajukan perhitungan ulang.',
          impact: 'RAB ditolak dan proyek ditahan sampai analisis diulang.',
          effect: { rab_status: 'rejected', project_status: 'waiting_approval' },
        },
      ],
    });
  }

  const issues = Array.isArray(qa?.issues) ? qa.issues : [];
  const critical = issues.filter((issue) => issue.severity === 'critical');
  if (critical.length > 0 || (qa?.compliance_status && qa.compliance_status !== 'PASSED')) {
    const topReason = critical.length > 0
      ? `${critical.length} temuan kritis: ${critical.slice(0, 2).map((issue) => issue.message).join('; ')}`
      : `Status pemeriksaan belum lulus (${qa?.compliance_status || 'belum diketahui'}); tinjau rekomendasi QA.`;
    approvals.push({
      decision_type: 'safety_approval',
      title: critical.length > 0 ? `${critical.length} temuan kritis perlu keputusan` : 'Pemeriksaan kualitas belum lulus',
      description: `${topReason} Tentukan apakah temuan diterima dengan catatan perbaikan atau perlu diperiksa engineer.`,
      options: [
        {
          value: 'approve',
          label: 'Terima dengan catatan perbaikan',
          description: 'Lanjutkan proyek sambil mencatat temuan sebagai risiko yang disadari.',
          impact: 'Temuan dicatat sebagai risiko yang diterima; proyek boleh lanjut ke tahap berikutnya.',
          effect: { project_status: 'in_progress' },
        },
        {
          value: 'engineer',
          label: 'Tahan untuk review engineer',
          description: 'Jangan pakai hasil ini sampai ada pemeriksaan teknis manual.',
          impact: 'Proyek ditahan menunggu review engineer; RAB belum dipakai.',
          effect: { rab_status: 'changes_requested', project_status: 'waiting_approval' },
        },
        {
          value: 'reject',
          label: 'Tolak dan perbaiki dulu',
          description: 'Temuan harus diselesaikan sebelum RAB dapat dipakai.',
          impact: 'RAB ditandai perlu revisi dan proyek ditahan.',
          effect: { rab_status: 'changes_requested', project_status: 'waiting_approval' },
        },
      ],
    });
  }

  // Validasi RAB selalu memerlukan keputusan manusia sebelum RAB dianggap
  // tervalidasi. Deskripsi menyebut kondisi aktual (baris belum dihitung &
  // anggaran) agar pengguna tidak menjawab pertanyaan template tanpa konteks.
  const incomplete = (counts.partial ?? 0) + (counts.unavailable ?? 0);
  const validationNotes = [
    `${totalLines} baris pekerjaan (${counts.complete ?? 0} lengkap${incomplete ? `, ${incomplete} belum lengkap` : ''})`,
    `total ${formatIDR(totalEstimate)}`,
    budgetLimit > 0 ? (totalEstimate > budgetLimit ? `melebihi anggaran ${formatIDR(totalEstimate - budgetLimit)}` : `masih di bawah anggaran ${formatIDR(budgetLimit - totalEstimate)}`) : 'tanpa batas anggaran',
  ];
  approvals.push({
    decision_type: 'rab_validation',
    title: 'Validasi akhir RAB',
    description: `Kondisi RAB: ${validationNotes.join(' · ')}.${incomplete ? ' Baris yang belum lengkap tidak masuk total (atau hanya dihitung sebagian), jadi angka akhir masih bisa berubah bila data dilengkapi.' : ''}`,
    options: [
      {
        value: 'approve',
        label: 'Validasi dan pakai RAB ini',
        description: 'RAB dianggap sah sebagai dasar perencanaan dan pelaksanaan.',
        impact: 'RAB berstatus disetujui; angka hasil hitung tidak diubah oleh keputusan ini.',
        effect: { rab_status: 'approved', project_status: 'in_progress' },
      },
      {
        value: 'adjust',
        label: 'Minta revisi data/lingkup',
        description: 'Lengkapi harga/komponen atau sesuaikan lingkup lalu hitung ulang.',
        impact: 'RAB disimpan sebagai draf (perlu revisi) dan belum boleh dipakai.',
        effect: { rab_status: 'changes_requested', project_status: 'waiting_approval' },
      },
      {
        value: 'reject',
        label: 'Tolak RAB ini',
        description: 'Tidak memakai RAB ini; perlu perhitungan ulang dari awal.',
        impact: 'RAB ditolak dan proyek ditahan menunggu analisis ulang.',
        effect: { rab_status: 'rejected', project_status: 'waiting_approval' },
      },
    ],
  });

  const insert = db.prepare(
    `INSERT INTO approvals (analysis_id, decision_type, title, description, options, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`
  );
  const insertEvent = db.prepare(
    `INSERT INTO approval_events
       (analysis_id, project_id, approval_id, actor_type, action, decision_type, to_status, payload)
     VALUES (?, ?, ?, 'system', 'created', ?, 'pending', ?)`
  );
  const created = [];
  for (const approval of approvals) {
    const result = insert.run(analysisId, approval.decision_type, approval.title, approval.description, safeJson(approval.options));
    const approvalId = Number(result.lastInsertRowid);
    insertEvent.run(
      analysisId, project.id, approvalId, approval.decision_type,
      safeJson({
        title: approval.title,
        options: approval.options.map((option) => ({
          value: option.value, label: option.label, impact: option.impact || null, effect: option.effect || null,
        })),
      }),
    );
    created.push({ ...approval, id: approvalId });
  }
  return created;
}

/**
 * Terapkan status validasi RAB tanpa menyentuh angka hasil hitung. Nilai
 * `validation` disimpan di dalam JSON `rab_estimate` dan kolom `rab_status`
 * agar dapat dibaca UI, export, dan audit.
 */
export function applyRabValidation(db, analysisId, {
  status, userId = null, note = null, decisions = [],
}) {
  const row = db.prepare('SELECT rab_estimate FROM analysis_results WHERE id = ?').get(analysisId);
  if (!row) return null;
  const rab = parseJson(row.rab_estimate, null);
  if (!rab || typeof rab !== 'object') return null;
  const decidedAt = new Date().toISOString();
  rab.validation = {
    status,
    accepted: status === 'approved',
    decided_by: userId,
    decided_at: decidedAt,
    note,
    decisions,
  };
  db.prepare(
    `UPDATE analysis_results
     SET rab_status = ?, rab_validated_at = ?, rab_validated_by = ?, rab_estimate = ?
     WHERE id = ?`
  ).run(status, status === 'pending_review' ? null : decidedAt, userId, safeJson(rab), analysisId);
  return rab.validation;
}

function buildSummary({ project, cost, optimization, qa, approvals, documents = [] }) {
  const parts = [
    `Analisis 4 agen selesai untuk “${project.name}”.`,
    cost?.total_estimate ? `Estimasi RAB ${formatIDR(cost.total_estimate)}.` : null,
  ];
  if (documents.length > 0) {
    const stats = documentContextStats(documents);
    parts.push(`${documents.length} dokumen proyek dipakai sebagai konteks (${stats.extracted} terbaca teksnya).`);
  }

  const budgetLimit = Number(project.budget_limit) || 0;
  if (budgetLimit > 0 && cost?.total_estimate) {
    parts.push(`Setara ${round((cost.total_estimate / budgetLimit) * 100, 1)}% dari anggaran.`);
  }
  if (optimization?.potential_savings) {
    parts.push(`Potensi penghematan ${formatIDR(optimization.potential_savings)}.`);
  }
  if (qa?.compliance_status) {
    parts.push(`Status QA: ${qa.compliance_status} (skor ${qa.quality_score ?? '-'}).`);
  }
  if (approvals.length > 0) {
    parts.push(`${approvals.length} keputusan menunggu approval manusia.`);
  } else {
    parts.push('Tidak ada approval kritis; hasil siap ditinjau.');
  }
  return parts.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                       */
/* ------------------------------------------------------------------ */

/**
 * Proyek/analisis dihapus saat permintaan masih menunggu di antrean.
 * Bukan kegagalan sistem: antrean menandai `cancelled` dan tidak menulis log
 * error (lihat `AiQueue.start`).
 */
export class AnalysisCancelledError extends Error {
  constructor(message = 'Analisis dibatalkan karena proyek atau analisis sudah dihapus.') {
    super(message);
    this.name = 'AnalysisCancelledError';
    this.code = 'ANALYSIS_CANCELLED';
    this.status = 409;
  }
}

function assertAnalysisActive(db, analysisId, projectId) {
  const row = db.prepare(
    `SELECT a.id FROM analysis_results a
     JOIN projects p ON p.id = a.project_id
     WHERE a.id = ? AND p.id = ?`
  ).get(analysisId, projectId);
  if (!row) throw new AnalysisCancelledError();
}

export async function runAnalysis({ analysisId, mode = config.ai.mode, llm = defaultLLM }) {
  const db = getDb();
  const analysis = db.prepare('SELECT * FROM analysis_results WHERE id = ?').get(analysisId);
  if (!analysis) throw new AnalysisCancelledError();

  const project = parseProject(db.prepare('SELECT * FROM projects WHERE id = ?').get(analysis.project_id));
  if (!project) throw new AnalysisCancelledError('Analisis dibatalkan karena proyek sudah dihapus.');

  const runMode = mode || analysis.mode || config.ai.mode;
  const deadline = Date.now() + (config.ai.analysisBudgetMs || 30000);

  db.prepare(`UPDATE analysis_results SET status = 'running', progress = 2, error = NULL WHERE id = ?`).run(analysisId);
  db.prepare(`UPDATE projects SET status = 'in_analysis', updated_at = datetime('now') WHERE id = ?`).run(project.id);

  const documents = getProjectDocuments(db, project.id);
  const ctx = {
    db,
    project,
    analysisId,
    facts: {},
    documents,
    toolTrace: [],
    currentExecutionId: null,
    agentName: null,
    callTool: null,
  };

  const totalCost = { prompt_tokens: 0, completion_tokens: 0, cost: 0 };
  const perAgent = {};
  let llmDisabled = false;

  ctx.callTool = async (name, args) => {
    const started = Date.now();
    const insert = db.prepare(
      `INSERT INTO tool_calls (analysis_id, execution_id, agent_name, tool_name, arguments, status, duration_ms)
       VALUES (?, ?, ?, ?, ?, 'running', 0)`
    ).run(analysisId, ctx.currentExecutionId, ctx.agentName, name, safeJson(args || {}));
    const toolCallId = Number(insert.lastInsertRowid);

    try {
      const { result, durationMs } = await executeTool(name, args || {}, ctx);
      db.prepare(`UPDATE tool_calls SET result = ?, status = 'ok', duration_ms = ? WHERE id = ?`)
        .run(safeJson(result), durationMs, toolCallId);
      ctx.toolTrace.push({ agent: ctx.agentName, tool: name, arguments: args || {}, status: 'ok', duration_ms: durationMs });
      return result;
    } catch (error) {
      const durationMs = Date.now() - started;
      db.prepare(`UPDATE tool_calls SET result = ?, status = 'error', duration_ms = ? WHERE id = ?`)
        .run(safeJson({ error: error.message }), durationMs, toolCallId);
      ctx.toolTrace.push({ agent: ctx.agentName, tool: name, arguments: args || {}, status: 'error', error: error.message, duration_ms: durationMs });
      throw error;
    }
  };

  try {
    for (let index = 0; index < AGENTS.length; index += 1) {
      const agent = AGENTS[index];
      const progress = 5 + Math.round((index / AGENTS.length) * 80);
      // Cek ulang sebelum menulis baris turunan: proyek bisa dihapus saat
      // agen sebelumnya menunggu narasi LLM.
      assertAnalysisActive(db, analysisId, project.id);

      const execution = db.prepare(
        `INSERT INTO agent_executions (analysis_id, project_id, agent_name, agent_label, status, progress, mode)
         VALUES (?, ?, ?, ?, 'running', 5, 'pending')`
      ).run(analysisId, project.id, agent.name, agent.label);
      const executionId = Number(execution.lastInsertRowid);

      ctx.currentExecutionId = executionId;
      ctx.agentName = agent.name;
      db.prepare(`UPDATE analysis_results SET progress = ? WHERE id = ?`).run(progress, analysisId);

      let output = null;
      let agentMode = 'deterministic';
      let reasoning = '';
      let usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
      let errorMessage = null;
      const traceStart = ctx.toolTrace.length;

      // Angka dihitung lebih dulu, selalu. LLM hanya menarasikan hasilnya.
      let narrationResult = null;
      try {
        if (runMode !== 'deterministic' && !llmDisabled) {
          const attempt = await runAgentWithNarration(agent, ctx, llm, deadline);
          output = attempt.output;
          narrationResult = attempt.narration;
          usage = attempt.usage;
          agentMode = attempt.mode;
          errorMessage = attempt.warning;
          // Circuit breaker hanya untuk kegagalan LLM, bukan narasi bertanda.
          if (attempt.failed) llmDisabled = true;
          if (agentMode === 'llm') {
            db.prepare(`UPDATE agent_executions SET mode = 'llm' WHERE id = ?`).run(executionId);
          }
        } else {
          output = await agent.fallback(ctx);
          for (const entry of output.specialist?.calculations || []) recordCalculation(ctx, entry);
        }
      } catch (fallbackError) {
        db.prepare(`UPDATE agent_executions SET status = 'failed', error = ?, executed_at = datetime('now') WHERE id = ?`)
          .run(fallbackError.message, executionId);
        throw fallbackError;
      }

      // `reasoning` = jejak tool + narasi model (bila ada) + peringatan.
      const trace = ctx.toolTrace.slice(traceStart);
      reasoning = trace.length > 0
        ? trace.map((item, i) => `${i + 1}. ${item.tool}(${Object.keys(item.arguments || {}).map((key) => `${key}=${safeJson(item.arguments[key])}`).join(', ')}) → ${item.status}`).join('\n')
        : 'Tidak ada tool yang dipanggil.';
      if (narrationResult?.narration) reasoning += `\n\nNarasi: ${narrationResult.narration}`;
      if (errorMessage) reasoning += `\n\nCatatan: ${errorMessage}`;

      // Angka pada output tidak boleh berasal dari LLM. Periksa narasi bila ada.
      if (narrationResult?.narration) {
        const verdict = verifyNarrationNumbers(narrationResult.narration, output);
        if (!verdict.ok) {
          errorMessage = errorMessage || `Narasi memuat angka tanpa sumber: ${verdict.unverified.join(', ')}`;
        }
      }

      const cost = estimateCost(usage);
      totalCost.prompt_tokens += usage.prompt_tokens;
      totalCost.completion_tokens += usage.completion_tokens;
      totalCost.cost += cost;
      perAgent[agent.name] = {
        mode: agentMode,
        prompt_tokens: usage.prompt_tokens,
        completion_tokens: usage.completion_tokens,
        cost,
        tool_calls: ctx.toolTrace.slice(traceStart).length,
      };

      // Semua agen membawa daftar dokumen proyek yang menjadi konteks.
      if (Array.isArray(documents) && documents.length > 0 && output && typeof output === 'object') {
        output.documents_used = documents.map((doc) => ({
          file_id: doc.file_id, file_name: doc.file_name, extraction_status: doc.extraction_status,
        }));
      }
      ctx.facts[FACT_KEY[agent.name]] = output;

      db.prepare(
        `UPDATE agent_executions
         SET status = 'completed', progress = 100, mode = ?, reasoning = ?, output = ?,
             tokens_input = ?, tokens_output = ?, cost = ?, error = ?, executed_at = datetime('now')
         WHERE id = ?`
      ).run(
        agentMode, reasoning || 'Selesai.', safeJson(output),
        usage.prompt_tokens, usage.completion_tokens, cost, errorMessage, executionId
      );
    }

    // Penghapusan bisa terjadi saat agen terakhir menunggu narasi LLM.
    assertAnalysisActive(db, analysisId, project.id);

    const house = ctx.facts.house || {};
    const cost = ctx.facts.cost || {};
    const optimization = ctx.facts.optimization || {};
    const qa = ctx.facts.qa || {};

    // Timeline opsional: fase selalu dihitung (dipakai untuk progres), tetapi
    // `enabled: false` menandai bahwa pengguna memilih tanpa jadwal konstruksi.
    const timeline = buildTimeline({ project, cost, house });
    const approvals = buildApprovals({ analysisId, project, cost, qa, documents });
    const summary = buildSummary({ project, cost, optimization, qa, approvals, documents });

    const confidences = [house.confidence, cost.confidence, optimization.confidence, qa.confidence]
      .map(Number).filter(Number.isFinite);
    const confidence = confidences.length
      ? round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length, 2)
      : 0;

    const status = approvals.length > 0 ? 'waiting_approval' : 'completed';
    const costTracking = {
      mode: runMode,
      total_prompt_tokens: totalCost.prompt_tokens,
      total_completion_tokens: totalCost.completion_tokens,
      total_cost: Number(totalCost.cost.toFixed(6)),
      per_agent: perAgent,
      total_tool_calls: ctx.toolTrace.length,
      llm_disabled_after_error: llmDisabled,
    };

    db.prepare(
      `UPDATE analysis_results
       SET status = ?, progress = 100, confidence_score = ?, summary = ?,
           zonations = ?, rab_estimate = ?, timeline = ?, optimization = ?, qa_report = ?,
           feasibility = ?, cost_tracking = ?, documents_context = ?,
           rab_status = ?, rab_validated_at = NULL, rab_validated_by = NULL,
           completed_at = datetime('now')
       WHERE id = ?`
    ).run(
      status, confidence, summary,
      safeJson(house.zonations || []),
      safeJson(cost),
      safeJson(timeline),
      safeJson(optimization),
      safeJson(qa),
      safeJson(house.feasibility || {}),
      safeJson(costTracking),
      safeJson(documents),
      approvals.length > 0 ? 'pending_review' : 'unvalidated',
      analysisId
    );

    db.prepare(`UPDATE projects SET latest_analysis_id = ?, status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(analysisId, status === 'waiting_approval' ? 'waiting_approval' : 'in_progress', project.id);

    db.prepare(
      `INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)`
    ).run(
      project.user_id,
      'Analisis AI selesai',
      summary.slice(0, 280)
    );

    return getAnalysisDetail(analysisId);
  } catch (error) {
    // Jika proyek/analisis sudah dihapus (khususnya pembatalan yang disengaja),
    // jangan menulis ke baris yang sudah tidak ada dan jangan mencatat error
    // palsu. Pemeriksaan keberadaan juga mencegah FOREIGN KEY constraint failed.
    const analysisExists = db.prepare('SELECT id FROM analysis_results WHERE id = ?').get(analysisId);
    if (analysisExists) {
      db.prepare(`UPDATE analysis_results SET status = 'failed', error = ?, progress = 100 WHERE id = ?`)
        .run(error.message, analysisId);
    }
    const projectExists = db.prepare('SELECT id FROM projects WHERE id = ?').get(project.id);
    if (projectExists) {
      db.prepare(`UPDATE projects SET status = 'failed', updated_at = datetime('now') WHERE id = ?`).run(project.id);
    }
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Read helpers                                                        */
/* ------------------------------------------------------------------ */

export function getAnalysisDetail(analysisId) {
  const db = getDb();
  const analysis = db.prepare('SELECT * FROM analysis_results WHERE id = ?').get(analysisId);
  if (!analysis) return null;

  const agents = db.prepare('SELECT * FROM agent_executions WHERE analysis_id = ? ORDER BY id').all(analysisId)
    .map((row) => ({
      ...row,
      output: parseJson(row.output, null),
    }));
  const toolCalls = db.prepare('SELECT * FROM tool_calls WHERE analysis_id = ? ORDER BY id').all(analysisId)
    .map((row) => ({
      ...row,
      arguments: parseJson(row.arguments, {}),
      result: parseJson(row.result, null),
    }));
  const approvals = db.prepare('SELECT * FROM approvals WHERE analysis_id = ? ORDER BY id').all(analysisId)
    .map((row) => ({ ...row, options: parseJson(row.options, []) }));
  const auditTrail = db.prepare(
    `SELECT e.*, u.name AS user_name
     FROM approval_events e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE e.analysis_id = ? ORDER BY e.id`
  ).all(analysisId).map((row) => ({ ...row, payload: parseJson(row.payload, {}) }));

  return {
    ...analysis,
    rab_status: analysis.rab_status || 'unvalidated',
    documents_used: parseJson(analysis.documents_context, []),
    audit_trail: auditTrail,
    zonations: parseJson(analysis.zonations, []),
    rab_estimate: parseJson(analysis.rab_estimate, null),
    timeline: parseJson(analysis.timeline, null),
    optimization: parseJson(analysis.optimization, null),
    qa_report: parseJson(analysis.qa_report, null),
    feasibility: parseJson(analysis.feasibility, {}),
    cost_tracking: parseJson(analysis.cost_tracking, null),
    agents,
    tool_calls: toolCalls,
    approvals,
  };
}

export function getLatestAnalysis(projectId) {
  const db = getDb();
  const row = db.prepare('SELECT id FROM analysis_results WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(projectId);
  return row ? getAnalysisDetail(row.id) : null;
}

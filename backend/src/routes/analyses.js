import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import { ApiError, ok, parseJson, parsePagination, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { applyRabValidation, getAnalysisDetail, parseProject, rabStatusLabel } from '../ai/orchestrator.js';
import { buildRabWorkbook, rabExportFilename } from '../export/rab-export.js';
import { getAiQueue } from '../ai/queue.js';

const router = Router();
router.use(authRequired);

const safeJsonEvent = (value) => {
  try { return JSON.stringify(value); } catch { return '{}'; }
};

const decisionSchema = z.object({
  selected_option: z.string().min(1),
  rejection_reason: z.string().max(1000).optional(),
  status: z.enum(['approved', 'rejected', 'changes_requested']).optional(),
});

function ownedAnalysis(req, id) {
  const row = getDb().prepare(
    `SELECT a.*, p.user_id, p.name AS project_name
     FROM analysis_results a JOIN projects p ON p.id = a.project_id
     WHERE a.id = ?`
  ).get(id);

  if (!row) throw new ApiError(404, 'ANALYSIS_NOT_FOUND', 'Analisis tidak ditemukan');
  if (row.user_id !== req.user.id && req.user.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Anda tidak memiliki akses ke analisis ini');
  }
  return row;
}

/**
 * Daftar analisis milik pengguna (untuk halaman AI Agents dan bilah progres
 * analisis global di shell).
 *
 * `?status=` (opsional, dipisah koma) menyaring status, mis.
 * `?status=queued,running`. Dipakai bilah progres agar tidak perlu mengunduh
 * seluruh riwayat hanya untuk mencari analisis yang sedang berjalan.
 */
router.get('/', wrap(async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const db = getDb();
  const statuses = typeof req.query.status === 'string'
    ? req.query.status.split(',').map((entry) => entry.trim()).filter(Boolean)
    : [];
  const allowed = ['queued', 'running', 'pending', 'waiting_approval', 'completed', 'failed', 'approved', 'changes_requested'];
  const invalid = statuses.find((entry) => !allowed.includes(entry));
  if (invalid) throw new ApiError(422, 'INVALID_STATUS', `Status "${invalid}" tidak dikenal`);
  const statusClause = statuses.length ? ` AND a.status IN (${statuses.map(() => '?').join(', ')})` : '';
  const statusArgs = statuses.length ? statuses : [];

  const total = db.prepare(
    `SELECT COUNT(*) AS n FROM analysis_results a
     JOIN projects p ON p.id = a.project_id WHERE p.user_id = ?${statusClause}`
  ).get(req.user.id, ...statusArgs).n;
  const rows = db.prepare(
    `SELECT a.id, a.project_id, a.status, a.mode, a.progress, a.confidence_score,
            a.summary, a.created_at, a.completed_at, p.name AS project_name,
            (SELECT COUNT(*) FROM approvals ap WHERE ap.analysis_id = a.id AND ap.status = 'pending') AS pending_approvals,
            (SELECT COUNT(*) FROM tool_calls t WHERE t.analysis_id = a.id) AS tool_calls
     FROM analysis_results a JOIN projects p ON p.id = a.project_id
     WHERE p.user_id = ?${statusClause}
     ORDER BY a.id DESC LIMIT ? OFFSET ?`
  ).all(req.user.id, ...statusArgs, limit, offset);

  // Lengkapi dengan posisi antrean & waktu nyata (bukan estimasi) agar bilah
  // progres dapat menampilkan "antrean X dari Y" dan durasi berjalan.
  const queue = getAiQueue().stats();
  const activeByAnalysis = new Map();
  for (const entry of queue.active_requests) {
    if (entry.analysis_id != null) activeByAnalysis.set(Number(entry.analysis_id), entry);
  }
  const pendingByAnalysis = new Map();
  for (const entry of queue.pending_summary) {
    if (entry.analysis_id != null) pendingByAnalysis.set(Number(entry.analysis_id), entry);
  }
  const items = rows.map((row) => {
    const active = activeByAnalysis.get(row.id) || null;
    const pending = pendingByAnalysis.get(row.id) || null;
    return {
      ...row,
      queue_position: pending ? pending.position : null,
      queue_total: pending ? queue.pending : null,
      queue_waiting_ms: pending ? pending.waiting_ms : null,
      started_at: active ? active.started_at : null,
      elapsed_ms: active ? active.elapsed_ms : null,
    };
  });
  return ok(res, { items, total, limit, offset }, 'Daftar analisis');
}));

router.get('/:id', wrap(async (req, res) => {
  ownedAnalysis(req, req.params.id);
  const detail = getAnalysisDetail(Number(req.params.id));
  return ok(res, detail, 'Detail analisis');
}));

/** Export RAB analisis ini ke Excel (.xlsx) dari data aktual. */
router.get('/:id/rab/export', wrap(async (req, res) => {
  const owned = ownedAnalysis(req, req.params.id);
  const analysis = getAnalysisDetail(Number(req.params.id));
  if (!analysis?.rab_estimate) throw new ApiError(404, 'BUDGET_NOT_FOUND', 'RAB belum tersedia untuk diekspor');
  const projectRow = getDb().prepare('SELECT * FROM projects WHERE id = ?').get(owned.project_id);
  const project = parseProject(projectRow);
  const floors = getDb().prepare('SELECT * FROM project_floors WHERE project_id = ? ORDER BY floor_index')
    .all(project.id).map((row) => ({ ...row, rooms: parseJson(row.rooms, []) }));
  const buffer = buildRabWorkbook({
    project,
    analysis,
    auditTrail: analysis.audit_trail || [],
    floors: floors.length ? floors : null,
    timeline: analysis.timeline,
  });
  const filename = rabExportFilename({ project, analysis });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store');
  return res.send(buffer);
}));

router.get('/:id/tools', wrap(async (req, res) => {
  ownedAnalysis(req, req.params.id);
  const calls = getDb().prepare('SELECT * FROM tool_calls WHERE analysis_id = ? ORDER BY id').all(req.params.id)
    .map((row) => ({ ...row, arguments: parseJson(row.arguments, {}), result: parseJson(row.result, null) }));
  return ok(res, calls, 'Jejak tool calling');
}));

router.get('/:id/cost', wrap(async (req, res) => {
  const analysis = ownedAnalysis(req, req.params.id);
  return ok(res, parseJson(analysis.cost_tracking, {}), 'Cost tracking');
}));

router.get('/:id/approvals', wrap(async (req, res) => {
  ownedAnalysis(req, req.params.id);
  const approvals = getDb().prepare('SELECT * FROM approvals WHERE analysis_id = ? ORDER BY id').all(req.params.id)
    .map((row) => ({ ...row, options: parseJson(row.options, []) }));
  return ok(res, approvals, 'Daftar approval');
}));

/** Jejak audit keputusan manusia untuk analisis ini. */
router.get('/:id/audit', wrap(async (req, res) => {
  ownedAnalysis(req, req.params.id);
  const events = getDb().prepare(
    `SELECT e.*, u.name AS user_name
     FROM approval_events e LEFT JOIN users u ON u.id = e.user_id
     WHERE e.analysis_id = ? ORDER BY e.id`
  ).all(req.params.id).map((row) => ({ ...row, payload: parseJson(row.payload, {}) }));
  return ok(res, events, 'Jejak audit keputusan');
}));

router.post('/:id/approvals/:approvalId/decision', wrap(async (req, res) => {
  const analysis = ownedAnalysis(req, req.params.id);
  const input = validate(decisionSchema, req.body);

  const approval = getDb().prepare(
    'SELECT * FROM approvals WHERE id = ? AND analysis_id = ?'
  ).get(req.params.approvalId, analysis.id);

  if (!approval) throw new ApiError(404, 'APPROVAL_NOT_FOUND', 'Approval tidak ditemukan');
  if (approval.status !== 'pending') throw new ApiError(409, 'APPROVAL_DECIDED', 'Approval sudah diputuskan');

  const options = parseJson(approval.options, []);
  const selected = options.find((option) => option.value === input.selected_option);
  if (options.length > 0 && !selected) {
    throw new ApiError(422, 'INVALID_OPTION', 'Opsi approval tidak dikenal', options.map((option) => option.value));
  }

  const inferredStatus = input.selected_option === 'reject'
    ? 'rejected'
    : (input.selected_option === 'engineer' || input.selected_option === 'adjust')
      ? 'changes_requested'
      : 'approved';
  const decisionStatus = input.status || inferredStatus;

  const outcome = transaction((db) => {
    db.prepare(
      `UPDATE approvals
       SET status = ?, selected_option = ?, approved_by = ?, approved_at = datetime('now'), rejection_reason = ?
       WHERE id = ? AND status = 'pending'`
    ).run(decisionStatus, input.selected_option, req.user.id, input.rejection_reason || null, approval.id);

    const pending = db.prepare(
      'SELECT COUNT(*) AS n FROM approvals WHERE analysis_id = ? AND status = ?'
    ).get(analysis.id, 'pending').n;

    let analysisStatus = analysis.status;
    let rabStatus = analysis.rab_status || 'pending_review';
    let projectStatus = null;
    let notification = null;

    if (pending === 0) {
      const rows = db.prepare(
        'SELECT id, decision_type, status, selected_option, rejection_reason FROM approvals WHERE analysis_id = ? ORDER BY id'
      ).all(analysis.id);
      const rejectedRows = rows.filter((row) => row.status === 'rejected' || row.status === 'changes_requested');
      const hasRejected = rows.some((row) => row.status === 'rejected');
      if (rejectedRows.length === 0) {
        analysisStatus = 'approved';
        rabStatus = 'approved';
        projectStatus = 'in_progress';
      } else {
        analysisStatus = 'changes_requested';
        rabStatus = hasRejected ? 'rejected' : 'changes_requested';
        // RAB yang ditolak/diminta revisi TIDAK boleh dianggap masuk tahap
        // pelaksanaan; proyek ditahan menunggu keputusan/revisi berikutnya.
        projectStatus = 'waiting_approval';
      }
      db.prepare('UPDATE analysis_results SET status = ? WHERE id = ?').run(analysisStatus, analysis.id);
      db.prepare(`UPDATE projects SET status = ?, updated_at = datetime('now') WHERE id = ?`)
        .run(projectStatus, analysis.project_id);

      notification = rejectedRows.length > 0
        ? {
          title: 'Approval meminta revisi',
          message: `Keputusan manusia menandai RAB ${rabStatusLabel(rabStatus)}. Angka RAB disimpan sebagai draf dan belum dipakai sampai direvisi atau dihitung ulang.`,
        }
        : {
          title: 'Approval disetujui',
          message: 'Semua keputusan disetujui. RAB tervalidasi dan proyek masuk tahap pelaksanaan.',
        };
    } else {
      rabStatus = 'pending_review';
      projectStatus = 'waiting_approval';
    }

    const allDecisions = db.prepare(
      'SELECT id, decision_type, status, selected_option, rejection_reason, approved_by, approved_at FROM approvals WHERE analysis_id = ? ORDER BY id'
    ).all(analysis.id).map((row) => ({
      approval_id: row.id,
      decision_type: row.decision_type,
      status: row.status,
      selected_option: row.selected_option,
      rejection_reason: row.rejection_reason,
      decided_by: row.approved_by,
      decided_at: row.approved_at,
    }));

    const validation = applyRabValidation(db, analysis.id, {
      status: rabStatus,
      userId: req.user.id,
      note: rabStatus === 'approved'
        ? 'RAB divalidasi manusia; angka hasil hitung tidak diubah.'
        : rabStatus === 'pending_review'
          ? 'Menunggu keputusan approval lainnya.'
          : 'RAB belum dipakai; perlu revisi atau analisis ulang.',
      decisions: allDecisions,
    });

    const eventPayload = {
      option_label: selected?.label || null,
      option_impact: selected?.impact || null,
      option_effect: selected?.effect || null,
      pending_approvals: pending,
      analysis_status: analysisStatus,
      project_status: projectStatus,
      rab_status: rabStatus,
    };
    const event = db.prepare(
      `INSERT INTO approval_events
         (analysis_id, project_id, approval_id, user_id, actor_type, action, decision_type,
          from_status, to_status, selected_option, reason, payload)
       VALUES (?, ?, ?, ?, 'human', 'decided', ?, 'pending', ?, ?, ?, ?)`
    ).run(
      analysis.id, analysis.project_id, approval.id, req.user.id, approval.decision_type,
      decisionStatus, input.selected_option, input.rejection_reason || null, safeJsonEvent(eventPayload),
    );

    if (notification) {
      db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)')
        .run(analysis.user_id, notification.title, notification.message);
    }

    return {
      pending, analysisStatus, rabStatus, validation,
      projectStatus,
      eventId: Number(event.lastInsertRowid),
    };
  });

  const { pending, analysisStatus, rabStatus, validation, projectStatus, eventId } = outcome;
  const updated = getDb().prepare('SELECT * FROM approvals WHERE id = ?').get(approval.id);
  const event = getDb().prepare('SELECT * FROM approval_events WHERE id = ?').get(eventId);
  return ok(res, {
    approval: { ...updated, options: parseJson(updated.options, []) },
    pending_approvals: pending,
    analysis_status: analysisStatus,
    rab_status: rabStatus,
    rab_validation: validation,
    project_status: projectStatus,
    audit_event: { ...event, payload: parseJson(event.payload, {}) },
  }, 'Keputusan approval tersimpan');
}));

export default router;

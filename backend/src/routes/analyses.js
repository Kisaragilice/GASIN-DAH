import { Router } from 'express';
import { z } from 'zod';
import { getDb, transaction } from '../db.js';
import { ApiError, ok, parseJson, parsePagination, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getAnalysisDetail } from '../ai/orchestrator.js';

const router = Router();
router.use(authRequired);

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

/** Daftar analisis milik pengguna (untuk halaman AI Agents). */
router.get('/', wrap(async (req, res) => {
  const { limit, offset } = parsePagination(req.query);
  const db = getDb();
  const total = db.prepare(
    `SELECT COUNT(*) AS n FROM analysis_results a
     JOIN projects p ON p.id = a.project_id WHERE p.user_id = ?`
  ).get(req.user.id).n;
  const rows = db.prepare(
    `SELECT a.id, a.project_id, a.status, a.mode, a.progress, a.confidence_score,
            a.summary, a.created_at, a.completed_at, p.name AS project_name,
            (SELECT COUNT(*) FROM approvals ap WHERE ap.analysis_id = a.id AND ap.status = 'pending') AS pending_approvals,
            (SELECT COUNT(*) FROM tool_calls t WHERE t.analysis_id = a.id) AS tool_calls
     FROM analysis_results a JOIN projects p ON p.id = a.project_id
     WHERE p.user_id = ?
     ORDER BY a.id DESC LIMIT ? OFFSET ?`
  ).all(req.user.id, limit, offset);
  return ok(res, { items: rows, total, limit, offset }, 'Daftar analisis');
}));

router.get('/:id', wrap(async (req, res) => {
  ownedAnalysis(req, req.params.id);
  const detail = getAnalysisDetail(Number(req.params.id));
  return ok(res, detail, 'Detail analisis');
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
    if (pending === 0) {
      const rejected = db.prepare(
        `SELECT COUNT(*) AS n FROM approvals WHERE analysis_id = ? AND status IN ('rejected', 'changes_requested')`
      ).get(analysis.id).n;

      analysisStatus = rejected > 0 ? 'changes_requested' : 'approved';
      db.prepare('UPDATE analysis_results SET status = ? WHERE id = ?').run(analysisStatus, analysis.id);
      db.prepare(`UPDATE projects SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?`)
        .run(analysis.project_id);

      db.prepare('INSERT INTO notifications (user_id, title, message) VALUES (?, ?, ?)').run(
        analysis.user_id,
        rejected > 0 ? 'Approval meminta revisi' : 'Approval disetujui',
        rejected > 0
          ? 'Satu atau lebih keputusan meminta revisi. Agen menahan eksekusi.'
          : 'Semua keputusan disetujui. Agen melanjutkan eksekusi.'
      );
    }

    return { pending, analysisStatus };
  });

  const { pending, analysisStatus } = outcome;
  const updated = getDb().prepare('SELECT * FROM approvals WHERE id = ?').get(approval.id);
  return ok(res, {
    approval: { ...updated, options: parseJson(updated.options, []) },
    pending_approvals: pending,
    analysis_status: analysisStatus,
  }, 'Keputusan approval tersimpan');
}));

export default router;

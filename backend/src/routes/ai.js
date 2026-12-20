import { Router } from 'express';
import { getDb } from '../db.js';
import { ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getAiQueue, quotaStatus } from '../ai/queue.js';

/**
 * Tahap 3 — informasi kuota & antrean AI untuk pengguna yang login.
 * Hanya mengembalikan data milik pengguna sendiri + angka agregat antrean
 * (tanpa identitas pengguna lain).
 */
const router = Router();

router.use(authRequired);

router.get('/usage', wrap(async (req, res) => {
  const db = getDb();
  const quota = quotaStatus(req.user, db);
  const queue = getAiQueue().stats();
  const recent = db.prepare(
    `SELECT id, kind, label, status, queued_at, started_at, finished_at,
            wait_ms, duration_ms, tokens_input, tokens_output, error
     FROM ai_usage WHERE user_id = ? ORDER BY id DESC LIMIT 10`
  ).all(req.user.id);

  const mine = (queue.by_user || []).find((row) => row.user_id === req.user.id) || null;
  const myPending = queue.pending_summary
    .filter((item) => item.user_id === req.user.id)
    .map((item) => ({ position: item.position, kind: item.kind, waiting_ms: item.waiting_ms }));
  return ok(res, {
    quota,
    queue: {
      active: queue.active,
      pending: queue.pending,
      max_pending: queue.max_pending,
      concurrency: queue.concurrency,
      // Posisi pengguna sendiri di antrean; tidak membocorkan identitas pengguna lain.
      mine: {
        active: mine?.active ?? 0,
        pending: mine?.pending ?? 0,
        position: myPending[0]?.position ?? null,
        waiting_ms: myPending[0]?.waiting_ms ?? null,
        items: myPending,
      },
    },
    recent,
  }, 'Status penggunaan AI');
}));

export default router;

import { Router } from 'express';
import { ZodError } from 'zod';
import { ApiError, ok, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { getKnowledgeEngine } from '../knowledge/retrieve.js';
import { getSpecialist, listSpecialists, SPECIALIST_STATUS } from '../ai/specialists/index.js';
import { runQueuedAi } from '../ai/queue.js';

/**
 * Fase 4 — API empat specialist.
 *
 * Setiap specialist punya endpoint sendiri dan tidak memanggil specialist lain.
 * Angka selalu dari `construction/`; LLM hanya menyusun narasi.
 */

const router = Router();

async function engineOrThrow() {
  try {
    return await getKnowledgeEngine();
  } catch (error) {
    throw new ApiError(503, 'KNOWLEDGE_NOT_READY', 'Indeks pengetahuan belum dibangun', {
      hint: 'jalankan: npm run knowledge:build',
      cause: error.message,
    });
  }
}

function toApiError(error) {
  if (error instanceof ZodError) {
    return new ApiError(422, 'VALIDATION_ERROR', 'Input tidak valid', error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
      code: issue.code,
    })));
  }
  return error;
}

/** Daftar specialist, termasuk nama agen lama dan status endpoint. */
router.get('/', wrap(async (req, res) => ok(res, {
  specialists: listSpecialists(),
  statuses: Object.values(SPECIALIST_STATUS),
  note: 'Setiap specialist berdiri sendiri; koordinasi otomatis antarspecialist belum ada (Fase 5).',
}, 'Empat specialist GASIN-DAH')));

router.post('/:name', authRequired, wrap(async (req, res) => {
  const specialist = getSpecialist(req.params.name);
  if (!specialist) {
    throw new ApiError(404, 'UNKNOWN_SPECIALIST', `Specialist tidak dikenal: ${req.params.name}`, {
      available: listSpecialists().map((item) => item.name),
    });
  }

  // `narrate: false` berguna untuk test dan untuk klien yang hanya butuh angka.
  const narrate = req.body?.narrate === false
    ? false
    : !(req.body?.narrate === undefined && req.query.narrate === 'false');
  const input = req.body?.input ?? (() => {
    const { narrate: _narrate, input: _input, ...rest } = req.body || {};
    return rest;
  })();

  // DB hanya dibutuhkan specialist yang membaca Knowledge Engine.
  let db;
  if (specialist.name !== 'house_planning') {
    const engine = await engineOrThrow();
    db = engine.db;
  }

  try {
    const result = await runQueuedAi({
      user: req.user,
      kind: 'specialist',
      label: specialist.name,
      meta: { narrate },
      run: () => specialist.run({ input, db, narrate }),
    });
    return ok(res, result, `Hasil ${specialist.label}`);
  } catch (error) {
    throw toApiError(error);
  }
}));

export default router;

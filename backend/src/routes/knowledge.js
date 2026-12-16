import { Router } from 'express';
import { z } from 'zod';
import { ApiError, ok, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import {
  INTENTS, KnowledgeNotReadyError, getKnowledgeEngine, resetKnowledgeEngine,
} from '../knowledge/retrieve.js';
import { listCategories, searchItems } from '../knowledge/store.js';
import { LLMError } from '../ai/llm.js';
import { RagChatService, resolveCategories } from '../ai/rag.js';
import { runQueuedAi } from '../ai/queue.js';

const router = Router();

/** Retrieval saja, untuk respons saat inference service mati. */
async function retrieveContextOnly(req, input) {
  try {
    const engine = await getKnowledgeEngine();
    const categories = resolveCategories(input.query, input.intent);
    const result = await engine.search(input.query, {
      intent: input.intent,
      categories: categories.length > 0 ? categories : undefined,
      limit: input.limit || undefined,
    });
    return {
      intent: result.resolvedIntent ?? input.intent ?? null,
      categories,
      answerable: result.answerable ?? null,
      sources: (result.results || []).slice(0, 5).map((hit) => ({
        id: hit.id, citation: hit.citation, category: hit.category,
        work_code: hit.work_code || null, score: hit.score,
      })),
    };
  } catch {
    return null;
  }
}

const itemsSchema = z.object({
  category: z.enum([
    'volume', 'price', 'ahsp', 'rab', 'rab_total', 'schedule', 'parameter',
  ]).optional(),
  sheet: z.string().trim().max(40).optional(),
  work_code: z.string().trim().max(40).optional(),
  price_code: z.string().trim().max(20).optional(),
  name: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

const searchSchema = z.object({
  q: z.string().trim().max(500).optional(),
  intent: z.enum(INTENTS).optional(),
  category: z.string().trim().max(40).optional(),
  type: z.string().trim().max(60).optional(),
  doc_id: z.string().trim().max(100).optional(),
  work_code: z.string().trim().max(40).optional(),
  year: z.coerce.number().int().min(1900).max(2100).optional(),
  location: z.string().trim().max(120).optional(),
  categories: z.union([z.string(), z.array(z.string())]).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

async function engineOrThrow() {
  try {
    return await getKnowledgeEngine();
  } catch (error) {
    if (error instanceof KnowledgeNotReadyError) {
      throw new ApiError(503, error.code, error.message, error.details);
    }
    throw error;
  }
}

// Status publik: berguna untuk health check dan halaman agent tanpa data sensitif.
router.get('/status', wrap(async (req, res) => {
  try {
    const engine = await engineOrThrow();
    return ok(res, engine.publicStatus(), 'Knowledge engine siap');
  } catch (error) {
    if (error instanceof ApiError) {
      return ok(res, {
        ready: false,
        error: { code: error.code, message: error.message },
      }, 'Knowledge engine belum siap');
    }
    throw error;
  }
}));

router.use(authRequired);

router.get('/search', wrap(async (req, res) => {
  const input = validate(searchSchema, req.query);
  if (!input.q && !input.work_code) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Parameter q atau work_code wajib diisi');
  }
  const engine = await engineOrThrow();
  const result = await engine.search(input.q || '', {
    intent: input.intent,
    category: input.category,
    type: input.type,
    docId: input.doc_id,
    workCode: input.work_code,
    year: input.year,
    location: input.location,
    categories: input.categories
      ? String(input.categories).split(',').map((value) => value.trim()).filter(Boolean)
      : undefined,
    limit: input.limit,
  });
  return ok(res, result, 'Hasil pencarian pengetahuan konstruksi');
}));

router.get('/works/:code', wrap(async (req, res) => {
  const engine = await engineOrThrow();
  const result = engine.lookupWorkCode(req.params.code);
  if (!result.found && !result.prefix_matches?.length) {
    throw new ApiError(404, 'WORK_CODE_NOT_FOUND', `Kode pekerjaan ${req.params.code} tidak ditemukan`);
  }
  return ok(res, result, result.found ? 'Detail AHSP' : 'Kode tidak persis, menampilkan kandidat');
}));

router.get('/documents/:id', wrap(async (req, res) => {
  const engine = await engineOrThrow();
  const doc = engine.getDocument(req.params.id);
  if (!doc) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Dokumen pengetahuan tidak ditemukan');
  return ok(res, doc, 'Dokumen pengetahuan');
}));

// Butir terstruktur untuk tool deterministik: angka siap pakai, bukan teks.
router.get('/items', wrap(async (req, res) => {
  const input = validate(itemsSchema, req.query);
  if (!input.category && !input.sheet && !input.work_code && !input.price_code && !input.name) {
    throw new ApiError(422, 'VALIDATION_ERROR', 'Sebutkan minimal satu filter (category/sheet/work_code/price_code/name)');
  }
  const engine = await engineOrThrow();
  const items = searchItems(engine.db, {
    category: input.category,
    sheet: input.sheet,
    workCode: input.work_code,
    priceCode: input.price_code,
    name: input.name,
    limit: input.limit,
  });
  return ok(res, { count: items.length, items }, 'Butir terstruktur data proyek');
}));

// RAG Fase 2: pertanyaan -> retrieval -> inference service.
// answerable/data_currency deterministik dari backend; mulut model tidak
// bisa mengubahnya.
router.post('/ask', wrap(async (req, res) => {
  const input = validate(z.object({
    query: z.string().trim().min(3).max(500),
    intent: z.enum(INTENTS).optional(),
    limit: z.coerce.number().int().min(1).max(20).optional(),
    max_tokens: z.coerce.number().int().min(1).max(2048).optional(),
    history: z.array(z.object({
      role: z.enum(['user', 'assistant']),
      content: z.string().min(1).max(4000),
    })).max(6).optional(),
  }), req.body);

  const engine = await engineOrThrow(); // 503 bila indeks belum siap
  const service = new RagChatService({});
  try {
    const completion = await runQueuedAi({
      user: req.user,
      kind: 'knowledge_ask',
      label: input.query.slice(0, 120),
      meta: { intent: input.intent || null },
      run: () => service.ask(input),
    });
    return ok(res, completion, 'Jawaban RAG');
  } catch (error) {
    if (!(error instanceof LLMError)) throw error;
    // Inference service mati/tolak: jangan 500 buta. Coba jalankan retrieval
    // sendiri supaya konteks tetap bisa dikembalikan ke pemanggil.
    const retrieval = await retrieveContextOnly(req, input);
    return res.status(503).json({
      success: false,
      error: {
        code: 'LLM_UNAVAILABLE',
        message: 'Inference service tidak tersedia; jawaban model tidak dihasilkan',
        details: { llm_error: error.message, retrieval },
      },
      timestamp: new Date().toISOString(),
    });
  }
}));

router.get('/categories', wrap(async (req, res) => {
  const engine = await engineOrThrow();
  return ok(res, listCategories(engine.db), 'Kategori pengetahuan');
}));

// Berguna setelah indeks dibangun ulang di volume lain (admin/manual).
router.post('/reload', wrap(async (req, res) => {
  if (req.user?.role !== 'admin') {
    throw new ApiError(403, 'FORBIDDEN', 'Hanya admin yang diizinkan memuat ulang indeks');
  }
  resetKnowledgeEngine();
  const engine = await engineOrThrow();
  return ok(res, engine.status(), 'Knowledge engine dimuat ulang');
}));

export default router;

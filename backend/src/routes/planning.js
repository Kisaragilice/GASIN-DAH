import { Router } from 'express';
import { z } from 'zod';
import { ok, validate, wrap } from '../http.js';
import { authRequired } from '../middleware/auth.js';
import { promptToForm } from '../planning/prompt-to-form.js';

const router = Router();
router.use(authRequired);

const promptSchema = z.object({
  prompt: z.string().max(4000).optional(),
  // Klien boleh mengirim jenis bangunan terpilih saat ini untuk regenerasi form.
  building_type: z.string().max(120).optional(),
});

/**
 * POST /api/planning/form
 *
 * Mengubah teks bebas pengguna menjadi skema form dinamis. Tidak menulis apa
 * pun ke database: proyek baru tetap dibuat lewat `POST /api/projects`.
 */
router.post('/form', wrap(async (req, res) => {
  const input = validate(promptSchema, req.body || {});
  const prompt = input.prompt ?? '';
  const form = promptToForm(prompt);
  if (input.building_type) form.values.building_type = input.building_type;
  return ok(res, {
    ...form,
    prompt: prompt.slice(0, 4000),
    generated_at: new Date().toISOString(),
  }, 'Form dinamis siap');
}));

export default router;

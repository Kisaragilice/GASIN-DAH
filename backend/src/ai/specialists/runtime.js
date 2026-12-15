/**
 * Fase 4 — Shared specialist runtime.
 *
 * Satu runtime untuk empat specialist. Aturan yang ditegakkan di sini:
 *
 * 1. TOOLS-FIRST. Backend menghitung dulu lewat `construction/`, lalu LLM
 *    menerima hasil itu sebagai FAKTA. LLM tidak pernah memanggil tool untuk
 *    menghitung angka dan tidak pernah menjadi sumber angka.
 * 2. LLM naratif saja. `chat()` dipanggil tanpa `tools`, jadi model tidak bisa
 *    memicu kalkulasi.
 * 3. Angka diperiksa. Setiap angka di narasi LLM harus ada di fakta hasil tool.
 *    Angka asing dicatat sebagai pelanggaran, bukan dipercaya.
 * 4. Kegagalan LLM tidak menghapus hasil deterministik. `status` dan `result`
 *    tetap dari tool; hanya `narration` yang kosong.
 * 5. Tidak ada orkestrasi antarspecialist. Setiap specialist berdiri sendiri.
 */
import { z } from 'zod';
import { config } from '../../config.js';
import { LLMClient, LLMError } from '../llm.js';
import { CalculationError } from '../../construction/result.js';

export const SPECIALIST_STATUS = Object.freeze({
  COMPLETE: 'complete',
  PARTIAL: 'partial',
  UNAVAILABLE: 'unavailable',
});

export const SEVERITY = Object.freeze({
  CRITICAL: 'Critical',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  INFORMATIONAL: 'Informational',
});

/**
 * Envelope respons bersama (§8). Urutan field sengaja stabil supaya UI dan
 * test bisa bergantung padanya.
 */
export const specialistEnvelopeSchema = z.object({
  agent: z.string(),
  status: z.enum(['complete', 'partial', 'unavailable']),
  summary: z.string(),
  result: z.record(z.string(), z.any()),
  assumptions: z.array(z.string()),
  missing_information: z.array(z.string()),
  warnings: z.array(z.string()),
  sources: z.array(z.object({
    kind: z.string(),
    id: z.string().nullable().optional(),
    label: z.string().nullable().optional(),
    detail: z.record(z.string(), z.any()).nullable().optional(),
  })),
  next_actions: z.array(z.string()),
  // Bagian tambahan yang selalu ada: jejak tool + status LLM.
  calculations: z.array(z.record(z.string(), z.any())),
  narration: z.string().nullable(),
  llm: z.record(z.string(), z.any()),
});

export function createEnvelope({
  agent,
  status = SPECIALIST_STATUS.UNAVAILABLE,
  summary = '',
  result = {},
  assumptions = [],
  missingInformation = [],
  warnings = [],
  sources = [],
  nextActions = [],
  calculations = [],
  narration = null,
  llm = {},
}) {
  return {
    agent,
    status,
    summary,
    result,
    assumptions,
    missing_information: missingInformation,
    warnings,
    sources,
    next_actions: nextActions,
    calculations,
    narration,
    llm,
  };
}

/** Validasi envelope sebelum dikirim. Melempar ZodError bila rusak. */
export function finalizeEnvelope(envelope) {
  return specialistEnvelopeSchema.parse(envelope);
}

/** Gabungkan status anak: unavailable hanya bila tidak ada yang berhasil. */
export function combineSpecialistStatus(statuses) {
  const list = (statuses || []).filter(Boolean);
  if (list.length === 0) return SPECIALIST_STATUS.UNAVAILABLE;
  if (list.every((status) => status === SPECIALIST_STATUS.COMPLETE)) return SPECIALIST_STATUS.COMPLETE;
  if (list.every((status) => status === SPECIALIST_STATUS.UNAVAILABLE)) return SPECIALIST_STATUS.UNAVAILABLE;
  return SPECIALIST_STATUS.PARTIAL;
}

/**
 * Bungkus error kalkulasi menjadi entri yang bisa dilaporkan tanpa
 * menjatuhkan seluruh specialist.
 */
export function captureCalculationError(step, error) {
  const code = error instanceof CalculationError ? error.code : (error?.code || 'CALCULATION_ERROR');
  const message = error?.message || String(error);
  return {
    step,
    code,
    message,
    status: SPECIALIST_STATUS.UNAVAILABLE,
    details: error instanceof CalculationError ? (error.details || {}) : {},
  };
}

/* ------------------------------------------------------------------ */
/* Penjaga angka: LLM tidak boleh jadi sumber angka                    */
/* ------------------------------------------------------------------ */

const NUMBER_TOKEN_RE = /-?\d+(?:[.,]\d+)*/g;

/** Kumpulkan semua angka yang muncul di fakta tool (rekursif). */
export function collectNumbers(value, out = new Set()) {
  if (value === null || value === undefined) return out;
  if (typeof value === 'number' && Number.isFinite(value)) {
    out.add(normalizeNumberString(String(value)));
    return out;
  }
  if (typeof value === 'string') {
    for (const token of value.match(NUMBER_TOKEN_RE) || []) out.add(normalizeNumberString(token));
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectNumbers(item, out);
    return out;
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value)) collectNumbers(item, out);
  }
  return out;
}

/**
 * "1.500.000" dan "1500000" harus dianggap angka yang sama. Normalisasi:
 * buang pemisah ribuan titik, ubah koma desimal jadi titik.
 */
export function normalizeNumberString(raw) {
  let text = String(raw).trim().replace(/\s/g, '');
  const negative = text.startsWith('-');
  if (negative) text = text.slice(1);

  const hasDot = text.includes('.');
  const hasComma = text.includes(',');

  if (hasDot && hasComma) {
    // Format Indonesia: 1.500.000,25
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    // 1500,25 -> desimal; 1,500 -> ribuan (3 digit di belakang)
    const parts = text.split(',');
    text = parts.length === 2 && parts[1].length === 3
      ? parts.join('')
      : text.replace(',', '.');
  } else if (hasDot) {
    const parts = text.split('.');
    const isThousands = parts.length > 2 || (parts.length === 2 && parts[1].length === 3);
    if (isThousands) text = parts.join('');
  }

  const value = Number(text);
  if (!Number.isFinite(value)) return `raw:${raw}`;
  // Bandingkan pada presisi 6 desimal agar pembulatan tampilan tidak salah tuduh.
  return value.toFixed(6);
}

/**
 * Periksa narasi LLM terhadap angka yang diizinkan.
 * Mengembalikan { ok, unverified: string[] }.
 */
export function verifyNarrationNumbers(narration, allowedFacts, extraAllowed = []) {
  const allowed = collectNumbers(allowedFacts);
  for (const item of extraAllowed) for (const value of collectNumbers(item)) allowed.add(value);

  const unverified = [];
  for (const token of String(narration || '').match(NUMBER_TOKEN_RE) || []) {
    const normalized = normalizeNumberString(token);
    // Angka kecil (0-31) dipakai untuk penomoran/urutan, bukan klaim nilai.
    const numeric = Number(normalized);
    if (Number.isFinite(numeric) && Math.abs(numeric) <= 31) continue;
    if (!allowed.has(normalized)) unverified.push(token);
  }
  return { ok: unverified.length === 0, unverified: [...new Set(unverified)] };
}

/* ------------------------------------------------------------------ */
/* Narasi LLM                                                          */
/* ------------------------------------------------------------------ */

export const NARRATION_SYSTEM_PROMPT = [
  'Kamu adalah bagian dari Rumah Tumbuh AI (GASIN-DAH) yang MENJELASKAN hasil perhitungan sistem.',
  '',
  'ATURAN MUTLAK:',
  '1. Semua angka sudah dihitung oleh sistem deterministik dan diberikan kepadamu sebagai FAKTA.',
  '2. DILARANG menghitung, memperkirakan, membulatkan ulang, atau mengarang angka apa pun.',
  '3. DILARANG menambah koefisien, harga, volume, persentase, atau regulasi yang tidak ada di fakta.',
  '4. Jika fakta menyatakan suatu nilai tidak tersedia, katakan tidak tersedia. Jangan menutupinya dengan nol.',
  '5. Jika tahun berlaku harga tidak tercatat, sebut "tahun berlaku tidak tercatat" dan jangan menyebutnya harga terkini.',
  '6. Sebutkan asumsi dan informasi yang masih kurang bila ada di fakta.',
  '7. Bahasa Indonesia, teknis tetapi mudah dipahami, tanpa markdown berlebihan, maksimal 6 kalimat.',
].join('\n');

/**
 * Minta narasi ke LLM. Tidak pernah melempar LLMError keluar: kegagalan LLM
 * bukan kegagalan specialist.
 */
/**
 * Batasi ukuran fakta yang dikirim ke model.
 *
 * `result` dapat berisi ratusan baris (RAB 72 baris + trace per baris) sehingga
 * payload bisa melebihi batas prompt inference service (MAX_PROMPT_TOKENS).
 * Hanya ringkasan dan cuplikan yang dikirim: model cukup MENJELASKAN, tidak
 * membutuhkan setiap baris. Angka lengkap tetap ada di envelope untuk UI.
 */
export const NARRATION_LIMITS = Object.freeze({
  maxChars: 12000,
  maxWarnings: 8,
  maxMissing: 10,
  maxAssumptions: 8,
  maxArrayItems: 6,
});

/** Buang field berat dari satu baris hasil (trace per baris tidak dibutuhkan). */
function compactEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry;
  const { trace, source_variance, ...rest } = entry;
  return rest;
}

/**
 * Ringkas `result` agar muat dalam batas prompt: array dipotong, objek
 * dipertahankan, dan hasil akhir dipotong per karakter.
 */
export function compactResult(result, limits = NARRATION_LIMITS) {
  if (!result || typeof result !== 'object') return result;
  const out = {};
  for (const [key, value] of Object.entries(result)) {
    if (Array.isArray(value)) {
      const items = value.slice(0, limits.maxArrayItems).map(compactEntry);
      out[key] = items;
      if (value.length > items.length) out[`${key}_total_items`] = value.length;
    } else if (value && typeof value === 'object') {
      out[key] = value;
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Susun fakta yang dikirim ke model, dengan batas ukuran yang eksplisit. */
export function buildNarrationFacts(envelope, limits = NARRATION_LIMITS) {
  const facts = {
    agent: envelope.agent,
    status: envelope.status,
    result: compactResult(envelope.result, limits),
    assumptions: (envelope.assumptions || []).slice(0, limits.maxAssumptions),
    missing_information: (envelope.missing_information || []).slice(0, limits.maxMissing),
    warnings: (envelope.warnings || []).slice(0, limits.maxWarnings),
    summary_seed: envelope.summary,
  };

  const serialized = JSON.stringify(facts);
  if (serialized.length <= limits.maxChars) return facts;

  // Masih terlalu besar: buang `result` secara bertahap, ringkasan tetap ada.
  const fallback = {
    ...facts,
    result: {},
    result_omitted: 'Rincian lengkap tersedia di sistem; jelaskan berdasarkan ringkasan.',
  };
  const fallbackSerialized = JSON.stringify(fallback);
  if (fallbackSerialized.length <= limits.maxChars) return fallback;

  // Terakhir: potong ringkasan agar tidak ada payload yang ditolak server.
  const budget = Math.max(limits.maxChars - 2000, 1000);
  return {
    agent: facts.agent,
    status: facts.status,
    result: {},
    result_omitted: 'Rincian lengkap tersedia di sistem.',
    summary_seed: String(facts.summary_seed || '').slice(0, budget),
    assumptions: facts.assumptions.slice(0, 3),
    missing_information: facts.missing_information.slice(0, 3),
    warnings: facts.warnings.slice(0, 3),
  };
}

export async function narrate({ specialist, envelope, llm, timeoutMs } = {}) {
  const client = llm || new LLMClient({ timeoutMs: timeoutMs ?? config.ai.narrationTimeoutMs });
  const facts = buildNarrationFacts(envelope);

  // Client yang diinjeksi eksplisit (test/mock) tidak punya getter
  // `configured`; hanya client default yang diperiksa konfigurasinya.
  if (!llm && !client.configured) {
    return { narration: null, ok: false, skipped: true, error: 'LLM belum dikonfigurasi' };
  }

  // Tanpa `tools`: LLM tidak punya jalan untuk memicu kalkulasi.
  try {
    const completion = await client.chat({
      messages: [
        { role: 'system', content: NARRATION_SYSTEM_PROMPT },
        { role: 'user', content: `Fakta hasil sistem (JSON):\n${JSON.stringify(facts)}\n\nTulis penjelasan singkat untuk pengguna.` },
      ],
      temperature: config.ai.temperature,
      // Prompt narasi sengaja pendek (maks. 6 kalimat). Tanpa batas token,
      // model 4B di GPU 8 GB butuh >60 s dan memicu timeout.
      maxTokens: config.ai.narrationMaxTokens,
      timeoutMs: timeoutMs ?? config.ai.narrationTimeoutMs,
    });

    const narration = String(completion.message.content || '').trim() || null;
    const verdict = verifyNarrationNumbers(narration, facts);
    return {
      narration,
      ok: verdict.ok,
      unverified_numbers: verdict.unverified,
      usage: completion.usage,
      model: client.model,
      skipped: false,
    };
  } catch (error) {
    return {
      narration: null,
      ok: false,
      skipped: false,
      error: error instanceof LLMError ? error.message : `LLM gagal: ${error.message}`,
    };
  }
}

/**
 * Jalankan inti deterministik lalu (opsional) minta narasi. Tidak pernah
 * melempar karena LLM; hanya melempar bila inti deterministik sendiri rusak.
 */
export async function runSpecialist({
  agent,
  compute,
  inputs = {},
  llm,
  narrate: shouldNarrate = true,
}) {
  const core = await compute(inputs);
  const base = {
    ...core,
    agent,
    llm: { attempted: false, status: 'skipped' },
  };

  if (!shouldNarrate) return finalizeEnvelope(base);

  const result = await narrate({ specialist: agent, envelope: base, llm });
  const warnings = [...base.warnings];

  if (result.narration === null) {
    warnings.push(result.skipped
      ? 'Narasi LLM dilewati (inference service belum dikonfigurasi); hasil deterministik tetap lengkap.'
      : `Narasi LLM gagal: ${result.error}. Hasil deterministik tetap lengkap.`);
  } else if (!result.ok) {
    warnings.push(
      `Narasi LLM memuat angka yang tidak ada di hasil tool (${result.unverified_numbers.join(', ')}); `
      + 'narasi ditandai tidak terverifikasi dan tidak boleh dipakai sebagai sumber angka.',
    );
  }

  return finalizeEnvelope({
    ...base,
    warnings,
    narration: result.narration,
    llm: {
      attempted: true,
      status: result.narration === null ? 'failed' : (result.ok ? 'ok' : 'unverified_numbers'),
      model: result.model || null,
      usage: result.usage || null,
      skipped: result.skipped || false,
      error: result.error || null,
      unverified_numbers: result.unverified_numbers || [],
      // Angka untuk perhitungan selalu dari tool, bukan dari narasi ini.
      numbers_authoritative: false,
    },
  });
}

import fs from 'node:fs';
import { config } from '../config.js';

/** Baca status mode runtime (CPU/GPU) yang ditulis entrypoint inference. */
export function readInferenceRuntime() {
  const file = config.ai.runtimeStatusPath;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const data = JSON.parse(raw);
    const mode = data.mode === 'gpu' ? 'gpu' : data.mode === 'cpu' ? 'cpu' : 'unknown';
    const label = mode === 'gpu'
      ? `GPU (Vulkan)${data.device ? ` — ${data.device}` : ''}`
      : mode === 'cpu'
        ? `CPU-only${data.threads ? ` — ${data.threads} thread` : ''}`
        : 'Mode tidak diketahui';
    return {
      mode,
      label,
      device: data.device || null,
      gpu_layers: Number.isFinite(Number(data.gpu_layers)) ? Number(data.gpu_layers) : null,
      threads: Number.isFinite(Number(data.threads)) ? Number(data.threads) : null,
      model: data.model || null,
      updated_at: data.updated_at || null,
      source: 'status_file',
    };
  } catch {
    return {
      mode: 'unknown',
      label: 'Mode tidak diketahui',
      device: null,
      gpu_layers: null,
      threads: null,
      model: null,
      updated_at: null,
      source: 'unavailable',
    };
  }
}

/** Error khusus LLM agar orchestrator bisa fallback tanpa menelan bug lain. */
export class LLMError extends Error {
  constructor(message, { status, cause, body, code } = {}) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
    this.cause = cause;
    this.body = body;
    this.code = code || (status === 503 ? 'AI_NOT_READY' : status ? 'AI_HTTP_ERROR' : 'AI_UNAVAILABLE');
  }
}

/**
 * Client tipis untuk API OpenAI-compatible (LM Studio / Ollama / vLLM).
 * Hanya memakai fetch bawaan Node, tanpa SDK.
 */
export class LLMClient {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl ?? config.ai.baseUrl).replace(/\/+$/, '');
    this.apiKey = options.apiKey ?? config.ai.apiKey;
    this.model = options.model ?? config.ai.model;
    this.temperature = options.temperature ?? config.ai.temperature;
    this.maxTokens = options.maxTokens ?? config.ai.maxTokens;
    this.timeoutMs = options.timeoutMs ?? config.ai.timeoutMs;
  }

  get configured() {
    return Boolean(this.baseUrl && this.model);
  }

  headers() {
    const headers = { 'Content-Type': 'application/json' };
    if (this.apiKey) headers.Authorization = `Bearer ${this.apiKey}`;
    return headers;
  }

  async request(path, { method = 'GET', body, timeoutMs } = {}) {
    if (!this.configured) throw new LLMError('AI_BASE_URL / AI_MODEL belum dikonfigurasi');

    let response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: this.headers(),
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs ?? this.timeoutMs),
      });
    } catch (error) {
      // Timeout harus terbaca sebagai timeout, bukan "gagal menghubungi".
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const limit = Math.round((timeoutMs ?? this.timeoutMs) / 1000);
      throw new LLMError(
        timedOut
          ? `AI server tidak merespons dalam ${limit} detik (timeout)`
          : `Gagal menghubungi AI server: ${error.message}`,
        { cause: error, code: timedOut ? 'AI_TIMEOUT' : 'AI_UNREACHABLE' },
      );
    }

    const text = await response.text();
    let json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = { raw: text };
    }

    if (!response.ok) {
      const detail = json?.detail || json?.error?.message || json?.message || text.slice(0, 300);
      const message = response.status === 503
        ? `AI server belum siap (503): ${detail}`
        : `AI server menolak permintaan (${response.status}): ${detail}`;
      throw new LLMError(message, {
        status: response.status,
        body: json,
        code: response.status === 503 ? 'AI_NOT_READY' : 'AI_HTTP_ERROR',
      });
    }

    return json;
  }

  /** Akar layanan inference (tanpa sufiks /v1) untuk endpoint /health. */
  inferenceBase() {
    return this.baseUrl.replace(/\/v1\/?$/i, '');
  }

  /**
   * Metrik inference service (model, GPU/VRAM/RAM bila benar-benar tersedia,
   * antrean generasi). Tidak pernah mengarang: bila service tidak menjawab
   * atau field tidak ada, nilainya null / available:false.
   */
  async inferenceHealth({ timeoutMs = 3000 } = {}) {
    if (!this.configured) {
      return { reachable: false, available: false, error: 'Belum dikonfigurasi' };
    }
    try {
      const response = await fetch(`${this.inferenceBase()}/health`, {
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await response.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      // llama.cpp (Vulkan) membalas 503 "Loading model" saat model sedang
      // tidur (VRAM dilepas setelah `--sleep-idle-seconds`) atau dimuat ulang.
      // Service tetap sehat dan permintaan berikutnya memicu muat ulang.
      const loading = response.status === 503 && /loading model|sleeping|unloaded/i.test(text || '');
      if (!response.ok && !loading) {
        return { reachable: false, available: false, error: `Health inference HTTP ${response.status}` };
      }
      const runtime = readInferenceRuntime();
      if (loading) {
        return {
          reachable: true,
          available: true,
          status: 'idle',
          sleeping: true,
          runtime,
          note: 'Model sedang tidur (VRAM dilepas); permintaan berikutnya memuat ulang otomatis.',
          model: null,
          loaded_at: null,
          load_seconds: null,
          requests: null,
          errors: null,
          last_error: null,
          max_new_tokens: null,
          max_prompt_tokens: null,
          cuda: null,
          device: null,
          gpu: null,
          system: null,
          queue: null,
          idle: true,
        };
      }
      if (!body) {
        return { reachable: false, available: false, error: `Health inference HTTP ${response.status}` };
      }
      const sleeping = body.is_sleeping === true || body.status === 'idle' || body.status === 'sleeping';
      return {
        reachable: true,
        // `idle` = service sehat, model sengaja dilepas dari VRAM setelah tidak
        // dipakai. Permintaan berikutnya memicu muat ulang otomatis, jadi ini
        // tetap "tersedia" (bukan mati) dan wajib dibedakan di UI.
        available: body.status === 'ready' || body.status === 'ok' || body.status === 'idle' || body.status === 'loading' || sleeping,
        runtime,
        status: sleeping ? 'idle' : (body.status ?? 'unknown'),
        model: body.model ?? null,
        model_alias: body.model_alias ?? null,
        loaded_at: body.loaded_at ?? null,
        load_seconds: body.load_seconds ?? null,
        requests: body.requests ?? null,
        errors: body.errors ?? null,
        last_error: body.last_error ?? null,
        max_new_tokens: body.max_new_tokens ?? null,
        max_prompt_tokens: body.max_prompt_tokens ?? null,
        cuda: body.cuda ?? null,
        device: body.device ?? null,
        gpu: body.gpu ?? null,
        system: body.system ?? null,
        queue: body.queue ?? null,
        idle: body.idle ?? null,
        is_sleeping: sleeping,
        sleeping,
        idle_policy: body.idle_policy ?? null,
        model_loaded: body.model_loaded ?? null,
      };
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return {
        reachable: false,
        available: false,
        error: timedOut ? 'Health inference timeout' : error.message,
      };
    }
  }

  /**
   * Kebijakan idle-unload model AI (ditahan di VRAM atau dilepas otomatis).
   * Endpoint `/admin/idle-policy` disediakan proxy layanan inference.
   */
  async inferenceIdlePolicy({ timeoutMs = 3000 } = {}) {
    if (!this.configured) throw new LLMError('AI_BASE_URL / AI_MODEL belum dikonfigurasi');
    try {
      const response = await fetch(`${this.inferenceBase()}/admin/idle-policy`, {
        headers: this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {},
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) {
        throw new LLMError(
          body?.reason || body?.error || `Layanan inference menolak permintaan kebijakan idle (HTTP ${response.status})`,
          { status: response.status || 502, code: 'INFERENCE_POLICY_ERROR', body },
        );
      }
      return body;
    } catch (error) {
      if (error instanceof LLMError) throw error;
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new LLMError(
        timedOut ? 'Layanan inference tidak merespons (timeout)' : `Gagal menghubungi layanan inference: ${error.message}`,
        { cause: error, status: 502, code: timedOut ? 'AI_TIMEOUT' : 'INFERENCE_UNREACHABLE' },
      );
    }
  }

  async setInferenceIdlePolicy(keepLoaded, { timeoutMs = 5000 } = {}) {
    if (!this.configured) throw new LLMError('AI_BASE_URL / AI_MODEL belum dikonfigurasi');
    try {
      const response = await fetch(`${this.inferenceBase()}/admin/idle-policy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({ keep_loaded: Boolean(keepLoaded) }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body) {
        throw new LLMError(
          body?.reason || body?.error || `Layanan inference menolak perubahan kebijakan idle (HTTP ${response.status})`,
          { status: response.status || 502, code: 'INFERENCE_POLICY_ERROR', body },
        );
      }
      return body;
    } catch (error) {
      if (error instanceof LLMError) throw error;
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new LLMError(
        timedOut ? 'Layanan inference tidak merespons (timeout)' : `Gagal menghubungi layanan inference: ${error.message}`,
        { cause: error, status: 502, code: timedOut ? 'AI_TIMEOUT' : 'INFERENCE_UNREACHABLE' },
      );
    }
  }

  async models() {
    const json = await this.request('/models');
    return json.data || [];
  }

  async health() {
    if (!this.configured) {
      return { configured: false, reachable: false, models: [], error: 'Belum dikonfigurasi' };
    }
    try {
      const models = await this.models();
      return {
        configured: true,
        reachable: true,
        model: this.model,
        model_available: models.some((item) => item.id === this.model),
        models: models.map((item) => item.id),
      };
    } catch (error) {
      return {
        configured: true,
        reachable: false,
        model: this.model,
        models: [],
        error: error.message,
        status: error.status,
      };
    }
  }

  /**
   * Satu panggilan chat completion. Mengembalikan message + usage mentah.
   */
  async chat({ messages, tools, toolChoice = 'auto', temperature, maxTokens, timeoutMs }) {
    const body = {
      model: this.model,
      messages,
      temperature: temperature ?? this.temperature,
      max_tokens: maxTokens ?? this.maxTokens,
      stream: false,
    };

    if (Array.isArray(tools) && tools.length > 0) {
      body.tools = tools;
      body.tool_choice = toolChoice;
    }

    const json = await this.request('/chat/completions', { method: 'POST', body, timeoutMs });
    const choice = json.choices?.[0];
    if (!choice?.message) {
      throw new LLMError('Respons AI tidak berisi choices[0].message', { body: json });
    }

    const message = choice.message;
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];

    return {
      message,
      toolCalls,
      usage: {
        prompt_tokens: json.usage?.prompt_tokens ?? 0,
        completion_tokens: json.usage?.completion_tokens ?? 0,
        total_tokens: json.usage?.total_tokens ?? 0,
      },
      finishReason: choice.finish_reason,
    };
  }
}

export const defaultLLM = new LLMClient();

export function estimateCost(usage = {}) {
  const input = (usage.prompt_tokens || 0) / 1_000_000 * config.ai.costInputPer1M;
  const output = (usage.completion_tokens || 0) / 1_000_000 * config.ai.costOutputPer1M;
  return Number((input + output).toFixed(6));
}

/**
 * Model kecil kadang membungkus JSON dengan ```json atau teks.
 * Ambil objek/array JSON pertama yang valid.
 */
export function extractJSON(text) {
  if (typeof text !== 'string' || !text.trim()) return null;

  let cleaned = text.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();

  const tryParse = (value) => {
    try {
      return JSON.parse(value);
    } catch {
      // Perbaiki trailing comma yang umum pada output model kecil.
      try {
        return JSON.parse(value.replace(/,\s*([}\]])/g, '$1'));
      } catch {
        return null;
      }
    }
  };

  const direct = tryParse(cleaned);
  if (direct !== null) return direct;

  const start = cleaned.search(/[[{]/);
  if (start === -1) return null;

  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < cleaned.length; i += 1) {
    const char = cleaned[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; continue; }
    if (char === open) depth += 1;
    if (char === close) {
      depth -= 1;
      if (depth === 0) {
        const candidate = cleaned.slice(start, i + 1);
        const parsed = tryParse(candidate);
        if (parsed !== null) return parsed;
        break;
      }
    }
  }

  return null;
}

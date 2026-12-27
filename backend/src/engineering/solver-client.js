import { config } from '../config.js';
import { EngineeringError } from './errors.js';

function baseUrl() {
  return String(config.engineering.solverUrl || 'http://127.0.0.1:7000').replace(/\/+$/, '');
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getSolverHealth() {
  try {
    const response = await fetchWithTimeout(`${baseUrl()}/health`, { method: 'GET' }, config.engineering.healthTimeoutMs);
    if (!response.ok) {
      return { available: false, error: `HTTP ${response.status}` };
    }
    const data = await response.json();
    return {
      available: true,
      url: baseUrl(),
      solver: data.solver || null,
      queue: data.queue || null,
      limits: data.limits || null,
    };
  } catch (error) {
    return {
      available: false,
      url: baseUrl(),
      error: error.name === 'AbortError' ? 'timeout' : (error.message || 'unreachable'),
    };
  }
}

export async function analyzeFrameWithSolver(payload) {
  let response;
  try {
    response = await fetchWithTimeout(
      `${baseUrl()}/analyze`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
      config.engineering.solverTimeoutMs,
    );
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new EngineeringError(504, 'SOLVER_TIMEOUT', 'Layanan solver struktur tidak merespons dalam batas waktu', {
        timeout_ms: config.engineering.solverTimeoutMs,
      });
    }
    throw new EngineeringError(503, 'SOLVER_UNAVAILABLE', 'Layanan solver struktur (OpenSeesPy) tidak dapat dihubungi', {
      url: baseUrl(),
      cause: error.message,
    });
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (response.status === 422) {
    throw new EngineeringError(
      422,
      data?.error?.code || 'SOLVER_INPUT_INVALID',
      data?.error?.message || 'Input solver tidak valid',
      data?.error?.details || null,
    );
  }
  if (response.status === 429) {
    throw new EngineeringError(429, 'SOLVER_QUEUE_FULL', 'Antrean analisis struktur penuh; coba lagi nanti', data?.error?.details || null);
  }
  if (response.status === 504) {
    throw new EngineeringError(504, 'SOLVER_TIMEOUT', 'Analisis struktur melebihi batas waktu antrean solver');
  }
  if (!response.ok || !data) {
    throw new EngineeringError(502, 'SOLVER_BAD_RESPONSE', `Respons solver tidak valid (HTTP ${response.status})`);
  }
  return data;
}

/** Konfigurasi runtime: base URL API dan batas waktu request. */

interface RuntimeConfig {
  API_BASE?: string;
  REQUEST_TIMEOUT_MS?: number;
}

const runtime = (window as unknown as { RT_CONFIG?: RuntimeConfig }).RT_CONFIG ?? {};

const { hostname, port, protocol, origin } = window.location;
const devPorts = ['5500', '3000', '5173', '5174', '4173'];

function resolveBase(): string {
  if (protocol === 'file:') return 'http://localhost:4000/api';
  if (devPorts.includes(port)) return `${protocol}//${hostname}:4000/api`;
  return `${origin}/api`;
}

export const API_BASE = (runtime.API_BASE || resolveBase()).replace(/\/+$/, '');
export const REQUEST_TIMEOUT_MS = Number(runtime.REQUEST_TIMEOUT_MS) || 60000;

/**
 * Orkestrasi (dan analisis `wait=true`) menjalankan narrasi LLM sinkron:
 * 4 specialist × ±25 s di GPU 8 GB. Batas 60 s bawaan akan memutus request
 * yang sebenarnya sehat, jadi jalur ini punya timeout sendiri.
 */
// Sedikit di atas AI_QUEUE_TIMEOUT_MS (420 s) agar pesan timeout antrean dari
// server diterima klien sebelum fetch dibatalkan.
export const ORCHESTRATOR_TIMEOUT_MS = 450000;

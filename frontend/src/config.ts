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

import { api } from '../api.js';

/**
 * Heartbeat presence untuk dashboard admin.
 * Dikirim saat halaman aktif (dan saat tab kembali terlihat) setiap 15 detik.
 * Server menganggap pengguna online bila ada aktivitas dalam 60 detik.
 */
const HEARTBEAT_MS = 15000;
let timer: number | null = null;
let inflight = false;
let visibilityBound = false;

function tick(): void {
  if (!api.getToken()) {
    stopHeartbeat();
    return;
  }
  if (document.visibilityState === 'hidden' || inflight) return;
  inflight = true;
  api.heartbeat()
    .catch(() => { /* offline sementara: coba lagi di tick berikutnya */ })
    .finally(() => { inflight = false; });
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') tick();
}

export function startHeartbeat(): void {
  if (timer !== null) return;
  tick();
  timer = window.setInterval(tick, HEARTBEAT_MS);
  if (!visibilityBound) {
    document.addEventListener('visibilitychange', onVisibilityChange);
    visibilityBound = true;
  }
}

export function stopHeartbeat(): void {
  if (timer !== null) {
    window.clearInterval(timer);
    timer = null;
  }
  inflight = false;
}

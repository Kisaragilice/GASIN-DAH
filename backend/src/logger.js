import crypto from 'node:crypto';
import { config } from './config.js';
import { getDb } from './db.js';

/**
 * Catat aktivitas/error sistem ke tabel `system_logs` untuk dashboard admin.
 * Tidak pernah melempar: logging tidak boleh menjatuhkan request.
 */
export function logSystem(level, category, message, { userId = null, requestId = null, meta = {} } = {}) {
  try {
    let metaJson = '{}';
    try { metaJson = JSON.stringify(meta ?? {}); } catch { metaJson = '{}'; }
    getDb().prepare(
      `INSERT INTO system_logs (level, category, message, user_id, request_id, meta)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(String(level), String(category), String(message).slice(0, 2000), userId, requestId, metaJson);
  } catch {
    // Database belum siap (mis. saat bootstrap) — abaikan.
  }
}

/**
 * Logger terstruktur minimal. Menulis satu baris JSON per request agar mudah
 * diparse oleh agregator log tanpa menambah dependency logging eksternal.
 */
export function requestLogger() {
  return (req, res, next) => {
    const started = process.hrtime.bigint();
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      const line = JSON.stringify({
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        time: new Date().toISOString(),
        request_id: requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        duration_ms: Math.round(durationMs * 100) / 100,
        user_id: req.user?.id || null,
        ip: req.ip,
      });
      if (config.env === 'test') return;
      if (res.statusCode >= 400) console.error(line);
      else console.log(line);
    });

    next();
  };
}

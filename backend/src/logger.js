import crypto from 'node:crypto';
import { config } from './config.js';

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

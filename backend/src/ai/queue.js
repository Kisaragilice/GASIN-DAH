/**
 * Tahap 3 — antrean & kuota penggunaan AI per pengguna.
 *
 * GPU inference hanya melayani satu generasi sekaligus (lihat
 * `inference/server.py`). Antrean ini menahan permintaan di backend agar
 * server GPU tidak menerima beban berlebihan, sekaligus:
 * - membatasi jumlah permintaan AI per pengguna per hari;
 * - mencatat setiap permintaan ke tabel `ai_usage` untuk monitoring admin;
 * - memberi prioritas admin > demo > user (FIFO di dalam prioritas).
 *
 * Antrean berjalan in-process (backend satu instance). Status tersimpan di
 * memori; riwayat selesai/gagal tersimpan di SQLite.
 */
import { config } from '../config.js';
import { getDb } from '../db.js';
import { logSystem } from '../logger.js';

export class AiQueueError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AiQueueError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const ROLE_PRIORITY = { admin: 0, demo: 1, user: 2 };

export function quotaLimitForRole(role) {
  // Admin dan akun demo tidak dibatasi kuota harian. Nilai env tetap
  // dihormati untuk admin, tetapi demo selalu tanpa batas sesuai kebijakan.
  if (role === 'admin') return config.ai.dailyLimitAdmin;
  if (role === 'demo') return 0;
  return config.ai.dailyLimitUser;
}

/** Hitung pemakaian AI hari ini (UTC) untuk satu pengguna. */
export function usageToday(db, userId) {
  const row = db.prepare(
    `SELECT COUNT(*) AS used,
            COALESCE(SUM(tokens_input), 0) AS tokens_input,
            COALESCE(SUM(tokens_output), 0) AS tokens_output
     FROM ai_usage
     WHERE user_id = ? AND status != 'cancelled'
       AND date(queued_at) = date('now')`
  ).get(userId);
  return {
    used: Number(row?.used || 0),
    tokens_input: Number(row?.tokens_input || 0),
    tokens_output: Number(row?.tokens_output || 0),
  };
}

/** Status kuota pengguna (dipakai endpoint /api/ai/usage dan sidebar). */
export function quotaStatus(user, db = getDb()) {
  const limit = quotaLimitForRole(user.role);
  const usage = usageToday(db, user.id);
  const unlimited = limit === 0;
  return {
    user_id: user.id,
    role: user.role,
    limit,
    used: usage.used,
    remaining: unlimited ? null : Math.max(0, limit - usage.used),
    unlimited,
    tokens_input: usage.tokens_input,
    tokens_output: usage.tokens_output,
    window: 'daily_utc',
    reset_at: new Date(Date.UTC(
      new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1,
    )).toISOString(),
  };
}

/** Lempar 429 bila kuota harian pengguna sudah habis. */
export function enforceQuota(user, db = getDb()) {
  const status = quotaStatus(user, db);
  if (!status.unlimited && status.remaining <= 0) {
    throw new AiQueueError(
      429,
      'AI_QUOTA_EXCEEDED',
      `Kuota AI harian habis (${status.used}/${status.limit} permintaan). Coba lagi besok.`,
      { limit: status.limit, used: status.used, reset_at: status.reset_at, role: status.role },
    );
  }
  return status;
}

export class AiQueue {
  constructor(options = {}) {
    this.concurrency = Math.max(1, Number(options.concurrency ?? config.ai.queueConcurrency) || 1);
    this.maxPending = Math.max(0, Number(options.maxPending ?? config.ai.queueMaxPending) || 0);
    this.timeoutMs = Math.max(1000, Number(options.timeoutMs ?? config.ai.queueTimeoutMs) || 420000);
    this.active = new Map();
    this.pending = [];
    this.seq = 0;
    this.totals = { completed: 0, failed: 0, rejected: 0, timed_out: 0, cancelled: 0 };
  }

  stats() {
    const now = Date.now();
    const activeRequests = [...this.active.values()].map((item) => ({
      id: item.id,
      user_id: item.userId,
      user_name: item.userName || null,
      user_email: item.userEmail || null,
      role: item.role,
      kind: item.kind,
      label: item.label,
      project_id: item.projectId ?? null,
      analysis_id: item.meta?.analysis_id ?? null,
      started_at: new Date(item.startedAt).toISOString(),
      elapsed_ms: now - item.startedAt,
    }));
    const pendingSummary = this.pending.map((item, index) => ({
      id: item.id ?? null,
      position: index + 1,
      user_id: item.userId,
      user_name: item.userName || null,
      user_email: item.userEmail || null,
      role: item.role,
      kind: item.kind,
      label: item.label,
      project_id: item.projectId ?? null,
      analysis_id: item.meta?.analysis_id ?? null,
      waiting_ms: now - item.enqueuedAt,
    }));

    // Ringkasan antrean per pengguna: pengguna yang sama bisa punya lebih dari
    // satu permintaan (mis. analisis + specialist) sehingga dihitung terpisah
    // untuk yang sedang berjalan dan yang masih menunggu.
    const users = new Map();
    const touch = (item) => {
      const key = item.user_id;
      if (!users.has(key)) {
        users.set(key, {
          user_id: key,
          user_name: item.user_name || null,
          user_email: item.user_email || null,
          role: item.role,
          active: 0,
          pending: 0,
          earliest_wait_ms: null,
          current: null,
        });
      }
      return users.get(key);
    };
    for (const item of activeRequests) {
      const row = touch(item);
      row.active += 1;
      if (!row.current) row.current = { kind: item.kind, label: item.label, request_id: item.id };
    }
    for (const item of pendingSummary) {
      const row = touch(item);
      row.pending += 1;
      row.earliest_wait_ms = row.earliest_wait_ms === null
        ? item.waiting_ms
        : Math.max(row.earliest_wait_ms, item.waiting_ms);
      if (!row.current) row.current = { kind: item.kind, label: item.label, request_id: item.id, position: item.position };
    }
    const byUser = [...users.values()]
      .map((row) => ({
        ...row,
        total: row.active + row.pending,
        earliest_wait_ms: row.earliest_wait_ms === null ? null : row.earliest_wait_ms,
      }))
      .sort((a, b) => b.total - a.total || b.active - a.active || b.pending - a.pending || a.user_id - b.user_id);

    return {
      concurrency: this.concurrency,
      active: activeRequests.length,
      pending: this.pending.length,
      max_pending: this.maxPending,
      active_requests: activeRequests,
      pending_summary: pendingSummary,
      by_user: byUser,
      totals: { ...this.totals },
      timeout_ms: this.timeoutMs,
    };
  }

  /**
   * Masukkan permintaan AI ke antrean dan jalankan `run()` saat slot tersedia.
   * Mengembalikan hasil `run()` atau melempar AiQueueError/error asli.
   */
  submit({
    userId, role = 'user', kind, label = null, projectId = null, meta = {},
    run, timeoutMs, db = getDb(),
  }) {
    const user = db.prepare('SELECT id, role, name, email FROM users WHERE id = ?').get(userId)
      || { id: userId, role, name: null, email: null };
    enforceQuota(user, db);
    const effectiveRole = user.role || role;
    const isAdmin = effectiveRole === 'admin';

    // Admin selalu didahulukan dan tidak pernah menunggu antrean: langsung
    // dijalankan meskipun slot reguler sedang penuh, serta tidak terkena
    // batas antrean. Demo tetap prioritas di atas user biasa.
    if (!isAdmin && this.pending.length >= this.maxPending) {
      this.totals.rejected += 1;
      logSystem('warn', 'ai_queue', `Antrean AI penuh; permintaan ${kind} ditolak`, {
        userId, meta: { kind, pending: this.pending.length, max_pending: this.maxPending },
      });
      return Promise.reject(new AiQueueError(
        503,
        'AI_QUEUE_FULL',
        'Antrean AI sedang penuh. Coba lagi beberapa saat lagi.',
        { pending: this.pending.length, max_pending: this.maxPending, concurrency: this.concurrency },
      ));
    }

    const ttl = Math.max(1000, Number(timeoutMs ?? this.timeoutMs) || this.timeoutMs);
    const insert = db.prepare(
      `INSERT INTO ai_usage (user_id, kind, label, status, project_id, meta)
       VALUES (?, ?, ?, 'queued', ?, ?)`
    ).run(userId, kind, label, projectId, safeStringify(meta));
    const usageId = Number(insert.lastInsertRowid);

    return new Promise((resolve, reject) => {
      const item = {
        usageId,
        userId,
        userName: user.name || null,
        userEmail: user.email || null,
        role: effectiveRole,
        kind,
        label,
        projectId,
        meta,
        run,
        db,
        enqueuedAt: Date.now(),
        startedAt: null,
        priority: ROLE_PRIORITY[effectiveRole] ?? ROLE_PRIORITY.user,
        seq: ++this.seq,
        settled: false,
        timer: null,
        resolve,
        reject,
      };

      item.timer = setTimeout(() => {
        if (item.settled) return;
        item.settled = true;
        this.totals.timed_out += 1;
        if (item.startedAt === null) {
          this.pending = this.pending.filter((entry) => entry !== item);
        }
        this.markFailed(item, 'timeout', 'AI_QUEUE_TIMEOUT');
        logSystem('error', 'ai_queue', `Permintaan AI ${kind} melewati batas waktu antrean`, {
          userId: item.userId, meta: { usage_id: item.usageId, kind, timeout_ms: ttl },
        });
        reject(new AiQueueError(
          504,
          'AI_QUEUE_TIMEOUT',
          'Permintaan AI melewati batas waktu antrean.',
          { timeout_ms: ttl, kind },
        ));
        this.pump();
      }, ttl);
      if (typeof item.timer.unref === 'function') item.timer.unref();

      if (isAdmin) {
        // Jalankan langsung tanpa masuk daftar menunggu.
        this.start(item);
        return;
      }

      this.pending.push(item);
      this.pending.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  markFailed(item, status, errorCode) {
    try {
      item.db.prepare(
        `UPDATE ai_usage
         SET status = ?, finished_at = datetime('now'), error = ?,
             wait_ms = CASE WHEN started_at IS NOT NULL
               THEN CAST((julianday(started_at) - julianday(queued_at)) * 86400000 AS INTEGER)
               ELSE CAST((julianday('now') - julianday(queued_at)) * 86400000 AS INTEGER) END,
             duration_ms = CASE WHEN started_at IS NOT NULL
               THEN CAST((julianday('now') - julianday(started_at)) * 86400000 AS INTEGER)
               ELSE 0 END
         WHERE id = ?`
      ).run(status, errorCode, item.usageId);
    } catch { /* logging tidak boleh menjatuhkan antrean */ }
  }

  pump() {
    while (this.active.size < this.concurrency && this.pending.length > 0) {
      const item = this.pending.shift();
      if (item.settled) continue;
      this.start(item);
    }
  }

  start(item) {
    item.startedAt = Date.now();
    this.active.set(item.usageId, item);
    try {
      item.db.prepare(
        `UPDATE ai_usage
         SET status = 'running', started_at = datetime('now'),
             wait_ms = CAST(strftime('%s','now') * 1000 - ? AS INTEGER)
         WHERE id = ?`
      ).run(item.enqueuedAt, item.usageId);
    } catch { /* abaikan */ }

    Promise.resolve()
      .then(() => item.run())
      .then((result) => {
        if (!item.settled) {
          item.settled = true;
          clearTimeout(item.timer);
          this.totals.completed += 1;
          const meta = extractUsage(result);
          try {
            item.db.prepare(
              `UPDATE ai_usage
               SET status = 'completed', finished_at = datetime('now'),
                   duration_ms = ?, tokens_input = ?, tokens_output = ?, meta = ?
               WHERE id = ?`
            ).run(
              Date.now() - item.startedAt,
              meta.tokens_input,
              meta.tokens_output,
              safeStringify({ ...item.meta, ...meta.meta }),
              item.usageId,
            );
          } catch { /* abaikan */ }
          item.resolve(result);
        }
      })
      .catch((error) => {
        if (item.settled) return;
        item.settled = true;
        clearTimeout(item.timer);
        const message = error?.message || String(error);
        // Proyek/analisis yang dihapus saat permintaan masih di antrean bukan
        // kegagalan sistem. Tandai `cancelled` (tidak dihitung kuota) dan catat
        // sebagai info, bukan error, agar log monitoring admin tidak penuh.
        const cancelled = error?.code === 'ANALYSIS_CANCELLED'
          || error?.code === 'PROJECT_NOT_FOUND';
        if (cancelled) {
          this.totals.cancelled += 1;
          try {
            item.db.prepare(
              `UPDATE ai_usage
               SET status = 'cancelled', finished_at = datetime('now'),
                   duration_ms = ?, error = ?
               WHERE id = ?`
            ).run(Date.now() - item.startedAt, message.slice(0, 1000), item.usageId);
          } catch { /* abaikan */ }
          logSystem('info', 'ai', `Permintaan AI ${item.kind} dibatalkan: ${message}`, {
            userId: item.userId,
            meta: { usage_id: item.usageId, kind: item.kind, code: error?.code || null },
          });
        } else {
          this.totals.failed += 1;
          try {
            item.db.prepare(
              `UPDATE ai_usage
               SET status = 'failed', finished_at = datetime('now'),
                   duration_ms = ?, error = ?
               WHERE id = ?`
            ).run(Date.now() - item.startedAt, message.slice(0, 1000), item.usageId);
          } catch { /* abaikan */ }
          logSystem('error', 'ai', `Permintaan AI ${item.kind} gagal: ${message}`, {
            userId: item.userId,
            meta: { usage_id: item.usageId, kind: item.kind, code: error?.code || null },
          });
        }
        item.reject(error);
      })
      .finally(() => {
        this.active.delete(item.usageId);
        this.pump();
      });
  }

  /** Untuk test: kosongkan antrean tanpa menyentuh riwayat SQLite. */
  reset() {
    for (const item of this.pending) {
      clearTimeout(item.timer);
      item.settled = true;
    }
    for (const item of this.active.values()) clearTimeout(item.timer);
    this.pending = [];
    this.active.clear();
    this.seq = 0;
    this.totals = { completed: 0, failed: 0, rejected: 0, timed_out: 0, cancelled: 0 };
  }
}

function safeStringify(value) {
  try { return JSON.stringify(value ?? {}); } catch { return '{}'; }
}

function extractUsage(result) {
  const out = { tokens_input: 0, tokens_output: 0, meta: {} };
  try {
    const usage = result?.usage || result?.llm?.usage;
    if (usage && typeof usage === 'object') {
      out.tokens_input = Number(usage.prompt_tokens || usage.input_tokens || 0) || 0;
      out.tokens_output = Number(usage.completion_tokens || usage.output_tokens || 0) || 0;
    }
    // Orchestrator: jumlahkan token dari semua specialist.
    const specialists = result?.results;
    if (specialists && typeof specialists === 'object') {
      let tin = 0; let tout = 0;
      for (const envelope of Object.values(specialists)) {
        const u = envelope?.llm?.usage;
        if (!u) continue;
        tin += Number(u.prompt_tokens || 0) || 0;
        tout += Number(u.completion_tokens || 0) || 0;
      }
      if (tin || tout) { out.tokens_input = tin; out.tokens_output = tout; }
    }
    if (result?.status) out.meta = { status: result.status };
  } catch { /* abaikan */ }
  return out;
}

const singleton = new AiQueue();

export function getAiQueue() {
  return singleton;
}

export function resetAiQueueForTests() {
  singleton.reset();
}

/** Helper route: bungkus pekerjaan AI dengan kuota + antrean. */
export function runQueuedAi({ user, kind, label, projectId, meta, timeoutMs, run, db }) {
  return getAiQueue().submit({
    userId: user.id,
    role: user.role,
    kind,
    label,
    projectId,
    meta,
    timeoutMs,
    run,
    db,
  });
}

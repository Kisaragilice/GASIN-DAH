/**
 * Presence pengguna online (in-process).
 *
 * Aplikasi ini memakai JWT stateless tanpa tabel sesi. Untuk dashboard admin,
 * keaktifan pengguna dilacak dari request terautentikasi (middleware auth)
 * dan heartbeat berkala dari frontend. Pengguna dianggap online bila masih
 * mengirim aktivitas dalam `ONLINE_TTL_MS`; logout langsung menandai offline.
 *
 * Catatan: peta ini hanya hidup di satu proses backend (deployment saat ini
 * single-server). Restart backend akan mengosongkan status online sampai
 * heartbeat berikutnya masuk.
 */
export const ONLINE_TTL_MS = 60_000;
const CLEANUP_AFTER_MS = 24 * 60 * 60 * 1000;

const entries = new Map(); // userId -> { lastSeen, since, online }

export function touchPresence(userId, now = Date.now()) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return;
  const prev = entries.get(id);
  entries.set(id, {
    lastSeen: now,
    since: prev?.online ? prev.since : now,
    online: true,
  });
}

export function clearPresence(userId, now = Date.now()) {
  const id = Number(userId);
  if (!Number.isInteger(id) || id <= 0) return;
  const prev = entries.get(id);
  entries.set(id, {
    lastSeen: prev?.lastSeen ?? now,
    since: null,
    online: false,
  });
}

export function presenceState(userId, now = Date.now()) {
  const entry = entries.get(Number(userId));
  if (!entry) {
    return { online: false, last_seen_at: null, online_since: null, seconds_since_seen: null };
  }
  const age = Math.max(0, now - entry.lastSeen);
  const online = Boolean(entry.online) && age <= ONLINE_TTL_MS;
  return {
    online,
    last_seen_at: new Date(entry.lastSeen).toISOString(),
    online_since: online && entry.since ? new Date(entry.since).toISOString() : null,
    seconds_since_seen: Math.round(age / 1000),
  };
}

export function presenceSnapshot(users, now = Date.now()) {
  // Bersihkan entri lama agar peta tidak tumbuh tanpa batas.
  for (const [id, entry] of entries) {
    if (now - entry.lastSeen > CLEANUP_AFTER_MS) entries.delete(id);
  }
  const list = (users || []).map((user) => {
    const state = presenceState(user.id, now);
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      online: state.online,
      last_seen_at: state.last_seen_at,
      online_since: state.online_since,
      seconds_since_seen: state.seconds_since_seen,
    };
  });
  const onlineUsers = list.filter((user) => user.online);
  return {
    threshold_s: Math.round(ONLINE_TTL_MS / 1000),
    total_users: list.length,
    online_count: onlineUsers.length,
    online_users: onlineUsers,
    users: list,
  };
}

export function resetPresenceForTests() {
  entries.clear();
}

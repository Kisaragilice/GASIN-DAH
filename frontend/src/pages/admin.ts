import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import type { AdminLogEntry, AdminOverview, AdminUser, User } from '../types.js';
import {
  emptyState, errorState, escapeHtml, formatNumber, icon, openDialog, qs, setBusy, shortDate, skeleton, toast,
} from '../utils.js';
import { pageHeader } from '../components/ui.js';
import { animatePage } from '../animations.js';
import { onRouteCleanup } from '../lifecycle.js';

/**
 * Tahap 3 — dashboard monitoring administrator.
 *
 * Semua data berasal dari `/api/admin/*` (khusus admin). Metrik GPU/RAM/CPU
 * hanya ditampilkan bila inference service benar-benar melaporkannya; selain
 * itu UI menyatakan "tidak tersedia" — tidak pernah mengarang angka.
 */

const REFRESH_MS = 5000;

function gb(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(2)} GB` : '—';
}

function mb(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${formatNumber(n, 0)} MB` : '—';
}

function pctNumber(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(100, n));
}

function duration(seconds: unknown): string {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n < 0) return '—';
  const total = Math.floor(n);
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (d > 0) return `${d}h ${h}j ${m}m`;
  if (h > 0) return `${h}j ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function idleDuration(seconds: unknown): string {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 3600) return `${formatNumber(n / 3600, 1)} jam`;
  if (n >= 60) return `${formatNumber(n / 60, n % 60 === 0 ? 0 : 1)} menit`;
  return `${Math.floor(n)} detik`;
}

function meter(value: unknown): string {
  const n = pctNumber(value);
  if (n === null) return '<div class="meter large"><span style="width:0%"></span></div>';
  const tone = n >= 90 ? 'is-danger' : n >= 70 ? 'is-warning' : '';
  return `<div class="meter large ${tone}"><span style="width:${n.toFixed(1)}%"></span></div>`;
}

function presenceBadge(online: boolean | undefined): string {
  return `<span class="presence-pill ${online ? 'is-online' : 'is-offline'}">
    <span class="presence-dot" aria-hidden="true"></span>${online ? 'Online' : 'Offline'}</span>`;
}

function logList(items: AdminLogEntry[], emptyText: string): string {
  if (!items.length) return `<p class="muted small">${escapeHtml(emptyText)}</p>`;
  return `<ul class="orch-list">${items.map((item) => `<li>
    <span class="pill tone-${item.level === 'error' ? 'danger' : item.level === 'warn' ? 'warning' : 'neutral'}">${escapeHtml(item.level)}</span>
    <code>${escapeHtml(item.category)}</code>
    <span>${escapeHtml(item.message)}</span>
    <small class="muted">${escapeHtml(item.user_name || (item.user_id ? `user #${item.user_id}` : 'sistem'))} · ${shortDate(item.created_at)}</small>
  </li>`).join('')}</ul>`;
}

function renderOverview(
  container: HTMLElement,
  data: AdminOverview,
  users: AdminUser[],
  currentUserId: number,
  animate = false,
): void {
  const gpu = data.ai.gpu;
  const sysMem = data.ai.system_memory;
  const proc = sysMem.process;
  const inference = data.ai.inference;
  const runtime = data.ai.runtime || inference.runtime || { mode: 'unknown', label: 'Mode tidak diketahui' };
  const runtimeTone = runtime.mode === 'gpu' ? 'success' : runtime.mode === 'cpu' ? 'warning' : 'neutral';
  const runtimeMarkup = `<span class="pill tone-${runtimeTone}">${escapeHtml(runtime.label)}</span>`;
  const queue = data.queue;
  const errorsToday = data.recent_errors.length;
  const presence = data.presence;
  const onlineCount = presence?.online_count ?? users.filter((u) => u.online).length;
  const totalUsers = presence?.total_users ?? users.length;
  const onlineUsers = presence?.online_users ?? users.filter((u) => u.online).map((u) => ({
    id: u.id, name: u.name, email: u.email, role: u.role, online: true,
    last_seen_at: u.last_seen_at ?? null, online_since: null, seconds_since_seen: 0,
  }));
  const idlePolicy = data.ai.idle_policy || {
    available: false, keep_loaded: false, auto_unload: true, idle_unload_seconds: null, updated_at: null,
  };
  const idleMax = idlePolicy.idle_unload_seconds ?? 300;
  const idleRemainingS = idlePolicy.sleeping
    ? 0
    : (typeof idlePolicy.idle_remaining_s === 'number' ? idlePolicy.idle_remaining_s : idleMax);
  const idleCountdownMarkup = !idlePolicy.keep_loaded && idlePolicy.available
    ? (idlePolicy.sleeping
      ? '<span class="idle-countdown is-sleeping"><strong>Model sudah tidur</strong><small>VRAM tidak lagi menahan model</small></span>'
      : `<span class="idle-countdown" data-idle-countdown="${idleRemainingS}" data-idle-max="${idleMax}">
          <strong>Unload dalam <span data-idle-countdown-value>${duration(Math.max(0, idleRemainingS))}</span></strong>
          <small>tanpa permintaan inference</small>
        </span>`)
    : '';
  const modelStatus = inference.reachable
    ? (inference.status === 'idle' || inference.sleeping
      ? { label: 'Tidur (VRAM dilepas)', tone: 'warning' }
      : inference.status === 'loading'
        ? { label: 'Memuat model…', tone: 'info' }
        : inference.available
          ? { label: 'Aktif di VRAM', tone: 'success' }
          : { label: 'Belum siap', tone: 'warning' })
    : { label: 'Tidak terjangkau', tone: 'danger' };
  const inferenceTone = inference.available ? (inference.sleeping ? 'warning' : 'success') : inference.reachable ? 'warning' : 'danger';
  const inferenceLabel = inference.available
    ? modelStatus.label
    : inference.reachable ? 'Inference belum siap' : 'Inference tidak terjangkau';

  const usageRows = data.usage_per_user.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Pengguna</th><th>Peran</th><th class="num">Hari ini</th><th class="num">Sisa kuota</th><th class="num">Selesai</th><th class="num">Gagal</th><th>Antrean</th><th class="num">Token (in/out)</th><th>Terakhir</th></tr></thead>
        <tbody>${data.usage_per_user.map((row) => `<tr>
          <td><div class="user-presence-cell"><strong>${escapeHtml(row.name)}</strong>${presenceBadge(row.online)}</div><small class="muted">${escapeHtml(row.email)}</small></td>
          <td><span class="pill tone-${row.role === 'admin' ? 'success' : row.role === 'demo' ? 'info' : 'neutral'}">${escapeHtml(row.role)}</span></td>
          <td class="num">${row.used_today}</td>
          <td class="num">${row.quota_unlimited ? 'tanpa batas' : `${row.quota_remaining ?? 0}/${row.quota_limit}`}</td>
          <td class="num">${row.completed_today}</td>
          <td class="num">${row.failed_today}</td>
          <td>${row.queue_active || row.queue_pending
    ? `${row.queue_active} aktif · ${row.queue_pending} menunggu${row.queue_position ? ` (#${row.queue_position})` : ''}${row.queue_kind ? `<br><small class="muted">${escapeHtml(row.queue_kind)}${row.queue_label ? ` · ${escapeHtml(row.queue_label)}` : ''}</small>` : ''}`
    : '—'}</td>
          <td class="num">${row.tokens_input}/${row.tokens_output}</td>
          <td>${row.last_request_at ? shortDate(row.last_request_at) : '—'}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small">Belum ada pengguna.</p>`;

  const activeRows = queue.active_requests.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>ID</th><th>Pengguna</th><th>Peran</th><th>Jenis</th><th>Label</th><th class="num">Berjalan</th></tr></thead>
        <tbody>${queue.active_requests.map((item) => `<tr>
          <td>#${item.id}</td>
          <td><strong>${escapeHtml(item.user_name || `user #${item.user_id}`)}</strong>${item.user_email ? `<br><small class="muted">${escapeHtml(item.user_email)}</small>` : ''}</td>
          <td>${escapeHtml(item.role)}</td>
          <td>${escapeHtml(item.kind)}</td><td>${escapeHtml(item.label || '—')}</td>
          <td class="num">${formatNumber(item.elapsed_ms / 1000, 1)} s</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small">Tidak ada permintaan AI yang sedang berjalan.</p>`;

  const pendingMarkup = queue.pending_summary.length
    ? `<div class="table-wrap" style="margin-top:12px"><table class="data-table">
        <thead><tr><th class="num">Urutan</th><th>Pengguna</th><th>Peran</th><th>Jenis</th><th>Label</th><th class="num">Menunggu</th></tr></thead>
        <tbody>${queue.pending_summary.map((item) => `<tr>
          <td class="num">#${item.position}</td>
          <td><strong>${escapeHtml(item.user_name || `user #${item.user_id}`)}</strong>${item.user_email ? `<br><small class="muted">${escapeHtml(item.user_email)}</small>` : ''}</td>
          <td>${escapeHtml(item.role)}</td>
          <td>${escapeHtml(item.kind)}</td><td>${escapeHtml(item.label || '—')}</td>
          <td class="num">${formatNumber(item.waiting_ms / 1000, 1)} s</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small">Antrean kosong.</p>`;

  const queueByUserMarkup = queue.by_user && queue.by_user.length
    ? `<div class="table-wrap" style="margin-top:12px"><table class="data-table">
        <thead><tr><th>Pengguna</th><th>Peran</th><th class="num">Berjalan</th><th class="num">Menunggu</th><th>Permintaan saat ini</th><th class="num">Posisi</th><th class="num">Tunggu</th></tr></thead>
        <tbody>${queue.by_user.map((row) => `<tr>
          <td><strong>${escapeHtml(row.user_name || `user #${row.user_id}`)}</strong>${row.user_email ? `<br><small class="muted">${escapeHtml(row.user_email)}</small>` : ''}</td>
          <td>${escapeHtml(row.role)}</td>
          <td class="num">${row.active}</td>
          <td class="num">${row.pending}</td>
          <td>${row.current ? `${escapeHtml(row.current.kind)}${row.current.label ? ` · <small class="muted">${escapeHtml(row.current.label)}</small>` : ''}` : '—'}</td>
          <td class="num">${row.current?.position ? `#${row.current.position}` : '—'}</td>
          <td class="num">${row.earliest_wait_ms === null ? '—' : `${formatNumber(row.earliest_wait_ms / 1000, 1)} s`}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small" style="margin-top:10px">Belum ada antrean aktif per pengguna.</p>`;

  const recentRows = data.recent_requests.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>ID</th><th>Pengguna</th><th>Jenis</th><th>Status</th><th class="num">Tunggu</th><th class="num">Durasi</th><th>Waktu</th></tr></thead>
        <tbody>${data.recent_requests.map((row) => `<tr>
          <td>#${row.id}</td>
          <td>${escapeHtml(row.user_name || (row.user_id ? `user #${row.user_id}` : '—'))} <small class="muted">${escapeHtml(row.user_role || '')}</small></td>
          <td>${escapeHtml(row.kind)}${row.label ? ` · <small class="muted">${escapeHtml(row.label)}</small>` : ''}</td>
          <td><span class="pill tone-${row.status === 'completed' ? 'success' : row.status === 'failed' ? 'danger' : 'warning'}">${escapeHtml(row.status)}</span>${row.error ? `<br><small class="muted">${escapeHtml(row.error)}</small>` : ''}</td>
          <td class="num">${row.wait_ms === null ? '—' : `${formatNumber(row.wait_ms, 0)} ms`}</td>
          <td class="num">${row.duration_ms === null ? '—' : `${formatNumber(row.duration_ms, 0)} ms`}</td>
          <td>${shortDate(row.queued_at)}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small">Belum ada permintaan AI tercatat.</p>`;

  const userRows = users.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Nama</th><th>Email</th><th>Peran</th><th class="num">AI hari ini</th><th class="num">Total AI</th><th>Antrean</th><th>Terakhir AI</th><th>Aksi</th></tr></thead>
        <tbody>${users.map((u) => `<tr>
          <td><div class="user-presence-cell"><strong>${escapeHtml(u.name)}</strong>${presenceBadge(u.online)}${u.is_verified ? ' <span class="pill tone-success">terverifikasi</span>' : ''}</div>
            ${u.last_seen_at ? `<small class="muted">terakhir terlihat ${shortDate(u.last_seen_at)}</small>` : ''}</td>
          <td>${escapeHtml(u.email)}</td>
          <td>${escapeHtml(u.role)}</td>
          <td class="num">${u.ai_requests_today}${u.quota_remaining !== null && u.quota_remaining !== undefined ? `<br><small class="muted">sisa ${u.quota_remaining}</small>` : ''}</td>
          <td class="num">${u.ai_requests_total}</td>
          <td>${u.queue_active || u.queue_pending ? `${u.queue_active} aktif · ${u.queue_pending} menunggu` : '—'}</td>
          <td>${u.last_ai_at ? shortDate(u.last_ai_at) : '—'}</td>
          <td>${u.id === currentUserId
    ? '<span class="muted small">Akun Anda</span>'
    : `<button type="button" class="btn btn-ghost btn-danger-text btn-sm" data-admin-delete-user="${u.id}" data-user-email="${escapeHtml(u.email)}" data-user-name="${escapeHtml(u.name)}">${icon('i-x')} Hapus</button>`}</td>
        </tr>`).join('')}</tbody>
      </table></div>`
    : `<p class="muted small">Belum ada pengguna.</p>`;

  const onlineMarkup = onlineUsers.length
    ? `<div class="presence-grid">${onlineUsers.map((entry) => `<div class="presence-card">
        <div class="user-presence-cell"><strong>${escapeHtml(entry.name)}</strong>${presenceBadge(true)}</div>
        <span class="muted small">${escapeHtml(entry.email)}</span>
        <div class="presence-meta"><span class="pill tone-${entry.role === 'admin' ? 'success' : entry.role === 'demo' ? 'info' : 'neutral'}">${escapeHtml(entry.role)}</span>
          ${entry.online_since ? `<small class="muted">online sejak ${shortDate(entry.online_since)}</small>` : ''}</div>
      </div>`).join('')}</div>`
    : `<p class="muted small">Tidak ada pengguna yang sedang online.</p>`;

  const idleDescription = idlePolicy.keep_loaded
    ? `Aktif — model AI ditahan tetap di VRAM setelah idle. Pengguna berikutnya tidak perlu menunggu model dimuat ulang.`
    : `${idlePolicy.idle_unload_seconds
      ? `Otomatis — model AI dilepas dari VRAM setelah ${idleDuration(idlePolicy.idle_unload_seconds)} tanpa permintaan. Permintaan pertama sesudahnya memuat ulang model (bisa 40–60 detik).`
      : 'Otomatis — batas idle tidak diatur oleh layanan inference.'}`;

  const gpuMarkup = gpu.available
    ? `<div class="resource-head">
        <div><strong>GPU / VRAM</strong><small class="muted">${escapeHtml(gpu.name || 'GPU')}${gpu.driver ? ` · ${escapeHtml(gpu.driver)}` : ''}</small></div>
        <span class="resource-value">${gb(gpu.vram_used_gb ?? gpu.vram_allocated_gb)} / ${gb(gpu.vram_total_gb)}</span>
      </div>
      ${meter(gpu.vram_percent ?? (Number(gpu.vram_used_gb ?? gpu.vram_allocated_gb) / Number(gpu.vram_total_gb) * 100))}
      <dl class="resource-facts">
        <div><dt>VRAM terpakai</dt><dd>${gb(gpu.vram_used_gb ?? gpu.vram_allocated_gb)}</dd></div>
        <div><dt>VRAM bebas</dt><dd>${gb(gpu.vram_free_gb)}</dd></div>
        <div><dt>Utilisasi GPU</dt><dd>${gpu.utilization_percent !== null && gpu.utilization_percent !== undefined ? `${formatNumber(Number(gpu.utilization_percent), 0)}%` : '—'}</dd></div>
        <div><dt>Utilisasi VRAM</dt><dd>${gpu.mem_utilization_percent !== null && gpu.mem_utilization_percent !== undefined ? `${formatNumber(Number(gpu.mem_utilization_percent), 0)}%` : '—'}</dd></div>
        <div><dt>Suhu</dt><dd>${gpu.temperature_c !== null && gpu.temperature_c !== undefined ? `${formatNumber(Number(gpu.temperature_c), 0)} °C` : '—'}</dd></div>
        <div><dt>Daya</dt><dd>${gpu.power_w !== null && gpu.power_w !== undefined ? `${formatNumber(Number(gpu.power_w), 0)} W` : '—'}</dd></div>
        ${gpu.fan_rpm ? `<div><dt>Kipas</dt><dd>${formatNumber(Number(gpu.fan_rpm), 0)} RPM</dd></div>` : ''}
      </dl>`
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(gpu.note || 'Metrik GPU tidak tersedia.')} Tidak ada data GPU yang diklaim tanpa sumber nyata.</p>`;

  const cpuMarkup = sysMem.available
    ? `<div class="resource-head">
        <div><strong>CPU host</strong><small class="muted">${escapeHtml(String(sysMem.cpu_count ?? '—'))} core · load ${(sysMem.load_avg || []).map((v) => formatNumber(Number(v), 2)).join(' / ') || '—'}</small></div>
        <span class="resource-value">${sysMem.cpu_percent !== null && sysMem.cpu_percent !== undefined ? `${formatNumber(Number(sysMem.cpu_percent), 1)}%` : '—'}</span>
      </div>
      ${meter(sysMem.cpu_percent)}
      <dl class="resource-facts">
        <div><dt>Uptime host</dt><dd>${duration(sysMem.uptime_s)}</dd></div>
        <div><dt>Sumber</dt><dd>${escapeHtml(sysMem.source || 'proc')}</dd></div>
      </dl>`
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(sysMem.note || 'Metrik CPU/RAM tidak tersedia.')}</p>`;

  const ramPercent = sysMem.ram_percent ?? (Number(sysMem.ram_used_gb) / Number(sysMem.ram_total_gb) * 100);
  const ramMarkup = sysMem.available
    ? `<div class="resource-head">
        <div><strong>RAM host</strong><small class="muted">tersedia ${gb(sysMem.ram_available_gb)}${sysMem.ram_free_gb !== null && sysMem.ram_free_gb !== undefined ? ` · bebas ${gb(sysMem.ram_free_gb)}` : ''}</small></div>
        <span class="resource-value">${gb(sysMem.ram_used_gb)} / ${gb(sysMem.ram_total_gb)}</span>
      </div>
      ${meter(ramPercent)}
      <dl class="resource-facts">
        <div><dt>Terpakai</dt><dd>${gb(sysMem.ram_used_gb)}</dd></div>
        <div><dt>Tersedia</dt><dd>${gb(sysMem.ram_available_gb)}</dd></div>
        <div><dt>Swap</dt><dd>${sysMem.swap_total_gb ? `${gb(sysMem.swap_used_gb)} / ${gb(sysMem.swap_total_gb)}` : '—'}</dd></div>
      </dl>`
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(sysMem.note || 'Metrik RAM inference tidak tersedia.')}</p>`;

  const procMarkup = sysMem.available
    ? (proc?.available
      ? `<div class="resource-head">
          <div><strong>Proses inference</strong><small class="muted">PID ${escapeHtml(String(proc.pid ?? '—'))} · ${escapeHtml(String(proc.threads ?? '—'))} thread</small></div>
          <span class="resource-value">${mb(proc.rss_mb)}</span>
        </div>
        <div class="meter large"><span style="width:${Math.min(100, Number(proc.cpu_percent) || 0)}%"></span></div>
        <dl class="resource-facts">
          <div><dt>RSS saat ini</dt><dd>${mb(proc.rss_mb)}</dd></div>
          <div><dt>RSS puncak</dt><dd>${mb(proc.rss_hwm_mb)}</dd></div>
          <div><dt>CPU proses</dt><dd>${proc.cpu_percent !== null && proc.cpu_percent !== undefined ? `${formatNumber(Number(proc.cpu_percent), 1)}%` : '—'}</dd></div>
          <div><dt>Uptime proses</dt><dd>${duration(proc.uptime_s)}</dd></div>
        </dl>`
      : `<p class="muted small">${icon('i-info')} ${escapeHtml(proc?.note || 'Metrik proses inference tidak tersedia.')}</p>`)
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(sysMem.note || 'Metrik proses inference tidak tersedia.')}</p>`;

  container.innerHTML = `
    <div class="admin-live-bar">
      <div class="admin-live-status">
        <span class="live-dot" aria-hidden="true"></span>
        <span>Diperbarui ${escapeHtml(shortDate(data.timestamp))} · refresh otomatis setiap ${REFRESH_MS / 1000} detik</span>
      </div>
      <button class="btn btn-secondary btn-sm" type="button" data-admin-refresh>${icon('i-trending')} Muat ulang</button>
    </div>

    <section class="stats-grid" data-anim>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-info">${icon('i-bot')}</span><span class="stat-hint">antrean AI</span></div>
        <div class="stat-value">${queue.active}/${queue.concurrency} · ${queue.pending} antre</div>
        <div class="stat-label">Aktif / kapasitas · menunggu (maks ${queue.max_pending}) · ${queue.totals.completed} selesai · ${queue.totals.failed} gagal</div>
      </div>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-success">${icon('i-user')}</span><span class="stat-hint">pengguna</span></div>
        <div class="stat-value">${onlineCount}/${totalUsers}</div>
        <div class="stat-label">Sedang online / total pengguna · ${totalUsers} akun terdaftar</div>
      </div>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-warning">${icon('i-calendar')}</span><span class="stat-hint">server</span></div>
        <div class="stat-value">${duration(data.server.uptime_s)}</div>
        <div class="stat-label">Uptime · ${escapeHtml(data.server.env)} · Node ${escapeHtml(data.server.node)}</div>
      </div>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-danger">${icon('i-alert')}</span><span class="stat-hint">log terbaru</span></div>
        <div class="stat-value">${errorsToday}</div>
        <div class="stat-label">Error tercatat (${data.database.status === 'ok' ? `${data.database.counts?.system_logs ?? 0} total log` : 'database bermasalah'})</div>
      </div>
    </section>

    <section class="card panel idle-policy-panel">
      <div class="panel-head">
        <div><h2>Model AI & kebijakan VRAM</h2><p>Status model inference dan pilihan menahan model di VRAM.</p></div>
        <span class="pill tone-${inferenceTone}">${escapeHtml(inferenceLabel)}</span>
      </div>
      <div class="idle-policy-layout">
        <div class="idle-policy-control ${idlePolicy.keep_loaded ? 'is-on' : ''}">
          <label class="idle-switch-label">
            <input type="checkbox" id="idle-keep-toggle" ${idlePolicy.keep_loaded ? 'checked' : ''} ${idlePolicy.available ? '' : 'disabled'}>
            <span class="idle-switch" aria-hidden="true"></span>
            <span class="idle-switch-copy">
              <strong>Tahan model AI di VRAM</strong>
              <small>${escapeHtml(idleDescription)}</small>
            </span>
          </label>
          ${idleCountdownMarkup}
          <p class="muted small idle-policy-note">
            ${idlePolicy.available
    ? `${idlePolicy.keep_loaded
      ? 'Saat aktif, layanan mengirim keep-alive ringan sebelum batas idle agar model tidak dilepas. Konsumsi VRAM tetap terpakai.'
      : `Batas idle saat ini ${escapeHtml(idleDuration(idleMax))}. Waktu analisis pengguna pertama setelah model tidur akan lebih lama karena muat ulang model.`}`
    : 'Layanan inference tidak mengirim kebijakan idle; sakelar dinonaktifkan.'}
            ${idlePolicy.updated_at ? ` · Diubah ${escapeHtml(shortDate(idlePolicy.updated_at))}` : ''}
          </p>
        </div>
        <dl class="detail-block admin-model-facts">
          <div><dt>Model LLM</dt><dd>${escapeHtml(data.ai.model.model || '—')} · ${data.ai.model.reachable ? (data.ai.model.model_available ? 'tersedia' : 'tidak cocok') : escapeHtml(data.ai.model.error || 'tidak terjangkau')}</dd></div>
          <div><dt>Status model</dt><dd><span class="pill tone-${modelStatus.tone}">${escapeHtml(modelStatus.label)}</span>${inference.load_seconds ? ` · muat ${formatNumber(inference.load_seconds, 1)} s` : ''}${inference.loaded_at ? ` · sejak ${escapeHtml(shortDate(inference.loaded_at))}` : ''}</dd></div>
          <div><dt>Mode komputasi AI</dt><dd>${runtimeMarkup} ${escapeHtml(runtime.mode === 'gpu' ? `layanan berjalan di GPU (${runtime.gpu_layers ?? '—'} layer GPU)` : runtime.mode === 'cpu' ? `layanan berjalan CPU-only (${runtime.threads ?? '—'} thread, tanpa GPU)` : 'status mode belum tersedia')}</dd></div>
          <div><dt>Inference</dt><dd>${escapeHtml(inference.status || (inference.reachable ? 'unknown' : 'tidak terjangkau'))}${inference.device ? ` · ${escapeHtml(inference.device)}` : ''}${inference.error ? ` · ${escapeHtml(inference.error)}` : ''}</dd></div>
          <div><dt>Aktivitas inference</dt><dd>${inference.reachable
    ? `${inference.requests ?? '—'} permintaan · ${inference.errors ?? '—'} error · antrean GPU ${inference.queue?.active ?? '—'} aktif / ${inference.queue?.waiting ?? '—'} menunggu`
    : '—'}</dd></div>
          <div><dt>Error terakhir</dt><dd>${escapeHtml(inference.last_error || '—')}</dd></div>
          <div><dt>Knowledge Engine</dt><dd>${data.ai.knowledge.ready
    ? `${data.ai.knowledge.documents ?? 0} dokumen · ${escapeHtml(data.ai.knowledge.provider || '')} ${escapeHtml(data.ai.knowledge.model || '')}`
    : escapeHtml(data.ai.knowledge.error || 'belum siap')}</dd></div>
        </dl>
      </div>
    </section>

    <section class="card panel">
      <div class="panel-head">
        <div><h2>Pemantauan sumber daya</h2><p>CPU, RAM, GPU/VRAM, dan proses inference (setara btop) — diperbarui tiap ${REFRESH_MS / 1000} detik.</p></div>
        <span class="pill tone-${gpu.available ? 'success' : 'neutral'}">${gpu.available ? 'Metrik GPU aktif' : 'GPU tidak terbaca'}</span>
      </div>
      <div class="resource-grid">
        <div class="resource-card">${cpuMarkup}</div>
        <div class="resource-card">${ramMarkup}</div>
        <div class="resource-card">${gpuMarkup}</div>
        <div class="resource-card">${procMarkup}</div>
      </div>
    </section>

    <section class="card panel">
      <div class="panel-head">
        <div><h2>Pengguna online</h2><p>Aktif dalam ${presence?.threshold_s ?? 60} detik terakhir · heartbeat frontend tiap 15 detik.</p></div>
        <span class="pill tone-${onlineCount ? 'success' : 'neutral'}">${onlineCount} / ${totalUsers} online</span>
      </div>
      ${onlineMarkup}
    </section>

    <div class="split-grid">
      <section class="card panel">
        <div class="panel-head"><div><h2>Status server</h2><p>Diperbarui ${escapeHtml(shortDate(data.timestamp))} · polling ${REFRESH_MS / 1000} s.</p></div>
          <span class="pill tone-${inference.available ? 'success' : inference.reachable ? 'warning' : 'danger'}">${inference.available ? 'Inference siap' : inference.reachable ? 'Inference belum siap' : 'Inference tidak terjangkau'}</span>
        </div>
        <dl class="detail-block">
          <div><dt>Server</dt><dd>${escapeHtml(data.server.platform)} · ${data.server.cpu_count} core · load ${data.server.load_avg.map((v) => v ?? '—').join(' / ')}</dd></div>
          <div><dt>RSS proses backend</dt><dd>${mb(data.server.memory.process_rss_mb)} · heap ${mb(data.server.memory.heap_used_mb)} / ${mb(data.server.memory.heap_total_mb)}</dd></div>
          <div><dt>RAM host backend</dt><dd>${mb(data.server.memory.system_total_mb)} total · ${mb(data.server.memory.system_free_mb)} bebas</dd></div>
          <div><dt>Database</dt><dd>${data.database.status === 'ok'
    ? `${data.database.counts?.users ?? 0} pengguna · ${data.database.counts?.projects ?? 0} proyek · ${data.database.counts?.analyses ?? 0} analisis · ${data.database.counts?.ai_usage ?? 0} permintaan AI`
    : escapeHtml(data.database.error || 'error')}</dd></div>
        </dl>
      </section>

      <section class="card panel">
        <div class="panel-head"><div><h2>Ringkasan pengguna</h2><p>Total akun, sesi online, dan peran.</p></div></div>
        <dl class="detail-block">
          <div><dt>Total pengguna</dt><dd>${totalUsers} akun</dd></div>
          <div><dt>Sedang online</dt><dd>${onlineCount} pengguna login aktif</dd></div>
          <div><dt>Offline</dt><dd>${Math.max(0, totalUsers - onlineCount)} pengguna</dd></div>
          <div><dt>Ambang online</dt><dd>${presence?.threshold_s ?? 60} detik sejak aktivitas terakhir</dd></div>
        </dl>
      </section>
    </div>

    <section class="card panel">
      <div class="panel-head"><div><h2>Antrean & permintaan AI aktif</h2><p>Konkurensi ${queue.concurrency} · batas tunggu ${formatNumber(queue.timeout_ms / 1000, 0)} s · urutan prioritas admin &gt; demo &gt; user; admin langsung berjalan tanpa menunggu antrean, demo tanpa batas kuota.</p></div>
        <button class="btn btn-secondary btn-sm" type="button" data-admin-refresh>${icon('i-trending')} Muat ulang</button>
      </div>
      ${activeRows}
      <h3 class="admin-subhead">Menunggu di antrean</h3>
      ${pendingMarkup}
      <h3 class="admin-subhead">Ringkasan antrean per pengguna</h3>
      ${queueByUserMarkup}
    </section>

    <section class="card panel">
      <div class="panel-head"><div><h2>Penggunaan AI per pengguna (hari ini)</h2><p>Waktu UTC. Kuota & posisi antrean mengikuti pengguna.</p></div></div>
      ${usageRows}
    </section>

    <section class="card panel">
      <div class="panel-head"><div><h2>Daftar pengguna</h2><p>Status online/offline di samping nama. Hapus akun akan menghapus proyek, analisis, dan berkasnya secara permanen.</p></div></div>
      ${userRows}
    </section>

    <section class="card panel">
      <div class="panel-head"><div><h2>Permintaan AI terbaru</h2><p>20 permintaan terakhir dari antrean.</p></div></div>
      ${recentRows}
    </section>

    <div class="split-grid">
      <section class="card panel">
        <div class="panel-head"><div><h2>Log error</h2><p>Error API & antrean AI terakhir.</p></div></div>
        ${logList(data.recent_errors, 'Belum ada error tercatat.')}
      </section>
      <section class="card panel">
        <div class="panel-head"><div><h2>Aktivitas sistem</h2><p>Kejadian terbaru.</p></div></div>
        ${logList(data.recent_activity, 'Belum ada aktivitas tercatat.')}
      </section>
    </div>`;
  if (animate) animatePage(container);
}

function openDeleteUserDialog(id: number, name: string, email: string, onDeleted: () => void): void {
  openDialog({
    title: 'Hapus akun pengguna?',
    subtitle: 'Tindakan ini tidak dapat dibatalkan.',
    size: 'sm',
    body: `<p>Akun <strong>${escapeHtml(name)}</strong> (<code>${escapeHtml(email)}</code>) beserta seluruh proyek,
      analisis, approval, notifikasi, dan berkas unggahannya akan dihapus permanen.</p>
      <label class="field"><span>Ketik email akun untuk konfirmasi</span>
        <input type="text" id="delete-user-confirm-input" autocomplete="off" placeholder="${escapeHtml(email)}">
      </label>`,
    footer: `<button type="button" class="btn btn-ghost" data-dialog-close>Batal</button>
      <button type="button" class="btn btn-danger" id="confirm-delete-user" disabled>${icon('i-x')} Hapus akun</button>`,
    onMount: (dialog, close) => {
      dialog.querySelectorAll('[data-dialog-close]').forEach((node) => node.addEventListener('click', close));
      const input = qs<HTMLInputElement>('#delete-user-confirm-input', dialog);
      const confirm = qs<HTMLButtonElement>('#confirm-delete-user', dialog);
      input?.addEventListener('input', () => {
        if (confirm) confirm.disabled = input.value.trim().toLowerCase() !== email.trim().toLowerCase();
      });
      confirm?.addEventListener('click', async () => {
        setBusy(confirm, true, 'Menghapus…');
        try {
          const result = await api.adminDeleteUser(id);
          close();
          toast(`Akun ${result.email} dihapus (${result.deleted_projects} proyek, ${result.deleted_files} berkas).`, 'success');
          onDeleted();
        } catch (error) {
          setBusy(confirm, false);
          toast(error instanceof Error ? error.message : 'Gagal menghapus akun.', 'error');
        }
      });
    },
  });
}

export async function renderAdmin(container: HTMLElement, _route: RouteInfo, user: User): Promise<void> {
  container.className = 'view view-page';
  if (user.role !== 'admin') {
    container.innerHTML = `<div class="card">${emptyState(
      'Akses ditolak',
      'Halaman monitoring hanya tersedia untuk administrator.',
      `<a class="btn btn-primary" href="/dashboard">${icon('i-grid')} Kembali ke dashboard</a>`,
    )}</div>`;
    return;
  }

  container.innerHTML = `${pageHeader({
    eyebrow: 'Administrator',
    title: 'Monitoring Admin',
    subtitle: 'Status server, inference/GPU, antrean AI, pengguna online, penggunaan per pengguna, dan log sistem.',
    actions: '<a class="btn btn-secondary" href="/agents">Agen AI</a>',
  })}
    <div id="admin-body">${skeleton(4)}</div>`;

  const body = qs<HTMLElement>('#admin-body', container)!;
  let disposed = false;
  let hasRendered = false;
  let loading = false;
  let idleBusy = false;

  async function load({ manual = false } = {}): Promise<void> {
    if (disposed || loading || idleBusy) return;
    loading = true;
    try {
      const [overview, users] = await Promise.all([api.adminOverview(), api.adminUsers()]);
      if (disposed) return;
      const shouldAnimate = !hasRendered;
      renderOverview(body, overview, users, user.id, shouldAnimate);
      hasRendered = true;
      body.querySelectorAll<HTMLButtonElement>('[data-admin-refresh]').forEach((button) => {
        button.addEventListener('click', () => { void load({ manual: true }); });
      });

      // Countdown unload lokal: berkurang setiap detik, sinkron ulang dari
      // `idle_remaining_s` setiap polling 5 detik. Tidak ditampilkan saat
      // admin memilih “Tahan model AI di VRAM”.
      body.querySelectorAll<HTMLElement>('[data-idle-countdown]').forEach((node) => {
        let remaining = Number(node.dataset.idleCountdown);
        if (!Number.isFinite(remaining) || remaining < 0) remaining = 0;
        const value = qs<HTMLElement>('[data-idle-countdown-value]', node);
        const interval = window.setInterval(() => {
          if (disposed) {
            window.clearInterval(interval);
            return;
          }
          remaining = Math.max(0, remaining - 1);
          if (value) value.textContent = duration(remaining);
          if (remaining === 0) {
            window.clearInterval(interval);
          }
        }, 1000);
      });
      const toggle = qs<HTMLInputElement>('#idle-keep-toggle', body);
      toggle?.addEventListener('change', () => {
        const next = toggle.checked;
        idleBusy = true;
        toggle.disabled = true;
        void api.adminSetIdlePolicy(next)
          .then(() => {
            toast(next
              ? 'Model AI ditahan di VRAM; tidak akan dilepas saat idle.'
              : 'Pelepasan model otomatis saat idle diaktifkan.', 'success');
          })
          .catch((error) => {
            toggle.checked = !next;
            toast(error instanceof Error ? error.message : 'Gagal mengubah kebijakan VRAM.', 'error');
          })
          .finally(() => {
            idleBusy = false;
            void load();
          });
      });
      body.querySelectorAll<HTMLButtonElement>('[data-admin-delete-user]').forEach((button) => {
        button.addEventListener('click', () => {
          const id = Number(button.dataset.adminDeleteUser);
          const email = button.dataset.userEmail || '';
          const name = button.dataset.userName || email;
          openDeleteUserDialog(id, name, email, () => { void load({ manual: true }); });
        });
      });
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : 'Gagal memuat monitoring.';
      if (!hasRendered) {
        body.innerHTML = errorState(message);
      } else if (manual) {
        toast(message, 'error');
      }
    } finally {
      loading = false;
    }
  }

  const timer = window.setInterval(() => { void load(); }, REFRESH_MS);
  onRouteCleanup(() => {
    disposed = true;
    window.clearInterval(timer);
  });

  await load();
}

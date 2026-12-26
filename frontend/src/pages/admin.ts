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
 * Semua data berasal dari `/api/admin/*` (khusus admin). Metrik GPU/RAM hanya
 * ditampilkan bila inference service benar-benar melaporkannya; selain itu
 * UI menyatakan "tidak tersedia" — tidak pernah mengarang angka.
 */

const REFRESH_MS = 8000;

function gb(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toFixed(2)} GB` : '—';
}

function mb(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? `${formatNumber(n, 0)} MB` : '—';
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
): void {
  const gpu = data.ai.gpu;
  const sysMem = data.ai.system_memory;
  const inference = data.ai.inference;
  const runtime = data.ai.runtime || inference.runtime || { mode: 'unknown', label: 'Mode tidak diketahui' };
  const runtimeTone = runtime.mode === 'gpu' ? 'success' : runtime.mode === 'cpu' ? 'warning' : 'neutral';
  const runtimeMarkup = `<span class="pill tone-${runtimeTone}">${escapeHtml(runtime.label)}</span>`;
  const queue = data.queue;
  const errorsToday = data.recent_errors.length;

  const gpuMarkup = gpu.available
    ? `<dl class="detail-block">
        <div><dt>Perangkat</dt><dd>${escapeHtml(gpu.name || '—')}</dd></div>
        <div><dt>VRAM terpakai</dt><dd>${gb(gpu.vram_allocated_gb)}</dd></div>
        <div><dt>VRAM dicadangkan</dt><dd>${gb(gpu.vram_reserved_gb)}</dd></div>
        <div><dt>VRAM total</dt><dd>${gb(gpu.vram_total_gb)}</dd></div>
        <div><dt>Sumber</dt><dd>${escapeHtml(gpu.source || '—')}${gpu.torch ? ` · torch ${escapeHtml(gpu.torch)}` : ''}</dd></div>
      </dl>`
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(gpu.note || 'Metrik GPU tidak tersedia.')} Tidak ada data GPU yang diklaim tanpa sumber nyata.</p>`;

  const memMarkup = sysMem.available
    ? `<dl class="detail-block">
        <div><dt>RAM total</dt><dd>${gb(sysMem.ram_total_gb)}</dd></div>
        <div><dt>RAM tersedia</dt><dd>${gb(sysMem.ram_available_gb)}</dd></div>
        <div><dt>CPU</dt><dd>${escapeHtml(String(sysMem.cpu_count ?? '—'))} core</dd></div>
      </dl>`
    : `<p class="muted small">${icon('i-info')} ${escapeHtml(sysMem.note || 'Metrik RAM inference tidak tersedia.')}</p>`;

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

  const usageRows = data.usage_per_user.length
    ? `<div class="table-wrap"><table class="data-table">
        <thead><tr><th>Pengguna</th><th>Peran</th><th class="num">Hari ini</th><th class="num">Sisa kuota</th><th class="num">Selesai</th><th class="num">Gagal</th><th>Antrean</th><th class="num">Token (in/out)</th><th>Terakhir</th></tr></thead>
        <tbody>${data.usage_per_user.map((row) => `<tr>
          <td><strong>${escapeHtml(row.name)}</strong><br><small class="muted">${escapeHtml(row.email)}</small></td>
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
          <td>${escapeHtml(u.name)}${u.is_verified ? ' <span class="pill tone-success">terverifikasi</span>' : ''}</td>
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

  container.innerHTML = `
    <section class="stats-grid" data-anim>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-info">${icon('i-bot')}</span><span class="stat-hint">antrean AI</span></div>
        <div class="stat-value">${queue.active}/${queue.concurrency} · ${queue.pending} antre</div>
        <div class="stat-label">Aktif / kapasitas · menunggu (maks ${queue.max_pending})</div>
      </div>
      <div class="card stat-card">
        <div class="stat-top"><span class="stat-icon tone-success">${icon('i-check-circle')}</span><span class="stat-hint">sesi ini</span></div>
        <div class="stat-value">${queue.totals.completed}</div>
        <div class="stat-label">Selesai · ${queue.totals.failed} gagal · ${queue.totals.timed_out} timeout · ${queue.totals.cancelled} dibatalkan</div>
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

    <div class="split-grid">
      <section class="card panel">
        <div class="panel-head"><div><h2>Status server & GPU</h2><p>Diperbarui ${escapeHtml(shortDate(data.timestamp))} · polling ${REFRESH_MS / 1000} s.</p></div>
          <span class="pill tone-${inference.available ? 'success' : inference.reachable ? 'warning' : 'danger'}">${inference.available ? 'Inference siap' : inference.reachable ? 'Inference belum siap' : 'Inference tidak terjangkau'}</span>
        </div>
        <dl class="detail-block">
          <div><dt>Server</dt><dd>${escapeHtml(data.server.platform)} · ${data.server.cpu_count} core · load ${data.server.load_avg.map((v) => v ?? '—').join(' / ')}</dd></div>
          <div><dt>RSS proses</dt><dd>${mb(data.server.memory.process_rss_mb)} · heap ${mb(data.server.memory.heap_used_mb)} / ${mb(data.server.memory.heap_total_mb)}</dd></div>
          <div><dt>RAM host server</dt><dd>${mb(data.server.memory.system_total_mb)} total · ${mb(data.server.memory.system_free_mb)} bebas</dd></div>
          <div><dt>Database</dt><dd>${data.database.status === 'ok'
    ? `${data.database.counts?.users ?? 0} pengguna · ${data.database.counts?.projects ?? 0} proyek · ${data.database.counts?.analyses ?? 0} analisis · ${data.database.counts?.ai_usage ?? 0} permintaan AI`
    : escapeHtml(data.database.error || 'error')}</dd></div>
        </dl>
      </section>

      <section class="card panel">
        <div class="panel-head"><div><h2>Status model AI</h2><p>Model inference & Knowledge Engine.</p></div></div>
        <dl class="detail-block">
          <div><dt>Model LLM</dt><dd>${escapeHtml(data.ai.model.model || '—')} · ${data.ai.model.reachable ? (data.ai.model.model_available ? 'tersedia' : 'tidak cocok') : escapeHtml(data.ai.model.error || 'tidak terjangkau')}</dd></div>
          <div><dt>Mode komputasi AI</dt><dd>${runtimeMarkup} ${escapeHtml(runtime.mode === 'gpu' ? `layanan inference berjalan di GPU (${runtime.gpu_layers ?? '—'} layer GPU)` : runtime.mode === 'cpu' ? `layanan inference berjalan CPU-only (${runtime.threads ?? '—'} thread, tanpa GPU)` : 'status mode belum tersedia dari layanan inference')}${runtime.updated_at ? ` · ${escapeHtml(shortDate(runtime.updated_at))}` : ''}</dd></div>
          <div><dt>Inference</dt><dd>${escapeHtml(inference.status || (inference.reachable ? 'unknown' : 'tidak terjangkau'))}${inference.device ? ` · ${escapeHtml(inference.device)}` : ''}${inference.error ? ` · ${escapeHtml(inference.error)}` : ''}</dd></div>
          <div><dt>Aktivitas inference</dt><dd>${inference.reachable
    ? `${inference.requests ?? '—'} permintaan · ${inference.errors ?? '—'} error · antrean GPU ${inference.queue?.active ?? '—'} aktif / ${inference.queue?.waiting ?? '—'} menunggu`
    : '—'}</dd></div>
          <div><dt>Error terakhir</dt><dd>${escapeHtml(inference.last_error || '—')}</dd></div>
          <div><dt>Knowledge Engine</dt><dd>${data.ai.knowledge.ready
    ? `${data.ai.knowledge.documents ?? 0} dokumen · ${escapeHtml(data.ai.knowledge.provider || '')} ${escapeHtml(data.ai.knowledge.model || '')}`
    : escapeHtml(data.ai.knowledge.error || 'belum siap')}</dd></div>
        </dl>
      </section>
    </div>

    <div class="split-grid">
      <section class="card panel">
        <div class="panel-head"><div><h2>VRAM GPU</h2><p>${gpu.available ? 'Dilaporkan layanan AI.' : `Mode AI: ${runtime.label}`}</p></div></div>
        ${gpuMarkup}
      </section>
      <section class="card panel">
        <div class="panel-head"><div><h2>RAM proses inference</h2><p>${sysMem.available ? 'Dilaporkan layanan AI.' : 'Tidak tersedia.'}</p></div></div>
        ${memMarkup}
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
      <div class="panel-head"><div><h2>Daftar pengguna</h2><p>Termasuk akun demo & admin. Hapus akun akan menghapus proyek, analisis, dan berkasnya secara permanen.</p></div></div>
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
  animatePage(container);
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
    subtitle: 'Status server, inference/GPU, antrean AI, penggunaan per pengguna, dan log sistem.',
    actions: '<a class="btn btn-secondary" href="/agents">Agen AI</a>',
  })}
    <div id="admin-body">${skeleton(4)}</div>`;

  const body = qs<HTMLElement>('#admin-body', container)!;
  let disposed = false;
  let timer: number | null = null;
  const release = onRouteCleanup(() => {
    disposed = true;
    if (timer) { window.clearTimeout(timer); timer = null; }
  });

  async function load(): Promise<void> {
    if (disposed) return;
    try {
      const [overview, users] = await Promise.all([api.adminOverview(), api.adminUsers()]);
      if (disposed) return;
      renderOverview(body, overview, users, user.id);
      qs('[data-admin-refresh]', body)?.addEventListener('click', () => { void load(); });
      body.querySelectorAll<HTMLButtonElement>('[data-admin-delete-user]').forEach((button) => {
        button.addEventListener('click', () => {
          const id = Number(button.dataset.adminDeleteUser);
          const email = button.dataset.userEmail || '';
          const name = button.dataset.userName || email;
          openDeleteUserDialog(id, name, email, () => { void load(); });
        });
      });
    } catch (error) {
      if (disposed) return;
      const message = error instanceof Error ? error.message : 'Gagal memuat monitoring.';
      body.innerHTML = errorState(message);
      toast(message, 'error');
    }
  }

  function schedule(): void {
    if (disposed) return;
    timer = window.setTimeout(async () => {
      await load();
      schedule();
    }, REFRESH_MS);
  }

  await load();
  schedule();
  onRouteCleanup(() => { release(); });
}

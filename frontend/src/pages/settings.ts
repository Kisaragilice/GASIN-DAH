import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import type { HealthResponse, LlmMeta, NotificationItem, User } from '../types.js';
import {
  escapeHtml, icon, initials, qs, qsa, relativeTime, setBusy, skeleton, toast,
} from '../utils.js';
import { pageHeader } from '../components/ui.js';
import { animatePage } from '../animations.js';

export async function renderSettings(container: HTMLElement, route: RouteInfo, user: User): Promise<void> {
  void route;
  container.className = 'view view-page';
  container.innerHTML = `
    ${pageHeader({
    eyebrow: 'Akun',
    title: 'Pengaturan',
    subtitle: 'Profil, notifikasi, dan status sistem yang terhubung.',
  })}
    <div class="settings-grid">
      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Profil</h2><p>Data akun yang dipakai di seluruh workspace.</p></div></div>
        <form id="profile-form" class="form-stack">
          <label class="field"><span>Nama lengkap</span><input name="name" value="${escapeHtml(user.name)}" required minlength="2"></label>
          <label class="field"><span>Email</span><input type="email" name="email" value="${escapeHtml(user.email)}" readonly aria-describedby="email-note"></label>
          <p class="field-note" id="email-note">${icon('i-info')} Email akun tidak dapat diubah dari halaman ini.</p>
          <div class="field-row">
            <label class="field"><span>Institusi</span><input name="institution" value="${escapeHtml(user.institution || '')}" placeholder="Kampus / sekolah"></label>
            <label class="field"><span>Jenjang</span>
              <select name="level">
                ${['Mahasiswa', 'SMA', 'SMK', 'Umum'].map((value) => `<option ${value === user.level ? 'selected' : ''}>${value}</option>`).join('')}
              </select>
            </label>
          </div>
          <p class="form-error" id="profile-error" role="alert"></p>
          <button class="btn btn-primary" type="submit" id="profile-submit">${icon('i-check')} Simpan profil</button>
        </form>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Akun</h2><p>Status akses dan sesi.</p></div></div>
        <dl class="fact-list">
          <div><dt>Role</dt><dd>${escapeHtml(user.role)}</dd></div>
          <div><dt>Status verifikasi</dt><dd><span class="pill tone-${user.is_verified ? 'success' : 'warning'}">${user.is_verified ? 'Terverifikasi' : 'Belum verifikasi'}</span></dd></div>
          <div><dt>Email</dt><dd>${escapeHtml(user.email)}</dd></div>
        </dl>
        <div class="btn-row">
          <button class="btn btn-secondary" type="button" id="mark-read">${icon('i-check-circle')} Tandai notifikasi dibaca</button>
          <button class="btn btn-ghost danger" type="button" id="logout">${icon('i-logout')} Keluar</button>
        </div>
        <p class="muted small">Akun demo hanya untuk presentasi. Ganti kata sandi sebelum dipakai publik.</p>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Status sistem</h2><p>Koneksi backend, database, dan model AI.</p></div></div>
        <div id="system-status">${skeleton(2)}</div>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Notifikasi</h2><p>Riwayat pemberitahuan terbaru.</p></div></div>
        <div id="notification-list">${skeleton(2)}</div>
      </section>
    </div>`;

  bindProfile(container);
  bindAccount(container);
  animatePage(container);

  void Promise.all([
    loadSystem(container),
    loadNotifications(container),
  ]);
}

function bindProfile(container: HTMLElement): void {
  const form = qs<HTMLFormElement>('#profile-form', container);
  const error = qs('#profile-error', container);
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (name.length < 2) { show(error, 'Nama minimal 2 karakter.'); return; }

    const submit = qs<HTMLButtonElement>('#profile-submit', container);
    setBusy(submit, true, 'Menyimpan…');
    try {
      const updated = await api.updateProfile({
        name,
        institution: String(data.get('institution') || '').trim(),
        level: String(data.get('level') || ''),
      });
      api.setUser(updated);
      show(error, '');
      toast('Profil diperbarui.', 'success');
      // Perbarui label shell tanpa memuat ulang seluruh halaman.
      const avatar = qs('#user-menu-btn .avatar');
      if (avatar) avatar.textContent = initials(updated.name);
      const nameNode = qs('#user-menu-btn .user-chip-text strong');
      if (nameNode) nameNode.textContent = updated.name;
    } catch (err) {
      show(error, err instanceof Error ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setBusy(submit, false);
    }
  });
}

function show(node: Element | null, message: string): void {
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('show', Boolean(message));
}

function bindAccount(container: HTMLElement): void {
  qs('#logout', container)?.addEventListener('click', () => {
    api.clearSession();
    toast('Kamu telah keluar.', 'info');
    navigate('/login');
  });

  qs('#mark-read', container)?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    setBusy(button, true, 'Menandai…');
    try {
      await api.markAllRead();
      toast('Semua notifikasi ditandai dibaca.', 'success');
      await loadNotifications(container);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menandai notifikasi.', 'error');
    } finally {
      setBusy(button, false);
    }
  });
}

async function loadSystem(container: HTMLElement): Promise<void> {
  const node = qs('#system-status', container);
  if (!node) return;
  try {
    const [health, llm] = await Promise.all([
      api.health().catch((error: unknown) => ({ error } as { error: unknown })),
      api.metaLlm().catch((error: unknown) => ({ error } as { error: unknown })),
    ]);
    node.innerHTML = `
      ${healthBlock(health as HealthResponse | { error: unknown })}
      ${llmBlock(llm as LlmMeta | { error: unknown })}`;
  } catch (error) {
    node.innerHTML = `<p class="muted">${escapeHtml(error instanceof Error ? error.message : 'Status tidak tersedia.')}</p>`;
  }
}

function healthBlock(value: HealthResponse | { error: unknown }): string {
  if ('error' in value) return `<p class="inline-alert tone-danger">${icon('i-alert')} Backend tidak dapat dihubungi.</p>`;
  const health = value as HealthResponse;
  return `<dl class="fact-list">
    <div><dt>Backend</dt><dd><span class="pill tone-${health.status === 'ok' ? 'success' : 'warning'}">${escapeHtml(health.status)}</span></dd></div>
    <div><dt>Database</dt><dd>${escapeHtml(health.database)}</dd></div>
    <div><dt>Mode agen</dt><dd>${escapeHtml(health.agent_mode)}</dd></div>
    <div><dt>AI</dt><dd><span class="pill tone-${health.ai?.available ? 'success' : 'neutral'}">${health.ai?.available ? 'Tersedia' : 'Tidak aktif'}</span></dd></div>
  </dl>`;
}

function llmBlock(value: LlmMeta | { error: unknown }): string {
  if ('error' in value) return '<p class="muted small">Konfigurasi LLM tidak tersedia.</p>';
  const llm = value as LlmMeta;
  return `<dl class="fact-list">
    <div><dt>Model</dt><dd><code>${escapeHtml(llm.model)}</code></dd></div>
    <div><dt>Base URL</dt><dd><code>${escapeHtml(llm.base_url)}</code></dd></div>
    <div><dt>Mode</dt><dd>${escapeHtml(llm.mode)}</dd></div>
  </dl>
  <p class="muted small">Integrasi model lokal tidak diaktifkan pada tahap ini. Analisis tetap berjalan deterministik.</p>`;
}

async function loadNotifications(container: HTMLElement): Promise<void> {
  const node = qs('#notification-list', container);
  if (!node) return;
  try {
    const result = await api.notifications({ limit: 12 });
    node.innerHTML = result.items.length
      ? `<ul class="feed">${result.items.map(feedItem).join('')}</ul>`
      : '<p class="muted">Belum ada notifikasi.</p>';
  } catch (error) {
    node.innerHTML = `<p class="muted">${escapeHtml(error instanceof Error ? error.message : 'Gagal memuat notifikasi.')}</p>`;
  }
  qsa('[data-notif-read]', node).forEach((button) => {
    button.addEventListener('click', async () => {
      const id = Number((button as HTMLElement).dataset.notifRead);
      try {
        await api.markRead(id);
        await loadNotifications(container);
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal memperbarui notifikasi.', 'error');
      }
    });
  });
}

function feedItem(item: NotificationItem): string {
  const tone = /approval|revisi/i.test(item.title) ? 'warning'
    : /selesai|disetujui/i.test(item.title) ? 'success' : 'info';
  const iconName = tone === 'warning' ? 'i-alert' : tone === 'success' ? 'i-check' : 'i-bot';
  return `<li class="${item.is_read ? '' : 'unread'}">
    <span class="feed-icon tone-${tone}">${icon(iconName)}</span>
    <div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.message || '')}</p><small>${relativeTime(item.created_at)}</small></div>
    ${item.is_read ? '' : `<button class="link-btn" type="button" data-notif-read="${item.id}">Tandai dibaca</button>`}
  </li>`;
}

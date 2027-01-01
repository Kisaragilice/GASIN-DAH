import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import type { HealthResponse, NotificationItem, User } from '../types.js';
import {
  escapeHtml, icon, qs, qsa, relativeTime, setBusy, skeleton, toast,
} from '../utils.js';
import { pageHeader } from '../components/ui.js';
import { avatarMarkup } from '../components/avatar.js';
import { syncShellUser } from '../layout.js';
import { animatePage } from '../animations.js';
import { stopHeartbeat } from '../state/presence.js';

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
        <div class="avatar-editor">
          <span id="avatar-preview">${avatarMarkup(user, 'avatar-lg')}</span>
          <div class="avatar-editor-copy">
            <strong>Foto profil</strong>
            <p class="field-note">JPG, PNG, WebP, GIF, atau BMP · maksimal 5 MB.</p>
            <div class="avatar-actions">
              <label class="btn btn-ghost btn-sm avatar-pick" for="avatar-input">${icon('i-download')} Pilih foto</label>
              <input id="avatar-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/bmp" hidden>
              <button class="btn btn-ghost btn-sm danger" type="button" id="avatar-remove" ${user.avatar ? '' : 'disabled'}>Hapus foto</button>
            </div>
            <p class="form-error" id="avatar-error" role="alert"></p>
          </div>
        </div>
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
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Ganti kata sandi</h2><p>Minimal 8 karakter, mengandung huruf dan angka/karakter khusus.</p></div></div>
        <form id="password-form" class="form-stack" novalidate>
          <label class="field"><span>Kata sandi saat ini</span>
            <span class="password-wrap">
              <input type="password" name="current_password" autocomplete="current-password" required>
              <button type="button" class="password-toggle" data-toggle-password aria-label="Tampilkan kata sandi" aria-pressed="false">${icon('i-eye')}</button>
            </span>
          </label>
          <div class="field-row">
            <label class="field"><span>Kata sandi baru</span>
              <span class="password-wrap">
                <input type="password" name="new_password" autocomplete="new-password" minlength="8" required>
                <button type="button" class="password-toggle" data-toggle-password aria-label="Tampilkan kata sandi" aria-pressed="false">${icon('i-eye')}</button>
              </span>
            </label>
            <label class="field"><span>Ulangi kata sandi baru</span>
              <span class="password-wrap">
                <input type="password" name="confirm_password" autocomplete="new-password" minlength="8" required>
                <button type="button" class="password-toggle" data-toggle-password aria-label="Tampilkan kata sandi" aria-pressed="false">${icon('i-eye')}</button>
              </span>
            </label>
          </div>
          <ul class="password-rules" id="password-rules" aria-live="polite">
            <li data-rule="len">8+ karakter</li>
            <li data-rule="mix">huruf + angka/karakter khusus</li>
            <li data-rule="match">konfirmasi sama</li>
          </ul>
          <p class="form-error" id="password-error" role="alert"></p>
          <button class="btn btn-primary" type="submit" id="password-submit">${icon('i-lock')} Perbarui kata sandi</button>
        </form>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Status layanan</h2><p>Kesiapan layanan yang mendukung workspace.</p></div></div>
        <div id="system-status">${skeleton(2)}</div>
      </section>

      <section class="card panel" data-anim>
        <div class="panel-head"><div><h2>Notifikasi</h2><p>Riwayat pemberitahuan terbaru.</p></div></div>
        <div id="notification-list">${skeleton(2)}</div>
      </section>
    </div>`;

  bindProfile(container);
  bindAvatar(container);
  bindAccount(container);
  bindPassword(container);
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
      syncShellUser(updated);
      show(error, '');
      toast('Profil diperbarui.', 'success');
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


const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Unggah/ hapus foto profil maksimal 5 MB; avatar shell langsung ikut berubah. */
function bindAvatar(container: HTMLElement): void {
  const input = qs<HTMLInputElement>('#avatar-input', container);
  const remove = qs<HTMLButtonElement>('#avatar-remove', container);
  const error = qs('#avatar-error', container);
  if (!input) return;

  const refresh = (updated: User): void => {
    api.setUser(updated);
    syncShellUser(updated);
    const preview = qs('#avatar-preview', container);
    if (preview) preview.innerHTML = avatarMarkup(updated, 'avatar-lg');
    if (remove) remove.disabled = !updated.avatar;
  };

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    show(error, '');
    if (!/^image\/(jpeg|png|webp|gif|bmp)$/i.test(file.type)) {
      show(error, 'Format foto harus JPG, PNG, WebP, GIF, atau BMP.');
      input.value = '';
      return;
    }
    if (file.size > AVATAR_MAX_BYTES) {
      show(error, 'Ukuran foto maksimal 5 MB.');
      input.value = '';
      return;
    }
    const pick = qs<HTMLElement>('.avatar-pick', container);
    pick?.classList.add('is-busy');
    try {
      const updated = await api.uploadAvatar(file);
      refresh(updated);
      toast('Foto profil diperbarui.', 'success');
    } catch (err) {
      show(error, err instanceof Error ? err.message : 'Gagal mengunggah foto profil.');
    } finally {
      pick?.classList.remove('is-busy');
      input.value = '';
    }
  });

  remove?.addEventListener('click', async () => {
    show(error, '');
    // Bersihkan semua elemen <img> avatar sebelum server menghapus berkasnya,
    // agar tidak ada permintaan gambar yang tertunda lalu menghasilkan 404.
    const previous = api.getUser();
    if (previous) refresh({ ...previous, avatar: null, avatar_url: null });
    setBusy(remove, true, 'Menghapus…');
    try {
      const updated = await api.deleteAvatar();
      refresh(updated);
      toast('Foto profil dihapus.', 'success');
    } catch (err) {
      if (previous) refresh(previous);
      show(error, err instanceof Error ? err.message : 'Gagal menghapus foto profil.');
    } finally {
      setBusy(remove, false);
      if (remove) remove.disabled = !api.getUser()?.avatar;
    }
  });
}

function bindAccount(container: HTMLElement): void {
  qs('#logout', container)?.addEventListener('click', () => {
    stopHeartbeat();
    void api.logout().catch(() => { /* tetap keluar lokal bila jaringan gagal */ });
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

/** Toggle tampil/sembunyi untuk semua input kata sandi di halaman ini. */
function bindPasswordToggles(container: HTMLElement): void {
  container.querySelectorAll<HTMLButtonElement>('[data-toggle-password]').forEach((button) => {
    if (button.dataset.bound) return;
    button.dataset.bound = '1';
    button.addEventListener('click', () => {
      const input = button.parentElement?.querySelector<HTMLInputElement>('input');
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(show));
      button.setAttribute('aria-label', show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi');
      button.innerHTML = icon(show ? 'i-eye-off' : 'i-eye');
      input.focus();
    });
  });
}

/** Form ganti kata sandi dengan validasi keamanan client-side + server. */
function bindPassword(container: HTMLElement): void {
  bindPasswordToggles(container);
  const form = qs<HTMLFormElement>('#password-form', container);
  const error = qs('#password-error', container);
  if (!form) return;

  const fields = {
    current: form.querySelector<HTMLInputElement>('input[name=current_password]'),
    next: form.querySelector<HTMLInputElement>('input[name=new_password]'),
    confirm: form.querySelector<HTMLInputElement>('input[name=confirm_password]'),
  };
  const rules = {
    len: qs('[data-rule="len"]', container),
    mix: qs('[data-rule="mix"]', container),
    match: qs('[data-rule="match"]', container),
  };

  const satisfiesMix = (value: string): boolean =>
    value.length >= 8 && /[A-Za-z]/.test(value) && /[0-9!@#$%^&*()_+\-=[\]{};:"\\|,.<>/?`~]/.test(value);

  const refreshRules = (): void => {
    const next = fields.next?.value || '';
    const confirm = fields.confirm?.value || '';
    rules.len?.classList.toggle('ok', next.length >= 8);
    rules.mix?.classList.toggle('ok', satisfiesMix(next));
    rules.match?.classList.toggle('ok', Boolean(next) && next === confirm);
  };
  for (const input of Object.values(fields)) {
    input?.addEventListener('input', refreshRules);
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const current = fields.current?.value || '';
    const next = fields.next?.value || '';
    const confirm = fields.confirm?.value || '';

    if (!current) { show(error, 'Kata sandi saat ini wajib diisi.'); return; }
    if (!satisfiesMix(next)) { show(error, 'Kata sandi baru minimal 8 karakter dan mengandung huruf + angka/karakter khusus.'); return; }
    if (next !== confirm) { show(error, 'Konfirmasi kata sandi tidak cocok.'); return; }

    const submit = qs<HTMLButtonElement>('#password-submit', container);
    setBusy(submit, true, 'Menyimpan…');
    try {
      await api.changePassword({ current_password: current, new_password: next, confirm_password: confirm });
      form.reset();
      refreshRules();
      show(error, '');
      toast('Kata sandi diperbarui.', 'success');
    } catch (err) {
      show(error, err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setBusy(submit, false);
    }
  });
}

async function loadSystem(container: HTMLElement): Promise<void> {
  const node = qs('#system-status', container);
  if (!node) return;
  try {
    const health = await api.health().catch((error: unknown) => ({ error } as { error: unknown }));
    node.innerHTML = healthBlock(health as HealthResponse | { error: unknown });
  } catch (error) {
    node.innerHTML = `<p class="muted">${escapeHtml(error instanceof Error ? error.message : 'Status tidak tersedia.')}</p>`;
  }
}

function healthBlock(value: HealthResponse | { error: unknown }): string {
  if ('error' in value) return `<p class="inline-alert tone-danger">${icon('i-alert')} Layanan tidak dapat dihubungi.</p>`;
  const health = value as HealthResponse;
  const aiAvailable = Boolean(health.ai?.available);
  return `<dl class="fact-list">
    <div><dt>Layanan utama</dt><dd><span class="pill tone-${health.status === 'ok' ? 'success' : 'warning'}">${health.status === 'ok' ? 'Berjalan normal' : 'Perlu dicek'}</span></dd></div>
    <div><dt>Penyimpanan</dt><dd>${health.database === 'ok' ? 'Tersedia' : 'Gangguan'}</dd></div>
    <div><dt>Asisten AI</dt><dd><span class="pill tone-${aiAvailable ? 'success' : 'warning'}">${aiAvailable ? 'Siap dipakai' : 'Belum aktif'}</span></dd></div>
  </dl>`;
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

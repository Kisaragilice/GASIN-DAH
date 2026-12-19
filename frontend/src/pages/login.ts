import { api } from '../api.js';
import type { RouteInfo } from '../router.js';
import { navigate } from '../router.js';
import { escapeHtml, icon, prefersReducedMotion, qs, qsa, setBusy, toast } from '../utils.js';
import { onRouteCleanup } from '../lifecycle.js';
import { brandMarkup } from '../components/brand.js';

type Tab = 'login' | 'register';

let tab: Tab = 'login';

export async function renderLogin(container: HTMLElement, route: RouteInfo): Promise<void> {
  if (api.getToken()) { navigate(nextTarget(route), { replace: true }); return; }
  tab = route.query.get('tab') === 'register' ? 'register' : 'login';

  container.className = 'view view-auth';
  document.title = 'Masuk · Rumah Tumbuh AI';
  container.innerHTML = `
    <div class="auth-screen">
      <section class="auth-brand" aria-label="Rumah Tumbuh AI">
        <div class="auth-brand-top">
          ${brandMarkup({ tone: 'dark', size: 'lg', label: 'Rumah Tumbuh', subtitle: 'AI Workspace' })}
        </div>
        <div class="auth-brand-body">
          <p class="eyebrow" data-auth-anim>Perencanaan rumah berbasis agen</p>
          <h1 data-auth-anim>Bangun fondasi rumah yang <em>tumbuh</em> bersama data.</h1>
          <p data-auth-anim>Empat agen AI bekerja bersama untuk zonasi, RAB, efisiensi anggaran, dan quality assurance. Keputusan kritis tetap di tanganmu.</p>
          <ul class="auth-points">
            <li data-auth-anim>${icon('i-check-circle')} Analisis lahan &amp; zonasi</li>
            <li data-auth-anim>${icon('i-check-circle')} RAB detail, optimasi biaya, dan denah 2D/3D</li>
            <li data-auth-anim>${icon('i-check-circle')} Kendali dan persetujuan tetap di tangan Anda</li>
          </ul>
        </div>
        <p class="auth-brand-foot">© 2026 Rumah Tumbuh AI · Tech League</p>
      </section>

      <section class="auth-panel">
        <div class="auth-card" data-auth-card>
          <header>
            <h2 id="auth-heading">Masuk ke workspace</h2>
            <p id="auth-lead">Kelola proyek dan jalankan analisis 4 agen.</p>
          </header>

          <div class="segmented" role="tablist" aria-label="Mode autentikasi">
            <button type="button" role="tab" class="seg active" data-auth-tab="login" aria-selected="true">Masuk</button>
            <button type="button" role="tab" class="seg" data-auth-tab="register" aria-selected="false">Daftar</button>
          </div>

          <form id="auth-form" class="form-stack" novalidate>
            <label class="field" id="field-name" hidden>
              <span>Nama lengkap</span>
              <input type="text" name="name" autocomplete="name" minlength="2" placeholder="Nama lengkap">
            </label>
            <label class="field">
              <span>Email</span>
              <input type="email" name="email" autocomplete="username" placeholder="nama@email.com" required>
            </label>
            <label class="field">
              <span>Kata sandi</span>
              <span class="password-wrap">
                <input type="password" name="password" autocomplete="current-password" minlength="6" required>
                <button type="button" class="password-toggle" data-toggle-password aria-label="Tampilkan kata sandi" aria-pressed="false">${icon('i-eye')}</button>
              </span>
            </label>
            <div class="field-row" id="field-register-extra" hidden>
              <label class="field"><span>Institusi</span><input type="text" name="institution" autocomplete="organization" placeholder="Kampus / sekolah"></label>
              <label class="field"><span>Jenjang</span>
                <select name="level">
                  <option value="Mahasiswa">Mahasiswa</option>
                  <option value="SMA">SMA</option>
                  <option value="SMK">SMK</option>
                  <option value="Umum">Umum</option>
                </select>
              </label>
            </div>
            <p class="form-error" id="auth-error" role="alert"></p>
            <button class="btn btn-primary btn-block" type="submit" id="auth-submit">${icon('i-arrow-right')} Masuk</button>
          </form>

          <div class="auth-divider" aria-hidden="true"><span>atau</span></div>
          <a class="btn btn-ghost btn-block" href="/">${icon('i-chev-left')} Pelajari Rumah Tumbuh AI</a>

          <p class="auth-api">Terhubung ke <code>${escapeHtml(api.base)}</code></p>
        </div>
      </section>
    </div>`;

  applyTab(container, tab);
  bindLogin(container, route);
  animateAuth(container);
}

/**
 * Animasi masuk halaman auth (Tahap 4). GSAP hanya transform/opacity,
 * Cleanup via onRouteCleanup; tanpa GSAP atau saat reduced-motion konten
 * langsung terlihat.
 */
function animateAuth(container: HTMLElement): void {
  const cleanup = onRouteCleanup(() => {
    if (authContext) { authContext.revert(); authContext = null; }
  });
  const engine = window.gsap;
  const items = qsa<HTMLElement>('[data-auth-anim]', container);
  const card = qs<HTMLElement>('[data-auth-card]', container);
  if (!engine || prefersReducedMotion() || (!items.length && !card)) { cleanup(); return; }

  authContext = engine.context(() => {
    if (items.length) {
      engine.from(items, { opacity: 0, y: 16, duration: 0.5, ease: 'power3.out', stagger: 0.07, clearProps: 'opacity,transform' });
    }
    if (card) {
      engine.from(card, { opacity: 0, y: 22, scale: 0.985, duration: 0.55, ease: 'power3.out', clearProps: 'opacity,transform' });
    }
  }, container);
}

let authContext: GsapContext | null = null;

function applyTab(container: HTMLElement, next: Tab): void {
  tab = next;
  qsa('[data-auth-tab]', container).forEach((button) => {
    const active = button.getAttribute('data-auth-tab') === next;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const nameField = qs('#field-name', container);
  const extra = qs('#field-register-extra', container);
  if (nameField) nameField.hidden = next !== 'register';
  if (extra) extra.hidden = next !== 'register';
  const heading = qs('#auth-heading', container);
  const lead = qs('#auth-lead', container);
  const submit = qs('#auth-submit', container);
  if (heading) heading.textContent = next === 'register' ? 'Buat akun baru' : 'Masuk ke workspace';
  if (lead) lead.textContent = next === 'register'
    ? 'Daftar untuk menyimpan proyek dan hasil analisis.'
    : 'Kelola proyek dan jalankan analisis 4 agen.';
  if (submit) submit.innerHTML = `${icon('i-arrow-right')} ${next === 'register' ? 'Buat akun' : 'Masuk'}`;
  setError(container, '');
}

function setError(container: HTMLElement, message: string): void {
  const node = qs('#auth-error', container);
  if (!node) return;
  node.textContent = message;
  node.classList.toggle('show', Boolean(message));
}

/** Tujuan setelah login; halaman publik tidak dijadikan tujuan. */
function nextTarget(route: RouteInfo): string {
  const raw = route.query.get('next') || '';
  if (!raw || raw === '/' || raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/login#')) {
    return '/dashboard';
  }
  return raw.startsWith('/') ? raw : '/dashboard';
}

function bindLogin(container: HTMLElement, route: RouteInfo): void {
  qsa('[data-auth-tab]', container).forEach((button) => {
    button.addEventListener('click', () => applyTab(container, button.getAttribute('data-auth-tab') as Tab));
  });

  qsa<HTMLButtonElement>('[data-toggle-password]', container).forEach((button) => {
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

  const form = qs<HTMLFormElement>('#auth-form', container);
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitAuth(container, route);
  });

}

async function submitAuth(container: HTMLElement, route: RouteInfo): Promise<void> {
  const form = qs<HTMLFormElement>('#auth-form', container);
  const submit = qs<HTMLButtonElement>('#auth-submit', container);
  if (!form || !submit) return;

  const data = new FormData(form);
  const email = String(data.get('email') || '').trim();
  const password = String(data.get('password') || '');
  const name = String(data.get('name') || '').trim();

  if (!email || !password) { setError(container, 'Email dan kata sandi wajib diisi.'); return; }
  if (tab === 'register' && name.length < 2) { setError(container, 'Nama minimal 2 karakter.'); return; }

  setError(container, '');
  setBusy(submit, true, tab === 'register' ? 'Mendaftarkan…' : 'Masuk…');
  try {
    const result = tab === 'register'
      ? await api.register({
        name,
        email,
        password,
        institution: String(data.get('institution') || '').trim() || undefined,
        level: String(data.get('level') || 'Mahasiswa'),
      })
      : await api.login(email, password);
    api.setSession(result);
    toast(tab === 'register' ? 'Akun dibuat. Selamat datang!' : `Halo, ${result.user.name}.`, 'success');
    navigate(nextTarget(route), { replace: true });
  } catch (error) {
    setError(container, error instanceof Error ? error.message : 'Autentikasi gagal.');
  } finally {
    setBusy(submit, false);
  }
}

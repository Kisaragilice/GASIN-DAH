import type { RouteInfo } from '../router.js';
import type { User } from '../types.js';
import { escapeHtml, icon, prefersReducedMotion, qs } from '../utils.js';
import { animateLanding, animateLandingScene, mountStaticScene } from '../animations.js';
import { onRouteCleanup } from '../lifecycle.js';
import { brandMarkup } from '../components/brand.js';

/**
 * Landing publik sebelum login.
 *
 * Struktur mengikuti pola "cerita bertingkat" oneworthservice.com: nomor tahap
 * (`/01`, `/02`), satu sticky scene 3D yang mengikuti scroll, dan section yang
 * dibuka per klaim. Klaim tetap mengacu pada implementasi nyata di backend:
 * - 4 agen berurutan dengan 15 perhitungan deterministik.
 * - Zonasi: batas luas bangunan 60%, total luas lantai 1,2, area taman/resapan 20%.
 * - RAB: kontingensi 8%, MEP Rp350.000/m², katalog material + upah.
 * - Approval: `budget_approval` dan `safety_approval` dengan audit trail.
 * Tidak ada statistik pengguna atau testimoni karangan.
 */

const AGENTS = [
  {
    no: '01',
    tone: 'warning',
    iconName: 'i-plan',
    name: 'House Planning',
    role: 'Membaca lahan sebelum menggambar ruang.',
    body: 'Data lahan dan kebutuhan ruang diolah menjadi tata letak yang masuk akal, lengkap dengan tiga alternatif yang bisa dibandingkan.',
    benefits: [
      'Sistem membaca denah dan ukuran lahan secara efisien',
      'Memeriksa batas luas bangunan, area taman, dan jarak bebas otomatis',
      'Menyusun tiga alternatif tata ruang beserta rekomendasi',
    ],
  },
  {
    no: '02',
    tone: 'info',
    iconName: 'i-receipt',
    name: 'Cost Estimation',
    role: 'Menyusun RAB dari kuantitas, bukan perkiraan.',
    body: 'Kebutuhan material dihitung dari luas bangunan, harga dicari sesuai lokasi, lalu upah dan cadangan biaya dilengkapi.',
    benefits: [
      'Menghitung kebutuhan material per luas bangunan',
      'Mencari harga satuan sesuai lokasi proyek',
      'Menyusun RAB lengkap dengan upah dan cadangan biaya',
    ],
  },
  {
    no: '03',
    tone: 'success',
    iconName: 'i-wallet',
    name: 'Budget Optimization',
    role: 'Mencari ruang hemat yang bisa dipertanggungjawabkan.',
    body: 'Membandingkan harga pemasok dan menandai komponen yang bisa diefisienkan tanpa mengorbankan bagian penting.',
    benefits: [
      'Membandingkan harga pemasok untuk menemukan opsi hemat',
      'Menandai pekerjaan yang bisa diefisienkan tanpa mengurangi mutu',
      'Memperkirakan penghematan dan waktu balik modal',
    ],
  },
  {
    no: '04',
    tone: 'neutral',
    iconName: 'i-check-circle',
    name: 'Quality Assurance',
    role: 'Menutup celah sebelum rumah dibangun.',
    body: 'Spesifikasi, kepatuhan aturan, dan risiko diperiksa. Temuan penting membuka persetujuan agar kamu bisa memutuskan.',
    benefits: [
      'Memeriksa konsistensi spesifikasi dan kebutuhan ruang',
      'Menilai kepatuhan aturan sebelum dibangun',
      'Menyusun laporan pemeriksaan dan peringatan risiko',
    ],
  },
];

const LANDING_NAV = [
  { href: '#masalah', label: 'Masalah' },
  { href: '#cara-kerja', label: 'Cara kerja' },
  { href: '#agen', label: 'Empat agen' },
  { href: '#analisis', label: 'Analisis' },
  { href: '#rab', label: 'RAB' },
  { href: '#kualitas', label: 'Kualitas' },
  { href: '#approval', label: 'Persetujuan' },
];

/** Tahap scroll scene 3D: teks yang tampil bersama lantai yang tumbuh. */
const SCENE_STAGES = [
  { at: 0.02, label: 'Lahan', text: 'Ukuran lahan dan batas luas bangunan dibaca. Ruang mulai ditata di dalam tapak.' },
  { at: 0.34, label: 'Lantai 1', text: 'House Planning menata ruang; batas bangunan dan area taman sudah lolos.' },
  { at: 0.62, label: 'Lantai 2', text: 'Cost Estimation menghitung kebutuhan material dan RAB tiap lantai.' },
  { at: 0.86, label: 'Lantai 3', text: 'Quality Assurance memeriksa spesifikasi dan risiko. Keputusan penting menunggu kamu.' },
];

/** Navigasi anchor yang andal meski ada section pin dari ScrollTrigger. */
function bindLandingInteractions(container: HTMLElement): void {
  const header = qs<HTMLElement>('[data-land-header]', container);
  const menuBtn = qs<HTMLButtonElement>('[data-land-menu]', container);
  const nav = qs<HTMLElement>('#land-nav', container);

  const setMenu = (open: boolean): void => {
    if (!menuBtn || !nav) return;
    nav.classList.toggle('is-open', open);
    menuBtn.classList.toggle('is-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Tutup menu navigasi' : 'Buka menu navigasi');
    menuBtn.innerHTML = icon(open ? 'i-x' : 'i-menu');
  };

  menuBtn?.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = !nav?.classList.contains('is-open');
    setMenu(Boolean(open));
  });

  container.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (!target) return;

    if (nav?.classList.contains('is-open') && !target.closest('#land-nav') && !target.closest('[data-land-menu]')) {
      setMenu(false);
    }

    const link = target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!link) return;
    const hash = link.getAttribute('href') ?? '';
    if (hash.length < 2) return;
    const section = container.querySelector<HTMLElement>(hash);
    if (!section) return;
    event.preventDefault();
    setMenu(false);
    if (window.location.hash !== hash) window.history.pushState(null, '', hash);
    const reduce = prefersReducedMotion();
    const offset = (header?.offsetHeight ?? 0) + 16;
    const top = Math.max(0, section.getBoundingClientRect().top + window.scrollY - offset);
    window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') setMenu(false);
  };
  document.addEventListener('keydown', onKeyDown);
  onRouteCleanup(() => document.removeEventListener('keydown', onKeyDown));
}

export async function renderLanding(
  container: HTMLElement,
  route: RouteInfo,
  user: User | null = null,
): Promise<void> {
  void route;
  container.className = 'view view-landing';
  document.title = 'Rumah Tumbuh AI — Perencanaan rumah dengan 4 agen AI';

  const authed = Boolean(user);
  const firstName = user?.name.trim().split(/\s+/)[0] ?? '';
  const headerActions = authed
    ? `<span class="land-session">Hai, ${escapeHtml(firstName)}</span>
       <a class="btn btn-ghost" href="/dashboard">Workspace</a>
       <a class="btn btn-primary" href="/projects/new">${icon('i-plus')} Proyek baru</a>`
    : `<a class="btn btn-ghost" href="/login">Masuk</a>
       <a class="btn btn-primary" href="/login?tab=register">Mulai gratis ${icon('i-arrow-right')}</a>`;

  const heroActions = authed
    ? `<a class="btn btn-primary btn-lg" href="/dashboard">Buka workspace ${icon('i-arrow-right')}</a>
       <a class="btn btn-outline btn-lg" href="/projects/new">Mulai proyek baru</a>`
    : `<a class="btn btn-primary btn-lg" href="/login?tab=register">Mulai rencanakan rumah ${icon('i-arrow-right')}</a>
       <a class="btn btn-outline btn-lg" href="/login">Masuk ke workspace</a>`;

  const ctaActions = authed
    ? `<a class="btn btn-primary btn-lg" href="/dashboard">Buka dashboard ${icon('i-arrow-right')}</a>
       <a class="btn btn-outline btn-lg" href="/projects/new">Proyek baru</a>`
    : `<a class="btn btn-primary btn-lg" href="/login?tab=register">Buat akun ${icon('i-arrow-right')}</a>
       <a class="btn btn-outline btn-lg" href="/login">Masuk</a>`;

  container.innerHTML = `
    <header class="land-header" data-land-header>
      ${brandMarkup({ tone: 'light', size: 'lg', className: 'land-brand' })}
      <nav class="land-nav" id="land-nav" aria-label="Bagian landing">
        ${LANDING_NAV.map((item) => `<a href="${item.href}">${item.label}</a>`).join('')}
      </nav>
      <div class="land-header-actions">${headerActions}</div>
      <button type="button" class="land-menu-btn" data-land-menu aria-controls="land-nav" aria-expanded="false" aria-label="Buka menu navigasi">${icon('i-menu')}</button>
      <span class="land-progress" data-land-progress aria-hidden="true"></span>
    </header>

    <main class="land-main" id="konten">
      <section class="land-hero" aria-labelledby="hero-title">
        <div class="land-hero-copy">
          <p class="eyebrow land-hero-eyebrow" data-hero="eyebrow">Perencanaan rumah · Empat agen AI</p>
          <h1 id="hero-title" class="land-title">
            <span class="land-title-line" data-hero="line"><span>Rumah yang <em>tumbuh</em></span></span>
            <span class="land-title-line" data-hero="line"><span>dari data, bukan tebakan.</span></span>
          </h1>
          <p class="land-lead" data-hero="lead">Masukkan dimensi lahan, kebutuhan ruang, dan batas anggaran. Empat agen bekerja berurutan menyiapkan zonasi, RAB, efisiensi biaya, dan laporan kualitas — dengan keputusan penting tetap di tanganmu.</p>
          <div class="land-hero-actions" data-hero="actions">${heroActions}</div>
          <dl class="land-facts" data-hero="facts" aria-label="Fakta implementasi">
            <div><dt><span data-count-to="4">4</span></dt><dd>agen spesialis</dd></div>
            <div><dt><span data-count-to="15">15</span></dt><dd>perhitungan terukur</dd></div>
            <div><dt><span data-count-to="3">3</span></dt><dd>alternatif tata ruang</dd></div>
            <div><dt><span data-count-to="8" data-count-suffix="%">8%</span></dt><dd>cadangan biaya RAB</dd></div>
          </dl>
        </div>

        <div class="land-blueprint-wrap">
          <div class="land-blueprint" data-parallax="blueprint" aria-label="Alur empat agen dan persetujuan manusia">
            <div class="land-blueprint-head">
              <span class="land-live" aria-hidden="true"></span>
              <strong>Alur perencanaan</strong>
              <span class="pill tone-warning">Kendali di Tangan Anda</span>
            </div>
            <ol class="land-chain">
              <li data-chain="node">
                <span class="land-node tone-warning">${icon('i-plan')}</span>
                <div><strong>House Planning</strong><small>Luas · batas bangunan · 3 alternatif</small></div>
                <span class="land-chain-state">planning</span>
              </li>
              <li data-chain="node">
                <span class="land-node tone-info">${icon('i-receipt')}</span>
                <div><strong>Cost Estimation</strong><small>Material · upah · RAB</small></div>
                <span class="land-chain-state">costing</span>
              </li>
              <li data-chain="node">
                <span class="land-node tone-success">${icon('i-wallet')}</span>
                <div><strong>Budget Optimization</strong><small>Pemasok · penghematan · ROI</small></div>
                <span class="land-chain-state">saving</span>
              </li>
              <li data-chain="node">
                <span class="land-node tone-neutral">${icon('i-check-circle')}</span>
                <div><strong>Quality Assurance</strong><small>Kepatuhan · risiko · pemeriksaan</small></div>
                <span class="land-chain-state">qa</span>
              </li>
            </ol>
            <div class="land-gate" data-chain="gate">
              ${icon('i-user')}
              <div><strong>Keputusan manusia</strong><small>Setujui, sesuaikan, atau tolak sebelum status proyek berubah.</small></div>
            </div>
            <p class="land-blueprint-foot">Setiap langkah tercatat dan bisa ditinjau kembali.</p>
          </div>
          <div class="land-blueprint-badge" aria-hidden="true">
            <span>${icon('i-layers')}</span>
            <div><strong>Dasar Perhitungan</strong><small>Angka dihitung dari data proyek</small></div>
          </div>
        </div>
      </section>

      <section id="masalah" class="land-section land-section-problem" aria-labelledby="problem-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Masalah</p>
          <h2 id="problem-title">Rencana rumah jarang gagal karena kurang ide.</h2>
          <p>Gagalnya ada di data yang tercecer: luas lahan, aturan zonasi, harga material, dan keputusan anggaran tidak pernah berada di satu tempat. Akibatnya RAB baru terasa meleset saat pekerjaan sudah berjalan.</p>
        </div>
        <div class="land-problem-grid">
          <article class="land-problem land-reveal" data-tilt>
            <span class="land-index">01</span>
            <h3>Aturan lahan diuji setelah gambar jadi</h3>
            <p>Batas luas bangunan, total luas lantai, dan area taman sering dicek belakangan. Padahal batas 60% / 1,2 / 20% serta jarak bebas dari batas tanah menentukan bentuk rumah sejak awal.</p>
          </article>
          <article class="land-problem land-reveal" data-tilt>
            <span class="land-index">02</span>
            <h3>RAB disusun dari perkiraan</h3>
            <p>Kuantitas material, tarif upah, dan cadangan biaya tidak dihitung seragam. Perbedaan asumsi kecil menumpuk menjadi selisih besar.</p>
          </article>
          <article class="land-problem land-reveal" data-tilt>
            <span class="land-index">03</span>
            <h3>Keputusan tidak meninggalkan jejak</h3>
            <p>Perubahan anggaran dan revisi desain tidak tercatat. Saat perlu dipertanggungjawabkan, tidak ada riwayat yang bisa ditelusuri.</p>
          </article>
        </div>
        <div class="land-problem-strip land-reveal">
          <div class="land-problem-strip-text">${icon('i-info')} <span>Yang hilang bukan alat gambar, melainkan <strong>satu sumber data yang bisa dipercaya</strong> untuk lahan, biaya, kualitas, dan persetujuan.</span></div>
          <a href="#cara-kerja">Lihat cara kerjanya ${icon('i-arrow-right')}</a>
        </div>
      </section>

      <!-- Scene 3D pinned: bangunan tumbuh mengikuti scroll. -->
      <section class="land-scene-section" aria-label="Bangunan tumbuh mengikuti scroll">
        <div class="land-scene-sticky">
          <div class="land3d-host" id="land3d-host" aria-hidden="true"></div>
          <div class="land-scene-copy">
            <p class="eyebrow land-scene-eyebrow">Satu alur, empat tahap</p>
            <div class="land-scene-stage" id="land-scene-stage">
              ${SCENE_STAGES.map((stage, index) => `
                <div class="land-scene-stage-item" data-scene-stage="${index}" ${index === 0 ? 'data-active' : ''}>
                  <span class="land-scene-no">/0${index + 1}</span>
                  <strong>${stage.label}</strong>
                  <p>${stage.text}</p>
                </div>`).join('')}
            </div>
            <p class="land-scene-hint">${icon('i-chev-down')} Gulir untuk melihat bangunan tumbuh.</p>
            <div class="land-scene-arrows" hidden>
              <button type="button" class="land-scene-arrow" data-scene-prev aria-label="Tahap sebelumnya">${icon('i-chev-left')}</button>
              <button type="button" class="land-scene-arrow" data-scene-next aria-label="Tahap berikutnya">${icon('i-chev-right')}</button>
            </div>
          </div>
        </div>
      </section>

      <section id="cara-kerja" class="land-section land-section-dark" aria-labelledby="flow-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Cara kerja</p>
          <h2 id="flow-title">Dari data lahan ke keputusan yang bisa ditinjau.</h2>
          <p>Satu alur, lima langkah. Kamu bisa berhenti dan meninjau di titik mana pun; agen tidak melanjutkan keputusan berisiko tanpa persetujuanmu.</p>
        </div>
        <ol class="land-steps">
          <li class="land-reveal">
            <span class="land-step-no">1</span>
            <div><strong>Isi data proyek</strong><p>Dimensi lahan, lokasi, jumlah lantai, kamar, kualitas bangunan, dan batas anggaran.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">2</span>
            <div><strong>Jalankan empat agen</strong><p>Analisis berjalan berurutan dan setiap langkah tercatat, sehingga hasilnya bisa ditinjau.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">3</span>
            <div><strong>Baca hasil terukur</strong><p>Zonasi, RAB terperinci, peluang penghematan, skor kualitas, dan tingkat risiko dalam satu analisis.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">4</span>
            <div><strong>Ambil keputusan</strong><p>Persetujuan anggaran dan keselamatan menahan perubahan status sampai kamu memilih tindakan.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">5</span>
            <div><strong>Pantau pembangunan</strong><p>Perbarui progres, simpan dokumen proyek, dan biarkan keputusan serta notifikasinya tetap tercatat.</p></div>
          </li>
        </ol>
      </section>

      <section id="agen" class="land-section" aria-labelledby="agent-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Empat agen</p>
          <h2 id="agent-title">Spesialis sempit, hasil yang bisa diperiksa.</h2>
          <p>Setiap agen punya peran dan hasil sendiri. Tidak ada satu model serba tahu yang menebak seluruh rumah.</p>
        </div>
        <div class="land-agent-grid">
          ${AGENTS.map((agent) => `
            <article class="land-agent land-reveal" data-tilt>
              <header class="land-agent-head">
                <span class="agent-icon tone-${agent.tone}">${icon(agent.iconName)}</span>
                <span class="land-agent-no">${agent.no}</span>
              </header>
              <h3>${agent.name}</h3>
              <p class="land-agent-role">${agent.role}</p>
              <p>${agent.body}</p>
              <ul class="land-benefit-list" aria-label="Manfaat ${agent.name}">
                ${agent.benefits.map((benefit) => `<li>${icon('i-check')}<span>${benefit}</span></li>`).join('')}
              </ul>
            </article>`).join('')}
        </div>
      </section>

      <section id="analisis" class="land-section land-section-alt" aria-labelledby="analysis-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Analisis lahan &amp; zonasi</p>
          <h2 id="analysis-title">Bentuk rumah ditentukan sebelum biaya dihitung.</h2>
          <p>House Planning memakai aturan zonasi yang jelas dan menghasilkan tiga alternatif tata ruang, bukan satu gambar yang tidak bisa dibandingkan.</p>
        </div>
        <div class="land-split">
          <div class="land-split-copy land-reveal">
            <ul class="land-check-list">
              <li>${icon('i-check')} <div><strong>Batas luas bangunan maksimum 60%</strong><span>Membatasi luas tapak bangunan terhadap luas lahan.</span></div></li>
              <li>${icon('i-check')} <div><strong>Batas total luas lantai maksimum 1,2</strong><span>Menjaga total luas lantai tetap proporsional.</span></div></li>
              <li>${icon('i-check')} <div><strong>Area taman dan resapan minimum 20%</strong><span>Menyisakan ruang hijau dan resapan air di dalam lahan.</span></div></li>
              <li>${icon('i-check')} <div><strong>Jarak bebas dari batas tanah 3 / 1,5 / 2 m</strong><span>Jarak depan, samping, dan belakang diperiksa otomatis.</span></div></li>
            </ul>
            <p class="land-note">${icon('i-info')} Skor kelayakan dan rekomendasi ditampilkan bersama setiap alternatif, sehingga pertimbangannya terlihat.</p>
          </div>
          <div class="land-zoning-card land-reveal" data-parallax="float" aria-label="Contoh keluaran pemeriksaan zonasi">
            <div class="land-zoning-head"><span>Pemeriksaan zonasi</span><span class="pill tone-success">LOLOS</span></div>
            <dl class="land-zoning-grid">
              <div><dt>Batas luas bangunan</dt><dd>54,0% <small>/ 60%</small></dd></div>
              <div><dt>Total luas lantai</dt><dd>0,90 <small>/ 1,2</small></dd></div>
              <div><dt>Area taman &amp; resapan</dt><dd>28,0% <small>/ min 20%</small></dd></div>
              <div><dt>Kelayakan</dt><dd>86 <small>/ 100</small></dd></div>
            </dl>
            <div class="land-layout-row">
              <span class="land-layout-chip active">Tata ruang A · 2 lantai</span>
              <span class="land-layout-chip">Tata ruang B · 1 lantai</span>
              <span class="land-layout-chip">Tata ruang C · kompak</span>
            </div>
            <p class="land-zoning-foot">Contoh format keluaran. Angka final mengikuti data lahan dan kebutuhan ruang proyekmu.</p>
          </div>
        </div>
      </section>

      <section id="rab" class="land-section" aria-labelledby="cost-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">RAB &amp; optimasi</p>
          <h2 id="cost-title">Setiap rupiah punya asal-usul.</h2>
          <p>Kuantitas material, harga satuan, upah, dan cadangan biaya dihitung terpisah. Optimasi tidak menghapus komponen penting; ia menunjukkan mana yang bisa diefisienkan dan apa risikonya.</p>
        </div>
        <div class="land-capability-grid">
          <article class="land-capability land-reveal" data-tilt>
            <span class="land-icon-lg tone-info">${icon('i-receipt')}</span>
            <h3>RAB tersusun</h3>
            <p>Material dihitung per m², harga dicari per lokasi, upah dihitung per jenis pekerjaan.</p>
            <ul class="land-mini-list">
              <li>Cadangan biaya 8%</li>
              <li>MEP Rp350.000/m²</li>
              <li>Proyeksi kenaikan harga</li>
            </ul>
          </article>
          <article class="land-capability land-reveal" data-tilt>
            <span class="land-icon-lg tone-success">${icon('i-wallet')}</span>
            <h3>Optimasi terukur</h3>
            <p>Perbandingan pemasok dan komponen pekerjaan menghasilkan peluang penghematan.</p>
            <ul class="land-mini-list">
              <li>Harga pemasok</li>
              <li>Peluang hemat</li>
              <li>ROI &amp; waktu balik modal</li>
            </ul>
          </article>
          <article class="land-capability land-reveal" data-tilt>
            <span class="land-icon-lg tone-warning">${icon('i-target')}</span>
            <h3>Kendali anggaran</h3>
            <p>RAB dibandingkan dengan batas anggaran proyek; kelebihan memicu persetujuan, bukan keputusan otomatis.</p>
            <ul class="land-mini-list">
              <li>Pemakaian anggaran</li>
              <li>Selisih &amp; kelebihan</li>
              <li>Keputusan tercatat</li>
            </ul>
          </article>
        </div>
      </section>

      <section id="kualitas" class="land-section land-section-alt" aria-labelledby="qa-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Quality assurance</p>
          <h2 id="qa-title">Diperiksa sebelum menjadi masalah di lapangan.</h2>
          <p>Agen QA memeriksa spesifikasi, kepatuhan, dan risiko. Temuan penting tidak diselesaikan diam-diam — sistem membuka persetujuan untukmu.</p>
        </div>
        <div class="land-qa-grid">
          <article class="land-qa-card land-reveal" data-tilt>
            <span class="land-qa-icon tone-neutral">${icon('i-check-circle')}</span>
            <div><h3>Validasi spesifikasi</h3><p>Luas, jumlah kamar, lantai, tinggi plafon, dan rasio ventilasi diperiksa konsistensinya.</p></div>
          </article>
          <article class="land-qa-card land-reveal" data-tilt>
            <span class="land-qa-icon tone-info">${icon('i-building')}</span>
            <div><h3>Kepatuhan aturan lahan</h3><p>Batas luas bangunan, total luas lantai, area taman dan resapan, serta jarak bebas menghasilkan status kepatuhan yang jelas.</p></div>
          </article>
          <article class="land-qa-card land-reveal" data-tilt>
            <span class="land-qa-icon tone-warning">${icon('i-file')}</span>
            <div><h3>Laporan pemeriksaan</h3><p>Temuan, kesimpulan, dan rekomendasi dirangkum dalam laporan yang bisa dibuka kembali.</p></div>
          </article>
          <article class="land-qa-card land-reveal" data-tilt>
            <span class="land-qa-icon tone-danger">${icon('i-alert')}</span>
            <div><h3>Penilaian risiko</h3><p>Lokasi, jumlah lantai, dan rasio anggaran dipakai untuk menentukan tingkat risiko keseluruhan.</p></div>
          </article>
        </div>
      </section>

      <section id="approval" class="land-section land-section-hitl" aria-labelledby="hitl-title">
        <div class="land-hitl">
          <div class="land-hitl-copy land-reveal">
            <p class="eyebrow">Kendali di Tangan Anda</p>
            <h2 id="hitl-title">Keputusan berisiko tidak diambil oleh mesin.</h2>
            <p>Analisis berhenti dan menunggu persetujuanmu. Ada dua hal yang perlu keputusanmu:</p>
            <ul class="land-gate-list">
              <li><span class="pill tone-warning">Anggaran</span><div><strong>RAB melebihi anggaran</strong><p>Setujui anggaran lebih tinggi, sesuaikan kebutuhan, atau tolak estimasi.</p></div></li>
              <li><span class="pill tone-danger">Keselamatan</span><div><strong>Temuan kritis atau tidak patuh</strong><p>Setujui dengan modifikasi, minta review tambahan, atau tolak.</p></div></li>
            </ul>
            <p class="land-note">${icon('i-info')} Setiap keputusan menyimpan pilihan, waktu, pengguna, dan alasan penolakan bila ada.</p>
          </div>
          <div class="land-approval-card land-reveal" data-parallax="float" aria-label="Contoh kartu persetujuan">
            <div class="land-approval-head">
              <span class="land-approval-badge">${icon('i-alert')}</span>
              <div><strong>Persetujuan anggaran</strong><small>RAB melebihi batas proyek</small></div>
              <span class="pill tone-warning">Menunggu</span>
            </div>
            <div class="land-approval-rows">
              <div><span>Estimasi RAB</span><strong>Rp 486 jt</strong></div>
              <div><span>Batas anggaran</span><strong>Rp 450 jt</strong></div>
              <div><span>Selisih</span><strong class="danger">+ Rp 36 jt</strong></div>
            </div>
            <div class="land-approval-options">
              <span class="land-option primary">Setujui</span>
              <span class="land-option">Sesuaikan</span>
              <span class="land-option">Tolak</span>
            </div>
            <p class="land-approval-foot">${icon('i-clock')} Status analisis tetap tertahan sampai keputusan dikirim.</p>
          </div>
        </div>
        <div class="land-audit-strip land-reveal">
          <div class="land-audit-item"><span>${icon('i-layers')}</span><strong>Catatan agen</strong><small>status tiap agen</small></div>
          <div class="land-audit-item"><span>${icon('i-file')}</span><strong>Perhitungan</strong><small>langkah dan hasilnya</small></div>
          <div class="land-audit-item"><span>${icon('i-check-circle')}</span><strong>Persetujuan</strong><small>keputusan &amp; alasan</small></div>
          <div class="land-audit-item"><span>${icon('i-bell')}</span><strong>Notifikasi</strong><small>perubahan status proyek</small></div>
        </div>
      </section>

      <section class="land-section land-section-output" aria-labelledby="output-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Hasil</p>
          <h2 id="output-title">Yang kamu bawa dari satu analisis.</h2>
        </div>
        <ul class="land-output-grid">
          <li class="land-reveal">${icon('i-plan')}<div><strong>Zonasi &amp; 3 tata ruang</strong><span>Luas, cakupan, kelebihan, dan rekomendasi.</span></div></li>
          <li class="land-reveal">${icon('i-check-circle')}<div><strong>Laporan QA</strong><span>Skor kualitas, kepatuhan, risiko.</span></div></li>
          <li class="land-reveal">${icon('i-receipt')}<div><strong>RAB terperinci</strong><span>Kategori, kuantitas, harga satuan, total.</span></div></li>
          <li class="land-reveal">${icon('i-wallet')}<div><strong>Rencana penghematan</strong><span>Komponen, peluang hemat, ROI.</span></div></li>
          <li class="land-reveal">${icon('i-calendar')}<div><strong>Timeline pekerjaan</strong><span>Progres pembangunan yang bisa diperbarui.</span></div></li>
          <li class="land-reveal">${icon('i-file')}<div><strong>Riwayat Persetujuan</strong><span>Keputusan, catatan, dan dokumen proyek.</span></div></li>
        </ul>
      </section>

      <section class="land-cta" aria-labelledby="cta-title">
        <div>
          <p class="eyebrow">Siap mulai</p>
          <h2 id="cta-title">Mulai dari lahanmu, bukan dari template.</h2>
          <p>Isi data lahan dan anggaran, jalankan empat agen, lalu tinjau hasilnya sebelum satu keputusan pun diambil.</p>
        </div>
        <div class="land-cta-actions">${ctaActions}</div>
      </section>
    </main>

    <footer class="land-footer">
      <div class="land-footer-main">
        <div class="land-footer-brand">
          ${brandMarkup({ tone: 'dark', label: 'Rumah Tumbuh', subtitle: 'AI Workspace' })}
          <p>Perencanaan rumah dengan empat agen AI dalam satu alur yang bisa ditinjau.</p>
        </div>
        <nav class="land-footer-col" aria-label="Produk">
          <h3>Produk</h3>
          <a href="#agen">Empat agen</a>
          <a href="#analisis">Analisis lahan</a>
          <a href="#rab">RAB &amp; optimasi</a>
          <a href="#kualitas">Quality assurance</a>
        </nav>
        <nav class="land-footer-col" aria-label="Cara kerja">
          <h3>Cara kerja</h3>
          <a href="#cara-kerja">Alur lima langkah</a>
          <a href="#approval">Kendali di Tangan Anda</a>
          <a href="#masalah">Masalah yang diselesaikan</a>
        </nav>
        <nav class="land-footer-col" aria-label="Workspace">
          <h3>Workspace</h3>
          ${authed
            ? `<a href="/dashboard">Dashboard</a><a href="/projects">Proyek</a><a href="/projects/new">Proyek baru</a>`
            : `<a href="/login">Masuk</a><a href="/login?tab=register">Daftar</a><a href="/dashboard">Dashboard</a>`}
        </nav>
      </div>
      <div class="land-footer-bottom">
        <span>© 2026 Rumah Tumbuh AI · Tech League</span>
        <span>Empat agen · Satu alur · Bisa ditinjau</span>
      </div>
    </footer>`;

  bindLandingInteractions(container);
  animateLanding(container);
  // Scene 3D dipasang setelah animasi dasar. Handle disambungkan ke registry
  // cleanup rute di `animations.ts` agar GPU dilepas saat pindah halaman.
  // Reduced motion memakai fallback statis; viewport sempit tetap mengikuti
  // scroll dengan scene 3D (lihat `animateLandingScene`).
  if (prefersReducedMotion()) {
    mountStaticScene(container);
  } else {
    void animateLandingScene(container);
  }
}

import type { RouteInfo } from '../router.js';
import type { User } from '../types.js';
import { escapeHtml, icon, prefersReducedMotion } from '../utils.js';
import { animateLanding, animateLandingScene, mountStaticScene } from '../animations.js';
import { brandMarkup } from '../components/brand.js';

/**
 * Landing publik sebelum login.
 *
 * Struktur mengikuti pola "cerita bertingkat" oneworthservice.com: nomor tahap
 * (`/01`, `/02`), satu sticky scene 3D yang mengikuti scroll, dan section yang
 * dibuka per klaim. Klaim tetap mengacu pada implementasi nyata di backend:
 * - 4 agen berurutan dengan 15 tool deterministik (`backend/src/ai/tools.js`).
 * - Zonasi: KDB maks. 60%, KLB maks. 1,2, KDH min. 20%, setback 3/1,5/2 m.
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
    body: 'Menghitung luas dan keliling, memeriksa KDB/KLB/KDH, lalu menyusun tiga alternatif zonasi dengan skor kelayakan dan rekomendasi.',
    tools: ['calculateArea', 'checkZoningRules', 'generateLayout', 'optimizeSpace'],
  },
  {
    no: '02',
    tone: 'info',
    iconName: 'i-receipt',
    name: 'Cost Estimation',
    role: 'Menyusun RAB dari kuantitas, bukan perkiraan.',
    body: 'Material dihitung per m², harga satuan dicari per lokasi, upah dihitung per jenis pekerjaan, lalu proyeksi inflasi diterapkan.',
    tools: ['calculateMaterialQuantity', 'lookupMaterialPrice', 'estimateLaborCost', 'applyInflation'],
  },
  {
    no: '03',
    tone: 'success',
    iconName: 'i-wallet',
    name: 'Budget Optimization',
    role: 'Mencari ruang hemat yang bisa dipertanggungjawabkan.',
    body: 'Membandingkan harga pemasok, menandai komponen yang bisa diefisienkan, dan menghitung ROI serta payback dari setiap usulan.',
    tools: ['compareSupplierPrices', 'identifyCostSavings', 'calculateROI'],
  },
  {
    no: '04',
    tone: 'neutral',
    iconName: 'i-check-circle',
    name: 'Quality Assurance',
    role: 'Menutup celah sebelum rumah dibangun.',
    body: 'Memvalidasi spesifikasi, memeriksa kepatuhan, menyusun laporan inspeksi, dan menilai risiko. Temuan kritis memicu approval manusia.',
    tools: ['validateSpecifications', 'checkCompliance', 'generateInspectionReport', 'riskAssessment'],
  },
];

const LANDING_NAV = [
  { href: '#masalah', label: 'Masalah' },
  { href: '#cara-kerja', label: 'Cara kerja' },
  { href: '#agen', label: 'Empat agen' },
  { href: '#analisis', label: 'Analisis' },
  { href: '#rab', label: 'RAB' },
  { href: '#kualitas', label: 'Kualitas' },
  { href: '#approval', label: 'Approval' },
];

/** Tahap scroll scene 3D: teks yang tampil bersama lantai yang tumbuh. */
const SCENE_STAGES = [
  { at: 0.02, label: 'Lahan', text: 'Dimensi lahan dan KDB dibaca. Ruang mulai dialokasikan di tapak bangunan.' },
  { at: 0.34, label: 'Lantai 1', text: 'House Planning menata ruang; zonasi KDB/KLB/KDH sudah lolos.' },
  { at: 0.62, label: 'Lantai 2', text: 'Cost Estimation menghitung volume dan RAB dari kuantitas tiap lantai.' },
  { at: 0.86, label: 'Lantai 3', text: 'QA menutup celah spesifikasi dan kepatuhan. Keputusan kritis menunggu manusia.' },
];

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
      <nav class="land-nav" aria-label="Bagian landing">
        ${LANDING_NAV.map((item) => `<a href="${item.href}">${item.label}</a>`).join('')}
      </nav>
      <div class="land-header-actions">${headerActions}</div>
    </header>

    <main class="land-main" id="konten">
      <section class="land-hero" aria-labelledby="hero-title">
        <div class="land-hero-copy">
          <p class="eyebrow land-hero-eyebrow" data-hero="eyebrow">Perencanaan rumah · Four-agent orchestration</p>
          <h1 id="hero-title" class="land-title">
            <span class="land-title-line" data-hero="line"><span>Rumah yang <em>tumbuh</em></span></span>
            <span class="land-title-line" data-hero="line"><span>dari data, bukan tebakan.</span></span>
          </h1>
          <p class="land-lead" data-hero="lead">Masukkan dimensi lahan, kebutuhan ruang, dan batas anggaran. Empat agen bekerja berurutan menyiapkan zonasi, RAB, efisiensi biaya, dan laporan kualitas — dengan keputusan kritis tetap di tanganmu.</p>
          <div class="land-hero-actions" data-hero="actions">${heroActions}</div>
          <dl class="land-facts" data-hero="facts" aria-label="Fakta implementasi">
            <div><dt><span data-count-to="4">4</span></dt><dd>agen spesialis</dd></div>
            <div><dt><span data-count-to="15">15</span></dt><dd>tool deterministik</dd></div>
            <div><dt><span data-count-to="3">3</span></dt><dd>alternatif layout</dd></div>
            <div><dt><span data-count-to="8" data-count-suffix="%">8%</span></dt><dd>kontingensi RAB</dd></div>
          </dl>
        </div>

        <div class="land-blueprint-wrap">
          <div class="land-blueprint" data-parallax="blueprint" aria-label="Alur empat agen dan approval manusia">
            <div class="land-blueprint-head">
              <span class="land-live" aria-hidden="true"></span>
              <strong>Alur perencanaan</strong>
              <span class="pill tone-warning">Human-in-the-loop</span>
            </div>
            <ol class="land-chain">
              <li data-chain="node">
                <span class="land-node tone-warning">${icon('i-plan')}</span>
                <div><strong>House Planning</strong><small>Luas · KDB/KLB · 3 zonasi</small></div>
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
                <div><strong>Quality Assurance</strong><small>Kepatuhan · risiko · inspeksi</small></div>
                <span class="land-chain-state">qa</span>
              </li>
            </ol>
            <div class="land-gate" data-chain="gate">
              ${icon('i-user')}
              <div><strong>Keputusan manusia</strong><small>Setujui, sesuaikan, atau tolak sebelum status proyek berubah.</small></div>
            </div>
            <p class="land-blueprint-foot">Setiap langkah dicatat: status agen, tool call, dan keputusan approval.</p>
          </div>
          <div class="land-blueprint-badge" aria-hidden="true">
            <span>${icon('i-layers')}</span>
            <div><strong>Tool-calling</strong><small>Angka dihitung deterministik</small></div>
          </div>
        </div>
      </section>

      <section id="masalah" class="land-section land-section-problem" aria-labelledby="problem-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Masalah</p>
          <h2 id="problem-title">Rencana rumah jarang gagal karena kurang ide.</h2>
          <p>Gagalnya ada di data yang tercecer: luas lahan, asumsi zonasi, harga material, dan keputusan anggaran tidak pernah berada di satu tempat. Akibatnya RAB baru terasa meleset saat pekerjaan sudah berjalan.</p>
        </div>
        <div class="land-problem-grid">
          <article class="land-problem land-reveal">
            <span class="land-index">01</span>
            <h3>Zonasi diuji setelah gambar jadi</h3>
            <p>KDB, KLB, dan KDH sering dicek belakangan. Padahal batas 60% / 1,2 / 20% serta setback menentukan bentuk rumah sejak awal.</p>
          </article>
          <article class="land-problem land-reveal">
            <span class="land-index">02</span>
            <h3>RAB disusun dari perkiraan</h3>
            <p>Kuantitas material, tarif upah, dan kontingensi tidak dihitung seragam. Perbedaan asumsi kecil menumpuk menjadi selisih besar.</p>
          </article>
          <article class="land-problem land-reveal">
            <span class="land-index">03</span>
            <h3>Keputusan tidak meninggalkan jejak</h3>
            <p>Perubahan anggaran dan revisi desain tidak tercatat. Saat perlu dipertanggungjawabkan, tidak ada riwayat yang bisa ditelusuri.</p>
          </article>
        </div>
        <div class="land-problem-strip land-reveal">
          <span>${icon('i-info')} Yang hilang bukan alat gambar, melainkan <strong>satu sumber kebenaran</strong> untuk lahan, biaya, kualitas, dan persetujuan.</span>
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
          <h2 id="flow-title">Dari data lahan ke keputusan yang bisa diaudit.</h2>
          <p>Satu alur, lima langkah. Kamu bisa berhenti dan meninjau di titik mana pun; agen tidak melanjutkan keputusan berisiko tanpa persetujuanmu.</p>
        </div>
        <ol class="land-steps">
          <li class="land-reveal">
            <span class="land-step-no">1</span>
            <div><strong>Isi konteks proyek</strong><p>Dimensi lahan, lokasi, jumlah lantai, kamar, kualitas bangunan, dan batas anggaran.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">2</span>
            <div><strong>Jalankan empat agen</strong><p>Analisis berjalan berurutan. Setiap tool call dicatat; mode LLM opsional dengan fallback deterministik.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">3</span>
            <div><strong>Baca hasil terukur</strong><p>Zonasi, RAB itemized, potensi penghematan, skor kualitas, dan tingkat risiko dalam satu analisis.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">4</span>
            <div><strong>Ambil keputusan</strong><p>Approval anggaran dan keselamatan memblokir perubahan status sampai kamu memilih tindakan.</p></div>
          </li>
          <li class="land-reveal">
            <span class="land-step-no">5</span>
            <div><strong>Pantau konstruksi</strong><p>Perbarui progres, simpan dokumen proyek, dan biarkan keputusan serta notifikasinya tetap terlacak.</p></div>
          </li>
        </ol>
        <div class="land-mode-note land-reveal">
          ${icon('i-sparkles')}
          <p><strong>Dua mode eksekusi.</strong> <code>auto</code> mencoba LLM untuk memilih tool; jika gagal, agen beralih ke <code>deterministic</code>. Semua angka tetap dihitung kode, bukan model.</p>
        </div>
      </section>

      <section id="agen" class="land-section" aria-labelledby="agent-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Empat agen</p>
          <h2 id="agent-title">Spesialis sempit, hasil yang bisa diperiksa.</h2>
          <p>Setiap agen punya peran, tool, dan output sendiri. Tidak ada satu model serba tahu yang menebak seluruh rumah.</p>
        </div>
        <div class="land-agent-grid">
          ${AGENTS.map((agent) => `
            <article class="land-agent land-reveal">
              <header class="land-agent-head">
                <span class="agent-icon tone-${agent.tone}">${icon(agent.iconName)}</span>
                <span class="land-agent-no">${agent.no}</span>
              </header>
              <h3>${agent.name}</h3>
              <p class="land-agent-role">${agent.role}</p>
              <p>${agent.body}</p>
              <ul class="land-tool-list" aria-label="Tool yang dipakai ${agent.name}">
                ${agent.tools.map((tool) => `<li><code>${tool}</code></li>`).join('')}
              </ul>
            </article>`).join('')}
        </div>
      </section>

      <section id="analisis" class="land-section land-section-alt" aria-labelledby="analysis-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Analisis lahan &amp; zonasi</p>
          <h2 id="analysis-title">Bentuk rumah ditentukan sebelum biaya dihitung.</h2>
          <p>House Planning memakai aturan zonasi eksplisit dan menghasilkan tiga alternatif layout, bukan satu gambar yang tidak bisa dibandingkan.</p>
        </div>
        <div class="land-split">
          <div class="land-split-copy land-reveal">
            <ul class="land-check-list">
              <li>${icon('i-check')} <div><strong>KDB maksimum 60%</strong><span>Membatasi luas tapak bangunan terhadap luas lahan.</span></div></li>
              <li>${icon('i-check')} <div><strong>KLB maksimum 1,2</strong><span>Menjaga total luas lantai tetap proporsional.</span></div></li>
              <li>${icon('i-check')} <div><strong>KDH minimum 20%</strong><span>Menyisakan ruang hijau di dalam lahan.</span></div></li>
              <li>${icon('i-check')} <div><strong>Setback 3 / 1,5 / 2 m</strong><span>Jarak depan, samping, dan belakang diperiksa otomatis.</span></div></li>
            </ul>
            <p class="land-note">${icon('i-info')} Skor kelayakan dan rekomendasi ditampilkan bersama setiap alternatif, sehingga trade-off-nya terlihat.</p>
          </div>
          <div class="land-zoning-card land-reveal" aria-label="Contoh keluaran pemeriksaan zonasi">
            <div class="land-zoning-head"><span>Zoning check</span><span class="pill tone-success">PASSED</span></div>
            <dl class="land-zoning-grid">
              <div><dt>KDB</dt><dd>54,0% <small>/ 60%</small></dd></div>
              <div><dt>KLB</dt><dd>0,90 <small>/ 1,2</small></dd></div>
              <div><dt>KDH</dt><dd>28,0% <small>/ min 20%</small></dd></div>
              <div><dt>Feasibility</dt><dd>86 <small>/ 100</small></dd></div>
            </dl>
            <div class="land-layout-row">
              <span class="land-layout-chip active">Layout A · 2 lantai</span>
              <span class="land-layout-chip">Layout B · 1 lantai</span>
              <span class="land-layout-chip">Layout C · kompak</span>
            </div>
            <p class="land-zoning-foot">Contoh format keluaran. Angka final mengikuti data lahan dan kebutuhan ruang proyekmu.</p>
          </div>
        </div>
      </section>

      <section id="rab" class="land-section" aria-labelledby="cost-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">RAB &amp; optimasi</p>
          <h2 id="cost-title">Setiap rupiah punya asal-usul.</h2>
          <p>Kuantitas material, harga satuan, upah, dan kontingensi dihitung terpisah. Optimasi tidak menghapus komponen penting; ia menunjukkan mana yang bisa diefisienkan dan apa risikonya.</p>
        </div>
        <div class="land-capability-grid">
          <article class="land-capability land-reveal">
            <span class="land-icon-lg tone-info">${icon('i-receipt')}</span>
            <h3>RAB tersusun</h3>
            <p>Material dihitung per m², harga dicari per lokasi, upah dihitung per jenis pekerjaan.</p>
            <ul class="land-mini-list">
              <li>Kontingensi 8%</li>
              <li>MEP Rp350.000/m²</li>
              <li>Proyeksi inflasi</li>
            </ul>
          </article>
          <article class="land-capability land-reveal">
            <span class="land-icon-lg tone-success">${icon('i-wallet')}</span>
            <h3>Optimasi terukur</h3>
            <p>Perbandingan pemasok dan komponen pekerjaan menghasilkan potensi penghematan.</p>
            <ul class="land-mini-list">
              <li>Harga pemasok</li>
              <li>Potensi hemat</li>
              <li>ROI &amp; payback</li>
            </ul>
          </article>
          <article class="land-capability land-reveal">
            <span class="land-icon-lg tone-warning">${icon('i-target')}</span>
            <h3>Kendali anggaran</h3>
            <p>RAB dibandingkan dengan batas anggaran proyek; kelebihan memicu approval, bukan keputusan otomatis.</p>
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
          <p>Agen QA memvalidasi spesifikasi, kepatuhan, dan risiko. Temuan kritis tidak diselesaikan diam-diam — sistem membuka approval keselamatan untukmu.</p>
        </div>
        <div class="land-qa-grid">
          <article class="land-qa-card land-reveal">
            <span class="land-qa-icon tone-neutral">${icon('i-check-circle')}</span>
            <div><h3>Validasi spesifikasi</h3><p>Luas, jumlah kamar, lantai, tinggi plafon, dan rasio ventilasi diperiksa konsistensinya.</p></div>
          </article>
          <article class="land-qa-card land-reveal">
            <span class="land-qa-icon tone-info">${icon('i-building')}</span>
            <div><h3>Kepatuhan zonasi</h3><p>KDB, KLB, KDH, dan setback menghasilkan status kepatuhan yang eksplisit.</p></div>
          </article>
          <article class="land-qa-card land-reveal">
            <span class="land-qa-icon tone-warning">${icon('i-file')}</span>
            <div><h3>Laporan inspeksi</h3><p>Temuan, kesimpulan, dan rekomendasi dirangkum dalam laporan yang bisa dibuka kembali.</p></div>
          </article>
          <article class="land-qa-card land-reveal">
            <span class="land-qa-icon tone-danger">${icon('i-alert')}</span>
            <div><h3>Penilaian risiko</h3><p>Lokasi, jumlah lantai, dan rasio anggaran dipakai untuk menentukan tingkat risiko keseluruhan.</p></div>
          </article>
        </div>
      </section>

      <section id="approval" class="land-section land-section-hitl" aria-labelledby="hitl-title">
        <div class="land-hitl">
          <div class="land-hitl-copy land-reveal">
            <p class="eyebrow">Human-in-the-loop</p>
            <h2 id="hitl-title">Keputusan berisiko tidak diambil oleh mesin.</h2>
            <p>Analisis berhenti di status <code>waiting_approval</code> sampai manusia memilih tindakan. Dua gate yang tersedia:</p>
            <ul class="land-gate-list">
              <li><span class="pill tone-warning">budget_approval</span><div><strong>RAB melebihi anggaran</strong><p>Setujui anggaran lebih tinggi, sesuaikan kebutuhan, atau tolak estimasi.</p></div></li>
              <li><span class="pill tone-danger">safety_approval</span><div><strong>Temuan kritis atau tidak patuh</strong><p>Setujui dengan modifikasi, minta review engineer, atau tolak.</p></div></li>
            </ul>
            <p class="land-note">${icon('i-info')} Setiap keputusan menyimpan opsi, waktu, pengguna, dan alasan penolakan bila ada.</p>
          </div>
          <div class="land-approval-card land-reveal" aria-label="Contoh kartu approval">
            <div class="land-approval-head">
              <span class="land-approval-badge">${icon('i-alert')}</span>
              <div><strong>Budget approval</strong><small>RAB melebihi batas proyek</small></div>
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
          <div class="land-audit-item"><span>${icon('i-layers')}</span><strong>agent_executions</strong><small>status &amp; mode tiap agen</small></div>
          <div class="land-audit-item"><span>${icon('i-file')}</span><strong>tool_calls</strong><small>argumen &amp; hasil tool</small></div>
          <div class="land-audit-item"><span>${icon('i-check-circle')}</span><strong>approvals</strong><small>keputusan &amp; alasan</small></div>
          <div class="land-audit-item"><span>${icon('i-bell')}</span><strong>notifications</strong><small>perubahan status proyek</small></div>
        </div>
      </section>

      <section class="land-section land-section-output" aria-labelledby="output-title">
        <div class="land-section-head land-reveal">
          <p class="eyebrow">Hasil</p>
          <h2 id="output-title">Yang kamu bawa dari satu analisis.</h2>
        </div>
        <ul class="land-output-grid">
          <li class="land-reveal">${icon('i-plan')}<div><strong>Zonasi &amp; 3 layout</strong><span>Luas, coverage, kelebihan, dan rekomendasi.</span></div></li>
          <li class="land-reveal">${icon('i-receipt')}<div><strong>RAB itemized</strong><span>Kategori, kuantitas, harga satuan, total.</span></div></li>
          <li class="land-reveal">${icon('i-wallet')}<div><strong>Rencana penghematan</strong><span>Komponen, potensi hemat, ROI.</span></div></li>
          <li class="land-reveal">${icon('i-check-circle')}<div><strong>Laporan QA</strong><span>Skor kualitas, kepatuhan, risiko.</span></div></li>
          <li class="land-reveal">${icon('i-calendar')}<div><strong>Timeline pekerjaan</strong><span>Progres konstruksi yang bisa diperbarui.</span></div></li>
          <li class="land-reveal">${icon('i-file')}<div><strong>Jejak keputusan</strong><span>Tool call, approval, dan dokumen proyek.</span></div></li>
        </ul>
        <div class="land-diff land-reveal">
          <article><h3>Bukan kotak hitam</h3><p>Alasan agen dan hasil tool dapat dibuka kembali lewat jejak analisis.</p></article>
          <article><h3>Bukan angka karangan</h3><p>Perhitungan dijalankan fungsi deterministik; LLM hanya membantu memilih tool dan menjelaskan.</p></article>
          <article><h3>Bukan keputusan otomatis</h3><p>Persetujuan anggaran dan keselamatan tetap milik manusia.</p></article>
        </div>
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
          <p>Workspace perencanaan rumah dengan empat agen AI: zonasi, RAB, optimasi anggaran, dan quality assurance dalam satu alur yang dapat ditelusuri.</p>
          <p class="land-footer-note">${icon('i-info')} Keputusan anggaran dan keselamatan memerlukan persetujuan manusia.</p>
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
          <a href="#approval">Human-in-the-loop</a>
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
        <span>TypeScript · GSAP · Express · SQLite</span>
      </div>
    </footer>`;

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
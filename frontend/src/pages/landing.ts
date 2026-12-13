import type { RouteInfo } from '../router.js';
import { icon } from '../utils.js';
import { animatePage } from '../animations.js';

/**
 * Halaman publik sebelum login. Menjelaskan produk, empat agen, alur kerja,
 * dan keunggulan utama. Tidak memakai data palsu: seluruh angka yang tampil
 * adalah label proses, bukan statistik karangan.
 */
export async function renderLanding(container: HTMLElement, route: RouteInfo): Promise<void> {
  void route;
  container.className = 'view view-landing';
  document.title = 'Rumah Tumbuh AI — Perencanaan rumah dengan 4 agen AI';

  container.innerHTML = `
    <header class="land-header">
      <a class="brand land-brand" href="/" aria-label="Rumah Tumbuh AI — beranda">
        <span class="brand-mark" aria-hidden="true">RT</span>
        <span class="brand-text">Rumah Tumbuh<span>AI Workspace</span></span>
      </a>
      <nav class="land-nav" aria-label="Bagian halaman">
        <a href="#masalah">Masalah</a>
        <a href="#produk">Produk</a>
        <a href="#alur">Alur kerja</a>
        <a href="#keunggulan">Keunggulan</a>
      </nav>
      <div class="land-header-actions">
        <a class="btn btn-ghost" href="/login">Masuk</a>
        <a class="btn btn-primary" href="/login?tab=register">Mulai gratis ${icon('i-arrow-right')}</a>
      </div>
    </header>

    <main class="land-main">
      <section class="land-hero" aria-labelledby="hero-title">
        <div class="land-hero-copy">
          <p class="eyebrow">Perencanaan rumah · Agentic AI</p>
          <h1 id="hero-title">Rumah yang <em>tumbuh</em> dari data, bukan tebakan.</h1>
          <p class="land-lead">Masukkan data lahan dan anggaran. Empat agen AI menyiapkan zonasi, RAB, efisiensi biaya, dan laporan kualitas — sementara keputusan kritis tetap di tanganmu.</p>
          <div class="land-hero-actions">
            <a class="btn btn-primary btn-lg" href="/login?tab=register">Mulai rencanakan rumah ${icon('i-arrow-right')}</a>
            <a class="btn btn-outline btn-lg" href="/login">Masuk ke workspace</a>
          </div>
          <ul class="land-proof">
            <li>${icon('i-check-circle')} Tanpa instalasi</li>
            <li>${icon('i-check-circle')} Empat agen spesialis</li>
            <li>${icon('i-check-circle')} Approval manusia</li>
          </ul>
        </div>

        <div class="land-blueprint" aria-label="Alur empat agen dan approval manusia">
          <div class="land-blueprint-head">
            <span class="land-live" aria-hidden="true"></span>
            <strong>Alur perencanaan</strong>
            <span class="pill tone-warning">Human-in-the-loop</span>
          </div>
          <ol class="land-chain">
            <li>
              <span class="land-node tone-warning">${icon('i-plan')}</span>
              <div><strong>House Planning</strong><small>Zonasi &amp; tata ruang</small></div>
            </li>
            <li>
              <span class="land-node tone-info">${icon('i-receipt')}</span>
              <div><strong>Cost Estimation</strong><small>Material &amp; RAB</small></div>
            </li>
            <li>
              <span class="land-node tone-success">${icon('i-wallet')}</span>
              <div><strong>Budget Optimization</strong><small>Efisiensi anggaran</small></div>
            </li>
            <li>
              <span class="land-node tone-neutral">${icon('i-check-circle')}</span>
              <div><strong>Quality Assurance</strong><small>Kepatuhan &amp; laporan</small></div>
            </li>
          </ol>
          <div class="land-gate">
            ${icon('i-user')}
            <div><strong>Keputusan manusia</strong><small>Setujui, tolak, atau minta revisi sebelum agen melanjutkan.</small></div>
          </div>
        </div>
      </section>

      <section id="masalah" class="land-section" aria-labelledby="problem-title">
        <div class="land-section-head">
          <p class="eyebrow">Kenapa perlu</p>
          <h2 id="problem-title">Merencanakan rumah sering kehilangan arah.</h2>
          <p>Data lahan, kebutuhan ruang, dan anggaran tersebar. Keputusan diambil tanpa jejak, sehingga biaya membengkak di tengah jalan.</p>
        </div>
        <div class="land-problem-grid">
          <article class="land-problem">
            <span class="land-index">01</span>
            <h3>RAB meleset dari anggaran</h3>
            <p>Estimasi disusun manual, komponen pekerjaan terlewat, dan kontingensi tidak dihitung sejak awal.</p>
          </article>
          <article class="land-problem">
            <span class="land-index">02</span>
            <h3>Zonasi tidak diuji</h3>
            <p>Alternatif tata ruang jarang dibandingkan, padahal luas lahan dan kebutuhan ruang saling mengunci.</p>
          </article>
          <article class="land-problem">
            <span class="land-index">03</span>
            <h3>Keputusan tanpa catatan</h3>
            <p>Perubahan anggaran dan revisi desain tidak terlacak, sehingga sulit dipertanggungjawabkan.</p>
          </article>
        </div>
      </section>

      <section id="produk" class="land-section land-section-alt" aria-labelledby="product-title">
        <div class="land-section-head">
          <p class="eyebrow">Produk</p>
          <h2 id="product-title">Satu workspace, empat agen spesialis.</h2>
          <p>Setiap agen punya peran sempit dan tool deterministik. Hasilnya dapat ditelusuri, bukan kotak hitam.</p>
        </div>
        <div class="land-agent-grid">
          <article class="land-agent">
            <span class="agent-icon tone-warning">${icon('i-plan')}</span>
            <h3>House Planning</h3>
            <p>Menyusun alternatif zonasi, luas bangunan, dan kelayakan lahan berdasarkan kebutuhan ruang.</p>
            <span class="land-agent-tag">Zonasi &amp; kelayakan</span>
          </article>
          <article class="land-agent">
            <span class="agent-icon tone-info">${icon('i-receipt')}</span>
            <h3>Cost Estimation</h3>
            <p>Menghitung RAB dari katalog material dan upah, lengkap dengan rincian item dan asumsi.</p>
            <span class="land-agent-tag">RAB terperinci</span>
          </article>
          <article class="land-agent">
            <span class="agent-icon tone-success">${icon('i-wallet')}</span>
            <h3>Budget Optimization</h3>
            <p>Mencari komponen yang bisa diefisienkan tanpa mengorbankan struktur dan kualitas.</p>
            <span class="land-agent-tag">Hemat terukur</span>
          </article>
          <article class="land-agent">
            <span class="agent-icon tone-neutral">${icon('i-check-circle')}</span>
            <h3>Quality Assurance</h3>
            <p>Memeriksa kepatuhan, risiko, dan konsistensi hasil antaragen sebelum disetujui.</p>
            <span class="land-agent-tag">Temuan &amp; rekomendasi</span>
          </article>
        </div>
      </section>

      <section id="alur" class="land-section land-section-dark" aria-labelledby="flow-title">
        <div class="land-section-head">
          <p class="eyebrow">Alur kerja</p>
          <h2 id="flow-title">Dari data lahan ke keputusan yang tercatat.</h2>
          <p>Lima langkah, satu jejak. Kamu bisa berhenti dan meninjau di titik mana pun.</p>
        </div>
        <ol class="land-steps">
          <li>
            <span class="land-step-no">1</span>
            <div><strong>Isi data lahan</strong><p>Dimensi, lokasi, jumlah lantai, kebutuhan ruang, dan batas anggaran.</p></div>
          </li>
          <li>
            <span class="land-step-no">2</span>
            <div><strong>Jalankan analisis</strong><p>Empat agen bekerja berurutan dengan tool deterministik dan mode LLM opsional.</p></div>
          </li>
          <li>
            <span class="land-step-no">3</span>
            <div><strong>Tinjau RAB &amp; optimasi</strong><p>Lihat rincian biaya, komposisi kategori, dan potensi penghematan.</p></div>
          </li>
          <li>
            <span class="land-step-no">4</span>
            <div><strong>Ambil keputusan</strong><p>Setujui, tolak, atau minta revisi. Agen menahan eksekusi sampai ada keputusan.</p></div>
          </li>
          <li>
            <span class="land-step-no">5</span>
            <div><strong>Pantau &amp; dokumen</strong><p>Perbarui progres konstruksi dan simpan dokumen pendukung di satu tempat.</p></div>
          </li>
        </ol>
      </section>

      <section id="keunggulan" class="land-section" aria-labelledby="advantage-title">
        <div class="land-section-head">
          <p class="eyebrow">Keunggulan</p>
          <h2 id="advantage-title">Kontrol biaya dan kualitas sejak awal.</h2>
        </div>
        <div class="land-advantage-grid">
          <article class="land-advantage">
            <span class="land-icon-lg tone-warning">${icon('i-receipt')}</span>
            <h3>RAB yang bisa ditelusuri</h3>
            <p>Setiap item punya kategori, kuantitas, harga satuan, dan total. Asumsi ditulis terbuka agar mudah diperiksa.</p>
          </article>
          <article class="land-advantage">
            <span class="land-icon-lg tone-success">${icon('i-target')}</span>
            <h3>Optimasi anggaran</h3>
            <p>Bandingkan komponen pekerjaan dan lihat potensi penghematan beserta alasan dan risikonya.</p>
          </article>
          <article class="land-advantage">
            <span class="land-icon-lg tone-neutral">${icon('i-user')}</span>
            <h3>Human-in-the-loop</h3>
            <p>Keputusan anggaran dan keselamatan tidak diambil otomatis. Kamu yang menyetujui, sistem mencatatnya.</p>
          </article>
        </div>
      </section>

      <section class="land-cta" aria-labelledby="cta-title">
        <div>
          <p class="eyebrow">Siap mulai</p>
          <h2 id="cta-title">Rancang fondasi rumah yang tumbuh bersama data.</h2>
          <p>Buat akun, isi data lahan, dan jalankan analisis pertama dalam satu sesi.</p>
        </div>
        <div class="land-cta-actions">
          <a class="btn btn-primary btn-lg" href="/login?tab=register">Buat akun ${icon('i-arrow-right')}</a>
          <a class="btn btn-outline btn-lg" href="/login">Masuk</a>
        </div>
      </section>
    </main>

    <footer class="land-footer">
      <div class="land-footer-main">
        <div class="land-footer-brand">
          <a class="brand" href="/" aria-label="Rumah Tumbuh AI">
            <span class="brand-mark" aria-hidden="true">RT</span>
            <span class="brand-text">Rumah Tumbuh<span>AI Workspace</span></span>
          </a>
          <p>Workspace perencanaan rumah dengan empat agen AI. Zonasi, RAB, optimasi anggaran, dan quality assurance dalam satu alur yang dapat ditelusuri.</p>
        </div>
        <nav class="land-footer-col" aria-label="Produk">
          <h3>Produk</h3>
          <a href="#produk">Agen AI</a>
          <a href="#alur">Alur kerja</a>
          <a href="#keunggulan">Keunggulan</a>
        </nav>
        <nav class="land-footer-col" aria-label="Workspace">
          <h3>Workspace</h3>
          <a href="/login">Masuk</a>
          <a href="/login?tab=register">Daftar</a>
          <a href="/dashboard">Dashboard</a>
        </nav>
        <div class="land-footer-col">
          <h3>Mulai</h3>
          <a href="/login?tab=register">Buat akun</a>
          <a href="/projects/new">Proyek baru</a>
          <a href="/login">Bantuan akses</a>
        </div>
      </div>
      <div class="land-footer-bottom">
        <span>© 2026 Rumah Tumbuh AI</span>
        <span>Dibangun dengan TypeScript · GSAP · Express · SQLite</span>
      </div>
    </footer>`;

  animatePage(container);
}

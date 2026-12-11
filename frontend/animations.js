/* =========================================================
   Rumah Tumbuh AI — animations.js
   GSAP + ScrollTrigger: preloader, hero, reveal, counter,
   meter, timeline, wizard, modal, toast.
   ========================================================= */
(function (global) {
  'use strict';

  const { qs, qsa, prefersReducedMotion, animateNumber, toast } = global.RT;
  const gsap = global.gsap;
  const reduced = prefersReducedMotion();

  if (!gsap) {
    // Fallback: pastikan semua konten terlihat tanpa GSAP.
    document.documentElement.classList.add('no-gsap');
    qsa('[data-reveal], [data-hero]').forEach((el) => {
      el.style.opacity = '1';
      el.style.transform = 'none';
    });
    qsa('[data-fill]').forEach((el) => { el.style.width = `${el.dataset.fill}%`; });
    qsa('[data-seg]').forEach((el) => { el.style.width = `${el.dataset.seg}%`; });
    return;
  }

  const ScrollTrigger = global.ScrollTrigger;
  if (ScrollTrigger) gsap.registerPlugin(ScrollTrigger);

  /* ---------- Preloader ---------- */
  function initPreloader() {
    const preloader = qs('#preloader');
    if (!preloader) return;

    if (reduced) {
      preloader.remove();
      return;
    }

    const bar = qs('.preloader-bar span', preloader);
    const mark = qs('.preloader-mark', preloader);
    const label = qs('p', preloader);

    const tl = gsap.timeline({
      onComplete: () => preloader.remove(),
    });

    tl.from(mark, { scale: 0.6, opacity: 0, duration: 0.5, ease: 'back.out(1.6)' })
      .fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'power2.inOut' }, '-=0.2')
      .to(label, { opacity: 0, y: -6, duration: 0.25 }, '-=0.1')
      .to(preloader, { opacity: 0, duration: 0.5, ease: 'power2.inOut' }, '+=0.1');
  }

  /* ---------- Hero entrance ---------- */
  function initHero() {
    const items = qsa('[data-hero]');
    if (!items.length) return;

    if (reduced) {
      gsap.set(items, { opacity: 1, y: 0 });
      return;
    }

    gsap.set(items, { opacity: 1 });
    gsap.from(items, {
      y: 26,
      opacity: 0,
      duration: 0.8,
      ease: 'power3.out',
      stagger: 0.09,
      delay: 1.55, // menunggu preloader selesai
    });

    // Parallax halus pada glow hero
    if (ScrollTrigger) {
      gsap.to('.hero-glow-1', {
        yPercent: 30,
        ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
      });
      gsap.to('.hero-glow-2', {
        yPercent: -24,
        ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
      });
    }
  }

  /* ---------- Reveal on scroll ---------- */
  function initReveal() {
    const cards = qsa('[data-reveal]');
    if (!cards.length) return;

    if (reduced || !ScrollTrigger) {
      gsap.set(cards, { opacity: 1, y: 0 });
      return;
    }

    ScrollTrigger.batch(cards, {
      start: 'top 88%',
      once: true,
      onEnter: (batch) => gsap.fromTo(batch,
        { opacity: 0, y: 22 },
        { opacity: 1, y: 0, duration: 0.65, ease: 'power3.out', stagger: 0.08, overwrite: true }),
    });
  }

  /* ---------- Stats counters ---------- */
  function initCounters() {
    qsa('[data-count]').forEach((el) => {
      const target = parseFloat(el.dataset.count || '0');
      const options = {
        decimals: parseInt(el.dataset.decimals || '0', 10),
        prefix: el.dataset.prefix || '',
        suffix: el.dataset.suffix || '',
        duration: 1.4,
      };

      if (reduced || !ScrollTrigger) {
        animateNumber(el, target, options);
        return;
      }

      ScrollTrigger.create({
        trigger: el,
        start: 'top 92%',
        once: true,
        onEnter: () => animateNumber(el, target, options),
      });
    });
  }

  /* ---------- Meters & stacked budget ---------- */
  function initMeters() {
    qsa('[data-fill]').forEach((el) => {
      const pct = parseFloat(el.dataset.fill || '0');

      if (reduced || !ScrollTrigger) {
        el.style.width = `${pct}%`;
        return;
      }

      gsap.fromTo(el, { width: '0%' }, {
        width: `${pct}%`,
        duration: 1.1,
        ease: 'power2.out',
        scrollTrigger: { trigger: el, start: 'top 94%', once: true },
      });
    });

    qsa('[data-seg]').forEach((el) => {
      const pct = parseFloat(el.dataset.seg || '0');
      if (reduced || !ScrollTrigger) {
        el.style.width = `${pct}%`;
        return;
      }
      gsap.fromTo(el, { width: '0%' }, {
        width: `${pct}%`,
        duration: 1,
        ease: 'power2.out',
        scrollTrigger: { trigger: el.parentElement, start: 'top 92%', once: true },
      });
    });
  }

  /* ---------- Timeline pulse ---------- */
  function initTimeline() {
    const nodes = qsa('[data-tl]');
    if (!nodes.length) return;

    if (reduced || !ScrollTrigger) return;

    gsap.from(nodes, {
      x: -18,
      opacity: 0,
      duration: 0.5,
      ease: 'power2.out',
      stagger: 0.09,
      scrollTrigger: { trigger: '.timeline', start: 'top 88%', once: true },
    });

    const activeNode = qs('.tl.active .tl-node');
    if (activeNode) {
      gsap.to(activeNode, {
        scale: 1.12,
        boxShadow: '0 0 0 6px rgba(22, 163, 106, .14)',
        duration: 1.1,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      });
    }
  }

  /* ---------- Agent log rotation ---------- */
  function initAgentLog() {
    const el = qs('#agent-log-text');
    if (!el || reduced) return;

    const messages = [
      'Budget Optimization Agent membandingkan harga 3 supplier…',
      'Cost Estimation Agent menghitung kuantitas beton & besi…',
      'House Planning Agent memanggil generateLayout() → 3 alternatif.',
      'Quality Assurance Agent menunggu approval manusia.',
    ];
    let index = 0;

    setInterval(() => {
      index = (index + 1) % messages.length;
      gsap.to(el, {
        opacity: 0,
        y: -4,
        duration: 0.2,
        onComplete: () => {
          el.textContent = messages[index];
          gsap.fromTo(el, { opacity: 0, y: 4 }, { opacity: 1, y: 0, duration: 0.25 });
        },
      });
    }, 4200);
  }

  /* ---------- Wizard ---------- */
  function initWizard() {
    const form = qs('#wizard-form');
    if (!form) return;

    const panels = qsa('[data-wpanel]', form);
    const dots = qsa('[data-wdot]');
    const back = qs('#wizard-back');
    const next = qs('#wizard-next');
    const hint = qs('#wizard-hint');
    let step = 0;

    const total = panels.length;

    function paint() {
      dots.forEach((dot, i) => {
        dot.classList.toggle('active', i === step);
        dot.classList.toggle('done', i < step);
      });
      back.disabled = step === 0;
      next.innerHTML = step === total - 1
        ? 'Buat proyek <svg class="icon"><use href="#i-check"/></svg>'
        : 'Lanjut <svg class="icon"><use href="#i-chev-right"/></svg>';
      hint.textContent = `Langkah ${step + 1} dari ${total}`;
    }

    function show(nextStep) {
      const current = panels[step];
      const incoming = panels[nextStep];

      const commit = () => {
        current.classList.remove('active');
        current.style.display = 'none';
        incoming.classList.add('active');
        incoming.style.display = 'block';
        step = nextStep;
        paint();

        if (!reduced) {
          gsap.fromTo(incoming, { opacity: 0, x: 24 }, {
            opacity: 1, x: 0, duration: 0.4, ease: 'power2.out',
          });
        }
      };

      if (reduced) {
        commit();
        return;
      }

      gsap.to(current, {
        opacity: 0,
        x: -24,
        duration: 0.2,
        ease: 'power2.in',
        onComplete: commit,
      });
    }

    next.addEventListener('click', () => {
      if (step < total - 1) {
        show(step + 1);
        return;
      }
      // Submit (simulasi)
      next.disabled = true;
      const original = next.innerHTML;
      next.innerHTML = 'Memproses…';
      setTimeout(() => {
        toast('Proyek dibuat. 4 agen AI mulai menganalisis lahanmu.', 'success');
        next.disabled = false;
        next.innerHTML = original;
      }, 1100);
    });

    back.addEventListener('click', () => {
      if (step > 0) show(step - 1);
    });

    paint();
  }

  /* ---------- Approval modal ---------- */
  function initModal() {
    const modal = qs('#approval-modal');
    if (!modal) return;

    const card = qs('.modal-card', modal);
    const backdrop = qs('.modal-backdrop', modal);
    let isOpen = false;

    function open() {
      if (isOpen) return;
      isOpen = true;
      modal.hidden = false;
      document.body.style.overflow = 'hidden';

      if (reduced) return;
      gsap.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: 0.25 });
      gsap.fromTo(card, { opacity: 0, y: 24, scale: 0.97 }, {
        opacity: 1, y: 0, scale: 1, duration: 0.35, ease: 'back.out(1.4)',
      });
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      document.body.style.overflow = '';

      if (reduced) {
        modal.hidden = true;
        return;
      }

      gsap.to(card, {
        opacity: 0, y: 16, scale: 0.98, duration: 0.2, ease: 'power2.in',
        onComplete: () => { modal.hidden = true; },
      });
      gsap.to(backdrop, { opacity: 0, duration: 0.2 });
    }

    qsa('[data-open-approval]').forEach((btn) => btn.addEventListener('click', open));
    qsa('[data-close-approval]').forEach((btn) => btn.addEventListener('click', close));

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close();
    });

    qs('#approval-submit').addEventListener('click', () => {
      const selected = qs('input[name="approval"]:checked', modal);
      const value = selected ? selected.value : 'approve';
      const messages = {
        approve: 'Approval diterima. Agen melanjutkan dengan 2 modifikasi.',
        engineer: 'Permintaan review engineer dikirim. Alur ditahan sementara.',
        reject: 'Keputusan ditolak. Proyek tetap di tahap Quality Assurance.',
      };
      toast(messages[value], value === 'reject' ? 'warn' : 'success');
      close();
    });
  }

  /* ---------- Form, chips, utilities ---------- */
  function initInteractions() {
    // Hero prompt
    const heroForm = qs('#hero-form');
    if (heroForm) {
      heroForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const input = qs('#hero-prompt');
        const value = (input.value || '').trim();
        if (!value) {
          toast('Tulis dulu kebutuhan lahanmu.', 'warn');
          input.focus();
          return;
        }
        const button = qs('button[type="submit"]', heroForm);
        const original = button.innerHTML;
        button.disabled = true;
        button.textContent = 'Menganalisis…';
        setTimeout(() => {
          toast(`Analisis dimulai: “${value.slice(0, 48)}${value.length > 48 ? '…' : ''}”`, 'success');
          button.disabled = false;
          button.innerHTML = original;
        }, 900);
      });
    }

    // Chip mengisi prompt
    qsa('[data-prompt]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const input = qs('#hero-prompt');
        if (!input) return;
        input.value = chip.dataset.prompt;
        input.focus();
        if (!reduced) gsap.fromTo(input, { scale: 0.98 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' });
      });
    });

    // Tombol toast
    qsa('[data-toast]').forEach((btn) => {
      btn.addEventListener('click', () => toast(btn.dataset.toast));
    });

    // Tombol scroll
    qsa('[data-scroll-to]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.scrollTo);
        if (target) target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      });
    });

    // Tutup drawer mobile saat nav dipilih
    qsa('.nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        qsa('.nav-item').forEach((link) => link.classList.remove('active'));
        item.classList.add('active');
        const toggle = qs('#nav-toggle');
        if (toggle) toggle.checked = false;
      });
    });
  }

  /* ---------- Boot ---------- */
  function boot() {
    initPreloader();
    initHero();
    initReveal();
    initCounters();
    initMeters();
    initTimeline();
    initAgentLog();
    initWizard();
    initModal();
    initInteractions();

    if (ScrollTrigger) {
      // Segarkan setelah font/layout stabil.
      setTimeout(() => ScrollTrigger.refresh(), 400);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);

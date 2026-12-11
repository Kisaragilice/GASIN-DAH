/* =========================================================
   Rumah Tumbuh AI — animations.js
   GSAP + ScrollTrigger untuk elemen statis (preloader, hero,
   reveal kartu). Konten dinamis dianimasikan lewat CSS
   transition agar aman saat data API dirender ulang.
   ========================================================= */
(function (global) {
  'use strict';

  const { qs, qsa, prefersReducedMotion } = global.RT;
  const gsap = global.gsap;
  const reduced = prefersReducedMotion();

  if (!gsap) {
    // Fallback: pastikan semua konten terlihat tanpa GSAP.
    document.documentElement.classList.add('no-gsap');
    qsa('[data-reveal], [data-hero]').forEach((el) => {
      el.style.opacity = '1';
      el.style.transform = 'none';
    });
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

    const tl = gsap.timeline({ onComplete: () => preloader.remove() });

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
      delay: 1.55,
    });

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

  /* ---------- Reveal on scroll (kartu statis) ---------- */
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

  /* ---------- Boot ---------- */
  function boot() {
    initPreloader();
    initHero();
    initReveal();

    if (ScrollTrigger) {
      setTimeout(() => ScrollTrigger.refresh(), 500);
      // Data API dapat mengubah tinggi halaman.
      global.addEventListener('load', () => ScrollTrigger.refresh());
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window);

import { formatNumber, prefersReducedMotion, qs, qsa } from './utils.js';

/**
 * Animasi GSAP.
 *
 * Prinsip performa:
 * - Hanya `transform` dan `opacity` yang dianimasikan; tidak ada width/height.
 * - Satu `gsap.context` per halaman, di-revert saat rute berubah.
 * - ScrollTrigger dibuat di dalam context agar ikut dibersihkan.
 * - Parallax hanya aktif di desktop; mobile memakai reveal ringan.
 * - `prefers-reduced-motion` mematikan animasi dan langsung menampilkan konten.
 */

let context: GsapContext | null = null;
let counterTweens: Array<{ kill(): void }> = [];

function gsap(): Window['gsap'] {
  return window.gsap;
}

function scrollTrigger(): Window['ScrollTrigger'] {
  return window.ScrollTrigger;
}

function reduceMotion(): boolean {
  return prefersReducedMotion();
}

function isMobileViewport(): boolean {
  return window.matchMedia('(max-width: 760px)').matches;
}

export function cleanupAnimations(): void {
  counterTweens.forEach((tween) => tween.kill());
  counterTweens = [];
  if (context) {
    context.revert();
    context = null;
  }
}

/** Animasi masuk halaman workspace. */
export function animatePage(view: HTMLElement): void {
  cleanupAnimations();
  const engine = gsap();
  const items = qsa<HTMLElement>('[data-anim]', view);
  if (!engine || reduceMotion() || !items.length) {
    items.forEach((item) => item.style.removeProperty('opacity'));
    return;
  }

  context = engine.context(() => {
    engine.from(items, {
      opacity: 0,
      y: 18,
      duration: 0.5,
      ease: 'power3.out',
      stagger: 0.06,
      clearProps: 'opacity,transform',
    });
  }, view);
}

/**
 * Animasi landing: entrance hero, reveal per section, parrallax ringan, dan
 * counter fakta. Semua trigger berada dalam satu context agar bersih saat
 * pengguna menekan logo dan kembali ke workspace.
 */
export function animateLanding(view: HTMLElement): void {
  cleanupAnimations();
  const engine = gsap();
  if (!engine || reduceMotion()) {
    return;
  }

  const triggers = scrollTrigger();
  const mobile = isMobileViewport();

  context = engine.context(() => {
    const heroTimeline = engine.timeline({ defaults: { ease: 'power3.out' } });
    const eyebrow = qs<HTMLElement>('[data-hero="eyebrow"]', view);
    const lines = qsa<HTMLElement>('[data-hero="line"] > span', view);
    const lead = qs<HTMLElement>('[data-hero="lead"]', view);
    const actions = qs<HTMLElement>('[data-hero="actions"]', view);
    const facts = qs<HTMLElement>('[data-hero="facts"]', view);
    const blueprint = qs<HTMLElement>('.land-blueprint', view);
    const chainNodes = qsa<HTMLElement>('[data-chain="node"]', view);
    const gate = qs<HTMLElement>('[data-chain="gate"]', view);

    if (eyebrow) heroTimeline.from(eyebrow, { opacity: 0, y: 12, duration: 0.4 });
    if (lines.length) {
      heroTimeline.from(lines, {
        yPercent: 115,
        duration: 0.9,
        stagger: 0.09,
        ease: 'power4.out',
      }, '-=0.15');
    }
    if (lead) heroTimeline.from(lead, { opacity: 0, y: 16, duration: 0.55 }, '-=0.5');
    if (actions) heroTimeline.from(actions, { opacity: 0, y: 14, duration: 0.5 }, '-=0.35');
    if (facts) heroTimeline.from(facts, { opacity: 0, y: 12, duration: 0.5 }, '-=0.25');
    if (blueprint) {
      heroTimeline.from(blueprint, {
        opacity: 0,
        y: 26,
        scale: 0.985,
        duration: 0.75,
      }, '-=0.85');
    }
    if (chainNodes.length) {
      heroTimeline.from(chainNodes, {
        opacity: 0,
        x: -12,
        duration: 0.45,
        stagger: 0.09,
      }, '-=0.45');
    }
    if (gate) heroTimeline.from(gate, { opacity: 0, y: 10, duration: 0.4 }, '-=0.2');

    // Reveal per kelompok agar stagger hanya berlaku di dalam satu grid/section.
    if (triggers) {
      const groups = new Map<Element, HTMLElement[]>();
      qsa<HTMLElement>('.land-reveal', view).forEach((element) => {
        const key = element.parentElement ?? view;
        const bucket = groups.get(key) ?? [];
        bucket.push(element);
        groups.set(key, bucket);
      });

      groups.forEach((elements) => {
        const trigger = elements[0];
        if (!trigger) return;
        engine.from(elements, {
          opacity: 0,
          y: mobile ? 16 : 26,
          duration: mobile ? 0.45 : 0.6,
          stagger: mobile ? 0.04 : 0.075,
          ease: 'power2.out',
          scrollTrigger: {
            trigger,
            start: mobile ? 'top 92%' : 'top 88%',
            once: true,
          },
        });
      });

      // Parallax dekoratif: transform saja, hanya desktop, tidak menyentuh layout.
      if (!mobile && blueprint) {
        engine.to('[data-parallax="blueprint"]', {
          yPercent: -3.5,
          ease: 'none',
          scrollTrigger: {
            trigger: blueprint,
            start: 'top bottom',
            end: 'bottom top',
            scrub: 0.6,
          },
        });
      }
    }
  }, view);

  animateCounters(view);
}

/** Counter angka untuk fakta landing atau metrik dashboard. */
export function animateCounters(view: HTMLElement): void {
  const engine = gsap();
  const nodes = qsa<HTMLElement>('[data-count-to]', view);
  if (!nodes.length) return;

  nodes.forEach((node) => {
    const target = Number(node.dataset.countTo) || 0;
    const decimals = Number(node.dataset.countDecimals) || 0;
    const prefix = node.dataset.countPrefix ?? '';
    const suffix = node.dataset.countSuffix ?? '';
    const render = (value: number): void => {
      node.textContent = `${prefix}${formatNumber(value, decimals)}${suffix}`;
    };

    if (!engine || reduceMotion()) {
      render(target);
      return;
    }
    const state = { value: 0 };
    const tween = engine.to(state, {
      value: target,
      duration: 0.9,
      ease: 'power2.out',
      onUpdate: () => render(state.value),
      onComplete: () => render(target),
    });
    counterTweens.push(tween);
  });
}

export function flashElement(node: Element | null): void {
  const engine = gsap();
  if (!node || !engine || reduceMotion()) return;
  engine.fromTo(node, { opacity: 0.35 }, { opacity: 1, duration: 0.4, ease: 'power2.out' });
}

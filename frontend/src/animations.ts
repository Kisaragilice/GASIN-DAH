import { formatNumber, prefersReducedMotion, qsa } from './utils.js';

/**
 * GSAP hanya untuk animasi masuk halaman dan angka statistik. Setiap context
 * di-revert saat pindah halaman agar tidak ada tween/ScrollTrigger yang bocor.
 */

let context: GsapContext | null = null;
let counterTweens: Array<{ kill(): void }> = [];

function gsap(): Window['gsap'] {
  return window.gsap;
}

export function cleanupAnimations(): void {
  counterTweens.forEach((tween) => tween.kill());
  counterTweens = [];
  if (context) {
    context.revert();
    context = null;
  }
}

export function animatePage(view: HTMLElement): void {
  cleanupAnimations();
  const engine = gsap();
  const items = qsa<HTMLElement>('[data-anim]', view);
  if (!engine || prefersReducedMotion()) {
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

    if (!engine || prefersReducedMotion()) {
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
  if (!node || !engine || prefersReducedMotion()) return;
  engine.fromTo(node, { opacity: 0.35 }, { opacity: 1, duration: 0.4, ease: 'power2.out' });
}

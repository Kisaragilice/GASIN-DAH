import { formatNumber, prefersReducedMotion, qs, qsa } from './utils.js';
import { onRouteCleanup } from './lifecycle.js';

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
let sceneContext: GsapContext | null = null;
let counterTweens: Array<{ kill(): void }> = [];

/** Handle scene 3D landing; di-dispose saat rute berubah. */
export interface LandingSceneHandle {
  dispose(): void;
}

function gsap(): Window['gsap'] {
  return window.gsap;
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
  // Scene 3D punya context GSAP sendiri (ScrollTrigger pin); wajib di-revert
  // terpisah agar pin/trigger tidak bocor setelah pindah rute.
  if (sceneContext) {
    sceneContext.revert();
    sceneContext = null;
  }
}

/**
 * Scene 3D landing: dipasang di dalam sticky container dan di-drive oleh
 * ScrollTrigger scrub. Tiga alasan dipisah dari `animateLanding`:
 * 1. Modul Three.js di-impor dinamis di sini, bukan di bundle utama.
 * 2. Scene butuh `update(progress)` per scrub, bukan sekadar animasi sekali.
 * 3. Dispose GPU harus dijamin lewat registry cleanup rute.
 *
 * Mengembalikan handle berisi `dispose()`; juga terdaftar di `onRouteCleanup`
 * sehingga pindah rute otomatis melepas WebGL context.
 */
export async function animateLandingScene(view: HTMLElement): Promise<LandingSceneHandle> {
  const noop: LandingSceneHandle = { dispose() {} };
  // Pin & scroll-scrub aktif di desktop dan mobile; hanya reduced-motion yang
  // memakai kartu statis (fallback tombol geser di `mountStaticScene`).
  if (prefersReducedMotion()) {
    return noop;
  }
  const engine = window.gsap;
  const triggers = window.ScrollTrigger;
  const host = qs<HTMLElement>('#land3d-host', view);
  const stageHost = qs<HTMLElement>('#land-scene-stage', view);
  if (!engine || !triggers || !host || !stageHost) return noop;
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  // Mobile memakai sticky native + progres rAF: tidak ada pin `position: fixed`
  // atau Refresh ScrollTrigger saat address bar berubah, sehingga kanvas WebGL
  // tidak berkedip saat digulir. Desktop tetap memakai ScrollTrigger scrub.
  if (!mobile && typeof triggers.config === 'function') {
    triggers.config({ ignoreMobileResize: true });
  }

  let disposed = false;
  let handle: LandingSceneHandle | null = null;
  // Progres terakhir selalu disimpan agar scene yang selesai dimuat belakangan
  // (mis. halaman di-refresh di tengah) langsung berada di tahap yang benar.
  let latestProgress = 0;
  let mobileFrame: number | null = null;
  // Daftarkan SEBELUM await import: bila pengguna pindah rute saat modul Three
  // masih diunduh, cleanup menandai disposed dan modul tidak akan membuat scene
  // di DOM yang sudah dibuang (sebelumnya bisa bocor WebGL context).
  onRouteCleanup(() => {
    disposed = true;
    handle?.dispose();
    if (mobileFrame !== null) {
      cancelAnimationFrame(mobileFrame);
      mobileFrame = null;
    }
  });

  // Re-kirim scrub sesuai posisi scroll awal (mis. halaman di-refresh di tengah).
  const section = stageHost.closest<HTMLElement>('.land-scene-section') ?? stageHost;
  const stageItems = Array.from(stageHost.querySelectorAll<HTMLElement>('[data-scene-stage]'));
  let activeIndex = -1;
  let scene: (LandingSceneHandle & { update(progress: number, immediate?: boolean): void }) | null = null;
  const setActive = (progress: number, immediate = false): void => {
    latestProgress = progress;
    let nextIndex = 0;
    stageItems.forEach((item, index) => {
      const from = Number(item.dataset.from ?? 0);
      if (progress >= from) nextIndex = index;
    });
    // Hanya sentuh DOM saat tahap berubah; scroll per frame tidak perlu
    // memicu mutasi atribut berulang.
    if (nextIndex !== activeIndex) {
      activeIndex = nextIndex;
      stageItems.forEach((item, index) => {
        if (index === nextIndex) item.setAttribute('data-active', '');
        else item.removeAttribute('data-active');
      });
    }
    scene?.update(progress, immediate);
  };

  // Tandai batas tiap tahap untuk sinkronisasi teks (dipakai setActive).
  stageItems.forEach((item, index) => {
    item.dataset.from = String(index / Math.max(1, stageItems.length));
  });

  if (mobile) {
    section.classList.add('is-sticky-scene');
    const onScroll = (): void => {
      if (mobileFrame !== null || disposed) return;
      mobileFrame = requestAnimationFrame(() => {
        mobileFrame = null;
        if (disposed) return;
        const rect = section.getBoundingClientRect();
        const distance = Math.max(1, section.offsetHeight - window.innerHeight);
        const progress = Math.max(0, Math.min(1, -rect.top / distance));
        setActive(progress, true);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onRouteCleanup(() => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    });
    onScroll();
  } else {
    setActive(0);
  }

  const { LandingScene } = await import('./components/landing-scene.js');
  if (disposed) {
    // Rute sudah berubah saat import selesai — jangan buat scene.
    return noop;
  }

  const instance = new LandingScene(host, () => instance.update(latestProgress, mobile));
  scene = instance;
  handle = {
    dispose() {
      disposed = true;
      instance.dispose();
    },
  };

  if (!mobile) {
    sceneContext = engine.context(() => {
      const proxy = { value: 0 };
      engine.to(proxy, {
        value: 1,
        ease: 'none',
        onUpdate: () => setActive(proxy.value),
        scrollTrigger: {
          trigger: section,
          start: 'top top',
          end: '+=180%',
          scrub: 0.25,
          pin: '.land-scene-sticky',
          pinSpacing: true,
        },
      });
    }, view);
  }

  return handle;
}

/**
 * Statistik statis untuk viewport sempit: canvas statis (satu render) +
 * tombol geser antar tahap. Dipasang sebagai fallback `animateLandingScene`.
 */
export function mountStaticScene(view: HTMLElement): void {
  const host = qs<HTMLElement>('#land3d-host', view);
  const stageHost = qs<HTMLElement>('#land-scene-stage', view);
  if (!host || !stageHost) return;

  // Mode statis: host mengisi area kartu, bukan full-bleed. Sembunyikan petunjuk
  // "gulir" karena scene tidak di-drive oleh scroll di viewport sempit.
  host.classList.add('land3d-host-static');
  host.closest('.land-scene-section')?.classList.add('is-static');

  const stageItems = Array.from(stageHost.querySelectorAll<HTMLElement>('[data-scene-stage]'));
  let active = 0;
  // Progres 0 untuk "Lahan", 0,25 "Lantai 1", 0,5 "Lantai 2", 0,75 "Lantai 3".
  // Tahap bangunan di `landing-scene.ts` dipetakan tepat ke nilai ini sehingga
  // setiap tombol menampilkan jumlah lantai yang sesuai.
  const progressFor = (index: number): number => index / Math.max(1, stageItems.length);
  let scene: { dispose(): void; update(progress: number): void } | null = null;
  let disposed = false;
  const render = (): void => {
    stageItems.forEach((item, index) => {
      if (index === active) item.setAttribute('data-active', '');
      else item.removeAttribute('data-active');
    });
    scene?.update(progressFor(active));
  };
  // Di-dispose saat rute berubah; juga aman bila rute berpindah sebelum modul
  // Three selesai diunduh.
  onRouteCleanup(() => {
    disposed = true;
    scene?.dispose();
  });
  void import('./components/landing-scene.js')
    .then(({ LandingScene }) => {
      if (disposed) return;
      const instance = new LandingScene(host, render);
      scene = instance;
      render();
    })
    .catch(() => {
      // Fallback 2D sudah ditangani di dalam LandingScene; jangan sampai
      // promise yang gagal membuat sisa halaman berhenti bekerja.
    });
  render();

  const arrows = qs<HTMLElement>('.land-scene-arrows', view);
  if (!arrows) return;
  arrows.hidden = false;
  arrows.querySelector<HTMLButtonElement>('[data-scene-prev]')?.addEventListener('click', () => {
    active = (active - 1 + stageItems.length) % stageItems.length;
    render();
  });
  arrows.querySelector<HTMLButtonElement>('[data-scene-next]')?.addEventListener('click', () => {
    active = (active + 1) % stageItems.length;
    render();
  });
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
 * Animasi landing: entrance hero, reveal per kelompok saat masuk layar, dan
 * parallax ringan desktop. Reveal memakai IntersectionObserver + satu GSAP
 * tween per kelompok; scroll hanya memakai satu listener rAF untuk progress
 * header dan parallax, sehingga tidak ada puluhan ScrollTrigger yang harus
 * dihitung ulang di setiap frame.
 */
export function animateLanding(view: HTMLElement): void {
  cleanupAnimations();
  const engine = gsap();
  if (!engine || reduceMotion()) {
    return;
  }

  const mobile = isMobileViewport();
  const progressBar = qs<HTMLElement>('[data-land-progress]', view);
  const header = qs<HTMLElement>('[data-land-header]', view);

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

    if (eyebrow) heroTimeline.from(eyebrow, { opacity: 0, y: 10, duration: 0.32 });
    if (lines.length) {
      heroTimeline.from(lines, {
        yPercent: 110,
        duration: 0.72,
        stagger: 0.07,
        ease: 'power4.out',
      }, '-=0.1');
    }
    if (lead) heroTimeline.from(lead, { opacity: 0, y: 12, duration: 0.42 }, '-=0.42');
    if (actions) heroTimeline.from(actions, { opacity: 0, y: 10, duration: 0.38 }, '-=0.3');
    if (facts) heroTimeline.from(facts, { opacity: 0, y: 10, duration: 0.38 }, '-=0.24');
    if (blueprint) {
      heroTimeline.from(blueprint, {
        opacity: 0,
        y: 20,
        scale: 0.99,
        duration: 0.62,
      }, '-=0.72');
    }
    if (chainNodes.length) {
      heroTimeline.from(chainNodes, {
        opacity: 0,
        x: -10,
        duration: 0.36,
        stagger: 0.07,
      }, '-=0.42');
    }
    if (gate) heroTimeline.from(gate, { opacity: 0, y: 8, duration: 0.32 }, '-=0.18');
  }, view);

  // Reveal ringan: hanya elemen yang terlihat yang dianimasikan, sekali saja.
  const revealGroups = new Map<Element, HTMLElement[]>();
  qsa<HTMLElement>('.land-reveal', view).forEach((element) => {
    const key = element.parentElement ?? view;
    const bucket = revealGroups.get(key) ?? [];
    bucket.push(element);
    revealGroups.set(key, bucket);
  });

  const reveal = (elements: HTMLElement[]): void => {
    context?.add(() => {
      engine.from(elements, {
        opacity: 0,
        y: mobile ? 14 : 22,
        scale: mobile ? 1 : 0.99,
        duration: mobile ? 0.4 : 0.55,
        stagger: mobile ? 0.04 : 0.07,
        ease: 'power3.out',
        clearProps: 'opacity,transform',
      });
    });
  };

  if (revealGroups.size && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const elements = revealGroups.get(entry.target);
        observer.unobserve(entry.target);
        if (elements?.length) reveal(elements);
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.08 });
    revealGroups.forEach((_elements, key) => observer.observe(key));
    onRouteCleanup(() => observer.disconnect());
  } else {
    revealGroups.forEach((elements) => reveal(elements));
  }

  // Satu listener scroll ter-throttle rAF: progress bar, status header, dan
  // parallax transform. Tidak memicu layout read berulang di setiap frame.
  if (progressBar || header || !mobile) {
    // Parallax hanya pada panel blueprint hero; kartu di bawah sudah punya
    // tilt pointer dan tidak perlu transform tambahan saat scroll.
    const scrollParallax = !mobile
      ? qsa<HTMLElement>('[data-parallax="blueprint"]', view).map((element) => ({
        element,
        speed: 0.03,
      }))
      : [];
    let ticking = false;
    let lastScroll = -1;
    const update = (): void => {
      ticking = false;
      const y = window.scrollY || 0;
      if (progressBar) {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        progressBar.style.transform = `scaleX(${Math.max(0, Math.min(1, y / max)).toFixed(4)})`;
      }
      if (header) header.classList.toggle('is-scrolled', y > 12);
      // Parallax hanya saat elemen dekat viewport; transform ringan tanpa scrub.
      if (Math.abs(y - lastScroll) > 2) {
        lastScroll = y;
        scrollParallax.forEach(({ element, speed }) => {
          const top = element.getBoundingClientRect().top;
          if (top > window.innerHeight + 120 || top + element.offsetHeight < -120) return;
          const offset = (top + element.offsetHeight / 2 - window.innerHeight / 2) * -speed;
          element.style.transform = `translate3d(0, ${offset.toFixed(1)}px, 0)`;
        });
      }
    };
    const onScroll = (): void => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onRouteCleanup(() => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    });
    update();
  }

  // Interaksi tilt kartu (hanya perangkat dengan hover + pointer halus).
  if (!mobile && typeof engine.quickTo === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    qsa<HTMLElement>('[data-tilt]', view).forEach((card) => {
      engine.set(card, { transformPerspective: 900 });
      const rotateX = engine.quickTo(card, 'rotationX', { duration: 0.45, ease: 'power2.out' });
      const rotateY = engine.quickTo(card, 'rotationY', { duration: 0.45, ease: 'power2.out' });
      const lift = engine.quickTo(card, 'y', { duration: 0.35, ease: 'power2.out' });
      card.addEventListener('pointermove', (event) => {
        const rect = card.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const px = (event.clientX - rect.left) / rect.width - 0.5;
        const py = (event.clientY - rect.top) / rect.height - 0.5;
        rotateY(px * 5);
        rotateX(-py * 4);
        lift(-4);
      });
      card.addEventListener('pointerleave', () => {
        rotateX(0);
        rotateY(0);
        lift(0);
      });
    });
  }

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

/* =========================================================
   Rumah Tumbuh AI — utils.js
   Helper kecil: query, format, toast, angka animasi, queue.
   ========================================================= */
(function (global) {
  'use strict';

  const RT = global.RT || {};

  const qs = (selector, scope = document) => scope.querySelector(selector);
  const qsa = (selector, scope = document) => Array.from(scope.querySelectorAll(selector));

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  const prefersReducedMotion = () =>
    global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const formatNumber = (value, decimals = 0) =>
    Number(value).toLocaleString('id-ID', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });

  const on = (element, event, handler, options) => {
    if (!element) return () => {};
    element.addEventListener(event, handler, options);
    return () => element.removeEventListener(event, handler, options);
  };

  const debounce = (fn, wait = 150) => {
    let timer;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    };
  };

  /**
   * Animasi angka 0 → target. Memakai GSAP bila tersedia,
   * dengan fallback requestAnimationFrame.
   */
  const animateNumber = (element, target, options = {}) => {
    if (!element) return;
    const {
      decimals = 0,
      prefix = '',
      suffix = '',
      duration = 1.2,
      ease = 'power2.out',
      delay = 0,
    } = options;

    const render = (value) => {
      element.textContent = `${prefix}${formatNumber(value, decimals)}${suffix}`;
    };

    if (global.gsap && !prefersReducedMotion()) {
      const state = { value: 0 };
      global.gsap.to(state, {
        value: target,
        duration,
        ease,
        delay,
        onUpdate: () => render(state.value),
        onComplete: () => render(target),
      });
      return;
    }

    render(target);
  };

  /**
   * Queue animasi sederhana: menjalankan fungsi berurutan,
   * mendukung pause/resume/clear agar mudah dikontrol.
   */
  const createQueue = () => {
    const items = [];
    let running = false;
    let paused = false;

    const next = () => {
      if (paused || running) return;
      const job = items.shift();
      if (!job) return;
      running = true;
      Promise.resolve()
        .then(job)
        .catch((error) => console.error('[RT queue]', error))
        .finally(() => {
          running = false;
          next();
        });
    };

    return {
      add(job) {
        items.push(job);
        next();
        return this;
      },
      pause() { paused = true; return this; },
      resume() { paused = false; next(); return this; },
      clear() { items.length = 0; return this; },
      get size() { return items.length; },
    };
  };

  const toast = (message, type = 'info', timeout = 3200) => {
    const stack = qs('#toast-stack');
    if (!stack) return;

    const iconId = type === 'warn' ? '#i-alert' : type === 'success' ? '#i-check-circle' : '#i-sparkles';
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.innerHTML = `<svg class="icon"><use href="${iconId}"/></svg><span></span>`;
    node.querySelector('span').textContent = message;
    stack.appendChild(node);

    const remove = () => {
      if (global.gsap) {
        global.gsap.to(node, {
          opacity: 0, y: 10, duration: 0.25, ease: 'power2.in',
          onComplete: () => node.remove(),
        });
      } else {
        node.remove();
      }
    };

    if (global.gsap && !prefersReducedMotion()) {
      global.gsap.fromTo(node, { opacity: 0, y: 14, scale: 0.98 }, {
        opacity: 1, y: 0, scale: 1, duration: 0.35, ease: 'power3.out',
      });
    }

    setTimeout(remove, timeout);
  };

  Object.assign(RT, {
    qs, qsa, clamp, prefersReducedMotion, formatNumber,
    on, debounce, animateNumber, createQueue, toast,
  });

  global.RT = RT;
})(window);

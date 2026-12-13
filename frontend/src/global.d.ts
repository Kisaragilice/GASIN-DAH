/** Deklarasi minimal untuk GSAP yang dimuat sebagai script global (vendored). */

interface GsapContext {
  revert(): void;
}

interface GsapTimeline {
  from(target: unknown, vars: Record<string, unknown>): GsapTimeline;
  to(target: unknown, vars: Record<string, unknown>): GsapTimeline;
  fromTo(target: unknown, fromVars: Record<string, unknown>, toVars: Record<string, unknown>): GsapTimeline;
  kill(): void;
}

interface GsapStatic {
  set(target: unknown, vars: Record<string, unknown>): void;
  to(target: unknown, vars: Record<string, unknown>): { kill(): void };
  from(target: unknown, vars: Record<string, unknown>): { kill(): void };
  fromTo(target: unknown, fromVars: Record<string, unknown>, toVars: Record<string, unknown>): { kill(): void };
  timeline(vars?: Record<string, unknown>): GsapTimeline;
  context(fn: () => void, scope?: Element | null): GsapContext;
  registerPlugin(...plugins: unknown[]): void;
}

interface Window {
  gsap?: GsapStatic;
  ScrollTrigger?: unknown;
}

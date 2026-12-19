/** Deklarasi minimal untuk GSAP dan ScrollTrigger yang dimuat sebagai script global (vendored). */

interface GsapContext {
  revert(): void;
  add(fn: () => void): void;
}

interface GsapTimeline {
  from(target: unknown, vars: Record<string, unknown>, position?: number | string): GsapTimeline;
  to(target: unknown, vars: Record<string, unknown>, position?: number | string): GsapTimeline;
  fromTo(target: unknown, fromVars: Record<string, unknown>, toVars: Record<string, unknown>, position?: number | string): GsapTimeline;
  kill(): void;
}

interface GsapStatic {
  set(target: unknown, vars: Record<string, unknown>): void;
  to(target: unknown, vars: Record<string, unknown>): { kill(): void };
  from(target: unknown, vars: Record<string, unknown>): { kill(): void };
  fromTo(target: unknown, fromVars: Record<string, unknown>, toVars: Record<string, unknown>): { kill(): void };
  quickTo(target: unknown, property: string, vars: Record<string, unknown>): (value: number) => void;
  timeline(vars?: Record<string, unknown>): GsapTimeline;
  context(fn: () => void, scope?: Element | null): GsapContext;
  registerPlugin(...plugins: unknown[]): void;
}

interface GsapScrollTriggerInstance {
  kill(): void;
}

interface GsapScrollTriggerStatic {
  create(vars: Record<string, unknown>): GsapScrollTriggerInstance;
  refresh(soft?: boolean): void;
  getAll(): GsapScrollTriggerInstance[];
  config?(vars: Record<string, unknown>): void;
}

interface Window {
  gsap?: GsapStatic;
  ScrollTrigger?: GsapScrollTriggerStatic;
}

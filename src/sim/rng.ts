export type Rng = () => number;

/** Fast deterministic PRNG (mulberry32) with restorable internal state. */
export interface StatefulRng extends Rng {
  /** Current internal state; feed to rngFromState to resume the exact stream. */
  readonly state: number;
}

export function makeRng(seed: number): StatefulRng {
  let a = seed >>> 0;
  const fn = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as StatefulRng;
  Object.defineProperty(fn, 'state', { get: () => a });
  return fn;
}

/** Resume a mulberry32 stream from a previously captured state. */
export function rngFromState(state: number): StatefulRng {
  let a = state >>> 0;
  const fn = (() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }) as StatefulRng;
  Object.defineProperty(fn, 'state', { get: () => a });
  return fn;
}

export function randRange(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}

/** Approximately normal noise via Box-Muller (clamped to ±2.2σ). */
export function gauss(rng: Rng): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  const n = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return Math.max(-2.2, Math.min(2.2, n));
}

export function hashSeed(...parts: number[]): number {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    h ^= Math.floor(p * 1000) >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
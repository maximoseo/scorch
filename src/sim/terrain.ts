import type { ArenaId } from './arenas';
import { makeRng } from './rng';

export const WORLD = {
  w: 860,
  h: 640,
  /** Heightmap column width in world units. */
  step: 2,
  gravity: 300,
  /** Acceleration per unit of wind (wind is -12..12). */
  windAccel: 16,
  maxSpeed: 640,
} as const;

export interface Bridge {
  x0: number;
  x1: number;
  y: number;
  alive: boolean;
}

export interface LavaPool {
  x0: number;
  x1: number;
  /** Surface level of the lava; ground below it is molten. */
  level: number;
}

/** Smooth 1D value noise with cosine interpolation. */
function valueNoise(rng: () => number, n: number): Float32Array {
  const out = new Float32Array(n);
  let step = n;
  let amp = 1;
  let total = 0;
  for (let octave = 0; octave < 5; octave++) {
    const knots = Math.max(2, Math.ceil(n / step));
    const k = new Float32Array(knots);
    for (let i = 0; i < knots; i++) k[i] = rng() * 2 - 1;
    for (let i = 0; i < n; i++) {
      const t = (i / step) % 1;
      const idx = Math.floor(i / step) % knots;
      const a = k[idx]!;
      const b = k[(idx + 1) % knots]!;
      const s = (1 - Math.cos(t * Math.PI)) / 2;
      out[i] = out[i]! + (a + (b - a) * s) * amp;
    }
    total += amp;
    amp *= 0.52;
    step = Math.max(3, Math.floor(step / 2.05));
  }
  for (let i = 0; i < n; i++) out[i] = out[i]! / total;
  return out;
}

export class Terrain {
  readonly cols: number;
  readonly h: Float32Array;
  readonly arena: ArenaId;
  bridges: Bridge[] = [];
  loose = 0;
  looseOwner = -1; // Source of collapses while the last blast settles.
  readonly scorch: Float32Array;
  lava: LavaPool[] = [];

  private constructor(cols: number, h: Float32Array, arena: ArenaId) {
    this.cols = cols;
    this.scorch = new Float32Array(cols);
    this.h = h;
    this.arena = arena;
  }

  static generate(seed: number, arena: ArenaId = 'desert'): Terrain {
    const cols = Math.floor(WORLD.w / WORLD.step) + 1;
    const rng = makeRng(seed ^ 0x5bd1e995);
    const noise = valueNoise(rng, cols);
    const broad = valueNoise(rng, cols);
    const h = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const t = i / (cols - 1);
      const ridge = Math.pow(Math.abs(noise[i]!), 0.85) * (noise[i]! >= 0 ? 1 : -1);
      let base = 0.62 + broad[i]! * 0.16 + ridge * 0.2;
      if (arena === 'snow') base = 0.6 + broad[i]! * 0.12 + ridge * 0.12;
      if (arena === 'city') base = 0.68 + broad[i]! * 0.08 + ridge * 0.07;
      if (arena === 'volcano') base = 0.6 + broad[i]! * 0.2 + ridge * 0.22;
      const edge = Math.min(1, Math.min(t, 1 - t) / 0.04);
      const shaped = 0.5 + (base - 0.5) * (0.55 + 0.45 * edge);
      h[i] = Math.max(120, Math.min(WORLD.h * 0.86, shaped * WORLD.h));
    }
    const terrain = new Terrain(cols, h, arena);

    if (arena === 'canyon') {
      // Carve two deep gaps and span each with a breakable bridge deck.
      const gaps = [
        { c: 0.3 + rng() * 0.08, w: 0.09 },
        { c: 0.66 + rng() * 0.08, w: 0.1 },
      ];
      for (const g of gaps) {
        const cx = g.c * WORLD.w;
        const half = (g.w * WORLD.w) / 2;
        const deckY = terrain.y(cx - half) * 0.5 + terrain.y(cx + half) * 0.5;
        for (let i = 0; i < cols; i++) {
          const x = i * WORLD.step;
          const d = Math.abs(x - cx);
          if (d < half) {
            const depth = Math.cos((d / half) * Math.PI * 0.5);
            h[i] = Math.min(WORLD.h - 8, h[i]! + depth * 210);
          }
        }
        terrain.bridges.push({ x0: cx - half - 14, x1: cx + half + 14, y: deckY, alive: true });
      }
    }

    if (arena === 'volcano') {
      // Lava fills the two lowest basins.
      const lows: Array<{ x: number; y: number }> = [];
      for (let i = 20; i < cols - 20; i += 10) {
        lows.push({ x: i * WORLD.step, y: h[i]! });
      }
      lows.sort((a, b) => b.y - a.y);
      const picked: number[] = [];
      for (const l of lows) {
        if (picked.every((p) => Math.abs(p - l.x) > 200)) picked.push(l.x);
        if (picked.length === 2) break;
      }
      for (const cx of picked) {
        const half = 55 + rng() * 25;
        const level = terrain.y(cx) - 6;
        terrain.lava.push({ x0: cx - half, x1: cx + half, level });
      }
    }
    return terrain;
  }

  /** Rebuild from serialized state (save/resume). */
  static fromData(cols: number, h: ArrayLike<number>, arena: ArenaId, bridges: Bridge[], lava: LavaPool[]): Terrain {
    const t = new Terrain(cols, Float32Array.from(h), arena);
    t.bridges = bridges.map((b) => ({ ...b }));
    t.lava = lava.map((l) => ({ ...l }));
    return t;
  }

  /** Effective surface y at world x: ground, or a live bridge deck above it. */
  y(x: number): number {
    const f = Math.max(0, Math.min(this.cols - 1, x / WORLD.step));
    const i = Math.floor(f);
    const j = Math.min(this.cols - 1, i + 1);
    const t = f - i;
    let y = this.h[i]! + (this.h[j]! - this.h[i]!) * t;
    for (const b of this.bridges) {
      if (b.alive && x >= b.x0 && x <= b.x1 && b.y < y) y = b.y;
    }
    return y;
  }

  /** Raw ground height ignoring bridges (used by rendering strata). */
  groundY(x: number): number {
    const f = Math.max(0, Math.min(this.cols - 1, x / WORLD.step));
    const i = Math.floor(f);
    const j = Math.min(this.cols - 1, i + 1);
    const t = f - i;
    return this.h[i]! + (this.h[j]! - this.h[i]!) * t;
  }

  /** Remove a circular chunk of terrain. Returns bridges broken by the blast. */
  carve(cx: number, cy: number, r: number): Bridge[] {
    const from = Math.max(0, Math.floor((cx - r) / WORLD.step));
    const to = Math.min(this.cols - 1, Math.ceil((cx + r) / WORLD.step));
    for (let i = from; i <= to; i++) {
      const dx = i * WORLD.step - cx;
      const d2 = r * r - dx * dx;
      if (d2 <= 0) continue;
      const depth = cy + Math.sqrt(d2);
      const lim = WORLD.h - 6;
      const target = Math.min(lim, depth);
      if (target > this.h[i]!) {
        this.h[i] = target;
        this.scorch[i] = 1;
        this.loose = 54;
      }
    }
    const broken: Bridge[] = [];
    for (const b of this.bridges) {
      if (!b.alive) continue;
      const overlap = cx + r > b.x0 && cx - r < b.x1;
      if (overlap && Math.abs(cy - b.y) < r * 1.25) {
        b.alive = false;
        broken.push(b);
      }
    }
    return broken;
  }

  /** Add a mound of earth (dirt bomb). */
  mound(cx: number, cy: number, r: number): void {
    const from = Math.max(0, Math.floor((cx - r) / WORLD.step));
    const to = Math.min(this.cols - 1, Math.ceil((cx + r) / WORLD.step));
    for (let i = from; i <= to; i++) {
      const dx = i * WORLD.step - cx;
      const d2 = r * r - dx * dx;
      if (d2 <= 0) continue;
      const top = cy - Math.sqrt(d2);
      const target = Math.max(110, top);
      if (target < this.h[i]!) {
        this.h[i] = target;
        this.scorch[i] = 0;
        this.loose = 54;
      }
    }
  }

  // Move half the excess to the lower neighbour in alternating directions.
  // Keep the rock faces below canyon bridges intact. Round any float32
  // surplus toward erosion, then shed residual unstable lips on the last tick.
  settle(): boolean {
    if (!this.loose) return false;
    this.loose--;
    const h = this.h, limit = WORLD.step * 0.75;
    for (let pass = 0; pass < 4; pass++) {
      const dir = pass % 2 ? -1 : 1;
      for (let i = dir > 0 ? 0 : this.cols - 1; i + dir >= 0 && i + dir < this.cols; i += dir) {
        const j = i + dir;
        const delta = h[i] - h[j];
        if (Math.abs(delta) <= limit) continue;
        if (this.bridges.length && this.bridges.some(b =>
          i * WORLD.step > b.x0 + 12 && i * WORLD.step < b.x1 - 12)) continue;
        if (!this.loose) {
          if (delta > limit) h[j] = h[i] - limit;
          continue;
        }
        const sum = h[i] + h[j];
        h[i] = (sum + Math.sign(delta) * limit) / 2;
        h[j] = sum - h[i];
        if (h[i] + h[j] < sum) h[j] += 0.000062;
      }
    }
    return true;
  }

  /** Approximate slope (dy/dx) at world x on the effective surface. */
  slope(x: number): number {
    return (this.y(x + 8) - this.y(x - 8)) / 16;
  }

  /** True when world x stands in a lava pool. */
  inLava(x: number): boolean {
    for (const l of this.lava) {
      if (x >= l.x0 && x <= l.x1 && this.groundY(x) >= l.level - 4) return true;
    }
    return false;
  }
}

/**
 * Reserve space for the remaining seats before placing each tank. Moving two
 * independent spawns to the same bridge end can otherwise stack their hulls.
 */
export function spawnPositions(count: number, terrain: Terrain, rng: () => number): number[] {
  const hazards = [...terrain.bridges, ...terrain.lava];
  const safe: number[] = [];
  for (let x = 40; x <= WORLD.w - 40; x += WORLD.step) {
    if (hazards.every(h => x < h.x0 - 32 || x > h.x1 + 32)) safe.push(x);
  }
  const ideals = Array.from({ length: count }, (_, i) =>
    70 + (WORLD.w - 140) * (i + 0.5) / count + (rng() - 0.5) * 90);
  for (let gap = 150; gap >= 80; gap -= 10) {
    const limits: number[] = [];
    for (let i = safe.length - 1; i >= 0 && limits.length < count; i--) {
      const x = safe[i]!;
      if (!limits.length || x <= limits[0]! - gap) limits.unshift(x);
    }
    if (limits.length < count) continue;
    let minX = 0;
    return ideals.map((ideal, i) => {
      let best = limits[i]!;
      for (const x of safe) {
        if (x >= minX && x <= limits[i]! && Math.abs(x - ideal) < Math.abs(best - ideal)) best = x;
      }
      minX = best + gap;
      return best;
    });
  }
  throw new Error('Arena cannot fit the requested tanks');
}

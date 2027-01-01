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

  private constructor(cols: number, h: Float32Array) {
    this.cols = cols;
    this.h = h;
  }

  static generate(seed: number): Terrain {
    const cols = Math.floor(WORLD.w / WORLD.step) + 1;
    const rng = makeRng(seed ^ 0x5bd1e995);
    const noise = valueNoise(rng, cols);
    // A second, lower-frequency sequence gives broad valleys and ridges.
    const broad = valueNoise(rng, cols);
    const h = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
      const t = i / (cols - 1);
      const ridge = Math.pow(Math.abs(noise[i]!), 0.85) * (noise[i]! >= 0 ? 1 : -1);
      const base = 0.62 + broad[i]! * 0.16 + ridge * 0.2;
      // Gentle rim at the very edges keeps tanks on the field.
      const edge = Math.min(1, Math.min(t, 1 - t) / 0.04);
      const shaped = 0.5 + (base - 0.5) * (0.55 + 0.45 * edge);
      h[i] = Math.max(120, Math.min(WORLD.h * 0.86, shaped * WORLD.h));
    }
    return new Terrain(cols, h);
  }

  /** Surface y at world x (linear interpolation between columns). */
  y(x: number): number {
    const f = Math.max(0, Math.min(this.cols - 1, x / WORLD.step));
    const i = Math.floor(f);
    const j = Math.min(this.cols - 1, i + 1);
    const t = f - i;
    return this.h[i]! + (this.h[j]! - this.h[i]!) * t;
  }

  /** Remove a circular chunk of terrain (crater). */
  carve(cx: number, cy: number, r: number): void {
    const from = Math.max(0, Math.floor((cx - r) / WORLD.step));
    const to = Math.min(this.cols - 1, Math.ceil((cx + r) / WORLD.step));
    for (let i = from; i <= to; i++) {
      const dx = i * WORLD.step - cx;
      const d2 = r * r - dx * dx;
      if (d2 <= 0) continue;
      const depth = cy + Math.sqrt(d2);
      const lim = WORLD.h - 6;
      const target = Math.min(lim, depth);
      if (target > this.h[i]!) this.h[i] = target;
    }
  }

  /** Add a mound of earth (used by tests / future weapons). */
  mound(cx: number, cy: number, r: number): void {
    const from = Math.max(0, Math.floor((cx - r) / WORLD.step));
    const to = Math.min(this.cols - 1, Math.ceil((cx + r) / WORLD.step));
    for (let i = from; i <= to; i++) {
      const dx = i * WORLD.step - cx;
      const d2 = r * r - dx * dx;
      if (d2 <= 0) continue;
      const top = cy - Math.sqrt(d2);
      const target = Math.max(110, top);
      if (target < this.h[i]!) this.h[i] = target;
    }
  }

  /** Approximate slope (dy/dx) at world x. */
  slope(x: number): number {
    return (this.y(x + 8) - this.y(x - 8)) / 16;
  }
}

/** Pick well-spaced starting x positions for the given count. */
export function spawnPositions(count: number, terrain: Terrain, rng: () => number): number[] {
  const positions: number[] = [];
  const margin = 70;
  for (let i = 0; i < count; i++) {
    let bestX = margin;
    let bestY = -1;
    for (let attempt = 0; attempt < 24; attempt++) {
      const x = margin + ((WORLD.w - margin * 2) * (i + 0.5)) / count + (rng() - 0.5) * 90;
      const cx = Math.max(margin, Math.min(WORLD.w - margin, x));
      const tooClose = positions.some((p) => Math.abs(p - cx) < 150);
      if (tooClose) continue;
      const y = terrain.y(cx);
      if (y < 560 && y > 200) {
        bestX = cx;
        bestY = y;
        break;
      }
    }
    positions.push(bestX);
    void bestY;
  }
  return positions;
}

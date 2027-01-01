import { WORLD } from './terrain';
import type { WeaponId } from './weapons';
import { WEAPONS } from './weapons';

export interface TankLike {
  x: number;
  y: number;
  facing: 1 | -1;
  angle: number;
  power: number;
}

export const DEG = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** World position where a shell leaves the barrel. */
export function barrelTip(t: TankLike, angle: number): { x: number; y: number } {
  const a = angle * DEG;
  const len = 34;
  return {
    x: t.x + t.facing * Math.cos(a) * len,
    y: t.y - 22 - Math.sin(a) * len,
  };
}

export function launchSpeed(power: number, weapon: WeaponId): number {
  return (clamp(power, 10, 100) / 100) * WORLD.maxSpeed * WEAPONS[weapon].speed;
}

export function launchVelocity(
  t: TankLike,
  angle: number,
  power: number,
  weapon: WeaponId,
): { x: number; y: number; vx: number; vy: number; speed: number } {
  const a = clamp(angle, 0, 90) * DEG;
  const speed = launchSpeed(power, weapon);
  const tip = barrelTip(t, clamp(angle, 0, 90));
  return {
    x: tip.x,
    y: tip.y,
    vx: t.facing * Math.cos(a) * speed,
    vy: -Math.sin(a) * speed,
    speed,
  };
}

const strikeOffsets = [-105, -35, 35, 105];
function strikeCenter(x: number) {
  const margin = 20 + strikeOffsets[3]!;
  return clamp(x, margin, WORLD.w - margin);
}

/** Centre a complete airstrike pattern on the projected landing point. */
export function predictImpactX(state: { terrain: { y(x: number): number }; wind: number }, t: TankLike): number {
  const a = clamp(t.angle, 0, 90) * DEG;
  const sp = launchSpeed(t.power, 'baby');
  const tip = barrelTip(t, t.angle);
  let x = tip.x;
  let y = tip.y;
  let vx = t.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const h = 1 / 90;
  for (let i = 0; i < 900; i++) {
    vy += WORLD.gravity * h;
    vx += state.wind * WORLD.windAccel * h;
    x += vx * h;
    y += vy * h;
    if (x < -80 || x > WORLD.w + 80 || y > WORLD.h + 200) return strikeCenter(x);
    if (y >= state.terrain.y(x)) return strikeCenter(x);
  }
  return strikeCenter(x);
}

export function airstrikeBombs(center: number, dir: number) {
  const x = strikeCenter(center);
  return strikeOffsets.map(offset => ({
    x: x + offset, y: 24, vx: dir * 30, vy: 60,
  }));
}

export function rebound(p: { y: number; vx: number; vy: number; bounces: number }, ground: number) {
  if (p.bounces >= 3) return false;
  p.bounces++;
  p.y = ground - 2;
  p.vy = -Math.abs(p.vy) * 0.55;
  p.vx *= 0.8;
  return true;
}

interface Flight {
  x: number; y: number; vx: number; vy: number; age: number;
}
interface Body {
  id: number; x: number; y: number; alive: boolean; team?: number; human: boolean;
}

/** Both live projectiles and aim search use the same steering rate and target selection. */
export function steerHoming(p: Flight, owner: Body, tanks: Body[], h: number) {
  if (p.age >= 4.5) return;
  let nearest: Body | undefined;
  let best = Infinity;
  for (const t of tanks) {
    if (!t.alive || (owner.team === undefined ? t.human === owner.human : t.team === owner.team)) continue;
    const d = (t.x - p.x) ** 2 + (t.y - p.y) ** 2;
    if (d < best) {
      nearest = t;
      best = d;
    }
  }
  if (!nearest) return;
  const speed = Math.hypot(p.vx, p.vy);
  const heading = Math.atan2(p.vy, p.vx);
  let diff = Math.atan2(nearest.y - 14 - p.y, nearest.x - p.x) - heading;
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  const next = heading + clamp(diff, -2.1 * h, 2.1 * h);
  p.vx = Math.cos(next) * speed;
  p.vy = Math.sin(next) * speed;
}

export function splitMirv(p: Flight) {
  if (p.vy <= 10 || p.age <= 0.25) return null;
  return [-92, -46, 0, 46, 92].map(spread => ({
    x: p.x, y: p.y, vx: p.vx + spread, vy: p.vy * 0.72 - Math.abs(spread) * 0.08, split: true,
  }));
}

interface Roller extends Flight {
  rollDir: number; rollStart: number; flatTime: number;
}

/** Return the struck tank, null for a ground detonation, or undefined to keep rolling. */
export function stepRoller(p: Roller, owner: number, terrain: { y(x: number): number }, tanks: Body[], h: number) {
  const nx = p.x + p.rollDir * 230 * h;
  if (nx < 8 || nx > WORLD.w - 8 || p.age - p.rollStart > 6) return null;
  const ny = terrain.y(nx);
  const rise = p.y - ny;
  if (rise > 1.6) return null;
  p.flatTime = Math.abs(rise) < 0.35 ? p.flatTime + h : 0;
  p.x = nx;
  p.y = ny;
  p.vx = p.rollDir * 230;
  p.vy = 0;
  if (p.flatTime > 0.3) return null;
  for (const t of tanks) {
    if (!t.alive || (t.id === owner && p.age - p.rollStart < 0.3)) continue;
    if ((t.x - nx) ** 2 + (t.y - 12 - ny) ** 2 < 22 ** 2) return t;
  }
  return undefined;
}

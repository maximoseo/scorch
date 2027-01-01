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

/** Predict where a standard shell at the tank's current aim would land. */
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
    if (x < -80 || x > WORLD.w + 80 || y > WORLD.h + 200) return clamp(x, 40, WORLD.w - 40);
    if (y >= state.terrain.y(x)) return x;
  }
  return clamp(x, 40, WORLD.w - 40);
}

export function airstrikeBombs(center: number, dir: number) {
  return [-105, -35, 35, 105].map(offset => ({
    x: clamp(center + offset, 20, WORLD.w - 20), y: 24, vx: dir * 30, vy: 60,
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

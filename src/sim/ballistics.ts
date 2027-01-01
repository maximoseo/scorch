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
  const a = clamp(angle, 0, 89) * DEG;
  const speed = launchSpeed(power, weapon);
  const tip = barrelTip(t, clamp(angle, 0, 89));
  return {
    x: tip.x,
    y: tip.y,
    vx: t.facing * Math.cos(a) * speed,
    vy: -Math.sin(a) * speed,
    speed,
  };
}

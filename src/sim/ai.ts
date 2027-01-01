import { DEG, barrelTip, clamp, launchSpeed } from './ballistics';
import { WORLD } from './terrain';
import { isUnlocked, type WeaponId } from './weapons';

export interface AiTank {
  id: number;
  x: number;
  y: number;
  facing: 1 | -1;
  angle: number;
  power: number;
  hp: number;
  alive: boolean;
  human: boolean;
  ammo: Record<WeaponId, number>;
  weapon: WeaponId;
  ai: { aimErr: number; powerErr: number; smart: boolean };
}

export interface AiWorld {
  terrain: { y(x: number): number };
  tanks: AiTank[];
  wind: number;
  stage: number;
  rng: () => number;
}

export interface AiShot {
  weapon: WeaponId;
  angle: number;
  power: number;
}

/** Simulate a shot and return the miss distance to the target's center. */
export function simulateShot(
  world: AiWorld,
  tank: AiTank,
  angle: number,
  power: number,
  weapon: WeaponId,
  target: AiTank,
): number {
  const a = clamp(angle, 0, 89) * DEG;
  const sp = launchSpeed(power, weapon);
  const tip = barrelTip(tank, clamp(angle, 0, 89));
  let x = tip.x;
  let y = tip.y;
  let vx = tank.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const dt = 1 / 90;
  const targetY = target.y - 14;
  let lastDist = Math.hypot(x - target.x, y - targetY);
  for (let i = 0; i < 900; i++) {
    vy += WORLD.gravity * dt;
    vx += world.wind * WORLD.windAccel * dt;
    x += vx * dt;
    y += vy * dt;
    if (x < -80 || x > WORLD.w + 80 || y > WORLD.h + 160) {
      return Math.min(lastDist, 1200) + 400;
    }
    for (const t of world.tanks) {
      if (!t.alive) continue;
      const d = Math.hypot(t.x - x, t.y - 14 - y);
      if (t.id === tank.id && i < 8) continue;
      if (d < 18) return t.id === target.id ? 0 : 220;
    }
    if (y >= world.terrain.y(x)) {
      const surfaceDist = Math.hypot(x - target.x, world.terrain.y(x) - 14 - targetY);
      return Math.min(surfaceDist, Math.hypot(x - target.x, y - targetY));
    }
    lastDist = Math.hypot(x - target.x, y - targetY);
  }
  return lastDist + 200;
}

function pickTarget(world: AiWorld, tank: AiTank): AiTank | null {
  const enemies = world.tanks.filter((t) => t.alive && t.human !== tank.human);
  if (enemies.length === 0) return null;
  enemies.sort((a, b) => {
    const da = Math.hypot(a.x - tank.x, a.y - tank.y);
    const db = Math.hypot(b.x - tank.x, b.y - tank.y);
    return da - db || a.hp - b.hp;
  });
  return enemies[0]!;
}

function pickWeapon(world: AiWorld, tank: AiTank, target: AiTank): WeaponId {
  const has = (w: WeaponId) => (tank.ammo[w] ?? 0) > 0 && isUnlocked(w, world.stage);
  const smart = tank.ai.smart;
  if (smart && tank.hp <= 55 && (tank.ammo.shield ?? 0) > 0 && world.rng() < 0.55) return 'shield';
  if (smart) {
    if (target.hp <= 48) {
      for (const w of ['nuke', 'babyNuke', 'heavy', 'missile'] as WeaponId[]) {
        if (has(w)) return w;
      }
    }
    const roll = world.rng();
    if (roll < 0.12 && has('mirv')) return 'mirv';
    if (roll < 0.24 && has('funky')) return 'funky';
    if (roll < 0.36 && has('napalm')) return 'napalm';
    if (roll < 0.5 && has('heavy')) return 'heavy';
    if (roll < 0.72 && has('missile')) return 'missile';
    if (roll < 0.8 && has('roller')) return 'roller';
  }
  return 'baby';
}

function searchBest(
  world: AiWorld,
  tank: AiTank,
  target: AiTank,
  weapon: WeaponId,
): { angle: number; power: number; dist: number } {
  let best = { angle: 45, power: 60, dist: Number.POSITIVE_INFINITY };
  for (let angle = 15; angle <= 85; angle += 5) {
    for (let power = 25; power <= 100; power += 5) {
      const d = simulateShot(world, tank, angle, power, weapon, target);
      if (d < best.dist) best = { angle, power, dist: d };
      if (d === 0) return best;
    }
  }
  // Local refinement around the coarse winner.
  const coarse = { ...best };
  for (let angle = coarse.angle - 4; angle <= coarse.angle + 4; angle += 1) {
    if (angle < 5 || angle > 88) continue;
    for (let power = coarse.power - 4; power <= coarse.power + 4; power += 1) {
      if (power < 15 || power > 100) continue;
      const d = simulateShot(world, tank, angle, power, weapon, target);
      if (d < best.dist) best = { angle, power, dist: d };
      if (d === 0) return best;
    }
  }
  return best;
}

/** Choose the AI's action for this turn. */
export function chooseAiShot(world: AiWorld, tank: AiTank): AiShot | null {
  const target = pickTarget(world, tank);
  if (!target) return null;
  tank.facing = target.x >= tank.x ? 1 : -1;

  const weapon = pickWeapon(world, tank, target);
  if (weapon === 'shield') {
    return { weapon, angle: tank.angle, power: tank.power };
  }
  const best = searchBest(world, tank, target, weapon);
  // Gaussian-ish noise from uniform rng (sum of 3 uniforms minus 1.5).
  const noise = () => world.rng() + world.rng() + world.rng() - 1.5;
  const angle = clamp(Math.round(best.angle + noise() * 2 * tank.ai.aimErr), 4, 88);
  const power = clamp(
    Math.round(best.power * (1 + noise() * 2 * (tank.ai.powerErr / 100))),
    12,
    100,
  );
  return { weapon, angle, power };
}

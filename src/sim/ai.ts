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
  ai: { aimErr: number; powerErr: number; smart: boolean; firstShot?: number };
  team?: number;
  fuel?: number;
  emp?: number;
  cls?: string;
  aiMemory?: { dx: number; dy: number } | null;
}

export interface AiWorld {
  terrain: { y(x: number): number; slope?(x: number): number; inLava?(x: number): boolean };
  tanks: AiTank[];
  wind: number;
  stage: number;
  rng: () => number;
  crates?: Array<{ x: number; y: number; landed: boolean; kind: string }>;
  barrels?: Array<{ x: number; y: number; alive: boolean }>;
  arena?: string;
  goal?: string;
  tower?: { x: number; y: number; hp: number } | null;
}

export interface AiShot {
  weapon: WeaponId;
  angle: number;
  power: number;
}

export interface AiDrive {
  dir: -1 | 1;
  dist: number;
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
  // airstrike bombs drop around the baby-shell impact point, not a shell of its own
  const trajWeapon = weapon === 'airstrike' ? 'baby' : weapon;
  const sp = launchSpeed(power, trajWeapon);
  const tip = barrelTip(tank, clamp(angle, 0, 89));
  let x = tip.x;
  let y = tip.y;
  let vx = tank.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const dt = 1 / 90;
  const targetY = target.y - 14;
  let lastDist = Math.hypot(x - target.x, y - targetY);
  let bounces = 0;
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
      // bouncer keeps bouncing (up to 3) before it detonates
      if (weapon === 'bouncer' && bounces < 3) {
        bounces++;
        y = world.terrain.y(x) - 2;
        vy = -Math.abs(vy) * 0.55;
        vx *= 0.8;
        continue;
      }
      const surfaceDist = Math.hypot(x - target.x, world.terrain.y(x) - 14 - targetY);
      return Math.min(surfaceDist, Math.hypot(x - target.x, y - targetY));
    }
    lastDist = Math.hypot(x - target.x, y - targetY);
  }
  return lastDist + 200;
}

function foesOf(world: AiWorld, tank: AiTank): AiTank[] {
  return world.tanks.filter((t) => t.alive && (tank.team !== undefined ? t.team !== tank.team : t.human !== tank.human));
}

function pickTarget(world: AiWorld, tank: AiTank): AiTank | null {
  const enemies = foesOf(world, tank);
  if (enemies.length === 0) return null;
  enemies.sort((a, b) => {
    const da = Math.hypot(a.x - tank.x, a.y - tank.y);
    const db = Math.hypot(b.x - tank.x, b.y - tank.y);
    return da - db || a.hp - b.hp;
  });
  return enemies[0]!;
}

/** True when a straight-ish line from a to b stays above the ground. */
function hasLineOfSight(world: AiWorld, ax: number, ay: number, bx: number, by: number): boolean {
  const steps = 16;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t - Math.sin(t * Math.PI) * 60;
    if (y >= world.terrain.y(x) - 4) return false;
  }
  return true;
}

function pickWeapon(world: AiWorld, tank: AiTank, target: AiTank): WeaponId {
  const has = (w: WeaponId) => (tank.ammo[w] ?? 0) > 0 && isUnlocked(w, world.stage);
  const smart = tank.ai.smart;
  if (smart && tank.hp <= 55 && (tank.ammo.shield ?? 0) > 0 && world.rng() < 0.55) return 'shield';
  if (smart) {
    const foes = foesOf(world, tank);
    // EMP when the enemy is mobile and we want to pin them.
    if (has('emp') && world.rng() < 0.1 && foes.some((f) => (f.fuel ?? 0) > 40)) return 'emp';
    // Target dug into a hole: burn or bury them.
    const inHole =
      world.terrain.y(target.x) > world.terrain.y(target.x - 70) + 34 &&
      world.terrain.y(target.x) > world.terrain.y(target.x + 70) + 34;
    if (inHole) {
      if (has('napalm') && world.rng() < 0.6) return 'napalm';
      if (has('drill')) return 'drill';
      if (has('digger')) return 'digger';
    }
    // Finishers when the target is weak.
    if (target.hp <= 48) {
      for (const w of ['nuke', 'babyNuke', 'heavy', 'missile'] as WeaponId[]) {
        if (has(w)) return w;
      }
    }
    // Strong wind favours a homing shell.
    if (Math.abs(world.wind) > 7 && has('homing') && world.rng() < 0.5) return 'homing';
    // Groups of enemies favour area weapons.
    if (foes.length >= 2) {
      const clustered = foes.some((f) => f.id !== target.id && Math.abs(f.x - target.x) < 130);
      if (clustered) {
        if (has('airstrike') && world.rng() < 0.5) return 'airstrike';
        if (has('funky')) return 'funky';
        if (has('mirv')) return 'mirv';
      }
    }
    // Occasionally experiment with any owned special so the arsenal stays varied.
    if (world.rng() < 0.07) {
      const owned = (Object.keys(tank.ammo) as WeaponId[]).filter((w) => w !== 'baby' && has(w));
      if (owned.length > 0) return owned[Math.floor(world.rng() * owned.length)]!;
    }
    const roll = world.rng();
    if (roll < 0.1 && has('mirv')) return 'mirv';
    if (roll < 0.2 && has('funky')) return 'funky';
    if (roll < 0.3 && has('napalm')) return 'napalm';
    if (roll < 0.42 && has('heavy')) return 'heavy';
    if (roll < 0.56 && has('missile')) return 'missile';
    if (roll < 0.64 && has('roller')) return 'roller';
    if (roll < 0.72 && has('bouncer')) return 'bouncer';
    if (roll < 0.78 && has('homing')) return 'homing';
    if (roll < 0.84 && has('dirt') && tank.hp < 70) return 'dirt';
  }
  return 'baby';
}

/** Pure ballistics to ground impact (no direct-hit shortcuts). */
function simulateGround(
  world: AiWorld,
  tank: AiTank,
  angle: number,
  power: number,
  weapon: WeaponId,
): { x: number; y: number } | null {
  const a = clamp(angle, 0, 89) * DEG;
  const sp = launchSpeed(power, weapon);
  const tip = barrelTip(tank, clamp(angle, 0, 89));
  let x = tip.x;
  let y = tip.y;
  let vx = tank.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const dt = 1 / 120;
  for (let i = 0; i < 1200; i++) {
    vy += WORLD.gravity * dt;
    vx += world.wind * WORLD.windAccel * dt;
    x += vx * dt;
    y += vy * dt;
    if (x < -80 || x > WORLD.w + 80 || y > WORLD.h + 160) return null;
    if (y >= world.terrain.y(x)) return { x, y: world.terrain.y(x) };
  }
  return null;
}

function searchBest(
  world: AiWorld,
  tank: AiTank,
  target: AiTank,
  weapon: WeaponId,
): { angle: number; power: number; dist: number } {
  // Correct toward the previous miss so the AI walks its shots onto you.
  const mem = tank.aiMemory;
  const aimX = target.x - (mem ? clamp(mem.dx, -120, 120) * 0.55 : 0);
  const aimY = target.y - (mem ? clamp(mem.dy, -80, 80) * 0.35 : 0);
  const virtual: AiTank = { ...target, x: aimX, y: aimY };
  const score = (angle: number, power: number): number => {
    if (mem) {
      const g = simulateGround(world, tank, angle, power, weapon);
      if (!g) return 2000;
      return Math.hypot(g.x - aimX, (g.y - aimY) * 0.4);
    }
    return simulateShot(world, tank, angle, power, weapon, virtual);
  };
  let best = { angle: 45, power: 60, dist: Number.POSITIVE_INFINITY };
  for (let angle = 15; angle <= 85; angle += 5) {
    for (let power = 25; power <= 100; power += 5) {
      const d = score(angle, power);
      if (d < best.dist) best = { angle, power, dist: d };
      if (d === 0) return best;
    }
  }
  const coarse = { ...best };
  for (let angle = coarse.angle - 4; angle <= coarse.angle + 4; angle += 1) {
    if (angle < 5 || angle > 88) continue;
    for (let power = coarse.power - 4; power <= coarse.power + 4; power += 1) {
      if (power < 15 || power > 100) continue;
      const d = score(angle, power);
      if (d < best.dist) best = { angle, power, dist: d };
      if (d === 0) return best;
    }
  }
  return best;
}

/**
 * Decide whether to drive this turn: escape a hole, regain line of sight,
 * or reach a supply crate. Returns null when staying put is best.
 */
export function planAiDrive(world: AiWorld, tank: AiTank): AiDrive | null {
  if ((tank.fuel ?? 0) <= 10 || (tank.emp ?? 0) > 0) return null;
  const target = pickTarget(world, tank);
  if (!target) return null;
  const fuel = tank.fuel ?? 100;
  const maxDist = Math.min(130, fuel / 0.3);

  const score = (x: number): number => {
    const y = world.terrain.y(x);
    let s = 0;
    if (hasLineOfSight(world, x, y - 20, target.x, target.y - 14)) s += 3;
    // Prefer not sitting in a deep hole.
    const hole = Math.max(0, y - Math.min(world.terrain.y(x - 60), world.terrain.y(x + 60)));
    s -= hole * 0.02;
    // Crates are worth a short detour.
    for (const c of world.crates ?? []) {
      if (!c.landed) continue;
      const d = Math.abs(c.x - x);
      if (d < 26) s += 2.5;
      else if (d < 160) s += (160 - d) * 0.006;
    }
    // Avoid lava and barrels.
    if (world.terrain.inLava?.(x)) s -= 6;
    for (const b of world.barrels ?? []) {
      if (b.alive && Math.abs(b.x - x) < 40) s -= 3;
    }
    // Keep a healthy stand-off distance.
    const dist = Math.abs(target.x - x);
    if (dist < 110) s -= (110 - dist) * 0.02;
    return s;
  };

  const here = score(tank.x);
  let best: AiDrive | null = null;
  let bestScore = here + 0.8; // require a real improvement to spend fuel
  for (const dir of [-1, 1] as const) {
    for (const dist of [45, 85, 125]) {
      if (dist > maxDist) continue;
      const x = clamp(tank.x + dir * dist, 20, WORLD.w - 20);
      const slope = world.terrain.slope ? world.terrain.slope(x) : 0;
      if (Math.abs(slope) > 1.0) continue;
      const s = score(x) - dist * 0.004;
      if (s > bestScore) {
        bestScore = s;
        best = { dir, dist };
      }
    }
  }
  return best;
}

/** Choose the AI's action for this turn. */
export function chooseAiShot(world: AiWorld, tank: AiTank): AiShot | null {
  let target = pickTarget(world, tank);
  if (!target) return null;
  // Protect missions: sometimes shell the tower instead of the tank.
  if (world.goal === 'protect' && world.tower && world.tower.hp > 0 && world.rng() < 0.45) {
    target = { ...target, x: world.tower.x, y: world.tower.y, id: -99 };
  }
  tank.facing = target.x >= tank.x ? 1 : -1;

  const weapon = pickWeapon(world, tank, target);
  if (weapon === 'shield' || weapon === 'emp') {
    return { weapon, angle: tank.angle, power: tank.power };
  }
  const best = searchBest(world, tank, target, weapon);
  const noise = () => world.rng() + world.rng() + world.rng() - 1.5;
  // First shot at a target is deliberately rougher; later shots correct.
  const errMul = tank.aiMemory ? 1 : (tank.ai.firstShot ?? 1);
  const angle = clamp(Math.round(best.angle + noise() * 2 * tank.ai.aimErr * errMul), 4, 88);
  const power = clamp(
    Math.round(best.power * (1 + noise() * 2 * (tank.ai.powerErr / 100) * errMul)),
    12,
    100,
  );
  return { weapon, angle, power };
}
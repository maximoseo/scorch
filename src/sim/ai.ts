import { clearAngle } from './contact';
import { TANK_CLASSES, type TankClassId } from './tanks';
import { airstrikeBombs, launchVelocity, predictImpactX, rebound, splitMirv, steerHoming, stepRoller, DEG, barrelTip, clamp, launchSpeed } from './ballistics';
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
  cls?: TankClassId;
  aiMemory?: { targetId: number; dx: number; dy: number } | null;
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
  target?: { id: number; x: number; y: number };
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
  angle = clearAngle(tank, world.terrain, angle);
  const launches: { x: number; y: number; vx: number; vy: number; split?: boolean }[] = weapon === 'airstrike'
    ? airstrikeBombs(predictImpactX(world, { ...tank, angle, power }), tank.facing)
    : [launchVelocity(tank, angle, power, weapon)];
  const h = 1 / 240;
  let miss = Infinity;
  // Appended MIRV children start their own flight clock just like live shells.
  for (const launch of launches) {
    const p = { x: launch.x, y: launch.y, vx: launch.vx, vy: launch.vy,
      age: 0, bounces: 0, rollDir: 0, rollStart: 0, flatTime: 0 };
    while (p.age < 10) {
      p.age += h;
      if (p.rollDir) {
        const hit = stepRoller(p, tank.id, world.terrain, world.tanks, h);
        if (hit === undefined) continue;
        if (hit?.id === target.id) return 0;
        miss = Math.min(miss, Math.hypot(p.x - target.x, p.y - target.y));
        break;
      }
      if (weapon === 'homing') steerHoming(p, tank, world.tanks, h);
      p.vy += WORLD.gravity * h;
      p.vx += world.wind * WORLD.windAccel * h;
      p.x += p.vx * h;
      p.y += p.vy * h;
      if (p.x < -80 || p.x > WORLD.w + 80 || p.y > WORLD.h + 260) break;
      const children = weapon === 'mirv' && !launch.split && splitMirv(p);
      if (children) {
        launches.push(...children);
        break;
      }
      if (p.age > 0.22) {
        let blocked = false;
        for (const t of world.tanks) {
          if (!t.alive || (t.id === tank.id && p.age < 0.4)) continue;
          const radius = 19 * TANK_CLASSES[t.cls ?? 'standard'].size;
          if ((t.x - p.x) ** 2 + (t.y - 14 - p.y) ** 2 >= radius ** 2) continue;
          if (t.id === target.id) return 0;
          blocked = true;
          break;
        }
        for (const b of world.barrels ?? []) {
          if (b.alive && (b.x - p.x) ** 2 + (b.y - 8 - p.y) ** 2 < 16 ** 2) blocked = true;
        }
        if (blocked) {
          miss = Math.min(miss, Math.hypot(p.x - target.x, p.y - target.y + 14));
          break;
        }
      }
      const ground = world.terrain.y(p.x);
      if (p.y < ground - 2) continue;
      if (weapon === 'roller') {
        p.rollDir = p.vx >= 0 ? 1 : -1;
        p.rollStart = p.age;
        p.y = ground;
        continue;
      }
      if (weapon === 'bouncer' && rebound(p, ground)) continue;
      miss = Math.min(miss, Math.hypot(p.x - target.x, ground - target.y));
      break;
    }
  }
  return Math.min(miss, 2000);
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
  angle = clearAngle(tank, world.terrain, angle);
  const a = clamp(angle, 0, 90) * DEG;
  const sp = launchSpeed(power, weapon);
  const tip = barrelTip(tank, clamp(angle, 0, 90));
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
  const mem = tank.aiMemory?.targetId === target.id ? tank.aiMemory : null;
  const simple = !['bouncer', 'airstrike', 'mirv', 'roller', 'homing'].includes(weapon);
  const aimX = target.x - (mem ? clamp(mem.dx, -120, 120) * 0.55 : 0);
  const aimY = target.y - (mem ? clamp(mem.dy, -80, 80) * 0.35 : 0);
  const virtual: AiTank = { ...target, x: aimX, y: aimY };
  const score = (angle: number, power: number): number => {
    if (mem && simple) {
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
      // Include the entire swept hull and a small allowance for the last drive step.
      const lo = Math.min(tank.x, x) - 22;
      const hi = Math.max(tank.x, x) + 22;
      if (world.barrels?.some(b => b.alive && b.x >= lo && b.x <= hi)) continue;
      const slope = world.terrain.slope ? world.terrain.slope(x) : 0;
      if (Math.abs(slope) > 1.0) continue;
      const travel = Math.abs(x - tank.x);
      const s = score(x) - travel * 0.004;
      if (s > bestScore) {
        bestScore = s;
        best = { dir, dist: travel };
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
  const errMul = tank.aiMemory?.targetId === target.id ? 1 : (tank.ai.firstShot ?? 1);
  const angle = clamp(Math.round(best.angle + noise() * 2 * tank.ai.aimErr * errMul), 4, 88);
  const power = clamp(
    Math.round(best.power * (1 + noise() * 2 * (tank.ai.powerErr / 100) * errMul)),
    12,
    100,
  );
  return { weapon, angle, power, target: { id: target.id, x: target.x, y: target.y } };
}
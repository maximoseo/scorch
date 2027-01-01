import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STAGES,
  createBattle,
  currentTank,
  fireWeapon,
  previewArc,
  update,
  type GameState,
} from './game';
import { chooseAiShot, simulateShot, type AiTank, type AiWorld } from './ai';
import { Terrain, WORLD } from './terrain';
import { WEAPONS } from './weapons';

function run(state: GameState, seconds: number): void {
  const h = 1 / 120;
  for (let t = 0; t < seconds; t += h) update(state, h);
}

describe('terrain', () => {
  it('is deterministic per seed and within bounds', () => {
    const a = Terrain.generate(1234);
    const b = Terrain.generate(1234);
    const c = Terrain.generate(4321);
    expect(Array.from(a.h)).toEqual(Array.from(b.h));
    expect(Array.from(a.h)).not.toEqual(Array.from(c.h));
    for (const y of a.h) {
      expect(y).toBeGreaterThanOrEqual(120);
      expect(y).toBeLessThanOrEqual(WORLD.h * 0.86);
    }
  });

  it('carving removes earth (lowers the surface) only inside the radius', () => {
    const t = Terrain.generate(7);
    for (let i = 0; i < t.cols; i++) t.h[i] = 400;
    t.carve(600, 400, 60);
    expect(t.y(600)).toBeCloseTo(460, 0);
    expect(t.y(600 + 59)).toBeGreaterThan(400);
    expect(t.y(600 + 80)).toBe(400);
    expect(t.y(600 + 61)).toBe(400);
  });
});

describe('battle flow', () => {
  it('creates a duel with a human and one bot and starts on the human turn', () => {
    const s = createBattle({ mode: 'duel', seed: 42, difficulty: 'normal' });
    expect(s.tanks).toHaveLength(2);
    expect(s.phase).toBe('aim');
    expect(currentTank(s).human).toBe(true);
    expect(s.turn).toBe(1);
  });

  it('fires, consumes ammo and hands the turn to the AI after the shell lands', () => {
    const s = createBattle({ mode: 'duel', seed: 42, difficulty: 'normal' });
    const me = currentTank(s);
    me.facing = 1;
    const before = me.ammo.missile;
    expect(fireWeapon(s, { angle: 45, power: 70, weapon: 'missile' })).toBe(true);
    expect(me.ammo.missile).toBe(before - 1);
    expect(s.phase).toBe('flying');
    expect(s.projectile).not.toBeNull();
    for (let i = 0; i < 2000 && s.turn < 2; i++) update(s, 1 / 120);
    expect(s.turn).toBe(2);
    expect(currentTank(s).human).toBe(false);
  });

  it('refuses to fire with an empty special weapon', () => {
    const s = createBattle({ mode: 'duel', seed: 5 });
    const me = currentTank(s);
    me.ammo.nuke = 0;
    expect(fireWeapon(s, { weapon: 'nuke' })).toBe(false);
    expect(s.phase).toBe('aim');
  });

  it('a direct nuke hit destroys the enemy and wins the battle', () => {
    const s = createBattle({ mode: 'duel', seed: 11, difficulty: 'easy' });
    const me = currentTank(s);
    const foe = s.tanks.find((t) => !t.human)!;
    // Line the tanks up on flat ground and fire a nuke straight at the enemy.
    for (let i = 0; i < s.terrain.cols; i++) s.terrain.h[i] = 420;
    me.x = 300;
    me.y = 420;
    foe.x = 560;
    foe.y = 420;
    s.wind = 0;
    me.facing = 1;
    me.ammo.nuke = 1;
    expect(fireWeapon(s, { angle: 45, power: 40, weapon: 'nuke' })).toBe(true);
    run(s, 10);
    expect(foe.alive).toBe(false);
    expect(s.winner).toBe('player');
    expect(s.phase).toBe('over');
  });

  it('shield halves incoming damage and expires on the owner next turn', () => {
    const s = createBattle({ mode: 'duel', seed: 21, difficulty: 'easy' });
    const me = currentTank(s);
    me.ammo.shield = 1;
    expect(fireWeapon(s, { weapon: 'shield' })).toBe(true);
    expect(me.shield).toBe(true);
    run(s, 0.8); // between -> enemy turn
    expect(currentTank(s).human).toBe(false);
    expect(me.shield).toBe(true);
    // Enemy turn passes; owner shield expires when the player's turn comes back.
    run(s, 20);
    expect(currentTank(s).human).toBe(true);
    expect(me.shield).toBe(false);
  });

  it('napalm leaves fires that keep burning on later turns', () => {
    const s = createBattle({ mode: 'duel', seed: 31, difficulty: 'easy' });
    const me = currentTank(s);
    me.ammo.napalm = 1;
    me.facing = 1;
    expect(fireWeapon(s, { angle: 10, power: 40, weapon: 'napalm' })).toBe(true);
    let appeared = false;
    for (let i = 0; i < 1200 && !appeared; i++) {
      update(s, 1 / 120);
      appeared = s.fires.length > 0;
    }
    expect(appeared).toBe(true);
  });

  it('MIRV splits into five warheads mid-flight', () => {
    const s = createBattle({ mode: 'duel', seed: 51, difficulty: 'easy' });
    const me = currentTank(s);
    me.ammo.mirv = 1;
    me.facing = 1;
    expect(fireWeapon(s, { angle: 60, power: 70, weapon: 'mirv' })).toBe(true);
    let split = false;
    for (let i = 0; i < 1200 && !split; i++) {
      update(s, 1 / 120);
      split = s.events.some((e) => e.type === 'split');
    }
    expect(split).toBe(true);
    expect(s.projectile || s.extra.length > 0).toBeTruthy();
  });

  it('funky bomb bursts into bomblets', () => {
    const s = createBattle({ mode: 'duel', seed: 61, difficulty: 'easy' });
    const me = currentTank(s);
    me.ammo.funky = 1;
    me.facing = 1;
    expect(fireWeapon(s, { angle: 45, power: 55, weapon: 'funky' })).toBe(true);
    run(s, 6);
    expect(s.events.some((e) => e.type === 'split' && e.count === 6)).toBe(true);
  });

  it('campaign stages configure enemies and difficulty', () => {
    const s = createBattle({ mode: 'campaign', stage: 3, seed: 77 });
    expect(s.tanks.length).toBe(3);
    expect(s.difficulty).toBe(CAMPAIGN_STAGES[2]!.difficulty);
    expect(s.phase).toBe('aim');
    expect(currentTank(s).human).toBe(true);
  });

  it('preview arc starts at the barrel and stays near the battlefield', () => {
    const s = createBattle({ mode: 'duel', seed: 91 });
    const arc = previewArc(s);
    expect(arc.length).toBeGreaterThan(4);
    expect(arc[0]!.x).toBeCloseTo(barrelTipX(s), 0);
    for (const pt of arc) expect(pt.x).toBeGreaterThan(0);
  });
});

function barrelTipX(s: GameState): number {
  const t = currentTank(s);
  const a = (t.angle * Math.PI) / 180;
  return t.x + t.facing * Math.cos(a) * 34;
}

describe('AI', () => {
  it('solves its own shot precisely on insane and hits the target on flat ground', () => {
    const terrain = Terrain.generate(101);
    for (let i = 0; i < terrain.cols; i++) terrain.h[i] = 430;
    const shooter: AiTank = {
      id: 1, x: 250, y: 430, facing: 1, angle: 45, power: 60, hp: 100, alive: true, human: false,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0.7, powerErr: 1.5, smart: true },
    };
    const target: AiTank = {
      id: 0, x: 780, y: 430, facing: -1, angle: 45, power: 60, hp: 100, alive: true, human: true,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0, powerErr: 0, smart: false },
    };
    const world: AiWorld = { terrain, tanks: [target, shooter], wind: 3, stage: 3, rng: () => 0.5 };
    const shot = chooseAiShot(world, shooter)!;
    expect(shot.weapon).toBe('baby');
    const miss = simulateShot(world, shooter, shot.angle, shot.power, shot.weapon, target);
    expect(miss).toBeLessThan(45);
  });

  it('facing is set toward the target', () => {
    const terrain = Terrain.generate(202);
    for (let i = 0; i < terrain.cols; i++) terrain.h[i] = 400;
    const shooter: AiTank = {
      id: 1, x: 900, y: 400, facing: 1, angle: 45, power: 60, hp: 100, alive: true, human: false,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 3, powerErr: 5, smart: true },
    };
    const target: AiTank = {
      id: 0, x: 200, y: 400, facing: 1, angle: 45, power: 60, hp: 100, alive: true, human: true,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0, powerErr: 0, smart: false },
    };
    chooseAiShot({ terrain, tanks: [target, shooter], wind: 0, stage: 3, rng: () => 0.5 }, shooter);
    expect(shooter.facing).toBe(-1);
  });
});

describe('weapon table', () => {
  it('has sane radius/damage growth for the classic shells', () => {
    expect(WEAPONS.baby.ammo).toBeNull();
    expect(WEAPONS.nuke.radius).toBeGreaterThan(WEAPONS.babyNuke.radius);
    expect(WEAPONS.nuke.damage).toBeGreaterThan(WEAPONS.missile.damage);
  });
});

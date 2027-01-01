import { describe, expect, it } from 'vitest';
import { createBattle, currentTank, fireWeapon, update, checkVictory } from './game';
import { ARENA_ORDER } from './arenas';
import { TANK_CLASSES, TANK_CLASS_ORDER } from './tanks';
import { simulateShot, chooseAiShot } from './ai';
import { STRINGS } from '../i18n';

function run(s: ReturnType<typeof createBattle>, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 120) update(s, 1 / 120);
}

describe('R13 spawns: spacing, no lava, no bridge (500 seeds/arena, 2-4 tanks)', () => {
  for (const arena of ARENA_ORDER) {
    it(`${arena}: safe well-spaced spawns`, () => {
      for (let seed = 1; seed <= 500; seed++) {
        for (const n of [2, 3, 4]) {
          const s = createBattle({ mode: 'rumble', seed, arena, enemyCount: n - 1 });
          const xs = s.tanks.map((t) => t.x).sort((a, b) => a - b);
          for (let i = 1; i < xs.length; i++) {
            // Include the widest class plus breathing room.
            expect(xs[i]! - xs[i - 1]!, `${arena} seed ${seed} n${n} spacing`).toBeGreaterThanOrEqual(80);
          }
          for (const t of s.tanks) {
            expect(t.hp).toBe(t.maxHp);
            expect(t.armor).toBe(t.maxArmor);
            expect(s.terrain.inLava(t.x), `${arena} seed ${seed} lava`).toBe(false);
            const onBridge = s.terrain.bridges.some((b) => t.x >= b.x0 && t.x <= b.x1);
            expect(onBridge, `${arena} seed ${seed} bridge`).toBe(false);
          }
        }
      }
    });
  }
});

describe('R13 free-for-all teams', () => {
  it('every AI is its own team and the battle continues after the player dies', () => {
    const s = createBattle({ mode: 'rumble', seed: 11, enemyCount: 3 });
    const teams = s.tanks.map((t) => t.team);
    expect(new Set(teams).size).toBe(4);
    expect(new Set(s.tanks.map(t => t.marker)).size).toBe(4);
    s.tanks[0]!.alive = false; // player dies
    expect(checkVictory(s)).toBe(false); // 3 opponents still alive
    expect(s.winner).toBeNull();
  });
});

describe('R13 team battle size', () => {
  it('2 vs 2 with four selected tanks is exactly four tanks', () => {
    const s = createBattle({ mode: 'rumble', seed: 12, enemyCount: 2, teams: true });
    expect(s.tanks.length).toBe(4);
    expect(s.tanks.filter((t) => t.team === 0).length).toBe(2);
    expect(s.tanks.filter((t) => t.team === 1).length).toBe(2);
    expect(new Set(s.tanks.map(t => t.marker)).size).toBe(4);
  });
});

describe('R13 driving death advances the turn', () => {
  it('a dead active tank does not keep control', () => {
    const s = createBattle({ mode: 'hotseat', seed: 13, hotseatPlayers: 3 });
    const first = currentTank(s).id;
    currentTank(s).alive = false;
    update(s, 1 / 120);
    expect(currentTank(s).id).not.toBe(first);
    expect(currentTank(s).alive).toBe(true);
  });
  it('fireWeapon refuses a dead tank', () => {
    const s = createBattle({ mode: 'hotseat', seed: 14, hotseatPlayers: 2 });
    currentTank(s).alive = false;
    expect(fireWeapon(s, { weapon: 'baby' })).toBe(false);
  });
});

describe('R13 armour-only hits count', () => {
  it('a hit absorbed entirely by armour still counts as a hit', () => {
    const s = createBattle({ mode: 'campaign', stage: 4, seed: 15 });
    const me = s.tanks.find((t) => t.human)!;
    const boss = s.tanks.find((t) => t.team !== 0 && t.armor > 0)!;
    boss.armor = 100000; // any hit is armour-only
    const hpBefore = boss.hp;
    // point-blank shot at the boss
    me.x = boss.x - 60;
    me.y = s.terrain.y(me.x);
    me.facing = 1;
    fireWeapon(s, { angle: 5, power: 30, weapon: 'baby' });
    run(s, 4);
    expect(boss.hp).toBe(hpBefore); // no HP lost
    expect(boss.armor).toBeLessThan(100000);
    expect(me.hits).toBe(1); // but the hit counted
  });
});

describe('R13 class-card stat label is honest', () => {
  it('classes have both health and armour, as shown on their cards', () => {
    for (const id of TANK_CLASS_ORDER) {
      const s = createBattle({ mode: 'duel', seed: 21, playerClass: id });
      const me = s.tanks.find((t) => t.human)!;
      expect(me.armor, `${id} armour`).toBe(TANK_CLASSES[id].armor);
      expect(me.armor).toBeGreaterThan(0);
      expect(me.maxHp, `${id} hp`).toBe(TANK_CLASSES[id].maxHp);
    }
    const stats = STRINGS['tank.stats']!;
    expect(stats.en).toContain('Health');
    expect(stats.en).toContain('Armour');
    expect(stats.he).toContain('חיים');
    expect(stats.he).toContain('שריון');
  });
});
describe('shot planning and resolution', () => {
  it('lets an AI target another AI and records the last surviving seat', () => {
    const s = createBattle({ mode: 'rumble', seed: 9, enemyCount: 3 });
    const [player, bot, rival, last] = s.tanks;
    player!.alive = false;
    bot!.x = 400;
    rival!.x = 310;
    last!.x = 700;
    expect(chooseAiShot(s, bot!)).not.toBeNull();
    expect(bot!.facing).toBe(-1);
    bot!.alive = rival!.alive = false;
    expect(checkVictory(s)).toBe(true);
    expect(s.winnerTank).toBe(last!.id);
    expect(s.winner).toBe('enemy');
  });

  it('advances after an actual lethal fall during a drive', () => {
    const s = createBattle({ mode: 'hotseat', seed: 100, hotseatPlayers: 3 });
    const tank = currentTank(s);
    tank.fallFrom = tank.y -= 160;
    tank.fallVy = 0;
    run(s, 1.2);
    expect(tank.alive).toBe(false);
    expect(currentTank(s).id).toBe(1);
    expect(s.phase).toBe('aim');
  });

  it('does not learn a stale impact when a shell leaves the arena', () => {
    const s = createBattle({ mode: 'duel', seed: 1 });
    s.lastImpact = { x: 10, y: 500, owner: 0 };
    const t = currentTank(s);
    t.human = false;
    t.x = 25;
    t.y = 300;
    fireWeapon(s, { angle: 30, facing: -1, power: 100 });
    run(s, 0.4);
    expect(s.phase).toBe('between');
    expect(s.lastImpact).toBeNull();
    expect(t.aiMemory).toBeNull();
  });

  it('predicts the homing turn into a target below the normal arc', () => {
    const s = createBattle({ mode: 'duel', seed: 4 });
    s.terrain.h.fill(420);
    s.wind = 0;
    s.barrels = [];
    const shooter = currentTank(s);
    Object.assign(shooter, { x: 100, y: 420, facing: 1 });
    const target = s.tanks[1]!;
    Object.assign(target, { x: 450, y: 420 });
    shooter.ammo.homing = 1;
    const miss = simulateShot(s, shooter, 25, 80, 'homing', target);
    expect(fireWeapon(s, { angle: 25, power: 80, weapon: 'homing' })).toBe(true);
    run(s, 2);
    expect(target.hp).toBeLessThan(target.maxHp);
    expect(miss).toBe(0);
  });

  for (const weapon of ['bouncer', 'airstrike', 'roller', 'mirv'] as const) {
    it(`scores ${weapon} at the live detonation rather than the first shell contact`, () => {
      const s = createBattle({ mode: 'duel', seed: 4 });
      s.terrain.h.fill(420);
      s.barrels = [];
      s.wind = 2;
      const shooter = currentTank(s);
      Object.assign(shooter, { x: 100, y: 420, facing: 1 });
      const target = s.tanks[1]!;
      Object.assign(target, { x: 790, y: 420 });
      shooter.ammo[weapon] = 1;
      const miss = simulateShot(s, shooter, 45, 32, weapon, target);
      expect(fireWeapon(s, { angle: 45, power: 32, weapon })).toBe(true);
      for (let n = 0; n < 1200 && s.phase === 'flying'; n++) update(s, 1 / 120);
      const impacts = s.events.flatMap(e => e.type === 'explode' ? [e.x] : []);
      expect(impacts).toHaveLength(weapon === 'airstrike' ? 4 : weapon === 'mirv' ? 5 : 1);
      if (weapon === 'bouncer') expect(s.events.filter(e => e.type === 'bounce')).toHaveLength(3);
      expect(miss).toBeCloseTo(Math.min(...impacts.map(x => Math.abs(x - target.x))), 3);
    });
  }
});

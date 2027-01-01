import { describe, expect, it } from 'vitest';
import { createBattle, currentTank, fireWeapon, update, checkVictory } from './game';
import { ARENA_ORDER } from './arenas';
import { TANK_CLASSES, TANK_CLASS_ORDER } from './tanks';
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
            // >= tank width (~64) means no visible overlap; farthest-point maximizes this
            expect(xs[i]! - xs[i - 1]!, `${arena} seed ${seed} n${n} spacing`).toBeGreaterThanOrEqual(64);
          }
          for (const t of s.tanks) {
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
    const boss = s.tanks.find((t) => t.armor > 0)!;
    boss.armor = 100000; // any hit is armour-only
    const hpBefore = boss.hp;
    // point-blank shot at the boss
    me.x = boss.x - 60;
    me.y = s.terrain.y(me.x);
    me.facing = 1;
    fireWeapon(s, { angle: 5, power: 30, weapon: 'baby' });
    run(s, 4);
    expect(boss.hp).toBe(hpBefore); // no HP lost
    expect(me.hits).toBeGreaterThanOrEqual(1); // but the hit counted
  });
});

describe('R13 class-card stat label is honest', () => {
  it('normal classes have zero armour, so the stat line must say Health not Armour', () => {
    for (const id of TANK_CLASS_ORDER) {
      const s = createBattle({ mode: 'duel', seed: 21, playerClass: id });
      const me = s.tanks.find((t) => t.human)!;
      expect(me.armor, `${id} armour`).toBe(0);
      expect(me.maxHp, `${id} hp`).toBe(TANK_CLASSES[id].maxHp);
    }
    const stats = STRINGS['tank.stats']!;
    expect(stats.en).toContain('Health');
    expect(stats.en).not.toContain('Armour');
    expect(stats.he).toContain('חיים');
    expect(stats.he).not.toContain('שריון');
  });
});
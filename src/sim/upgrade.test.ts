import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN_STAGES,
  DIFFICULTIES,
  checkVictory,
  createBattle,
  currentTank,
  deserializeBattle,
  fireWeapon,
  previewArc,
  serializeBattle,
  update,
  type GameState,
} from './game';
import { chooseAiShot, planAiDrive, simulateShot, type AiTank, type AiWorld } from './ai';
import { Terrain, WORLD } from './terrain';
import { TANK_CLASSES, classUnlocked } from './tanks';
import { migrateCampaignSave, stageStars, DEFAULT_CAMPAIGN } from './save';
import { airstrikeBombs, predictImpactX } from './ballistics';
import { WEAPONS } from './weapons';

function run(state: GameState, seconds: number): void {
  const h = 1 / 120;
  for (let t = 0; t < seconds; t += h) update(state, h);
}

function flatBattle(seed: number, opts: Parameters<typeof createBattle>[0] = { mode: 'duel', seed }): GameState {
  const s = createBattle(opts);
  for (let i = 0; i < s.terrain.cols; i++) s.terrain.h[i] = 420;
  const me = currentTank(s);
  const foe = s.tanks.find((t) => !t.human)!;
  me.x = 300;
  me.y = 420;
  me.prevX = 300;
  me.prevY = 420;
  foe.x = 560;
  foe.y = 420;
  foe.prevX = 560;
  foe.prevY = 420;
  s.wind = 0;
  me.facing = 1;
  s.barrels = [];
  return s;
}

function impactX(s: GameState): number {
  for (let i = 0; i < 4000 && s.phase === 'flying'; i++) update(s, 1 / 120);
  return s.lastImpact?.x ?? -1;
}

/** Ground impact x of a shot, ignoring tank direct hits (pure ballistics). */
function groundImpactX(tank: AiTank, angle: number, power: number, wind: number, terrain: { y(x: number): number }): number {
  const a = (angle * Math.PI) / 180;
  const sp = (power / 100) * WORLD.maxSpeed;
  let x = tank.x + Math.cos(a) * 34;
  let y = tank.y - 22 - Math.sin(a) * 34;
  let vx = tank.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const h = 1 / 240;
  for (let i = 0; i < 4000; i++) {
    vy += WORLD.gravity * h;
    vx += wind * WORLD.windAccel * h;
    x += vx * h;
    y += vy * h;
    if (y >= terrain.y(x)) return x;
  }
  return x;
}

describe('driving', () => {
  it('moves the tank and burns fuel', () => {
    const s = flatBattle(42);
    const me = currentTank(s);
    me.driveDir = 1;
    const fuelBefore = me.fuel;
    run(s, 1);
    expect(me.x).toBeGreaterThan(320);
    expect(me.fuel).toBeLessThan(fuelBefore);
  });

  it('stops at a steep wall', () => {
    const s = flatBattle(43);
    for (let i = 0; i < s.terrain.cols; i++) {
      const x = i * WORLD.step;
      if (x >= 400 && x <= 460) s.terrain.h[i] = 420 - (x - 400) * 2;
      if (x > 460) s.terrain.h[i] = 300;
    }
    const me = currentTank(s);
    me.x = 370;
    me.y = 420;
    me.driveDir = 1;
    run(s, 3);
    expect(me.x).toBeLessThan(402);
    expect(me.fuel).toBeGreaterThan(0);
  });

  it('tilts with the ground', () => {
    const s = flatBattle(44);
    for (let i = 0; i < s.terrain.cols; i++) {
      const x = i * WORLD.step;
      s.terrain.h[i] = 420 - Math.max(0, x - 300) * 0.4;
    }
    const me = currentTank(s);
    me.x = 320;
    me.y = s.terrain.y(320);
    me.driveDir = 1;
    run(s, 0.6);
    expect(Math.abs(me.tilt)).toBeGreaterThan(0.1);
  });

  it('falls off edges and takes fall damage', () => {
    const s = flatBattle(45);
    for (let i = 0; i < s.terrain.cols; i++) {
      const x = i * WORLD.step;
      s.terrain.h[i] = x < 400 ? 420 : 560;
    }
    const me = currentTank(s);
    me.x = 388;
    me.y = 420;
    me.driveDir = 1;
    run(s, 3);
    expect(me.y).toBeCloseTo(560, 0);
    expect(me.hp).toBeLessThan(me.maxHp - 30);
  });

  for (const weapon of ['baby', 'shield', 'emp', 'airstrike'] as const) {
    it(`rejects ${weapon} from the first airborne tick without spending a turn or ammo`, () => {
      const s = flatBattle(45);
      const tank = currentTank(s);
      tank.ammo[weapon] = 1;
      tank.fallFrom = tank.y -= 40;
      tank.fallVy = 0;
      const before = structuredClone(tank);
      expect(fireWeapon(s, { weapon, angle: 22, power: 76 })).toBe(false);
      expect(tank).toEqual(before);
      expect(s.phase).toBe('aim');
      run(s, 0.6);
      expect(tank.fallVy).toBeNull();
      expect(fireWeapon(s, { weapon })).toBe(true);
    });
  }

  it('collects a repair crate below the rim only after landing', () => {
    const s = flatBattle(46);
    const tank = currentTank(s);
    tank.hp = 50;
    tank.driveDir = 1;
    s.terrain.h.fill(540, 151);
    s.crates.push({ id: 8, kind: 'repair', x: 306, y: 532, vy: 0, landed: true });
    update(s, 1 / 120);
    expect(tank.fallVy).toBe(0);
    expect(tank.hp).toBe(50);
    expect(s.crates).toHaveLength(1);
    tank.driveDir = 0;
    run(s, 1);
    expect(tank.fallVy).toBeNull();
    expect(s.events.filter(e => e.type === 'cratePickup')).toHaveLength(1);
  });

  it('continues a saved fall across a turn change and applies landing damage once', () => {
    const s = flatBattle(47);
    const tank = currentTank(s);
    tank.armor = 0;
    tank.fallFrom = tank.y -= 100;
    tank.fallVy = 0;
    s.phase = 'between';
    s.betweenLeft = 0.25;
    run(s, 0.1);
    expect(tank.y).toBeGreaterThan(tank.fallFrom);
    const restored = deserializeBattle(JSON.parse(JSON.stringify(serializeBattle(s))));
    expect(restored.tanks[0]).toMatchObject({ fallFrom: 320, y: tank.y, fallVy: tank.fallVy });
    for (const game of [s, restored]) {
      run(game, 0.9);
      expect(currentTank(game).id).toBe(1);
      expect(game.tanks[0]).toMatchObject({ y: 420, fallVy: null, hp: 72 });
      expect(game.events.filter(e => e.type === 'fall')).toHaveLength(1);
      expect(game.events.filter(e => e.type === 'damage')).toHaveLength(1);
    }
  });

  for (const phase of ['flying', 'between'] as const) {
    it(`checks victory exactly once when a fall is lethal during ${phase}`, () => {
      const s = flatBattle(48);
      if (phase === 'flying') {
        expect(fireWeapon(s, { angle: 80, power: 90 })).toBe(true);
      } else {
        s.phase = 'between';
        s.betweenLeft = 0.5;
      }
      const foe = s.tanks[1]!;
      Object.assign(foe, { y: 419, fallFrom: 260, fallVy: 300 });
      run(s, 0.1);
      expect(foe).toMatchObject({ alive: false, y: 420, fallVy: null });
      expect(s.winner).toBe('player');
      expect(s.phase).toBe('over');
      expect(s.events.filter(e => e.type === 'damage' && e.killed)).toHaveLength(1);
      expect(s.events.filter(e => e.type === 'win')).toHaveLength(1);
    });
  }

  it('settles both lethal landings before choosing a winner', () => {
    const s = flatBattle(48);
    for (const t of s.tanks) Object.assign(t, { y: 419, fallFrom: 260, fallVy: 300 });
    update(s, 1 / 120);
    expect(s.winner).toBe('draw');
    expect(s.events.filter(e => e.type === 'damage' && e.killed)).toHaveLength(2);
    expect(s.events.filter(e => e.type === 'win')).toHaveLength(1);
  });

  it('does not snap an airborne tank to the ground when another shell explodes', () => {
    const s = flatBattle(49);
    const foe = s.tanks[1]!;
    Object.assign(foe, { y: 320, fallFrom: 320, fallVy: 0, armor: 0 });
    expect(fireWeapon(s, { weapon: 'baby' })).toBe(true);
    Object.assign(s.projectile!, { x: 80, y: 419, vx: 0, vy: 0 });
    update(s, 1 / 120);
    expect(foe.y).toBeCloseTo(320 + WORLD.gravity / 120 ** 2, 6);
    expect(foe.hp).toBe(foe.maxHp);
    run(s, 1);
    expect(foe.hp).toBe(foe.maxHp - 28);
    expect(s.events.filter(e => e.type === 'damage' && e.tankId === foe.id)).toHaveLength(1);
  });

  it('waits for the computer to land before planning or firing', () => {
    const s = flatBattle(50);
    const tank = currentTank(s);
    Object.assign(tank, { human: false, aiDrove: true, fallFrom: 340, y: 340, fallVy: 0 });
    s.aiDelay = 0;
    run(s, 0.4);
    expect(tank.y).toBeGreaterThan(340);
    expect(tank.shots).toBe(0);
    run(s, 0.6);
    expect(tank.fallVy).toBeNull();
    expect(tank.shots).toBe(1);
  });

  it('snow keeps momentum after releasing the drive button', () => {
    const s = flatBattle(46, { mode: 'duel', seed: 46, arena: 'snow' });
    const me = currentTank(s);
    me.driveDir = 1;
    run(s, 0.5);
    const xAtRelease = me.x;
    me.driveDir = 0;
    run(s, 0.3);
    expect(me.x).toBeGreaterThan(xAtRelease + 5);
  });

  it('EMP skips the target driving on its next turn', () => {
    const s = flatBattle(47);
    const me = currentTank(s);
    me.ammo.emp = 1;
    expect(fireWeapon(s, { weapon: 'emp' })).toBe(true);
    const foe = s.tanks.find((t) => !t.human)!;
    expect(foe.emp).toBe(1);
    run(s, 1.2); // between -> enemy turn begins
    expect(currentTank(s).human).toBe(false);
    expect(currentTank(s).fuel).toBe(0);
    const x = foe.x;
    foe.human = true;
    foe.driveDir = 1;
    run(s, 0.4);
    expect(foe.x).toBe(x);
  });
});

describe('new weapons', () => {
  it('bouncer bounces before exploding', () => {
    const s = flatBattle(50);
    const me = currentTank(s);
    me.ammo.bouncer = 1;
    expect(fireWeapon(s, { angle: 55, power: 45, weapon: 'bouncer' })).toBe(true);
    run(s, 8);
    expect(s.events.some((e) => e.type === 'bounce')).toBe(true);
    expect(s.events.some((e) => e.type === 'explode' && e.weapon === 'bouncer')).toBe(true);
  });

  it('drill cluster burrows chambers below the surface', () => {
    const s = flatBattle(51);
    const me = currentTank(s);
    me.ammo.drill = 1;
    expect(fireWeapon(s, { angle: 45, power: 55, weapon: 'drill' })).toBe(true);
    run(s, 8);
    expect(s.events.some((e) => e.type === 'split' && e.count === 3)).toBe(true);
    const x = s.lastImpact!.x;
    expect(s.terrain.y(x)).toBeGreaterThan(440);
  });

  it('dirt bomb adds ground instead of removing it', () => {
    const s = flatBattle(52);
    const me = currentTank(s);
    me.ammo.dirt = 1;
    expect(fireWeapon(s, { angle: 45, power: 55, weapon: 'dirt' })).toBe(true);
    run(s, 6);
    expect(s.events.some((e) => e.type === 'dirt')).toBe(true);
    let min = 420;
    for (const h of s.terrain.h) min = Math.min(min, h);
    expect(min).toBeLessThan(400);
  });

  it('keeps all four bomb lanes even for strikes aimed past either edge', () => {
    const s = flatBattle(53);
    for (const facing of [-1, 1] as const) {
      const edge = facing < 0 ? 0 : WORLD.w;
      const aim = { x: edge, y: 420, facing, angle: 20, power: 100 };
      const center = predictImpactX(s, aim);
      const lanes = airstrikeBombs(edge, facing).map(b => b.x);
      const start = facing < 0 ? 20 : WORLD.w - 230;
      expect(lanes).toEqual([start, start + 70, start + 140, start + 210]);
      expect(center).toBe(start + 105);
      expect(airstrikeBombs(center, facing)).toEqual(airstrikeBombs(edge, facing));
    }
  });

  it('declares the actual payload of each airstrike bomb', () => {
    const s = flatBattle(53);
    currentTank(s).ammo.airstrike = 1;
    expect(fireWeapon(s, { weapon: 'airstrike' })).toBe(true);
    run(s, 0.8);
    const bombs = [s.projectile!, ...s.extra];
    expect(bombs).toHaveLength(4);
    for (const bomb of bombs) expect(bomb.weapon).toBe('missile');
    expect(WEAPONS.missile).toMatchObject({ radius: 46, damage: 42 });
    expect(WEAPONS.airstrike).toMatchObject({ radius: 46, damage: 42 });
  });

  it('airstrike drops four bombs around the predicted impact', () => {
    const s = flatBattle(53);
    const me = currentTank(s);
    me.ammo.airstrike = 1;
    expect(fireWeapon(s, { angle: 45, power: 60, weapon: 'airstrike' })).toBe(true);
    expect(s.events.some((e) => e.type === 'airstrike')).toBe(true);
    run(s, 8);
    const bombs = s.events.filter((e) => e.type === 'explode' && e.weapon === 'missile' && e.small);
    expect(bombs.length).toBeGreaterThanOrEqual(4);
  });

  it('homing shell steers toward the target', () => {
    const a = flatBattle(54);
    a.tanks.find((t) => !t.human)!.x = 680;
    fireWeapon(a, { angle: 22, power: 52, weapon: 'baby' });
    const babyX = impactX(a);
    const b = flatBattle(54);
    b.tanks.find((t) => !t.human)!.x = 680;
    b.tanks.find((t) => t.human)!.ammo.homing = 1;
    fireWeapon(b, { angle: 22, power: 52, weapon: 'homing' });
    const homingX = impactX(b);
    expect(Math.abs(homingX - 680)).toBeLessThan(Math.abs(babyX - 680));
  });

  it('every weapon has a distinct identity and sane numbers', () => {
    const ids = Object.keys(WEAPONS);
    expect(ids.length).toBeGreaterThanOrEqual(16);
    for (const id of ids) {
      const w = WEAPONS[id as keyof typeof WEAPONS];
      expect(w.he.length).toBeGreaterThan(0);
      expect(w.en.length).toBeGreaterThan(0);
      expect(w.radius).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('battlefield events', () => {
  it('crates parachute in on later turns and can be picked up', () => {
    const s = flatBattle(60);
    // A random EMP on turn two disables driving on the pickup turn.
    s.tanks[1]!.ammo.emp = 0;
    for (const t of s.tanks) {
      t.maxHp = 500;
      t.hp = 500;
    }
    let dropped = false;
    for (let i = 0; i < 120 * 90 && !dropped; i++) {
      if (s.phase === 'aim' && currentTank(s).human) {
        fireWeapon(s, { angle: 85, power: 15, weapon: 'baby' });
      }
      update(s, 1 / 120);
      dropped = s.events.some((e) => e.type === 'crateDrop');
      if (s.phase === 'over') break;
    }
    expect(dropped).toBe(true);
    // Force a landed repair crate onto the player and drive over it.
    const me = currentTank(s);
    expect(me.human).toBe(true);
    expect(s.phase).toBe('aim');
    expect(me.fuel).toBeGreaterThan(0);
    const before = me.x;
    me.hp = 50;
    s.crates.push({ id: 999, kind: 'repair', x: me.x + 12, y: me.y - 8, vy: 0, landed: true });
    me.driveDir = 1;
    run(s, 0.4);
    expect(me.x).toBeGreaterThan(before);
    expect(me.hp).toBe(78);
    expect(s.crates.some(c => c.id === 999)).toBe(false);
    expect(s.events.some((e) => e.type === 'cratePickup' && e.kind === 'repair')).toBe(true);
  });

  it('explosive barrels chain when hit', () => {
    const s = flatBattle(61);
    // The second barrel is outside the missile blast. Resolve only the player's shot.
    s.tanks[1]!.x = 740;
    s.barrels = [540, 600].map((x, id) => ({ id, x, y: 420, alive: true }));
    currentTank(s).ammo.missile = 1;
    expect(fireWeapon(s, { angle: 45, power: 32, weapon: 'missile' })).toBe(true);
    for (let n = 0; n < 600 && s.phase === 'flying'; n++) update(s, 1 / 120);
    expect(s.events.filter(e => e.type === 'barrel')).toHaveLength(2);
    expect(s.barrels.map(b => b.alive)).toEqual([false, false]);
  });

  it('wind is announced at turn start and respects the strength option', () => {
    const calm = createBattle({ mode: 'duel', seed: 70, windStrength: 'calm' });
    const storm = createBattle({ mode: 'duel', seed: 70, windStrength: 'storm' });
    expect(Math.abs(calm.wind)).toBeLessThanOrEqual(3.5);
    expect(Math.abs(storm.wind)).toBeGreaterThanOrEqual(3.5);
    const s = flatBattle(71);
    fireWeapon(s, { angle: 80, power: 20, weapon: 'baby' });
    run(s, 6);
    expect(s.events.some((e) => e.type === 'wind')).toBe(true);
  });

  it('keeps storm winds within the displayed range in snow', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const s = createBattle({ mode: 'duel', seed, arena: 'snow', windStrength: 'storm' });
      expect(Math.abs(s.wind)).toBeLessThanOrEqual(12);
    }
  });

  it('canyon bridges break under fire and drop what stands on them', () => {
    const s = createBattle({ mode: 'duel', seed: 80, arena: 'canyon' });
    const t = s.terrain;
    expect(t.bridges.length).toBe(2);
    const b = t.bridges[0]!;
    const cx = (b.x0 + b.x1) / 2;
    const deckY = t.y(cx);
    expect(deckY).toBeLessThan(t.groundY(cx));
    const rider = s.tanks[1]!;
    Object.assign(rider, { x: cx, y: deckY, armor: 0 });
    expect(fireWeapon(s, { weapon: 'baby' })).toBe(true);
    Object.assign(s.projectile!, { x: cx, y: deckY - 1, vx: 0, vy: 0 });
    update(s, 1 / 120);
    expect(s.events.filter(e => e.type === 'bridge')).toHaveLength(1);
    expect(rider.y).toBe(t.groundY(cx));
    expect(rider.hp).toBeLessThan(rider.maxHp);
    expect(b.alive).toBe(false);
    expect(t.y(cx)).toBeGreaterThan(deckY + 50);
  });

  it('volcano lava burns tanks that park in it', () => {
    const s = createBattle({ mode: 'duel', seed: 81, arena: 'volcano' });
    expect(s.terrain.lava.length).toBeGreaterThan(0);
    const pool = s.terrain.lava[0]!;
    const me = currentTank(s);
    me.x = (pool.x0 + pool.x1) / 2;
    me.y = s.terrain.y(me.x);
    const hpBefore = me.hp;
    fireWeapon(s, { angle: 85, power: 15, weapon: 'baby' });
    run(s, 8);
    expect(s.events.some((e) => e.type === 'lava')).toBe(true);
    expect(me.hp).toBeLessThan(hpBefore);
  });
});

describe('tank classes and teams', () => {
  it('classes have real trade-offs and unlock by wins', () => {
    expect(TANK_CLASSES.heavy.maxHp).toBeGreaterThan(TANK_CLASSES.scout.maxHp);
    expect(TANK_CLASSES.scout.fuel).toBeGreaterThan(TANK_CLASSES.heavy.fuel);
    expect(TANK_CLASSES.artillery.damageMul).toBeGreaterThan(TANK_CLASSES.standard.damageMul);
    expect(classUnlocked('heavy', 1)).toBe(false);
    expect(classUnlocked('heavy', 2)).toBe(true);
    expect(classUnlocked('engineer', 6)).toBe(true);
  });

  it('hotseat supports four players', () => {
    const s = createBattle({ mode: 'hotseat', seed: 90, hotseatPlayers: 4 });
    expect(s.tanks.length).toBe(4);
    expect(s.tanks.every((t) => t.human)).toBe(true);
    for (const t of s.tanks) if (t.id !== 3) t.alive = false;
    expect(checkVictory(s)).toBe(true);
    expect(s.winner).toBe('p4');
  });

  it('teams mode gives the player an ally', () => {
    const s = createBattle({ mode: 'rumble', seed: 91, enemyCount: 2, teams: true });
    expect(s.tanks.length).toBe(4);
    const ally = s.tanks.find((t) => !t.human && t.team === 0);
    expect(ally).toBeTruthy();
    expect(s.tanks.filter((t) => t.team === 1).length).toBe(2);
  });
});

describe('campaign', () => {
  it('has twelve stages with a boss at the end of each region', () => {
    expect(CAMPAIGN_STAGES.length).toBe(12);
    const bosses = CAMPAIGN_STAGES.filter((s) => s.boss).map((s) => s.id);
    expect(bosses).toEqual([4, 8, 12]);
    expect(CAMPAIGN_STAGES[2]!.enemies).toBe(2);
    expect(CAMPAIGN_STAGES[2]!.difficulty).toBe('normal');
  });

  it('boss battles field an armoured boss and an ally', () => {
    const s = createBattle({ mode: 'campaign', stage: 4, seed: 95 });
    const boss = s.tanks.find((t) => t.team !== 0 && t.armor > 0)!;
    expect(boss).toBeTruthy();
    expect(boss.maxHp).toBeGreaterThanOrEqual(210);
    expect(boss.shield).toBe(true);
    expect(s.tanks.length).toBe(3);
    expect(s.goal).toBe('boss');
  });

  it('protect stages spawn a tower and losing it loses the battle', () => {
    const s = createBattle({ mode: 'campaign', stage: 6, seed: 96 });
    expect(s.tower).toBeTruthy();
    s.tower!.hp = 0;
    expect(checkVictory(s)).toBe(true);
    expect(s.winner).toBe('enemy');
  });

  it('turn-limited stages are lost when the player turns run out', () => {
    const s = createBattle({ mode: 'campaign', stage: 5, seed: 97 });
    expect(s.turnLimit).toBe(8);
    s.playerTurns = 8;
    s.turnIndex = s.order.length - 1; // next turn wraps to the player
    s.phase = 'between';
    s.betweenLeft = 0;
    update(s, 1 / 120);
    expect(s.winner).toBe('enemy');
    expect(s.phase).toBe('over');
  });

  it('stars reward health and accuracy', () => {
    expect(stageStars(0.9, 0.5, null, 4)).toBe(3);
    expect(stageStars(0.2, 0.1, null, 4)).toBe(1);
    expect(stageStars(0.9, 0.1, 8, 6)).toBe(3);
  });
});

describe('save migration and battle resume', () => {
  it('copies only known own keys and finite counts from either campaign format', () => {
    const ammo = Object.create({ roller: 88 });
    Object.assign(ammo, { missile: -4, nuke: NaN, fake: 999, shield: 2.2 });
    const bad = Object.assign(Object.create({ wins: 11 }), {
      v: 2, stage: Infinity, scrap: -300, battles: '5', paint: 'bad', tankClass: 'constructor',
      stars: { 1: 13, 2: -5, 3: '3', 13: 1 }, ammo,
    });
    const fixed = migrateCampaignSave(bad);
    expect(fixed).toMatchObject({ stage: 1, wins: 0, scrap: 0, battles: 0, tankClass: 'standard', paint: '#3fd6b6' });
    expect(fixed.ammo).toEqual({ missile: 0, nuke: 0, shield: 2 });
    expect(fixed.stars).toEqual({ 1: 3, 2: 0, 3: 0 });
    expect(migrateCampaignSave({ ammo, stage: NaN }).ammo).toEqual(fixed.ammo);
    expect(migrateCampaignSave(JSON.parse('{"v":2,"tankClass":"__proto__","ammo":{"__proto__":3}}')).ammo).toEqual({});
    fixed.stars[1] = 2;
    expect(migrateCampaignSave(null).stars).toEqual({});
  });

  it('restores unlimited ammo and releases held drive inputs across a real JSON round trip', () => {
    const s = flatBattle(12);
    currentTank(s).driveDir = 1;
    const saved = JSON.parse(JSON.stringify(serializeBattle(s)));
    const me = currentTank(deserializeBattle(saved));
    expect(me.driveDir).toBe(0);
    expect(me.ammo.baby).toBe(Infinity);
    expect(() => deserializeBattle({ ...saved, phase: 'flying' })).toThrow();
    expect(() => deserializeBattle({ ...saved, order: [0, 0] })).toThrow();
    saved.tanks[0].weapon = 'constructor';
    expect(() => deserializeBattle(saved)).toThrow();
  });

  it('migrates a real 1.0.0 save', () => {
    const old = { stage: 3, scrap: 450, ammo: { missile: 2, roller: 1 }, done: false, wins: 2 };
    const m = migrateCampaignSave(old);
    expect(m.v).toBe(2);
    expect(m.stage).toBe(3);
    expect(m.scrap).toBe(450);
    expect(m.wins).toBe(2);
    expect(m.ammo.missile).toBe(2);
    expect(m.stars[1]).toBe(1);
    expect(m.stars[2]).toBe(1);
  });

  it('a finished 1.0.0 campaign continues at stage five', () => {
    const old = { stage: 4, scrap: 900, ammo: {}, done: true, wins: 4 };
    const m = migrateCampaignSave(old);
    expect(m.stage).toBe(5);
    expect(m.done).toBe(false);
    expect(m.stars[4]).toBe(1);
  });

  it('ignores a premature completion flag without reopening a finished campaign', () => {
    for (const stage of [1, 4, 11, 12, 13]) {
      expect(migrateCampaignSave({ v: 2, stage, done: true }).done).toBe(stage >= 12);
    }
    expect(migrateCampaignSave({ v: 2, stage: 12 }).done).toBe(false);
    expect(migrateCampaignSave({ v: 2, stage: 13 }).done).toBe(true);
  });

  it('garbage saves fall back to defaults', () => {
    expect(migrateCampaignSave(null).stage).toBe(DEFAULT_CAMPAIGN.stage);
    expect(migrateCampaignSave('nope').scrap).toBe(0);
  });

  it('a serialized battle resumes with the same rng stream', () => {
    const s = createBattle({ mode: 'duel', seed: 100, difficulty: 'normal' });
    const data = serializeBattle(s)!;
    expect(data).toBeTruthy();
    const restored = deserializeBattle(JSON.parse(JSON.stringify(data)));
    for (const game of [s, restored]) {
      expect(fireWeapon(game, { weapon: 'baby', angle: 60, power: 38 })).toBe(true);
      run(game, 12);
      expect(game.turn).toBeGreaterThan(data.turn);
      expect(game.rng.state).not.toBe(data.rngState);
    }
    expect(restored.rng.state).toBe(s.rng.state);
    expect(restored.turn).toBe(s.turn);
    expect(restored.wind).toBe(s.wind);
    expect(restored.tanks).toEqual(s.tanks);
    expect(restored.terrain.h).toEqual(s.terrain.h);
  });

  it('does not serialize mid-flight or finished battles', () => {
    const s = flatBattle(101);
    fireWeapon(s, { angle: 45, power: 60, weapon: 'baby' });
    expect(serializeBattle(s)).toBeNull();
  });
});

describe('AI behaviour', () => {
  it('plans and fires a turn well inside 1.5 seconds', () => {
    const s = createBattle({ mode: 'rumble', seed: 110, enemyCount: 3, difficulty: 'hard' });
    const world: AiWorld = {
      terrain: s.terrain,
      tanks: s.tanks as unknown as AiTank[],
      wind: s.wind,
      stage: s.stage,
      rng: s.rng,
      crates: s.crates,
      barrels: s.barrels,
      arena: s.arena,
    };
    const tank = s.tanks.find((t) => !t.human)!;
    const t0 = performance.now();
    const drive = planAiDrive(world, tank);
    const shot = chooseAiShot(world, tank);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1500);
    if (drive) expect(drive.dist).toBeGreaterThan(0);
    expect(shot).not.toBeNull();
    expect(tank.ammo[shot!.weapon]).toBeGreaterThan(0);
    s.turnIndex = s.order.indexOf(tank.id);
    expect(fireWeapon(s, shot!)).toBe(true);
    expect(tank.shots).toBe(1);
  });

  it('refuses a drive across a live barrel to a clear destination', () => {
    const s = flatBattle(111);
    const t = currentTank(s);
    s.tanks[1]!.x = 740;
    s.crates.push({ id: 1, x: 425, y: 420, landed: true, kind: 'repair', vy: 0 });
    const barrel = { id: 1, x: 360, y: 420, alive: true };
    s.barrels.push(barrel);
    expect(planAiDrive(s, t)).toBeNull();
    barrel.alive = false;
    expect(planAiDrive(s, t)).toEqual({ dir: 1, dist: 125 });
  });

  it('learns the target selected at launch even when the shot kills it', () => {
    const s = flatBattle(112);
    const shooter = currentTank(s);
    shooter.human = false;
    shooter.ai = { aimErr: 0, powerErr: 0, smart: false };
    s.aiDelay = 0;
    const target = s.tanks[1]!;
    Object.assign(target, { hp: 1, armor: 0 });
    update(s, 1 / 120);
    expect(shooter.shots).toBe(1);
    for (let n = 0; n < 600 && s.phase === 'flying'; n++) update(s, 1 / 120);
    expect(target.alive).toBe(false);
    expect(shooter.aiMemory?.targetId).toBe(target.id);
  });

  it('corrects toward the previous miss', () => {
    const terrain = Terrain.generate(111);
    for (let i = 0; i < terrain.cols; i++) terrain.h[i] = 430;
    const mk = (mem: { targetId: number; dx: number; dy: number } | null): AiTank => ({
      id: 1, x: 250, y: 430, facing: 1, angle: 45, power: 60, hp: 100, alive: true, human: false,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0, powerErr: 0, smart: true }, aiMemory: mem,
    });
    const target: AiTank = {
      id: 0, x: 700, y: 430, facing: -1, angle: 45, power: 60, hp: 100, alive: true, human: true,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0, powerErr: 0, smart: false },
    };
    const world: AiWorld = { terrain, tanks: [target, mk(null)], wind: 0, stage: 3, rng: () => 0.5 };
    const plain = chooseAiShot(world, mk(null))!;
    expect(chooseAiShot(world, mk({ targetId: 2, dx: 100, dy: 0 }))).toEqual(plain);
    const corrected = chooseAiShot(world, mk({ targetId: 0, dx: 100, dy: 0 }))!;
    const missPlain = simulateShot(world, mk(null), plain.angle, plain.power, 'baby', target);
    expect(missPlain).toBeLessThan(20);
    // With a remembered 100-unit overshoot the AI aims ~55 units short on purpose.
    const ixPlain = groundImpactX(mk(null), plain.angle, plain.power, 0, terrain);
    const ixCorrected = groundImpactX(mk({ targetId: 0, dx: 100, dy: 0 }), corrected.angle, corrected.power, 0, terrain);
    expect(ixPlain - ixCorrected).toBeGreaterThan(35);
    expect(ixPlain - ixCorrected).toBeLessThan(75);
  });

  it('drives out of a hole to regain line of sight', () => {
    const terrain = {
      y(x: number): number {
        return Math.abs(x - 400) < 60 ? 520 : 400;
      },
      slope(x: number): number {
        return (this.y(x + 8) - this.y(x - 8)) / 16;
      },
    };
    const shooter: AiTank = {
      id: 1, x: 400, y: 520, facing: 1, angle: 45, power: 60, hp: 100, alive: true, human: false,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 3, powerErr: 5, smart: true }, fuel: 100,
    };
    const target: AiTank = {
      id: 0, x: 750, y: 400, facing: -1, angle: 45, power: 60, hp: 100, alive: true, human: true,
      ammo: { baby: Infinity } as AiTank['ammo'], weapon: 'baby',
      ai: { aimErr: 0, powerErr: 0, smart: false },
    };
    const drive = planAiDrive({ terrain, tanks: [target, shooter], wind: 0, stage: 3, rng: () => 0.5 }, shooter);
    expect(drive).not.toBeNull();
  });

  it('first shots are rougher than corrected shots on easy', () => {
    expect(DIFFICULTIES.easy.firstShot).toBeGreaterThan(DIFFICULTIES.insane.firstShot);
    const easy = createBattle({ mode: 'duel', seed: 112, difficulty: 'easy' });
    const insane = createBattle({ mode: 'duel', seed: 112, difficulty: 'insane' });
    expect(previewArc(easy).length).toBeGreaterThan(previewArc(insane).length);
  });
});

describe('turn goal counts the player own turns', () => {
  it('playerTurns advances only on the player turns, not every tank', () => {
    const s = createBattle({ mode: 'campaign', stage: 5, seed: 200 });
    expect(s.playerTurns).toBe(1); // player opens
    const startTurn = s.turn;
    // play through one full round (player + enemy); playerTurns must rise by 1
    const me = currentTank(s);
    me.facing = 1;
    fireWeapon(s, { angle: 80, power: 20, weapon: 'baby' });
    for (let i = 0; i < 120 * 30 && s.turn < startTurn + 2; i++) update(s, 1 / 120);
    expect(s.turn).toBeGreaterThanOrEqual(startTurn + 2);
    expect(s.playerTurns).toBe(2);
  });

  it('the turn limit triggers on playerTurns, giving the player turnLimit shots', () => {
    const s = createBattle({ mode: 'campaign', stage: 5, seed: 201 });
    const limit = s.turnLimit!;
    expect(limit).toBe(8);
    // force the player to have used all its turns; the next player turn loses
    s.playerTurns = limit;
    s.turnIndex = s.order.length - 1; // next turn wraps to the player
    s.phase = 'between';
    s.betweenLeft = 0;
    update(s, 1 / 120);
    expect(s.playerTurns).toBe(limit + 1);
    expect(s.winner).toBe('enemy');
    expect(s.phase).toBe('over');
  });

  it('playerTurns survives save/resume', () => {
    const s = createBattle({ mode: 'campaign', stage: 5, seed: 202 });
    s.playerTurns = 3;
    const data = serializeBattle(s)!;
    const r = deserializeBattle(JSON.parse(JSON.stringify(data)));
    expect(r.playerTurns).toBe(3);
  });
});
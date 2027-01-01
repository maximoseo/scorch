import { chooseAiShot, type AiTank, type AiWorld } from './ai';
import { barrelTip, clamp, launchSpeed, DEG } from './ballistics';
import { gauss, hashSeed, makeRng, randRange, type Rng } from './rng';
import { Terrain, WORLD, spawnPositions } from './terrain';
import {
  WEAPONS,
  WEAPON_ORDER,
  isUnlocked,
  type WeaponId,
} from './weapons';

export type Mode = 'duel' | 'rumble' | 'hotseat' | 'campaign';
export type Difficulty = 'easy' | 'normal' | 'hard' | 'insane';
export type Phase = 'aim' | 'flying' | 'between' | 'over';
export type Winner = 'player' | 'enemy' | 'p1' | 'p2' | 'draw';

export interface Tank {
  id: number;
  callsign: string;
  human: boolean;
  color: string;
  x: number;
  y: number;
  facing: 1 | -1;
  angle: number;
  power: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  shield: boolean;
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  shots: number;
  hits: number;
  damage: number;
  kills: number;
  ai: { aimErr: number; powerErr: number; smart: boolean };
}

export interface Projectile {
  id: number;
  owner: number;
  weapon: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  trail: Array<{ x: number; y: number }>;
  split: boolean;
  small: boolean;
  rolling: boolean;
  rollDir: 1 | -1;
  rollStart: number;
  flatTime: number;
}

export interface Fire {
  x: number;
  y: number;
  r: number;
  left: number;
}

export type GameEvent =
  | { type: 'fire'; x: number; y: number; weapon: WeaponId; owner: number }
  | { type: 'split'; x: number; y: number; count: number }
  | { type: 'explode'; x: number; y: number; radius: number; weapon: WeaponId; small: boolean }
  | { type: 'damage'; tankId: number; amount: number; x: number; y: number; killed: boolean }
  | { type: 'shield'; tankId: number }
  | { type: 'burn'; tankId: number; x: number; y: number }
  | { type: 'fall'; tankId: number; x: number; y: number }
  | { type: 'turn'; tankId: number; turn: number }
  | { type: 'win'; winner: Winner; tankId: number | null };

export interface GameState {
  mode: Mode;
  difficulty: Difficulty;
  stage: number;
  seed: number;
  rng: Rng;
  terrain: Terrain;
  tanks: Tank[];
  order: number[];
  turnIndex: number;
  turn: number;
  wind: number;
  phase: Phase;
  betweenLeft: number;
  aiDelay: number;
  projectile: Projectile | null;
  extra: Projectile[];
  fires: Fire[];
  winner: Winner | null;
  winnerTank: number | null;
  events: GameEvent[];
  nextId: number;
}

export const DIFFICULTIES: Record<
  Difficulty,
  { aimErr: number; powerErr: number; smart: boolean }
> = {
  easy: { aimErr: 6.5, powerErr: 12, smart: false },
  normal: { aimErr: 3.5, powerErr: 7, smart: true },
  hard: { aimErr: 1.8, powerErr: 3.5, smart: true },
  insane: { aimErr: 0.7, powerErr: 1.5, smart: true },
};

export interface CampaignStage {
  id: number;
  he: string;
  en: string;
  enemies: number;
  difficulty: Difficulty;
  reward: number;
}

export const CAMPAIGN_STAGES: CampaignStage[] = [
  { id: 1, he: 'הגבול המאובק', en: 'Dustline', enemies: 1, difficulty: 'easy', reward: 260 },
  { id: 2, he: 'רכס הברזל', en: 'Iron Ridge', enemies: 1, difficulty: 'normal', reward: 360 },
  { id: 3, he: 'קניון התופת', en: 'Fury Canyon', enemies: 2, difficulty: 'normal', reward: 480 },
  { id: 4, he: 'הליבה', en: 'The Core', enemies: 1, difficulty: 'hard', reward: 700 },
];

const CALLSIGNS = ['ALFA', 'RUST', 'VEX', 'MOTH', 'ONYX'];
const ENEMY_COLORS = ['#ff6b6b', '#ffa94d', '#c77dff', '#ff8fa3'];
const PLAYER_COLOR = '#4be0c0';
const P2_COLOR = '#ffd166';

export interface BattleOptions {
  mode: Mode;
  seed?: number;
  difficulty?: Difficulty;
  stage?: number;
  enemyCount?: number;
  playerAmmo?: Partial<Record<WeaponId, number>>;
  playerHp?: number;
}

export function buildAmmo(
  stage: number,
  overrides?: Partial<Record<WeaponId, number>>,
): Record<WeaponId, number> {
  const ammo = {} as Record<WeaponId, number>;
  for (const id of WEAPON_ORDER) {
    const def = WEAPONS[id];
    if (def.ammo === null) ammo[id] = Infinity;
    else ammo[id] = isUnlocked(id, stage) ? def.ammo : 0;
  }
  if (overrides) {
    for (const [k, v] of Object.entries(overrides) as Array<[WeaponId, number]>) {
      if (k === 'baby') continue;
      if (v > 0) ammo[k] = Math.max(ammo[k] === Infinity ? 0 : ammo[k], v);
    }
  }
  return ammo;
}

function randomWind(rng: Rng): number {
  const mag = 0.6 + rng() * 9.4;
  const sign = rng() < 0.5 ? -1 : 1;
  return Math.round(sign * mag * 2) / 2;
}

export function currentTank(state: GameState): Tank {
  return state.tanks[state.order[state.turnIndex]!]!;
}

export function createBattle(opts: BattleOptions): GameState {
  const seed = opts.seed ?? (Date.now() >>> 0);
  const rng = makeRng(seed);
  const stage = opts.stage ?? 4;
  const mode = opts.mode;

  let difficulty: Difficulty = opts.difficulty ?? 'normal';
  let enemyCount = opts.enemyCount ?? 1;
  if (mode === 'campaign') {
    const st = CAMPAIGN_STAGES[Math.min(CAMPAIGN_STAGES.length, Math.max(1, stage)) - 1]!;
    difficulty = st.difficulty;
    enemyCount = st.enemies;
  }
  if (mode === 'duel') enemyCount = 1;
  if (mode === 'rumble') enemyCount = opts.enemyCount ?? 3;
  if (mode === 'hotseat') enemyCount = 1;

  const terrain = Terrain.generate(seed);
  const total = mode === 'hotseat' ? 2 : 1 + enemyCount;
  const slots = spawnPositions(total, terrain, rng).sort((a, b) => a - b);

  const tanks: Tank[] = [];
  const diff = DIFFICULTIES[difficulty];

  const makeTank = (
    id: number,
    x: number,
    human: boolean,
    color: string,
    callsign: string,
    ammo: Record<WeaponId, number>,
  ): Tank => ({
    id,
    callsign,
    human,
    color,
    x,
    y: terrain.y(x),
    facing: x < WORLD.w / 2 ? 1 : -1,
    angle: 45,
    power: 60,
    hp: 100,
    maxHp: 100,
    alive: true,
    shield: false,
    weapon: 'baby',
    ammo,
    shots: 0,
    hits: 0,
    damage: 0,
    kills: 0,
    ai: { aimErr: diff.aimErr, powerErr: diff.powerErr, smart: diff.smart },
  });

  if (mode === 'hotseat') {
    tanks.push(makeTank(0, slots[0]!, true, PLAYER_COLOR, 'P1', buildAmmo(3)));
    tanks.push(makeTank(1, slots[1]!, true, P2_COLOR, 'P2', buildAmmo(3)));
    tanks[0]!.facing = 1;
    tanks[1]!.facing = -1;
  } else {
    // Player takes the second slot in rumbles so there is action on both sides.
    const playerSlot = mode === 'rumble' && slots.length > 2 ? 1 : 0;
    const playerX = slots[playerSlot]!;
    let enemyI = 0;
    for (let s = 0; s < slots.length; s++) {
      if (s === playerSlot) continue;
      tanks.push(
        makeTank(
          tanks.length + 1,
          slots[s]!,
          false,
          ENEMY_COLORS[enemyI % ENEMY_COLORS.length]!,
          CALLSIGNS[(enemyI + 1) % CALLSIGNS.length]!,
          buildAmmo(stage),
        ),
      );
      enemyI++;
    }
    const playerAmmo = {} as Record<WeaponId, number>;
    if (mode === 'campaign') {
      for (const w of WEAPON_ORDER) playerAmmo[w] = w === 'baby' ? Infinity : 0;
      if (opts.playerAmmo) {
        for (const [w, v] of Object.entries(opts.playerAmmo) as Array<[WeaponId, number]>) {
          if (w !== 'baby') playerAmmo[w] = Math.max(0, v);
        }
      }
    } else {
      Object.assign(playerAmmo, buildAmmo(stage, opts.playerAmmo));
      if (opts.playerAmmo) {
        for (const w of WEAPON_ORDER) {
          if (w !== 'baby' && !isUnlocked(w, stage) && (opts.playerAmmo[w] ?? 0) > 0) playerAmmo[w] = opts.playerAmmo[w]!;
        }
      }
    }
    const player = makeTank(0, playerX, true, PLAYER_COLOR, CALLSIGNS[0]!, playerAmmo);
    if (opts.playerHp) player.hp = Math.min(100, opts.playerHp);
    tanks.unshift(player);
  }

  // Face opponents.
  for (const t of tanks) {
    const foes = tanks.filter((o) => o.human !== t.human && o.id !== t.id);
    if (mode === 'hotseat') continue;
    const target = foes.sort(
      (a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x),
    )[0];
    if (target) t.facing = target.x >= t.x ? 1 : -1;
  }

  const order = tanks.map((_, i) => i);
  if (mode === 'campaign' || mode === 'duel' || mode === 'rumble') {
    // The player always opens; the rest keep their left-to-right order.
    order.sort((a, b) => (tanks[a]!.human === tanks[b]!.human ? a - b : tanks[a]!.human ? -1 : 1));
  }

  const state: GameState = {
    mode,
    difficulty,
    stage,
    seed,
    rng,
    terrain,
    tanks,
    order,
    turnIndex: 0,
    turn: 0,
    wind: randomWind(rng),
    phase: 'between',
    betweenLeft: 0,
    aiDelay: 0,
    projectile: null,
    extra: [],
    fires: [],
    winner: null,
    winnerTank: null,
    events: [],
    nextId: 1,
  };
  beginTurn(state, true);
  return state;
}

function emit(state: GameState, ev: GameEvent): void {
  state.events.push(ev);
}

function beginTurn(state: GameState, first = false): void {
  if (!first) state.turn++;
  else state.turn = 1;
  const t = currentTank(state);
  // Shield only lasts until the owner's next turn.
  t.shield = false;
  if (!first) state.wind = randomWind(state.rng);

  // Napalm fires burn everyone standing in them at turn start.
  if (state.fires.length > 0) {
    for (const fire of state.fires) {
      for (const tank of state.tanks) {
        if (!tank.alive) continue;
        if (Math.abs(tank.x - fire.x) <= fire.r + 16) {
          emit(state, { type: 'burn', tankId: tank.id, x: tank.x, y: tank.y - 10 });
          applyDamage(state, tank, 9, -1, fire.x, fire.y - 10);
        }
      }
    }
    for (const fire of state.fires) fire.left--;
    state.fires = state.fires.filter((f) => f.left > 0);
    if (checkVictory(state)) return;
  }

  const cur = currentTank(state);
  state.phase = 'aim';
  state.aiDelay = 0.85 + state.rng() * 0.55;
  emit(state, { type: 'turn', tankId: cur.id, turn: state.turn });
}

function nextTurn(state: GameState): void {
  const n = state.order.length;
  for (let k = 1; k <= n; k++) {
    const idx = (state.turnIndex + k) % n;
    const tank = state.tanks[state.order[idx]!]!;
    if (tank.alive) {
      state.turnIndex = idx;
      beginTurn(state);
      return;
    }
  }
  checkVictory(state);
}

export function fireWeapon(
  state: GameState,
  opts: { angle?: number; power?: number; weapon?: WeaponId; facing?: 1 | -1 } = {},
): boolean {
  if (state.phase !== 'aim') return false;
  const t = currentTank(state);
  if (opts.facing) t.facing = opts.facing;
  if (opts.angle !== undefined) t.angle = clamp(Math.round(opts.angle), 0, 89);
  if (opts.power !== undefined) t.power = clamp(Math.round(opts.power), 10, 100);
  const weapon = opts.weapon ?? t.weapon;
  if (weapon !== 'baby' && weapon !== 'shield' && (t.ammo[weapon] ?? 0) <= 0) return false;
  if (weapon === 'shield' && (t.ammo.shield ?? 0) <= 0) return false;

  t.weapon = weapon;
  if (weapon === 'shield') {
    if (t.ammo.shield !== Infinity) t.ammo.shield -= 1;
    t.shield = true;
    t.shots++;
    emit(state, { type: 'shield', tankId: t.id });
    state.phase = 'between';
    state.betweenLeft = 0.55;
    return true;
  }

  if (t.ammo[weapon] !== Infinity) t.ammo[weapon] -= 1;
  t.shots++;
  const a = clamp(t.angle, 0, 89) * DEG;
  const sp = launchSpeed(t.power, weapon);
  const tip = barrelTip(t, t.angle);
  const projectile: Projectile = {
    id: state.nextId++,
    owner: t.id,
    weapon,
    x: tip.x,
    y: tip.y,
    vx: t.facing * Math.cos(a) * sp,
    vy: -Math.sin(a) * sp,
    age: 0,
    trail: [{ x: tip.x, y: tip.y }],
    split: false,
    small: false,
    rolling: false,
    rollDir: t.facing,
    rollStart: 0,
    flatTime: 0,
  };
  state.projectile = projectile;
  state.phase = 'flying';
  emit(state, { type: 'fire', x: tip.x, y: tip.y, weapon, owner: t.id });
  return true;
}

function spawnProjectile(
  state: GameState,
  owner: number,
  weapon: WeaponId,
  x: number,
  y: number,
  vx: number,
  vy: number,
  extraOpts: Partial<Projectile> = {},
): Projectile {
  return {
    id: state.nextId++,
    owner,
    weapon,
    x,
    y,
    vx,
    vy,
    age: 0,
    trail: [{ x, y }],
    split: true,
    small: false,
    rolling: false,
    rollDir: vx >= 0 ? 1 : -1,
    rollStart: 0,
    flatTime: 0,
    ...extraOpts,
  };
}

function applyDamage(
  state: GameState,
  tank: Tank,
  amount: number,
  attackerId: number,
  x: number,
  y: number,
  ignoreShield = false,
): void {
  if (!tank.alive || amount <= 0) return;
  let dmg = amount;
  if (tank.shield && !ignoreShield) dmg = Math.max(1, Math.round(dmg * 0.5));
  tank.hp = Math.max(0, tank.hp - dmg);
  const killed = tank.hp <= 0;
  emit(state, { type: 'damage', tankId: tank.id, amount: dmg, x, y, killed });
  if (attackerId >= 0 && attackerId !== tank.id) {
    const attacker = state.tanks[attackerId];
    if (attacker) {
      attacker.damage += dmg;
      if (killed) attacker.kills++;
    }
  }
  if (killed) tank.alive = false;
}

function explode(
  state: GameState,
  weaponId: WeaponId,
  x: number,
  y: number,
  ownerId: number,
  opts: { small?: boolean; radiusMul?: number; dmgMul?: number } = {},
): void {
  const def = WEAPONS[weaponId];
  const radius = def.radius * (opts.radiusMul ?? 1);
  const damage = def.damage * (opts.dmgMul ?? 1);
  const small = !!opts.small;
  emit(state, { type: 'explode', x, y, radius, weapon: weaponId, small });

  // Carve terrain (a deep enough blast reaches the surface it hit).
  const cy = Math.min(WORLD.h - 8, Math.max(y, state.terrain.y(x) - radius * 0.35));
  state.terrain.carve(x, cy, radius * 0.88);

  if (def.kind === 'napalm' && !small) {
    for (const off of [-88, -44, 0, 44, 88]) {
      const fx = clamp(x + off + randRange(state.rng, -10, 10), 20, WORLD.w - 20);
      state.fires.push({ x: fx, y: state.terrain.y(fx), r: 24, left: 2 });
    }
  }

  if (def.kind === 'cluster' && !small) {
    for (let i = 0; i < 6; i++) {
      const ang = randRange(state.rng, -Math.PI * 0.85, -Math.PI * 0.15);
      const sp = randRange(state.rng, 190, 330);
      state.extra.push(
        spawnProjectile(
          state,
          ownerId,
          'funky',
          x,
          y - 6,
          Math.cos(ang) * sp,
          Math.sin(ang) * sp,
          { small: true },
        ),
      );
    }
    emit(state, { type: 'split', x, y, count: 6 });
  }

  for (const t of state.tanks) {
    if (!t.alive) continue;
    const tx = t.x;
    const ty = t.y - 14;
    const d = Math.hypot(tx - x, ty - y);
    if (d > radius * 1.8) continue;
    let dmg = damage * Math.pow(1 - d / (radius * 1.8), 1.15);
    if (small) dmg = Math.max(dmg, 8);
    if (dmg < 1) continue;
    if (ownerId >= 0 && ownerId === t.id) dmg *= 0.6;
    applyDamage(state, t, Math.round(dmg), ownerId, x, y);
    if (attackerHit(ownerId, t)) {
      const owner = state.tanks[ownerId];
      if (owner) owner.hits++;
    }
  }

  // Settle tanks onto the reshaped ground.
  for (const t of state.tanks) {
    if (!t.alive) continue;
    const ny = state.terrain.y(t.x);
    const fall = ny - t.y;
    t.y = ny;
    if (fall > 4) {
      if (fall > 140) {
        emit(state, { type: 'fall', tankId: t.id, x: t.x, y: t.y });
        applyDamage(state, t, 999, ownerId, x, y, true);
      } else if (fall > 50) {
        applyDamage(state, t, Math.round((fall - 50) * 0.55), ownerId, x, y);
      }
    }
  }
}

function attackerHit(ownerId: number, target: Tank): boolean {
  const owner = ownerId >= 0 ? ownerId : -1;
  return owner !== target.id && target.hp < target.maxHp;
}

function stepProjectile(state: GameState, p: Projectile, h: number): boolean {
  const def = WEAPONS[p.weapon];
  p.age += h;

  if (p.rolling) {
    const nx = p.x + p.rollDir * 230 * h;
    if (nx < 8 || nx > WORLD.w - 8 || p.age - p.rollStart > 6) {
      explode(state, p.weapon, p.x, p.y, p.owner);
      return false;
    }
    const ny = state.terrain.y(nx);
    const rise = p.y - ny;
    if (rise > 1.6) {
      explode(state, p.weapon, p.x, p.y, p.owner);
      return false;
    }
    if (Math.abs(rise) < 0.35) p.flatTime += h;
    else p.flatTime = 0;
    if (p.flatTime > 0.3) {
      explode(state, p.weapon, nx, ny, p.owner);
      return false;
    }
    p.x = nx;
    p.y = ny;
    p.vx = p.rollDir * 230;
    p.vy = 0;
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 90) p.trail.shift();
    for (const t of state.tanks) {
      if (!t.alive) continue;
      if (t.id === p.owner && p.age - p.rollStart < 0.3) continue;
      if (Math.hypot(t.x - p.x, t.y - 12 - p.y) < 22) {
        explode(state, p.weapon, p.x, p.y, p.owner);
        return false;
      }
    }
    return true;
  }

  p.vy += WORLD.gravity * h;
  p.vx += state.wind * WORLD.windAccel * h;
  p.x += p.vx * h;
  p.y += p.vy * h;
  if (p.trail.length === 0 || Math.hypot(p.x - p.trail[p.trail.length - 1]!.x, p.y - p.trail[p.trail.length - 1]!.y) > 5) {
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 140) p.trail.shift();
  }

  // Out of bounds — the shot is lost.
  if (p.x < -80 || p.x > WORLD.w + 80 || p.y > WORLD.h + 260) return false;

  // MIRV splits at the top of its arc.
  if (def.kind === 'mirv' && !p.split && p.vy > 10 && p.age > 0.25) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const spread = (i - (n - 1) / 2) * 46;
      state.extra.push(
        spawnProjectile(
          state,
          p.owner,
          'mirv',
          p.x,
          p.y,
          p.vx + spread,
          p.vy * 0.72 - Math.abs(spread) * 0.08,
          { split: true },
        ),
      );
    }
    emit(state, { type: 'split', x: p.x, y: p.y, count: n });
    return false;
  }

  // Direct tank hit.
  if (p.age > 0.22) {
    for (const t of state.tanks) {
      if (!t.alive) continue;
      if (t.id === p.owner && p.age < 0.4) continue;
      if (Math.hypot(t.x - p.x, t.y - 14 - p.y) < 19) {
        explode(state, p.weapon, p.x, p.y, p.owner);
        return false;
      }
    }
  }

  const ty = state.terrain.y(p.x);
  if (p.y >= ty - 2) {
    if (def.kind === 'roller') {
      p.rolling = true;
      p.rollDir = p.vx >= 0 ? 1 : -1;
      p.rollStart = p.age;
      p.flatTime = 0;
      p.y = ty;
      return true;
    }
    if (def.kind === 'digger') {
      for (let i = 0; i < 6; i++) {
        state.terrain.carve(p.x, p.y + i * 14, 12);
      }
      explode(state, 'digger', p.x, p.y + 78, p.owner, { small: true });
      return false;
    }
    explode(state, p.weapon, p.x, Math.max(p.y, ty), p.owner, { small: p.small });
    return false;
  }
  return true;
}

export function checkVictory(state: GameState): boolean {
  if (state.winner) return true;
  const alive = state.tanks.filter((t) => t.alive);
  if (state.mode === 'hotseat') {
    if (alive.length <= 1) {
      const w = alive[0];
      state.winner = w ? (w.id === 0 ? 'p1' : 'p2') : 'draw';
      state.winnerTank = w ? w.id : null;
      state.phase = 'over';
      emit(state, { type: 'win', winner: state.winner, tankId: state.winnerTank });
      return true;
    }
    return false;
  }
  const humansAlive = alive.some((t) => t.human);
  const enemiesAlive = alive.some((t) => !t.human);
  if (!enemiesAlive && humansAlive) {
    const w = alive.find((t) => t.human)!;
    state.winner = 'player';
    state.winnerTank = w.id;
    state.phase = 'over';
    emit(state, { type: 'win', winner: 'player', tankId: w.id });
    return true;
  }
  if (!humansAlive) {
    state.winner = 'enemy';
    state.winnerTank = alive[0]?.id ?? null;
    state.phase = 'over';
    emit(state, { type: 'win', winner: 'enemy', tankId: state.winnerTank });
    return true;
  }
  return false;
}

function aiTurn(state: GameState): void {
  const tank = currentTank(state);
  const world: AiWorld = {
    terrain: state.terrain,
    tanks: state.tanks as unknown as AiTank[],
    wind: state.wind,
    stage: state.stage,
    rng: state.rng,
  };
  const shot = chooseAiShot(world, tank as unknown as AiTank);
  if (!shot) return;
  if (shot.weapon === 'shield') {
    fireWeapon(state, { weapon: 'shield' });
    return;
  }
  fireWeapon(state, { weapon: shot.weapon, angle: shot.angle, power: shot.power });
}

/** Advance the simulation by dt seconds (call every frame). */
export function update(state: GameState, dtRaw: number): void {
  if (state.phase === 'over') return;
  const dt = Math.min(0.05, Math.max(0, dtRaw));

  if (state.phase === 'between') {
    state.betweenLeft -= dt;
    if (state.betweenLeft <= 0) nextTurn(state);
    return;
  }

  if (state.phase === 'aim') {
    const t = currentTank(state);
    if (!t.human) {
      state.aiDelay -= dt;
      if (state.aiDelay <= 0) aiTurn(state);
    }
    return;
  }

  // phase === 'flying'
  let remaining = dt;
  while (remaining > 0 && state.phase === 'flying') {
    const h = Math.min(1 / 240, remaining);
    remaining -= h;
    const active: Projectile[] = [];
    if (state.projectile) active.push(state.projectile);
    for (const p of state.extra) active.push(p);
    state.projectile = null;
    state.extra = [];
    const alive: Projectile[] = [];
    for (const p of active) {
      if (stepProjectile(state, p, h)) alive.push(p);
    }
    if (alive.length > 0) {
      state.projectile = alive.shift()!;
      state.extra = [...alive, ...state.extra];
    }
    if (!state.projectile && state.extra.length === 0) {
      if (!checkVictory(state)) {
        state.phase = 'between';
        state.betweenLeft = 0.75;
      }
      return;
    }
  }
}

/** Short aim-guide arc (first ~0.9s of flight) used by the HUD hint. */
export function previewArc(state: GameState, points = 22): Array<{ x: number; y: number }> {
  const t = currentTank(state);
  const a = clamp(t.angle, 0, 89) * DEG;
  const sp = launchSpeed(t.power, t.weapon === 'shield' ? 'baby' : t.weapon);
  const tip = barrelTip(t, t.angle);
  let x = tip.x;
  let y = tip.y;
  let vx = t.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const out: Array<{ x: number; y: number }> = [{ x, y }];
  const h = 1 / 60;
  for (let i = 0; i < points * 1.8 && out.length < points; i++) {
    vy += WORLD.gravity * h;
    vx += state.wind * WORLD.windAccel * h;
    x += vx * h;
    y += vy * h;
    if (y >= state.terrain.y(x)) {
      out.push({ x, y: state.terrain.y(x) });
      break;
    }
    if (i % 2 === 0) out.push({ x, y });
  }
  return out;
}

export { gauss, hashSeed };

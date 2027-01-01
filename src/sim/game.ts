import { chooseAiShot, planAiDrive, type AiTank, type AiWorld } from './ai';
import { ARENAS, type ArenaId } from './arenas';
import { barrelTip, clamp, launchSpeed, DEG } from './ballistics';
import { gauss, hashSeed, makeRng, rngFromState, randRange, type StatefulRng } from './rng';
import { CALLSIGNS_EN, TANK_CLASSES, type TankClassId } from './tanks';
import { Terrain, WORLD, spawnPositions, type Bridge, type LavaPool } from './terrain';
import { WEAPONS, WEAPON_ORDER, isUnlocked, type WeaponId } from './weapons';

export type Mode = 'duel' | 'rumble' | 'hotseat' | 'campaign';
export type Difficulty = 'easy' | 'normal' | 'hard' | 'insane';
export type Phase = 'aim' | 'flying' | 'between' | 'over';
export type Winner = 'player' | 'enemy' | 'p1' | 'p2' | 'p3' | 'p4' | 'draw';
export type WindStrength = 'calm' | 'normal' | 'storm';
export type Goal = 'destroy' | 'protect' | 'turns' | 'boss';
export type CrateKind = 'ammo' | 'repair' | 'fuel';

export interface Tank {
  id: number;
  callsign: string;
  human: boolean;
  team: number;
  cls: TankClassId;
  paint: string;
  marker: number;
  color: string;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  facing: 1 | -1;
  angle: number;
  power: number;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  alive: boolean;
  shield: boolean;
  emp: number;
  fuel: number;
  fuelMax: number;
  driveDir: -1 | 0 | 1;
  driveVel: number;
  tilt: number;
  fallVy: number | null;
  fallFrom: number;
  aiDrive: { dir: -1 | 1; left: number; stuck?: number } | null;
  aiDrove: boolean;
  aiMemory: { dx: number; dy: number } | null;
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  shots: number;
  hits: number;
  damage: number;
  bestShot: number;
  kills: number;
  lastTrail: Array<{ x: number; y: number }> | null;
  ai: { aimErr: number; powerErr: number; smart: boolean; firstShot?: number };
}

export interface Projectile {
  id: number;
  owner: number;
  weapon: WeaponId;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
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
  bounces: number;
}

export interface Fire {
  x: number;
  y: number;
  r: number;
  left: number;
}

export interface Crate {
  id: number;
  kind: CrateKind;
  x: number;
  y: number;
  vy: number;
  landed: boolean;
}

export interface Barrel {
  id: number;
  x: number;
  y: number;
  alive: boolean;
}

export interface Tower {
  x: number;
  y: number;
  hp: number;
  maxHp: number;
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
  | { type: 'win'; winner: Winner; tankId: number | null }
  | { type: 'drive'; tankId: number; x: number; y: number; dir: -1 | 0 | 1 }
  | { type: 'crateDrop'; crateId: number; kind: CrateKind; x: number }
  | { type: 'crateLand'; crateId: number; x: number; y: number }
  | { type: 'cratePickup'; tankId: number; kind: CrateKind; x: number; y: number }
  | { type: 'barrel'; x: number; y: number; radius: number }
  | { type: 'bridge'; x0: number; x1: number; y: number }
  | { type: 'wind'; value: number }
  | { type: 'airstrike'; x: number; dir: 1 | -1 }
  | { type: 'emp'; tankId: number; targetId: number }
  | { type: 'lava'; tankId: number; x: number; y: number }
  | { type: 'bounce'; x: number; y: number }
  | { type: 'dirt'; x: number; y: number; r: number };

export interface GameState {
  mode: Mode;
  difficulty: Difficulty;
  stage: number;
  seed: number;
  rng: StatefulRng;
  terrain: Terrain;
  arena: ArenaId;
  windStrength: WindStrength;
  teams: boolean;
  goal: Goal;
  turnLimit: number | null;
  tower: Tower | null;
  tanks: Tank[];
  order: number[];
  turnIndex: number;
  turn: number;
  playerTurns: number;
  wind: number;
  phase: Phase;
  betweenLeft: number;
  aiDelay: number;
  projectile: Projectile | null;
  extra: Projectile[];
  fires: Fire[];
  crates: Crate[];
  barrels: Barrel[];
  airstrike: { x: number; dir: 1 | -1; t: number } | null;
  lastImpact: { x: number; y: number; owner: number } | null;
  winner: Winner | null;
  winnerTank: number | null;
  events: GameEvent[];
  nextId: number;
  acc: number;
}

export const DIFFICULTIES: Record<
  Difficulty,
  { aimErr: number; powerErr: number; smart: boolean; firstShot: number; preview: number }
> = {
  easy: { aimErr: 6.5, powerErr: 12, smart: false, firstShot: 2.1, preview: 0.9 },
  normal: { aimErr: 3.5, powerErr: 7, smart: true, firstShot: 1.6, preview: 0.6 },
  hard: { aimErr: 1.8, powerErr: 3.5, smart: true, firstShot: 1.25, preview: 0.4 },
  insane: { aimErr: 0.7, powerErr: 1.5, smart: true, firstShot: 1, preview: 0.22 },
};

export interface CampaignStage {
  id: number;
  he: string;
  en: string;
  region: number;
  arena: ArenaId;
  goal: Goal;
  enemies: number;
  difficulty: Difficulty;
  reward: number;
  turnLimit?: number;
  boss?: boolean;
}

export const CAMPAIGN_STAGES: CampaignStage[] = [
  { id: 1, he: 'הגבול המאובק', en: 'Dustline', region: 1, arena: 'desert', goal: 'destroy', enemies: 1, difficulty: 'easy', reward: 260 },
  { id: 2, he: 'רכס הברזל', en: 'Iron Ridge', region: 1, arena: 'snow', goal: 'destroy', enemies: 1, difficulty: 'normal', reward: 320 },
  { id: 3, he: 'קניון התופת', en: 'Fury Canyon', region: 1, arena: 'canyon', goal: 'destroy', enemies: 2, difficulty: 'normal', reward: 420 },
  { id: 4, he: 'הליבה', en: 'The Core', region: 1, arena: 'city', goal: 'boss', enemies: 1, difficulty: 'hard', reward: 700, boss: true },
  { id: 5, he: 'סופת השלג', en: 'Snowstorm', region: 2, arena: 'snow', goal: 'turns', enemies: 1, difficulty: 'normal', reward: 380, turnLimit: 8 },
  { id: 6, he: 'המגדל האחרון', en: 'The Last Tower', region: 2, arena: 'city', goal: 'protect', enemies: 2, difficulty: 'normal', reward: 460 },
  { id: 7, he: 'שדות האש', en: 'Fields of Fire', region: 2, arena: 'volcano', goal: 'destroy', enemies: 2, difficulty: 'hard', reward: 540 },
  { id: 8, he: 'שומר הגשרים', en: 'Bridge Warden', region: 2, arena: 'canyon', goal: 'boss', enemies: 1, difficulty: 'hard', reward: 820, boss: true },
  { id: 9, he: 'מצור הקרח', en: 'Ice Siege', region: 3, arena: 'snow', goal: 'turns', enemies: 2, difficulty: 'hard', reward: 560, turnLimit: 10 },
  { id: 10, he: 'לבה ולילה', en: 'Lava and Night', region: 3, arena: 'volcano', goal: 'protect', enemies: 2, difficulty: 'insane', reward: 640 },
  { id: 11, he: 'עיר הרפאים', en: 'Ghost City', region: 3, arena: 'city', goal: 'destroy', enemies: 3, difficulty: 'insane', reward: 720 },
  { id: 12, he: 'הכבשן', en: 'The Furnace', region: 3, arena: 'volcano', goal: 'boss', enemies: 1, difficulty: 'insane', reward: 1100, boss: true },
];

const ENEMY_COLORS = ['#ff6b6b', '#ffa94d', '#c77dff', '#ff8fa3'];
const PLAYER_COLOR = '#3fd6b6';
const P2_COLOR = '#ffb454';

export interface BattleOptions {
  mode: Mode;
  seed?: number;
  difficulty?: Difficulty;
  stage?: number;
  enemyCount?: number;
  playerAmmo?: Partial<Record<WeaponId, number>>;
  playerHp?: number;
  arena?: ArenaId;
  windStrength?: WindStrength;
  teams?: boolean;
  playerClass?: TankClassId;
  playerPaint?: string;
  hotseatPlayers?: number;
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

function randomWind(rng: () => number, strength: WindStrength, arena: ArenaId): number {
  const mul = ARENAS[arena].windMul;
  let mag: number;
  if (strength === 'calm') mag = rng() * 3;
  else if (strength === 'storm') mag = 4 + rng() * 8;
  else mag = 0.6 + rng() * 9.4;
  const sign = rng() < 0.5 ? -1 : 1;
  return Math.round(sign * mag * mul * 2) / 2;
}

export function currentTank(state: GameState): Tank {
  return state.tanks[state.order[state.turnIndex]!]!;
}

const ENEMY_CLASSES: TankClassId[] = ['standard', 'scout', 'heavy', 'artillery'];

export function createBattle(opts: BattleOptions): GameState {
  const seed = opts.seed ?? (Date.now() >>> 0);
  const rng = makeRng(seed);
  const stage = opts.stage ?? 4;
  const mode = opts.mode;

  let difficulty: Difficulty = opts.difficulty ?? 'normal';
  let enemyCount = opts.enemyCount ?? 1;
  let arena: ArenaId = opts.arena ?? 'desert';
  let goal: Goal = 'destroy';
  let turnLimit: number | null = null;
  let boss = false;
  if (mode === 'campaign') {
    const st = CAMPAIGN_STAGES[Math.min(CAMPAIGN_STAGES.length, Math.max(1, stage)) - 1]!;
    difficulty = st.difficulty;
    enemyCount = st.enemies;
    arena = st.arena;
    goal = st.goal;
    turnLimit = st.turnLimit ?? null;
    boss = !!st.boss;
  }
  if (mode === 'duel') enemyCount = 1;
  if (mode === 'rumble') enemyCount = opts.enemyCount ?? 3;
  const hotseatPlayers = mode === 'hotseat' ? clamp(opts.hotseatPlayers ?? 2, 2, 4) : 0;
  const windStrength = opts.windStrength ?? 'normal';
  const teams = !!opts.teams && mode === 'rumble' && enemyCount >= 2;

  const terrain = Terrain.generate(seed, arena);
  const total = mode === 'hotseat' ? hotseatPlayers : 1 + enemyCount + (teams || (mode === 'campaign' && boss) ? 1 : 0);
  const slots = spawnPositions(total, terrain, rng).sort((a, b) => a - b);
  // never start a tank on a bridge over a gap or in lava: push to safe ground
  const offBridge = (x: number): number => {
    for (const b of terrain.bridges) {
      if (x > b.x0 - 60 && x < b.x1 + 60) {
        const left = b.x0 - 70;
        const right = b.x1 + 70;
        x = Math.abs(x - left) < Math.abs(x - right) ? left : right;
        x = clamp(x, 40, WORLD.w - 40);
      }
    }
    for (const l of terrain.lava) {
      if (x > l.x0 - 30 && x < l.x1 + 30) {
        const left = l.x0 - 40;
        const right = l.x1 + 40;
        x = Math.abs(x - left) < Math.abs(x - right) ? left : right;
        x = clamp(x, 40, WORLD.w - 40);
      }
    }
    return x;
  };
  // collect every safe spot (off bridges/lava, sane ground), then spread the
  // tanks with farthest-point sampling so they never start overlapping
  const onBridge = (x: number) => terrain.bridges.some((b) => x >= b.x0 - 30 && x <= b.x1 + 30);
  const cands: number[] = [];
  for (let x = 40; x <= WORLD.w - 40; x += 5) {
    const c = offBridge(x);
    if (!terrain.inLava(c) && !onBridge(c) && terrain.y(c) < 560 && terrain.y(c) > 150) {
      if (cands.length === 0 || c - cands[cands.length - 1]! >= 5) cands.push(c);
    }
  }
  const n = slots.length;
  const placed: number[] = [];
  if (cands.length >= n) {
    for (let i = 0; i < n; i++) {
      const ideal = 60 + ((i + 0.5) * (WORLD.w - 120)) / n;
      let best = cands[0]!;
      let bestScore = -Infinity;
      for (const c of cands) {
        if (placed.length === 0) {
          const score = -Math.abs(c - ideal);
          if (score > bestScore) {
            bestScore = score;
            best = c;
          }
        } else {
          // pure farthest-point: maximize the minimum gap to placed tanks
          const minD = Math.min(...placed.map((p) => Math.abs(p - c)));
          if (minD > bestScore) {
            bestScore = minD;
            best = c;
          }
        }
      }
      placed.push(best);
    }
    placed.sort((a, b) => a - b);
    for (let i = 0; i < n; i++) slots[i] = placed[i]!;
  } else {
    for (let i = 0; i < n; i++) slots[i] = offBridge(slots[i]!);
  }

  const tanks: Tank[] = [];
  const diff = DIFFICULTIES[difficulty];

  const makeTank = (
    id: number,
    x: number,
    human: boolean,
    team: number,
    cls: TankClassId,
    paint: string,
    marker: number,
    callsign: string,
    ammo: Record<WeaponId, number>,
  ): Tank => {
    const cd = TANK_CLASSES[cls];
    return {
      id,
      callsign,
      human,
      team,
      cls,
      paint,
      marker,
      color: paint,
      x,
      y: terrain.y(x),
      prevX: x,
      prevY: terrain.y(x),
      facing: x < WORLD.w / 2 ? 1 : -1,
      angle: 45,
      power: 60,
      hp: cd.maxHp,
      maxHp: cd.maxHp,
      armor: 0,
      maxArmor: 0,
      alive: true,
      shield: false,
      emp: 0,
      fuel: cd.fuel,
      fuelMax: cd.fuel,
      driveDir: 0,
      driveVel: 0,
      tilt: 0,
      fallVy: null,
      fallFrom: 0,
      aiDrive: null,
      aiDrove: false,
      aiMemory: null,
      weapon: 'baby',
      ammo,
      shots: 0,
      hits: 0,
      damage: 0,
      bestShot: 0,
      kills: 0,
      lastTrail: null,
      ai: { aimErr: diff.aimErr, powerErr: diff.powerErr, smart: diff.smart, firstShot: diff.firstShot },
    };
  };

  if (mode === 'hotseat') {
    const paints = [PLAYER_COLOR, P2_COLOR, '#5aa8ff', '#b8e05a'];
    for (let i = 0; i < hotseatPlayers; i++) {
      tanks.push(makeTank(i, slots[i]!, true, i, 'standard', paints[i]!, i, `P${i + 1}`, buildAmmo(3)));
    }
  } else {
    const playerSlot = mode === 'rumble' && slots.length > 2 ? 1 : 0;
    const playerX = slots[playerSlot]!;
    const playerCls = opts.playerClass ?? 'standard';
    const playerPaint = opts.playerPaint ?? PLAYER_COLOR;
    let enemyI = 0;
    for (let s = 0; s < slots.length; s++) {
      if (s === playerSlot) continue;
      const isAlly = (teams || (mode === 'campaign' && boss)) && enemyI === enemyCount;
      if (isAlly) {
        tanks.push(
          makeTank(tanks.length + 1, slots[s]!, false, 0, 'standard', '#5aa8ff', 1, 'ALLY', buildAmmo(stage)),
        );
      } else {
        const cls = boss && enemyI === 0 ? 'heavy' : ENEMY_CLASSES[enemyI % ENEMY_CLASSES.length]!;
        // free-for-all rumble: every AI is its own team so they fight each other
        const enemyTeam = mode === 'rumble' && !teams ? enemyI + 1 : 1;
        const t = makeTank(
          tanks.length + 1,
          slots[s]!,
          false,
          enemyTeam,
          cls,
          ENEMY_COLORS[enemyI % ENEMY_COLORS.length]!,
          (enemyI % 4) + 1,
          CALLSIGNS_EN[(enemyI + 1) % CALLSIGNS_EN.length]!,
          buildAmmo(stage),
        );
        if (boss && enemyI === 0) {
          t.maxHp = stage >= 12 ? 240 : 210;
          t.hp = t.maxHp;
          t.maxArmor = stage >= 12 ? 90 : 60;
          t.armor = t.maxArmor;
          t.shield = true;
        }
        tanks.push(t);
        enemyI++;
      }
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
    if (playerCls === 'engineer') playerAmmo.shield = Math.max(playerAmmo.shield ?? 0, 2);
    const player = makeTank(0, playerX, true, 0, playerCls, playerPaint, 0, CALLSIGNS_EN[0]!, playerAmmo);
    if (opts.playerHp) player.hp = Math.min(player.maxHp, opts.playerHp);
    tanks.unshift(player);
  }

  // Face opponents.
  for (const t of tanks) {
    if (mode === 'hotseat') continue;
    const foes = tanks.filter((o) => o.team !== t.team && o.id !== t.id);
    const target = foes.sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x))[0];
    if (target) t.facing = target.x >= t.x ? 1 : -1;
  }

  const order = tanks.map((_, i) => i);
  if (mode !== 'hotseat') {
    order.sort((a, b) => (tanks[a]!.human === tanks[b]!.human ? a - b : tanks[a]!.human ? -1 : 1));
  }

  // Explosive barrels scattered away from the starting positions.
  const barrels: Barrel[] = [];
  const barrelCount = arena === 'city' || arena === 'canyon' || arena === 'volcano' ? 2 : 1;
  for (let i = 0; i < barrelCount; i++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = 90 + rng() * (WORLD.w - 180);
      if (tanks.some((t) => Math.abs(t.x - x) < 120)) continue;
      if (barrels.some((b) => Math.abs(b.x - x) < 140)) continue;
      barrels.push({ id: i, x, y: terrain.y(x), alive: true });
      break;
    }
  }

  let tower: Tower | null = null;
  if (goal === 'protect') {
    const px = tanks[0]!.x;
    const tx = clamp(px + (px < WORLD.w / 2 ? 90 : -90), 60, WORLD.w - 60);
    tower = { x: tx, y: terrain.y(tx), hp: 120, maxHp: 120 };
  }

  const state: GameState = {
    mode,
    difficulty,
    stage,
    seed,
    rng,
    terrain,
    arena,
    windStrength,
    teams,
    goal,
    turnLimit,
    tower,
    tanks,
    order,
    turnIndex: 0,
    turn: 0,
    playerTurns: 0,
    wind: randomWind(rng, windStrength, arena),
    phase: 'between',
    betweenLeft: 0,
    aiDelay: 0,
    projectile: null,
    extra: [],
    fires: [],
    crates: [],
    barrels,
    airstrike: null,
    lastImpact: null,
    winner: null,
    winnerTank: null,
    events: [],
    nextId: 1,
    acc: 0,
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
  // the turn goal counts the player's OWN turns, not every tank's turn
  if (t.human) state.playerTurns++;
  t.shield = false;
  t.aiDrove = false;
  t.driveDir = 0;
  t.driveVel = 0;
  t.aiDrive = null;
  if (t.emp > 0) {
    t.emp--;
    t.fuel = 0;
  } else {
    t.fuel = t.fuelMax;
  }
  if (!first) {
    state.wind = randomWind(state.rng, state.windStrength, state.arena);
    emit(state, { type: 'wind', value: state.wind });
  }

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

  // Lava burns tanks parked in it.
  for (const tank of state.tanks) {
    if (tank.alive && state.terrain.inLava(tank.x)) {
      emit(state, { type: 'lava', tankId: tank.id, x: tank.x, y: tank.y });
      applyDamage(state, tank, 8, -1, tank.x, tank.y);
    }
  }
  if (checkVictory(state)) return;

  // Supply crates parachute in every third turn.
  if (state.turn >= 2 && state.turn % 3 === 0 && state.crates.length < 2) {
    const roll = state.rng();
    const kind: CrateKind = roll < 0.4 ? 'ammo' : roll < 0.75 ? 'repair' : 'fuel';
    const x = 80 + state.rng() * (WORLD.w - 160);
    const crate: Crate = { id: state.nextId++, kind, x, y: 40, vy: 55, landed: false };
    state.crates.push(crate);
    emit(state, { type: 'crateDrop', crateId: crate.id, kind, x });
  }

  // Win-in-N-turns goal: running out of the player's own turns is a loss.
  if (state.goal === 'turns' && state.turnLimit !== null && state.playerTurns > state.turnLimit) {
    state.winner = 'enemy';
    state.winnerTank = null;
    state.phase = 'over';
    emit(state, { type: 'win', winner: 'enemy', tankId: null });
    return;
  }

  const cur = currentTank(state);
  state.phase = 'aim';
  state.aiDelay = 0.8 + state.rng() * 0.5;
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

/** Predict where a standard shell at the tank's current aim would land. */
export function predictImpactX(state: GameState, t: Tank): number {
  const a = clamp(t.angle, 0, 89) * DEG;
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

export function fireWeapon(
  state: GameState,
  opts: { angle?: number; power?: number; weapon?: WeaponId; facing?: 1 | -1 } = {},
): boolean {
  if (state.phase !== 'aim') return false;
  const t = currentTank(state);
  if (!t.alive) return false;
  if (opts.facing) t.facing = opts.facing;
  if (opts.angle !== undefined) t.angle = clamp(Math.round(opts.angle), 0, 89);
  if (opts.power !== undefined) t.power = clamp(Math.round(opts.power), 10, 100);
  const weapon = opts.weapon ?? t.weapon;
  if (weapon !== 'baby' && weapon !== 'shield' && (t.ammo[weapon] ?? 0) <= 0) return false;
  if (weapon === 'shield' && (t.ammo.shield ?? 0) <= 0) return false;
  if (weapon === 'emp' && (t.ammo.emp ?? 0) <= 0) return false;

  t.weapon = weapon;
  t.driveDir = 0;
  t.driveVel = 0;
  t.aiDrive = null;
  state.lastImpact = null; // each shot learns from its own impact only

  if (weapon === 'shield') {
    if (t.ammo.shield !== Infinity) t.ammo.shield -= 1;
    t.shield = true;
    t.shots++;
    emit(state, { type: 'shield', tankId: t.id });
    state.phase = 'between';
    state.betweenLeft = 0.55;
    return true;
  }

  if (weapon === 'emp') {
    if (t.ammo.emp !== Infinity) t.ammo.emp -= 1;
    t.shots++;
    const foes = state.tanks.filter((o) => o.alive && o.team !== t.team);
    foes.sort((a, b) => Math.abs(a.x - t.x) - Math.abs(b.x - t.x));
    const target = foes[0];
    if (target) {
      target.emp = 1;
      target.shield = false;
      emit(state, { type: 'emp', tankId: t.id, targetId: target.id });
    }
    state.phase = 'between';
    state.betweenLeft = 0.55;
    return true;
  }

  if (weapon === 'airstrike') {
    if (t.ammo.airstrike !== Infinity) t.ammo.airstrike -= 1;
    t.shots++;
    const x = predictImpactX(state, t);
    state.airstrike = { x, dir: t.facing, t: 0.7 };
    emit(state, { type: 'airstrike', x, dir: t.facing });
    state.phase = 'flying';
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
    prevX: tip.x,
    prevY: tip.y,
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
    bounces: 0,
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
    prevX: x,
    prevY: y,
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
    bounces: 0,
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
): number {
  if (!tank.alive || amount <= 0) return 0;
  let dmg = amount;
  if (tank.shield && !ignoreShield) dmg = Math.max(1, Math.round(dmg * 0.5));
  let absorbed = 0;
  if (tank.armor > 0 && !ignoreShield) {
    absorbed = Math.min(tank.armor, dmg);
    tank.armor -= absorbed;
    dmg -= absorbed;
  }
  tank.hp = Math.max(0, tank.hp - dmg);
  const killed = tank.hp <= 0;
  emit(state, { type: 'damage', tankId: tank.id, amount: dmg + absorbed, x, y, killed });
  if (attackerId >= 0 && attackerId !== tank.id) {
    const attacker = state.tanks[attackerId];
    if (attacker) {
      attacker.damage += dmg + absorbed;
      if (killed) attacker.kills++;
    }
  }
  if (killed) tank.alive = false;
  return dmg + absorbed;
}

function explodeBarrel(state: GameState, barrel: Barrel, ownerId: number): void {
  if (!barrel.alive) return;
  barrel.alive = false;
  emit(state, { type: 'barrel', x: barrel.x, y: barrel.y, radius: 56 });
  explode(state, 'missile', barrel.x, barrel.y - 6, ownerId, { radiusMul: 56 / 46, dmgMul: 40 / 42 });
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
  const owner = ownerId >= 0 ? state.tanks[ownerId] : undefined;
  const damage = def.damage * (opts.dmgMul ?? 1) * (owner ? TANK_CLASSES[owner.cls].damageMul : 1);
  const small = !!opts.small;
  emit(state, { type: 'explode', x, y, radius, weapon: weaponId, small });
  state.lastImpact = { x, y, owner: ownerId };

  if (def.kind === 'dirt') {
    // Dirt bomb adds ground instead of removing it.
    state.terrain.mound(x, Math.min(y, state.terrain.y(x)) - 6, radius);
    emit(state, { type: 'dirt', x, y: state.terrain.y(x), r: radius });
  } else {
    const cy = Math.min(WORLD.h - 8, Math.max(y, state.terrain.y(x) - radius * 0.35));
    const broken = state.terrain.carve(x, cy, radius * 0.88);
    for (const b of broken) emit(state, { type: 'bridge', x0: b.x0, x1: b.x1, y: b.y });
  }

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
        spawnProjectile(state, ownerId, 'funky', x, y - 6, Math.cos(ang) * sp, Math.sin(ang) * sp, { small: true }),
      );
    }
    emit(state, { type: 'split', x, y, count: 6 });
  }

  if (def.kind === 'drill' && !small) {
    for (let i = 0; i < 3; i++) {
      const off = (i - 1) * 26;
      state.extra.push(
        spawnProjectile(state, ownerId, 'digger', x + off, y - 4, off * 2.2, 130, { small: true }),
      );
    }
    emit(state, { type: 'split', x, y, count: 3 });
  }

  let shotDamage = 0;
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
    const dealt = applyDamage(state, t, Math.round(dmg), ownerId, x, y);
    if (ownerId >= 0 && ownerId !== t.id) shotDamage += dealt;
    // an armour-only hit still counts as a hit
    if (ownerId >= 0 && ownerId !== t.id && dealt > 0) {
      const o = state.tanks[ownerId];
      if (o) o.hits++;
    }
  }
  if (owner && shotDamage > owner.bestShot) owner.bestShot = shotDamage;

  // The tower takes blast damage too.
  if (state.tower && state.tower.hp > 0) {
    const d = Math.hypot(state.tower.x - x, state.tower.y - 20 - y);
    if (d < radius * 1.5) {
      state.tower.hp = Math.max(0, state.tower.hp - Math.round(damage * 0.6 * (1 - d / (radius * 1.5))));
      if (state.tower.hp <= 0) checkVictory(state);
    }
  }

  // Chain-react barrels caught in the blast.
  for (const b of state.barrels) {
    if (b.alive && Math.hypot(b.x - x, b.y - y) < radius * 1.15) explodeBarrel(state, b, ownerId);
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

function rememberTrail(state: GameState, p: Projectile): void {
  const owner = state.tanks[p.owner];
  if (owner) owner.lastTrail = p.trail.slice(-140);
}

function stepProjectile(state: GameState, p: Projectile, h: number): boolean {
  const def = WEAPONS[p.weapon];
  p.prevX = p.x;
  p.prevY = p.y;
  p.age += h;

  if (p.rolling) {
    const nx = p.x + p.rollDir * 230 * h;
    if (nx < 8 || nx > WORLD.w - 8 || p.age - p.rollStart > 6) {
      rememberTrail(state, p);
      explode(state, p.weapon, p.x, p.y, p.owner);
      return false;
    }
    const ny = state.terrain.y(nx);
    const rise = p.y - ny;
    if (rise > 1.6) {
      rememberTrail(state, p);
      explode(state, p.weapon, p.x, p.y, p.owner);
      return false;
    }
    if (Math.abs(rise) < 0.35) p.flatTime += h;
    else p.flatTime = 0;
    if (p.flatTime > 0.3) {
      rememberTrail(state, p);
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
        rememberTrail(state, p);
        explode(state, p.weapon, p.x, p.y, p.owner);
        return false;
      }
    }
    return true;
  }

  // Homing shells steer toward the nearest enemy for their first seconds.
  if (def.kind === 'homing' && p.age < 4.5) {
    const owner = state.tanks[p.owner];
    const foes = state.tanks.filter((t) => t.alive && owner && t.team !== owner.team);
    foes.sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    const target = foes[0];
    if (target) {
      const speed = Math.hypot(p.vx, p.vy);
      const cur = Math.atan2(p.vy, p.vx);
      const want = Math.atan2(target.y - 14 - p.y, target.x - p.x);
      let diff = want - cur;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turn = clamp(diff, -2.1 * h, 2.1 * h);
      const na = cur + turn;
      p.vx = Math.cos(na) * speed;
      p.vy = Math.sin(na) * speed;
    }
  }

  p.vy += WORLD.gravity * h;
  p.vx += state.wind * WORLD.windAccel * h;
  p.x += p.vx * h;
  p.y += p.vy * h;
  if (p.trail.length === 0 || Math.hypot(p.x - p.trail[p.trail.length - 1]!.x, p.y - p.trail[p.trail.length - 1]!.y) > 5) {
    p.trail.push({ x: p.x, y: p.y });
    if (p.trail.length > 140) p.trail.shift();
  }

  if (p.x < -80 || p.x > WORLD.w + 80 || p.y > WORLD.h + 260) {
    rememberTrail(state, p);
    return false;
  }

  // MIRV splits at the top of its arc.
  if (def.kind === 'mirv' && !p.split && p.vy > 10 && p.age > 0.25) {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const spread = (i - (n - 1) / 2) * 46;
      state.extra.push(
        spawnProjectile(state, p.owner, 'mirv', p.x, p.y, p.vx + spread, p.vy * 0.72 - Math.abs(spread) * 0.08, {
          split: true,
        }),
      );
    }
    emit(state, { type: 'split', x: p.x, y: p.y, count: n });
    rememberTrail(state, p);
    return false;
  }

  // Direct tank hit.
  if (p.age > 0.22) {
    for (const t of state.tanks) {
      if (!t.alive) continue;
      if (t.id === p.owner && p.age < 0.4) continue;
      const hitR = 19 * TANK_CLASSES[t.cls].size;
      if (Math.hypot(t.x - p.x, t.y - 14 - p.y) < hitR) {
        rememberTrail(state, p);
        explode(state, p.weapon, p.x, p.y, p.owner);
        return false;
      }
    }
    // Direct barrel hit.
    for (const b of state.barrels) {
      if (b.alive && Math.hypot(b.x - p.x, b.y - 8 - p.y) < 16) {
        rememberTrail(state, p);
        explodeBarrel(state, b, p.owner);
        explode(state, p.weapon, p.x, p.y, p.owner, { small: true });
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
    if (def.kind === 'bouncer' && p.bounces < 3) {
      p.bounces++;
      p.y = ty - 2;
      p.vy = -Math.abs(p.vy) * 0.55;
      p.vx *= 0.8;
      emit(state, { type: 'bounce', x: p.x, y: ty });
      return true;
    }
    if (def.kind === 'digger') {
      for (let i = 0; i < 6; i++) {
        state.terrain.carve(p.x, p.y + i * 14, 12);
      }
      rememberTrail(state, p);
      explode(state, 'digger', p.x, p.y + 78, p.owner, { small: true });
      return false;
    }
    rememberTrail(state, p);
    explode(state, p.weapon, p.x, Math.max(p.y, ty), p.owner, { small: p.small });
    return false;
  }
  return true;
}

export function checkVictory(state: GameState): boolean {
  if (state.winner) return true;
  if (state.tower && state.tower.hp <= 0) {
    state.winner = 'enemy';
    state.winnerTank = null;
    state.phase = 'over';
    emit(state, { type: 'win', winner: 'enemy', tankId: null });
    return true;
  }
  const alive = state.tanks.filter((t) => t.alive);
  const teamsAlive = new Set(alive.map((t) => t.team));
  if (teamsAlive.size > 1) return false;
  const w = alive[0] ?? null;
  if (!w) {
    state.winner = 'draw';
    state.winnerTank = null;
  } else if (state.mode === 'hotseat') {
    state.winner = (['p1', 'p2', 'p3', 'p4'] as Winner[])[w.id] ?? 'draw';
    state.winnerTank = w.id;
  } else if (w.human || w.team === 0) {
    state.winner = 'player';
    state.winnerTank = w.id;
  } else {
    state.winner = 'enemy';
    state.winnerTank = w.id;
  }
  state.phase = 'over';
  emit(state, { type: 'win', winner: state.winner, tankId: state.winnerTank });
  return true;
}

/* ------------------------------------------------------------------ driving */

function stepDrive(state: GameState, t: Tank, h: number): void {
  const cls = TANK_CLASSES[t.cls];
  const slippery = ARENAS[state.arena].slippery;
  let dir: -1 | 0 | 1 = t.driveDir;
  if (t.aiDrive) dir = t.aiDrive.dir;

  if (t.fallVy !== null) {
    t.fallVy += WORLD.gravity * h;
    t.y += t.fallVy * h;
    const gy = state.terrain.y(t.x);
    if (t.y >= gy) {
      const fall = gy - t.fallFrom;
      t.y = gy;
      t.fallVy = null;
      t.driveVel = 0;
      if (fall > 140) {
        emit(state, { type: 'fall', tankId: t.id, x: t.x, y: t.y });
        applyDamage(state, t, 999, -1, t.x, t.y, true);
      } else if (fall > 50) {
        emit(state, { type: 'fall', tankId: t.id, x: t.x, y: t.y });
        applyDamage(state, t, Math.round((fall - 50) * 0.55), -1, t.x, t.y);
      }
    }
    return;
  }

  const slope = state.terrain.slope(t.x);
  const uphill = Math.max(0, -slope * dir);
  const downhill = Math.max(0, slope * dir);
  let targetVel = 0;
  if (dir !== 0 && t.fuel > 0 && uphill <= 1.05) {
    targetVel = dir * cls.speed * (1 + 0.4 * downhill) / (1 + 1.5 * uphill);
  }
  if (slippery) {
    const accel = targetVel !== 0 ? 300 : 110;
    const dv = targetVel - t.driveVel;
    t.driveVel += clamp(dv, -accel * h, accel * h);
    if (Math.abs(t.driveVel) < 2 && targetVel === 0) t.driveVel = 0;
  } else {
    t.driveVel = targetVel;
  }

  if (t.driveVel !== 0) {
    const nx = clamp(t.x + t.driveVel * h, 16, WORLD.w - 16);
    const moved = Math.abs(nx - t.x);
    t.fuel = Math.max(0, t.fuel - moved * 0.3);
    const ny = state.terrain.y(nx);
    const drop = ny - t.y;
    t.x = nx;
    if (drop > 26) {
      t.fallVy = 0;
      t.fallFrom = t.y;
    } else {
      t.y = ny;
    }
    t.tilt = clamp(Math.atan(state.terrain.slope(nx)), -0.6, 0.6);
    if (t.aiDrive) {
      t.aiDrive.left -= moved;
      // Give up if blocked by a wall so the turn never hangs.
      t.aiDrive.stuck = moved < 0.3 ? (t.aiDrive.stuck ?? 0) + h : 0;
      if (t.aiDrive.left <= 0 || t.fuel <= 0 || t.aiDrive.stuck > 0.25) t.aiDrive = null;
    }
    if (t.fuel <= 0) {
      t.driveVel = 0;
      t.driveDir = 0;
      t.aiDrive = null;
    }
    // Pick up landed crates.
    for (const c of state.crates) {
      if (!c.landed || Math.abs(c.x - t.x) > 26) continue;
      c.landed = false;
      c.y = -999;
      if (c.kind === 'repair') {
        t.hp = Math.min(t.maxHp, t.hp + (t.cls === 'engineer' ? 40 : 28));
      } else if (c.kind === 'fuel') {
        t.fuelMax += 10;
        t.fuel = t.fuelMax;
      } else {
        const specials = WEAPON_ORDER.filter((w) => w !== 'baby' && w !== 'shield' && (t.ammo[w] ?? 0) > 0);
        const pick = specials.length > 0 ? specials[Math.floor(state.rng() * specials.length)]! : 'missile';
        t.ammo[pick] = (t.ammo[pick] ?? 0) + 2;
      }
      emit(state, { type: 'cratePickup', tankId: t.id, kind: c.kind, x: t.x, y: t.y });
    }
    state.crates = state.crates.filter((c) => c.y > -900);
    // Ramming a barrel sets it off.
    for (const b of state.barrels) {
      if (b.alive && Math.abs(b.x - t.x) < 20) explodeBarrel(state, b, t.id);
    }
  } else {
    t.tilt = clamp(Math.atan(state.terrain.slope(t.x)), -0.6, 0.6);
    if (t.aiDrive) {
      t.aiDrive.stuck = (t.aiDrive.stuck ?? 0) + h;
      if (t.aiDrive.stuck > 0.25) t.aiDrive = null;
    }
  }
}

function stepCrates(state: GameState, h: number): void {
  for (const c of state.crates) {
    if (c.landed) continue;
    c.y += c.vy * h;
    const gy = state.terrain.y(c.x);
    if (c.y >= gy - 8) {
      c.y = gy - 8;
      c.landed = true;
      emit(state, { type: 'crateLand', crateId: c.id, x: c.x, y: c.y });
    }
  }
}

/* --------------------------------------------------------------------- AI */

function buildAiWorld(state: GameState): AiWorld {
  return {
    terrain: state.terrain,
    tanks: state.tanks as unknown as AiTank[],
    wind: state.wind,
    stage: state.stage,
    rng: state.rng,
    crates: state.crates,
    barrels: state.barrels,
    arena: state.arena,
    goal: state.goal,
    tower: state.tower,
  };
}

function aiTurn(state: GameState): void {
  const tank = currentTank(state);
  const world = buildAiWorld(state);
  if (!tank.aiDrove && tank.emp <= 0) {
    const drive = planAiDrive(world, tank as unknown as AiTank);
    if (drive) {
      tank.aiDrove = true;
      tank.aiDrive = { dir: drive.dir, left: drive.dist };
      emit(state, { type: 'drive', tankId: tank.id, x: tank.x, y: tank.y, dir: drive.dir });
      return;
    }
  }
  const shot = chooseAiShot(world, tank as unknown as AiTank);
  if (!shot) return;
  if (shot.weapon === 'shield' || shot.weapon === 'emp') {
    fireWeapon(state, { weapon: shot.weapon });
    return;
  }
  fireWeapon(state, { weapon: shot.weapon, angle: shot.angle, power: shot.power });
}

/** Advance the simulation by dt seconds using a fixed 120 Hz step. */
export function update(state: GameState, dtRaw: number): void {
  if (state.phase === 'over') return;
  const dt = Math.min(0.1, Math.max(0, dtRaw));
  state.acc += dt;
  const H = 1 / 120;
  let guard = 0;
  while (state.acc >= H && guard++ < 14) {
    state.acc -= H;
    stepSim(state, H);
    if ((state.phase as Phase) === 'over') break;
  }
}

function stepSim(state: GameState, h: number): void {
  stepCrates(state, h);

  if (state.phase === 'between') {
    state.betweenLeft -= h;
    if (state.betweenLeft <= 0) nextTurn(state);
    return;
  }

  if (state.phase === 'aim') {
    const t = currentTank(state);
    for (const tank of state.tanks) {
      tank.prevX = tank.x;
      tank.prevY = tank.y;
    }
    if (t.human) {
      if (t.driveDir !== 0 || t.driveVel !== 0 || t.fallVy !== null) stepDrive(state, t, h);
    } else {
      if (t.aiDrive || t.fallVy !== null) {
        stepDrive(state, t, h);
        if (!t.aiDrive && t.fallVy === null) state.aiDelay = 0.18;
      } else {
        state.aiDelay -= h;
        if (state.aiDelay <= 0) aiTurn(state);
      }
    }
    checkVictory(state);
    // a lethal fall/barrel while driving must not leave a dead tank in control
    if (!state.winner && !currentTank(state).alive) nextTurn(state);
    return;
  }

  // phase === 'flying'
  if (state.airstrike) {
    state.airstrike.t -= h;
    if (state.airstrike.t <= 0) {
      const { x, dir } = state.airstrike;
      state.airstrike = null;
      for (const off of [-105, -35, 35, 105]) {
        state.extra.push(
          spawnProjectile(state, state.tanks[state.order[state.turnIndex]!]!.id, 'missile', clamp(x + off, 20, WORLD.w - 20), 24, dir * 30, 60, { small: true }),
        );
      }
    }
  }
  let remaining = h;
  while (remaining > 0 && state.phase === 'flying') {
    const sub = Math.min(1 / 240, remaining);
    remaining -= sub;
    const active: Projectile[] = [];
    if (state.projectile) active.push(state.projectile);
    for (const p of state.extra) active.push(p);
    state.projectile = null;
    state.extra = [];
    const alive: Projectile[] = [];
    for (const p of active) {
      if (stepProjectile(state, p, sub)) alive.push(p);
    }
    if (alive.length > 0) {
      state.projectile = alive.shift()!;
      state.extra = [...alive, ...state.extra];
    }
    if (!state.projectile && state.extra.length === 0 && !state.airstrike) {
      // Let the AI learn from where its last shot landed.
      if (state.lastImpact) {
        const shooter = state.tanks[state.lastImpact.owner];
        if (shooter && !shooter.human) {
          const foes = state.tanks.filter((o) => o.alive && o.team !== shooter.team);
          foes.sort((a, b) => Math.abs(a.x - shooter.x) - Math.abs(b.x - shooter.x));
          const target = foes[0];
          if (target) {
            shooter.aiMemory = { dx: state.lastImpact.x - target.x, dy: state.lastImpact.y - target.y };
          }
        }
      }
      if (!checkVictory(state)) {
        state.phase = 'between';
        state.betweenLeft = 0.75;
      }
      return;
    }
  }
}

/** Short aim-guide arc; harder difficulties see a shorter prediction. */
export function previewArc(state: GameState, points?: number): Array<{ x: number; y: number }> {
  const t = currentTank(state);
  const n = points ?? Math.max(6, Math.round(DIFFICULTIES[state.difficulty].preview * 30));
  const a = clamp(t.angle, 0, 89) * DEG;
  const sp = launchSpeed(t.power, t.weapon === 'shield' || t.weapon === 'emp' ? 'baby' : t.weapon);
  const tip = barrelTip(t, t.angle);
  let x = tip.x;
  let y = tip.y;
  let vx = t.facing * Math.cos(a) * sp;
  let vy = -Math.sin(a) * sp;
  const out: Array<{ x: number; y: number }> = [{ x, y }];
  const h = 1 / 60;
  for (let i = 0; i < n * 1.8 && out.length < n; i++) {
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

/* ------------------------------------------------------- save / resume */

export interface SavedBattle {
  v: 1;
  mode: Mode;
  difficulty: Difficulty;
  stage: number;
  seed: number;
  arena: ArenaId;
  windStrength: WindStrength;
  teams: boolean;
  goal: Goal;
  turnLimit: number | null;
  tower: Tower | null;
  terrain: { cols: number; h: number[]; bridges: Bridge[]; lava: LavaPool[] };
  tanks: Tank[];
  order: number[];
  turnIndex: number;
  turn: number;
  playerTurns: number;
  wind: number;
  phase: 'aim' | 'between';
  betweenLeft: number;
  crates: Crate[];
  barrels: Barrel[];
  fires: Fire[];
  nextId: number;
  rngState: number;
}

export function serializeBattle(state: GameState): SavedBattle | null {
  if (state.winner || (state.phase !== 'aim' && state.phase !== 'between')) return null;
  return {
    v: 1,
    mode: state.mode,
    difficulty: state.difficulty,
    stage: state.stage,
    seed: state.seed,
    arena: state.arena,
    windStrength: state.windStrength,
    teams: state.teams,
    goal: state.goal,
    turnLimit: state.turnLimit,
    tower: state.tower,
    terrain: {
      cols: state.terrain.cols,
      h: Array.from(state.terrain.h),
      bridges: state.terrain.bridges,
      lava: state.terrain.lava,
    },
    tanks: state.tanks,
    order: state.order,
    turnIndex: state.turnIndex,
    turn: state.turn,
    playerTurns: state.playerTurns,
    wind: state.wind,
    phase: state.phase,
    betweenLeft: state.betweenLeft,
    crates: state.crates,
    barrels: state.barrels,
    fires: state.fires,
    nextId: state.nextId,
    rngState: state.rng.state,
  };
}

export function deserializeBattle(data: SavedBattle): GameState {
  const terrain = Terrain.fromData(data.terrain.cols, data.terrain.h, data.arena, data.terrain.bridges, data.terrain.lava);
  return {
    mode: data.mode,
    difficulty: data.difficulty,
    stage: data.stage,
    seed: data.seed,
    rng: rngFromState(data.rngState),
    terrain,
    arena: data.arena,
    windStrength: data.windStrength,
    teams: data.teams,
    goal: data.goal,
    turnLimit: data.turnLimit,
    tower: data.tower,
    tanks: data.tanks,
    order: data.order,
    turnIndex: data.turnIndex,
    turn: data.turn,
    playerTurns: data.playerTurns ?? 0,
    wind: data.wind,
    phase: data.phase,
    betweenLeft: data.betweenLeft,
    aiDelay: 0.8,
    projectile: null,
    extra: [],
    fires: data.fires,
    crates: data.crates,
    barrels: data.barrels,
    airstrike: null,
    lastImpact: null,
    winner: null,
    winnerTank: null,
    events: [],
    nextId: data.nextId,
    acc: 0,
  };
}

export { gauss, hashSeed };
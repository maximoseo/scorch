import { clearAngle, support } from './contact';
import { chooseAiShot, planAiDrive, type AiTank, type AiWorld } from './ai';
import { ARENAS, type ArenaId } from './arenas';
import { airstrikeBombs, predictImpactX, rebound, splitMirv, steerHoming, stepRoller, barrelTip, clamp, launchSpeed, DEG } from './ballistics';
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
  fallOwner?: number;
  slideTo?: number;
  aiDrive: { dir: -1 | 1; left: number; stuck?: number } | null;
  aiDrove: boolean;
  aiMemory: AiTank['aiMemory'];
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  shots: number;
  hits: number;
  damage: number;
  bestShot: number;
  kills: number;
  rangeBonus?: boolean;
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
  | { type: 'bonus'; kind: 'salvo' | 'near'; tankId: number }
  | { type: 'split'; x: number; y: number; count: number }
  | { type: 'explode'; x: number; y: number; radius: number; weapon: WeaponId; small: boolean }
  | { type: 'damage'; tankId: number; amount: number; hpLost: number; armorLost: number; x: number; y: number; killed: boolean }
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
  shotDamage: number;
  salvoHits?: number;
  shotTarget?: { id: number; x: number; y: number };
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
  return clamp(Math.round(sign * mag * mul * 2) / 2, -12, 12);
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

  if (teams) enemyCount = 2; // also normalize older 2v2 rematches with three enemies
  const terrain = Terrain.generate(seed, arena);
  const total = mode === 'hotseat' ? hotseatPlayers : 1 + enemyCount + (teams || (mode === 'campaign' && boss) ? 1 : 0);
  const slots = spawnPositions(total, terrain, rng);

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
      armor: cd.armor,
      maxArmor: cd.armor,
      alive: true,
      shield: false,
      emp: 0,
      fuel: cd.fuel,
      fuelMax: cd.fuel,
      driveDir: 0,
      driveVel: 0,
      tilt: clamp(Math.atan(terrain.slope(x)), -0.6, 0.6),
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
          makeTank(tanks.length + 1, slots[s]!, false, 0, 'standard', playerPaint === '#5aa8ff' ? PLAYER_COLOR : '#5aa8ff', tanks.length + 1, 'ALLY', buildAmmo(stage)),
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
    shotDamage: 0,
    lastImpact: null,
    winner: null,
    winnerTank: null,
    events: [],
    nextId: 1,
    acc: 0,
  };
  for (const tank of tanks) tank.prevY = tank.y = support(tank, terrain);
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
  if (t.weapon === 'shield' || t.weapon === 'emp' || t.ammo[t.weapon] <= 0) t.weapon = 'baby';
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
        if (Math.hypot(tank.x - fire.x, tank.y - fire.y) <= fire.r + 16) {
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

export function fireWeapon(
  state: GameState,
  opts: { angle?: number; power?: number; weapon?: WeaponId; facing?: 1 | -1 } = {},
): boolean {
  if (state.phase !== 'aim') return false;
  const t = currentTank(state);
  if (!t.alive || t.fallVy !== null) return false;
  if (opts.facing) t.facing = opts.facing;
  if (opts.angle !== undefined) t.angle = clamp(Math.round(opts.angle), 0, 90);
  if (opts.power !== undefined) t.power = clamp(Math.round(opts.power), 10, 100);
  const weapon = opts.weapon ?? t.weapon;
  if (weapon !== 'baby' && weapon !== 'shield' && (t.ammo[weapon] ?? 0) <= 0) return false;
  if (weapon === 'shield' && (t.ammo.shield ?? 0) <= 0) return false;
  if (weapon === 'emp' && (t.ammo.emp ?? 0) <= 0) return false;

  t.angle = clearAngle(t, state.terrain, t.angle);
  t.weapon = weapon;
  t.driveDir = 0;
  t.driveVel = 0;
  t.aiDrive = null;
  state.shotDamage = 0;
  state.salvoHits = 0;
  state.shotTarget = undefined;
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

  // Only an aimed attack spends a near-miss guide.
  t.rangeBonus = false;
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
  const a = clamp(t.angle, 0, 90) * DEG;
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
  dmg = Math.min(tank.hp, dmg);
  tank.hp -= dmg;
  const killed = tank.hp <= 0;
  emit(state, { type: 'damage', tankId: tank.id, amount: dmg + absorbed, hpLost: dmg, armorLost: absorbed, x, y, killed });
  if (attackerId >= 0 && attackerId !== tank.id) {
    const attacker = state.tanks[attackerId];
    if (attacker && attacker.team !== tank.team) {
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
    for (const b of broken) {
      emit(state, { type: 'bridge', x0: b.x0, x1: b.x1, y: b.y });
      // A fatal bridge collapse resolves with the deck. The wreck sinks
      // to the ravine floor while its visual pose follows the track bed.
      for (const rider of state.tanks) {
        if (rider.alive && rider.x >= b.x0 && rider.x <= b.x1 && rider.fallVy === null &&
            Math.abs(rider.y - b.y) < 2 && state.terrain.y(rider.x) - b.y > 140) {
          compactBed(state.terrain, rider);
          rider.y = state.terrain.y(rider.x);
          emit(state, { type:'fall', tankId:rider.id, x:rider.x, y:rider.y });
          applyDamage(state, rider, 999, ownerId, x, y, true);
        }
      }
    }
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
    // Count a successful shot once, even when several warheads hit armour.
    if (owner && owner.team !== t.team && dealt > 0 && state.phase === 'flying') {
      if (!state.shotDamage) owner.hits++;
      state.shotDamage += dealt;
      state.salvoHits = (state.salvoHits ?? 0) + 1;
      if (state.salvoHits === 2) {
        owner.ammo.missile++;
        emit(state, {type:'bonus', kind:'salvo', tankId:owner.id});
      }
      owner.bestShot = Math.max(owner.bestShot, state.shotDamage);
    }
  }

  // The tower takes blast damage too.
  if (state.tower && state.tower.hp > 0) {
    const d = Math.hypot(state.tower.x - x, state.tower.y - 20 - y);
    if (d < radius * 1.5) {
      state.tower.hp = Math.max(0, state.tower.hp - Math.round(damage * 0.6 * (1 - d / (radius * 1.5))));
    }
  }

  // Chain-react barrels caught in the blast.
  for (const b of state.barrels) {
    if (b.alive && Math.hypot(b.x - x, b.y - y) < radius * 1.15) explodeBarrel(state, b, ownerId);
  }

  // A shallow pocket directly under both tracks crushes to a level bed
  // under the load. Deeper collapses release the suspension into free fall.
  const soil = state.terrain;
  for (const tank of state.tanks) {
    const bed = soil.y(tank.x);
    if (tank.fallVy !== null || bed <= tank.y + 2 || bed > tank.y + 20 ||
        Math.abs(tank.x - x) > radius * 0.5 || !soil.loose) continue;
    compactBed(soil, tank);
  }
  soil.looseOwner = ownerId;
  refreshGround(state);
  if (state.tower && state.tower.hp <= 0) checkVictory(state);
}

function compactBed(soil: Terrain, tank: Tank): void {
  const size = TANK_CLASSES[tank.cls].size;
  const reach = 39 * size;
  const bed = Math.max(soil.h[Math.floor(tank.x/WORLD.step)], soil.h[Math.ceil(tank.x/WORLD.step)]);
  for (let i = Math.max(0, Math.floor((tank.x-reach)/WORLD.step));
       i <= Math.min(soil.cols-1, Math.ceil((tank.x+reach)/WORLD.step)); i++) {
    const edge = Math.max(0, Math.abs(i*WORLD.step-tank.x) - 25*size - WORLD.step);
    soil.h[i] = Math.max(soil.h[i], bed - edge);
  }
}

function refreshGround(state: GameState): void {
  const soil = state.terrain;
  for (const b of state.barrels) if (b.alive) b.y = soil.y(b.x);
  for (const c of state.crates) if (c.landed) c.y = soil.y(c.x) - 8;
  if (state.tower) state.tower.y = soil.y(state.tower.x);
  for (const t of state.tanks) {
    if (t.fallVy !== null) continue;
    const ground = support(t, soil);
    if (t.alive && ground > t.y + 20) {
      t.fallVy = 0;
      t.fallOwner = soil.looseOwner;
      t.fallFrom = t.y;
    } else {
      if (t.alive && ground > t.y + 4) emit(state, { type:'fall', tankId:t.id, x:t.x, y:ground });
      t.y = ground;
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
    const hit = stepRoller(p, p.owner, state.terrain, state.tanks, h);
    if (hit !== null) {
      p.trail.push({ x: p.x, y: p.y });
      if (p.trail.length > 90) p.trail.shift();
    }
    if (hit === undefined) return true;
    rememberTrail(state, p);
    explode(state, p.weapon, p.x, p.y, p.owner);
    return false;
  }

  if (def.kind === 'homing') steerHoming(p, state.tanks[p.owner]!, state.tanks, h);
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
  const children = def.kind === 'mirv' && !p.split && splitMirv(p);
  if (children) {
    for (const child of children) {
      state.extra.push(spawnProjectile(state, p.owner, 'mirv', p.x, p.y, child.vx, child.vy, { split: true }));
    }
    emit(state, { type: 'split', x: p.x, y: p.y, count: children.length });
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
    if (def.kind === 'bouncer' && rebound(p, ty)) {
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
  // A surviving tank can still die on landing, even after the last shell is gone.
  if (state.tanks.some(t => t.alive && t.fallVy !== null)) return false;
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

/** True only on the fixed step where a living tank lands. */
function stepFall(state: GameState, t: Tank, h: number): boolean {
  if (!t.alive || t.fallVy === null) return false;
  // Once the centre of mass passes a ledge, slide clear before dropping.
  if (t.slideTo !== undefined) {
    const dx = clamp(t.slideTo - t.x, -145*h, 145*h);
    t.x += dx;
    const bed = support(t, state.terrain);
    t.y = Math.min(t.y, bed);
    if (Math.abs(t.slideTo - t.x) > 0.001 && bed < state.terrain.y(t.x) - 20) {
      t.fallVy += WORLD.gravity * h;
      t.y = Math.min(bed, t.y + t.fallVy * h);
      return false;
    }
    t.slideTo = undefined;
  }
  t.fallVy += WORLD.gravity * h;
  t.y += t.fallVy * h;
  const ground = support(t, state.terrain);
  if (t.y < ground) return false;

  const fall = ground - t.fallFrom;
  t.y = ground;
  t.fallVy = null;
  const owner = t.fallOwner ?? -1;
  t.fallOwner = undefined;
  t.driveVel = 0;
  if (fall > 4) emit(state, { type: 'fall', tankId: t.id, x: t.x, y: t.y });
  if (fall > 50) {
    const lethal = fall > 140;
    applyDamage(state, t, lethal ? 999 : Math.round((fall - 50) * 0.55), owner, t.x, t.y, lethal);
  }
  if (t.alive) checkDriveContacts(state, t);
  return true;
}

function stepDrive(state: GameState, t: Tank, h: number): void {
  const cls = TANK_CLASSES[t.cls];
  const slippery = ARENAS[state.arena].slippery;
  let dir: -1 | 0 | 1 = t.driveDir;
  if (t.aiDrive) dir = t.aiDrive.dir;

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
    t.x = nx;
    const ny = support(t, state.terrain);
    const drop = state.terrain.y(nx) - t.y;
    if (drop > 26 && downhill > 0 && t.tilt * dir > 0) {
      // Commit to one direction and at most one tread length. Re-evaluating
      // the downhill side mid-fall can oscillate forever in a narrow ravine.
      if (ny < state.terrain.y(nx) - 20) t.slideTo = clamp(nx + Math.sign(t.driveVel) * 42*cls.size, 16, WORLD.w - 16);
      t.fallVy = 0;
      t.fallFrom = t.y;
    } else {
      t.y = ny;
    }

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
    if (t.fallVy === null) checkDriveContacts(state, t);
  } else {
    t.y = support(t, state.terrain);
    if (t.aiDrive) {
      t.aiDrive.stuck = (t.aiDrive.stuck ?? 0) + h;
      if (t.aiDrive.stuck > 0.25) t.aiDrive = null;
    }
  }
}

function checkDriveContacts(state: GameState, t: Tank): void {
  // Pick up landed crates.
  for (const c of state.crates) {
    if (!c.landed || Math.abs(c.y+8-t.y) > 26 || Math.abs(c.x - t.x) > 25*TANK_CLASSES[t.cls].size + 12) continue;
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
  if (fireWeapon(state, shot)) state.shotTarget = shot.target;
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
  // Finish a salvo against the same cut faces used by the shot predictor.
  if (state.phase !== 'flying' && state.terrain.settle()) refreshGround(state);

  // Flow only during resolution. Taking longer to aim cannot move a fire.
  for (const fire of state.fires) {
    const soil = state.terrain;
    if (state.phase === 'between') {
      const dir = Math.sign(soil.y(fire.x + 2) - soil.y(fire.x - 2));
      const next = clamp(fire.x + dir * 56 * h, 4, WORLD.w - 4);
      if (soil.y(next) > soil.y(fire.x)) fire.x = next;
    }
    fire.y = soil.y(fire.x);
  }

  // Gravity runs once per fixed step, independent of whose turn it is.
  const t = currentTank(state);
  const wasFalling = t.fallVy !== null;
  let landed = false;
  for (const tank of state.tanks) {
    tank.prevX = tank.x;
    tank.prevY = tank.y;
    if (stepFall(state, tank, h)) landed = true;
  }
  // Resolve simultaneous landings together, before advancing a turn or shell.
  if (landed && checkVictory(state)) return;

  if (state.phase === 'between') {
    state.betweenLeft -= h;
    if (state.betweenLeft <= 0 && !state.tanks.some(t => t.alive && t.fallOwner !== undefined && t.fallVy !== null)) nextTurn(state);
    return;
  }

  if (state.phase === 'aim') {
    if (wasFalling) {
      if (!t.alive) nextTurn(state);
      else if (!t.human && !t.aiDrive && t.fallVy === null) state.aiDelay = 0.18;
      return;
    }
    if (t.human) {
      if (t.driveDir !== 0 || t.driveVel !== 0) stepDrive(state, t, h);
    } else {
      if (t.aiDrive) {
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
      for (const bomb of airstrikeBombs(x, dir)) {
        state.extra.push(spawnProjectile(state, currentTank(state).id, 'missile',
          bomb.x, bomb.y, bomb.vx, bomb.vy, { small: true }));
      }
    }
  }
  let remaining = h;
  while (remaining > 0 && state.phase === 'flying') {
    const sub = Math.min(1 / 240, remaining);
    remaining -= sub;
    // Retain surviving shots in order, then any children appended by the
    // impacts. Children start next substep. Reuse the same array at 240 Hz.
    const first = state.projectile;
    const shots = state.extra;
    const count = shots.length;
    state.projectile = null;
    if (first && stepProjectile(state, first, sub)) state.projectile = first;
    let next = 0;
    for (let i = 0; i < count; i++) {
      const shot = shots[i];
      if (!stepProjectile(state, shot, sub)) continue;
      if (!state.projectile) state.projectile = shot;
      else shots[next++] = shot;
    }
    for (let i = count; i < shots.length; i++) shots[next++] = shots[i];
    shots.length = next;
    if (!state.projectile && state.extra.length === 0 && !state.airstrike) {
      // Keep the original aim point even if the victim died or the nearest foe changed.
      const impact = state.lastImpact;
      const target = state.shotTarget;
      if (impact && target) {
        const shooter = state.tanks[impact.owner];
        if (shooter && !shooter.human) {
          shooter.aiMemory = { targetId: target.id, dx: impact.x - target.x, dy: impact.y - target.y };
        }
      }
      if (!state.shotDamage && impact && impact.owner === t.id && state.tanks.some(other =>
          other.alive && other.team !== t.team && Math.hypot(other.x-impact.x,other.y-14-impact.y) < 78)) {
        t.rangeBonus = true;
        emit(state,{type:'bonus',kind:'near',tankId:t.id});
      }
      state.shotTarget = undefined;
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
  const n = points ?? Math.max(6, Math.round(DIFFICULTIES[state.difficulty].preview * 30) + (t.rangeBonus ? 14 : 0));
  const a = clamp(t.angle, 0, 90) * DEG;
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
  terrain: { loose?: number; looseOwner?: number; scorch?: number[]; cols: number; h: number[]; bridges: Bridge[]; lava: LavaPool[] };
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
      loose: state.terrain.loose,
      looseOwner: state.terrain.loose ? state.terrain.looseOwner : undefined,
      scorch: Array.from(state.terrain.scorch),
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
  if (data.v !== 1 || !['aim', 'between'].includes(data.phase) ||
      !['campaign', 'rumble', 'hotseat', 'duel'].includes(data.mode) ||
      !Object.hasOwn(ARENAS, data.arena) || !Object.hasOwn(DIFFICULTIES, data.difficulty) ||
      !Array.isArray(data.tanks) || data.tanks.length < 2 || data.tanks.length > 4 ||
      !Array.isArray(data.order) || data.order.length !== data.tanks.length ||
      new Set(data.order).size !== data.tanks.length || !Number.isInteger(data.turnIndex) ||
      !data.tanks[data.order[data.turnIndex]!] ||
      !Array.isArray(data.terrain.h) || data.terrain.h.length !== data.terrain.cols ||
      !data.terrain.h.every(Number.isFinite) || !Number.isFinite(data.wind) || !Number.isFinite(data.betweenLeft)) {
    throw new Error('Invalid battle save');
  }
  const tanks = data.tanks.map((t, i) => {
    if (t.id !== i || !data.order.includes(i) || !Object.hasOwn(TANK_CLASSES, t.cls) ||
        !Object.hasOwn(WEAPONS, t.weapon) || ![t.x, t.y, t.hp, t.power, t.angle, t.fuel].every(Number.isFinite)) {
      throw new Error('Invalid tank save');
    }
    // JSON converts unlimited ammo to null. A held drive button cannot survive a reload.
    return { ...t, driveDir: 0 as const, ammo: { ...t.ammo, baby: Infinity } };
  });
  const terrain = Terrain.fromData(data.terrain.cols, data.terrain.h, data.arena, data.terrain.bridges, data.terrain.lava);
  terrain.loose = Number.isInteger(data.terrain.loose) ? clamp(data.terrain.loose!, 0, 54) : 0;
  terrain.looseOwner = data.terrain.looseOwner ?? -1;
  if (data.terrain.scorch?.length === terrain.cols) terrain.scorch.set(data.terrain.scorch);
  for (const t of tanks) if (t.fallVy === null) t.prevY = t.y = support(t, terrain);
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
    tanks,
    order: data.order,
    turnIndex: data.turnIndex,
    turn: data.turn,
    playerTurns: data.playerTurns ?? 0,
    wind: clamp(data.wind, -12, 12),
    phase: data.phase,
    betweenLeft: data.betweenLeft,
    aiDelay: 0.8,
    projectile: null,
    extra: [],
    fires: data.fires,
    crates: data.crates,
    barrels: data.barrels,
    airstrike: null,
    shotDamage: 0,
    lastImpact: null,
    winner: null,
    winnerTank: null,
    events: [],
    nextId: data.nextId,
    acc: 0,
  };
}

export { gauss, hashSeed };
// Headless balance tournament for Scorch.
// Bundles the deterministic sim with esbuild, then plays 220 seeded all-AI
// matches and checks: no class wins >60%, every weapon used, avg <=40 turns,
// no endless match. Usage: node scripts/balance.mjs
import { build } from 'esbuild';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = join(root, '.balance-tmp');
mkdirSync(tmp, { recursive: true });
const entry = join(tmp, 'entry.ts');
writeFileSync(
  entry,
  `export * from ${JSON.stringify(join(root, 'src/sim/game.ts'))};
export { WEAPONS, WEAPON_ORDER } from ${JSON.stringify(join(root, 'src/sim/weapons.ts'))};
export { TANK_CLASSES, TANK_CLASS_ORDER } from ${JSON.stringify(join(root, 'src/sim/tanks.ts'))};
export { ARENA_ORDER } from ${JSON.stringify(join(root, 'src/sim/arenas.ts'))};`,
);
const out = join(tmp, 'sim.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
const sim = await import(pathToFileURL(out).href);
const { createBattle, update, WEAPONS, WEAPON_ORDER, TANK_CLASSES, TANK_CLASS_ORDER, ARENA_ORDER } = sim;

const N = 220;
const classWins = {};
const classGames = {};
const weaponUse = {};
for (const w of WEAPON_ORDER) weaponUse[w] = 0;
let totalTurns = 0;
let maxTurns = 0;
let timeouts = 0;
let finished = 0;
const t0 = Date.now();

for (let seed = 1; seed <= N; seed++) {
  const arena = ARENA_ORDER[seed % ARENA_ORDER.length];
  const s = createBattle({ mode: 'rumble', seed, enemyCount: 3, difficulty: seed % 2 ? 'normal' : 'hard', arena });
  s.tanks.forEach((t, i) => {
    t.human = false;
    t.cls = TANK_CLASS_ORDER[(seed + i) % TANK_CLASS_ORDER.length];
    const cd = TANK_CLASSES[t.cls];
    t.maxHp = cd.maxHp;
    t.hp = cd.maxHp;
    t.armor = t.maxArmor = cd.armor;
    if (t.cls === 'engineer') t.ammo.shield = Math.max(2, t.ammo.shield);
    t.fuel = cd.fuel;
    t.fuelMax = cd.fuel;
    classGames[t.cls] = (classGames[t.cls] ?? 0) + 1;
  });
  let calls = 0;
  while (s.phase !== 'over' && s.turn <= 100 && calls < 60000) {
    update(s, 1 / 60);
    calls++;
    for (const ev of s.events.splice(0)) {
      if (ev.type === 'fire') weaponUse[ev.weapon] = (weaponUse[ev.weapon] ?? 0) + 1;
      else if (ev.type === 'shield') weaponUse.shield = (weaponUse.shield ?? 0) + 1;
      else if (ev.type === 'emp') weaponUse.emp = (weaponUse.emp ?? 0) + 1;
      else if (ev.type === 'airstrike') weaponUse.airstrike = (weaponUse.airstrike ?? 0) + 1;
    }
  }
  if (s.phase === 'over') {
    finished++;
    totalTurns += s.turn;
    maxTurns = Math.max(maxTurns, s.turn);
    const w = s.tanks.find((t) => t.id === s.winnerTank);
    if (w) classWins[w.cls] = (classWins[w.cls] ?? 0) + 1;
  } else {
    timeouts++;
    console.error("Timeout", {seed,arena,phase:s.phase,turn:s.turn,tanks:s.tanks.map(({x,y,fallVy,aiDrive})=>({x,y,fallVy,aiDrive}))});
  }
}

const rates = {};
for (const c of TANK_CLASS_ORDER) {
  rates[c] = classGames[c] ? (classWins[c] ?? 0) / classGames[c] : 0;
}
const avgTurns = finished ? totalTurns / finished : 0;
const unused = WEAPON_ORDER.filter((w) => (weaponUse[w] ?? 0) === 0);
const maxRate = Math.max(...Object.values(rates));

const report = {
  matches: N,
  finished,
  timeouts,
  avgTurns: +avgTurns.toFixed(1),
  maxTurns,
  classWinRates: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, +(v * 100).toFixed(1) + '%'])),
  weaponUse,
  unusedWeapons: unused,
  seconds: +((Date.now() - t0) / 1000).toFixed(1),
};
console.log(JSON.stringify(report, null, 2));

const problems = [];
if (finished < 200) problems.push(`only ${finished} finished matches (<200)`);
if (maxRate > 0.6) problems.push(`a class wins ${(maxRate * 100).toFixed(1)}% (>60%)`);
if (unused.length) problems.push(`unused weapons: ${unused.join(', ')}`);
if (avgTurns > 40) problems.push(`avg turns ${avgTurns.toFixed(1)} (>40)`);
if (timeouts > 0) problems.push(`${timeouts} endless matches`);

if (problems.length) {
  console.error('BALANCE FAIL:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log('BALANCE PASS');
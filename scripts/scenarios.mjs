// Prepare reproducible saves with the real simulator, without shipping QA hooks.
import { build } from 'esbuild';
const bundle = await build({entryPoints:['src/sim/game.ts'],bundle:true,write:false,format:'esm'});
const sim = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
export function battle(options) {
  return sim.serializeBattle(sim.createBattle({mode:'hotseat',seed:26,...options}));
}
export async function resume(page, save) {
  if (await page.locator('#battle-canvas').count()) await page.reload();
  await page.evaluate(save => localStorage.setItem('scorch.battle',JSON.stringify(save)), save);
  await page.reload();
  await page.click('[data-action="continue-battle"]');
  await page.waitForFunction(() => window.__scorchRenderer?.tankViews.get(0)?.rig.getObjectByName('Muzzle'), null, {timeout:10000});
}

// Find actual shots for each seeded arena, including a reply from the far tank.
export function exchange(arena, mode='hotseat', weapon='baby', hotseatPlayers=2) {
  const turns = mode === 'hotseat' && hotseatPlayers === 2 ? 2 : 1;
  for (let seed=1; seed<=60; seed++) {
    const s = sim.createBattle({mode,hotseatPlayers,stage:mode==='campaign'?1:4,seed,arena,windStrength:'calm'});
    const save = structuredClone(sim.serializeBattle(s));
    const shots=[];
    for (let n=0; n<turns; n++) {
      const t = sim.currentTank(s);
      const target = s.tanks.find(other=>other.team!==t.team);
      let best = null;
      for (let angle=30; angle<=55; angle+=2) for (let power=34; power<=76; power++) {
        const test = sim.deserializeBattle(structuredClone(sim.serializeBattle(s)));
        if (!sim.fireWeapon(test,{weapon,angle,power})) break;
        let steps=0;
        while (test.phase==='flying' && steps++<480) sim.update(test,1/120);
        const hit=test.events.find(e=>e.type==='damage' && e.tankId===target.id);
        if (weapon === 'nuke' && test.winner !== 'player') continue;
        if (hit && (!best || hit.amount>best.amount)) best={angle,power,weapon,amount:hit.amount,seconds:steps/120};
        if (best && weapon === 'nuke') break;
        if (hit && hit.amount>=18 && hit.amount<60) break;
      }
      if (!best) break;
      sim.fireWeapon(s,best);
      while(s.phase==='flying'||s.phase==='between') sim.update(s,1/120);
      shots.push(best);
      if (s.winner) break;
    }
    if (shots.length===turns) return {save,shots};
  }
  throw Error('No exchange in '+arena);
}
// Play through the first shot with P1 on their last three HP, and return the
// exact score that the result card should show after P2's answering shot.
export function hotseatFinish() {
  const { save, shots } = exchange('desert');
  const s = sim.deserializeBattle(save);
  s.tanks[0].hp = 3;
  sim.fireWeapon(s,shots[0]);
  while (s.phase==='flying'||s.phase==='between') sim.update(s,1/120);
  const turn = structuredClone(sim.serializeBattle(s));
  sim.fireWeapon(s,shots[1]);
  while (s.phase==='flying'||s.phase==='between') sim.update(s,1/120);
  if (s.winner!=='p2') throw Error('Expected P2 to win');
  if (s.tanks[0].damage===s.tanks[1].damage) throw Error('Scores must distinguish P1 from P2');
  return { turn, shot:shots[1], score:s.tanks[1] };
}

export async function aim(page,shot) {
  for(const prop of ['angle','power']) await page.locator(`[data-input="${prop}"]`).evaluate((el,value)=>{
    el.value=String(value); el.dispatchEvent(new Event('input',{bubbles:true}));
  },shot[prop]);
}

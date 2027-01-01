import { expect, it } from 'vitest';
import { ARENA_ORDER } from './arenas';
import { clearAngle, MAX_TILT, support } from './contact';
import { createBattle, deserializeBattle, fireWeapon, serializeBattle, update } from './game';
import { makeRng } from './rng';
import { TANK_CLASSES, TANK_CLASS_ORDER } from './tanks';
import { Terrain, WORLD } from './terrain';

it('supports the entire tread on cratered ground across all classes and arenas', () => {
  const random = makeRng(9921);
  let penetration = -Infinity;
  for (let seed = 0; seed < 250; seed++) {
    const terrain = Terrain.generate(seed, ARENA_ORDER[seed%5]);
    const x = 75 + random()*710;
    for (let n = 0; n < 4; n++) terrain.carve(x+random()*140-70, terrain.y(x), 10+75*random());
    for (let n = 0; n < seed%60; n++) terrain.settle();
    const t = {x, y:0, tilt:0, cls:TANK_CLASS_ORDER[Math.floor(seed/5)%5], facing:seed%2?1:-1};
    t.y = support(t, terrain);
    expect(Math.abs(t.tilt)).toBeLessThanOrEqual(MAX_TILT);
    const half = 25*TANK_CLASSES[t.cls].size;
    const angle = clearAngle(t,terrain,0)*Math.PI/180;
    for (let i=0;i<=200;i++) {
      const dx = half*(i/100-1);
      penetration = Math.max(penetration, t.y+dx*Math.tan(t.tilt)-terrain.y(x+dx));
      const ray = 34*i/200;
      penetration = Math.max(penetration,t.y-22-ray*Math.sin(angle)-terrain.y(x+t.facing*ray*Math.cos(angle)));
    }
  }
  expect(penetration).toBeLessThan(0.001);
});

it('settles loose sand deterministically without creating volume', () => {
  const a = Terrain.generate(86);
  const b = Terrain.generate(86);
  for (const t of [a,b]) {
    t.carve(420, t.y(420)+50, 74);
    t.carve(500, t.y(500), 28);
  }
  let previous = a.h.reduce((s,y)=>s+y,0);
  for (let i=0;i<54;i++) {
    a.settle();
    b.settle();
    const sum = a.h.reduce((s,y)=>s+y,0);
    expect(sum).toBeGreaterThanOrEqual(previous);
    previous=sum;
  }
  expect(a.h).toEqual(b.h);
  expect(a.settle()).toBe(false);
  for(let i=1;i<a.cols;i++) expect(Math.abs(a.h[i]-a.h[i-1])).toBeLessThanOrEqual(WORLD.step*0.751);
});

it('falls into a blast cavity and resumes the same landing and scorched surface', () => {
  const s = createBattle({mode:'hotseat',seed:12});
  s.terrain.h.fill(400);
  s.barrels=[];
  const target = s.tanks[1];
  Object.assign(target,{y:400,hp:350,maxHp:350,armor:0});
  s.tanks[0].ammo.nuke=1;
  fireWeapon(s,{weapon:'nuke'});
  Object.assign(s.projectile!,{x:target.x,y:386,vx:0,vy:0,age:0.4});
  update(s,0.1);
  expect(target.fallVy).toBeGreaterThan(0);
  const copy = deserializeBattle(JSON.parse(JSON.stringify(serializeBattle(s))));
  for(const game of [s,copy]) for(let i=0;i<150;i++) update(game,1/120);
  expect(copy.tanks[1]).toMatchObject({y:target.y,hp:target.hp,fallVy:null});
  expect(copy.terrain.scorch).toEqual(s.terrain.scorch);
  expect(copy.terrain.h).toEqual(s.terrain.h);
  expect(copy.events.some(e=>e.type==='fall' && e.tankId===1)).toBe(true);
});

it('seats a legacy v1 tank without spending ammo or resetting the turn', () => {
  const s = createBattle({mode:'duel',seed:3});
  const save = JSON.parse(JSON.stringify(serializeBattle(s)));
  delete save.terrain.loose;
  delete save.terrain.scorch;
  save.tanks[0].y+=70;
  const loaded = deserializeBattle(save);
  const t = loaded.tanks[0];
  expect(loaded.turn).toBe(s.turn);
  expect(t.ammo).toEqual(s.tanks[0].ammo);
  expect(t.y).toBe(support(t,loaded.terrain));
});

it('moves napalm downhill during resolution and freezes it while aiming', () => {
  const s = createBattle({mode:'hotseat',seed:3});
  for(let i=0;i<s.terrain.cols;i++) s.terrain.h[i]=300+i*0.4;
  s.fires.push({x:300,y:360,r:24,left:2});
  s.phase='between';
  s.betweenLeft=0.5;
  for(let i=0;i<70;i++)update(s,1/120);
  const fire=s.fires[0];
  expect(fire.x).toBeGreaterThan(320);
  expect(fire.y).toBe(s.terrain.y(fire.x));
  const before=fire.x;
  update(s,0.1);
  expect(fire.x).toBe(before);
});

it('rewards a near miss for just the next shot, including after a resume', () => {
  const s=createBattle({mode:'hotseat',seed:23});
  s.barrels=[];
  s.terrain.h.fill(420);
  const target=s.tanks[1];
  s.tanks[0].y=target.y=420;
  fireWeapon(s,{weapon:'baby'});
  Object.assign(s.projectile!,{x:target.x-67,y:420,vx:0,vy:0,age:0.3});
  update(s,1/120);
  expect(s.events).toContainEqual({type:'bonus',kind:'near',tankId:0});
  const copy=deserializeBattle(structuredClone(serializeBattle(s)!));
  expect(copy.tanks[0].rangeBonus).toBe(true);
  copy.phase='aim';
  fireWeapon(copy,{weapon:'baby'});
  expect(copy.tanks[0].rangeBonus).toBe(false);
});

it('awards one extra missile for a multi-target salvo', () => {
  const s=createBattle({mode:'hotseat',hotseatPlayers:4,seed:9});
  s.barrels=[];
  s.terrain.h.fill(420);
  for(let i=1;i<4;i++) Object.assign(s.tanks[i],{x:400+i*40,y:420});
  const owner=s.tanks[0];
  owner.ammo.heavy=1;
  const before=owner.ammo.missile;
  fireWeapon(s,{weapon:'heavy'});
  Object.assign(s.projectile!,{x:480,y:406,vx:0,vy:0,age:0.3});
  update(s,1/120);
  expect(owner.ammo.missile).toBe(before+1);
  expect(s.events.filter(e=>e.type==='bonus')).toHaveLength(1);
});

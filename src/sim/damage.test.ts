import { expect, it } from 'vitest';
import { createBattle, currentTank, fireWeapon, update } from './game';

it.each([
  { name: 'armour only', hp: 100, armor: 30, shield: false, hpLost: 0, armorLost: 26 },
  { name: 'mixed hit', hp: 100, armor: 10, shield: false, hpLost: 16, armorLost: 10 },
  { name: 'active shield', hp: 100, armor: 10, shield: true, hpLost: 3, armorLost: 10 },
  { name: 'killing hit', hp: 4, armor: 10, shield: false, hpLost: 4, armorLost: 10 },
])('reports actual losses and preserves scoring for $name', ({ hp, armor, shield, hpLost, armorLost }) => {
  const s = createBattle({ mode: 'hotseat', seed: 1, playerClass: 'standard' });
  const shooter = currentTank(s);
  const target = s.tanks[1]!;
  const originalY = target.y;
  Object.assign(target, { hp, armor, shield });
  s.barrels = [];
  // A direct hit deals 26 before the shield, armour and remaining HP cap.
  expect(fireWeapon(s, { weapon: 'baby' })).toBe(true);
  Object.assign(s.projectile!, { x: target.x, y: target.y - 14, vx: 0, vy: 0, age: 0.3 });
  update(s, 1 / 120);

  const amount = hpLost + armorLost;
  const killed = hpLost === hp;
  expect(s.events.filter(e => e.type === 'damage')).toMatchObject([
    { tankId: target.id, amount, hpLost, armorLost, killed },
  ]);
  expect(target).toMatchObject({ hp: hp - hpLost, armor: armor - armorLost, alive: !killed });
  expect(target.y).toBeGreaterThan(originalY);
  expect(target.y).toBe(s.terrain.y(target.x));
  expect(shooter).toMatchObject({ damage: amount, bestShot: amount, hits: 1, kills: Number(killed) });
});

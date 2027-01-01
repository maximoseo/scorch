import { TANK_CLASSES, type TankClassId } from './tanks';
import { WORLD, type Terrain } from './terrain';

type Chassis = {x:number; y:number; tilt:number; cls:TankClassId};
export const MAX_TILT = 0.56;

// The model generator normalizes each tread to 50 units before class scaling.
// Find the lowest supporting line. A contact right of centre bounds pitch
// from above, one left of centre bounds it from below (world y increases down).
export function support(t: Chassis, terrain: Terrain): number {
  const half = 25 * TANK_CLASSES[t.cls].size;
  const left = t.x - half, right = t.x + half;
  let low = -Math.tan(MAX_TILT), high = -low;
  let best = -Infinity;
  let pitch = 0;
  const l = terrain.y(left), r = terrain.y(right);
  for (let n = 0; n < 11; n++) {
    const m = (low + high) / 2;
    let height = l + m * half, contact = left;
    if (r - m * half < height) { height = r - m * half; contact = right; }
    for (let i = Math.ceil(left / WORLD.step); i * WORLD.step < right; i++) {
      const x = i * WORLD.step;
      const y = terrain.y(x) - (x - t.x) * m;
      if (y < height) { height = y; contact = x; }
    }
    for (const b of terrain.bridges) {
      if (!b.alive || b.x1 < left || b.x0 > right) continue;
      const x = m > 0 ? Math.min(right,b.x1) : Math.max(left,b.x0);
      const y = b.y - (x - t.x) * m;
      if (y < height) { height = y; contact = x; }
    }
    if (height > best) { best = height; pitch = m; }
    if (contact > t.x) high = m;
    else low = m;
    if (height >= terrain.y(t.x) - 0.00001) break;
  }
  // The glacis projects past the track and the turret swings out on
  // pitched tanks. Bound the swept silhouette outside the tread interval.
  const reach = half * 1.56;
  for (let side = -1; side <= 1; side += 2) {
    const end = t.x + side*reach;
    best = Math.min(best,terrain.y(end)-side*reach*pitch+reach-half);
    for (let i=Math.ceil(side*t.x/WORLD.step+half/WORLD.step); i*WORLD.step-side*t.x < reach; i++) {
      const dx=i*WORLD.step-side*t.x;
      best=Math.min(best,terrain.y(side*i*WORLD.step)-side*dx*pitch+dx-half);
    }
    for (const bridge of terrain.bridges) {
      const dx=side*((side===1?bridge.x0:bridge.x1)-t.x);
      if (bridge.alive && dx>half && dx<=reach) best=Math.min(best,bridge.y-side*dx*pitch+dx-half);
    }
  }
  t.tilt = Math.atan(pitch);
  return best;
}

type Gun = {x:number; y:number; facing:number; cls?:TankClassId; tilt?:number};
// Conservative sweep of the breech, barrel and muzzle, including the longer
// artillery gun and the simulation's 34-unit launch ray. Round UP to a HUD step.
export function clearAngle(t: Gun, terrain: {y(x:number):number}, desired:number): number {
  const size = t.cls ? TANK_CLASSES[t.cls].size : 1;
  const lean = (t.tilt ?? 0) * t.facing;
  const reach = Math.max(36, (t.cls === 'artillery' ? 52 : 34) * size);
  const px = Math.max(0, (6 + 25 * Math.sin(lean)) * size);
  const py = t.y - Math.min(22, (22 * Math.cos(lean) - 7 * Math.sin(lean)) * size);
  let slope = 0;
  for (let dx = 1; dx <= px + reach + 4; dx++) {
    const rise = py + 5 * size - terrain.y(t.x + t.facing * dx);
    if (rise > 0) slope = Math.max(slope, rise / Math.max(0.01,dx - px - 4));
  }
  return Math.max(desired, Math.ceil(Math.atan(slope) * 180 / Math.PI));
}

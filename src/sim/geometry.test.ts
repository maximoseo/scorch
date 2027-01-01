import { readFileSync } from 'node:fs';
import { Mesh, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, it } from 'vitest';
import { ARENA_ORDER } from './arenas';
import { clearAngle, support } from './contact';
import { makeRng } from './rng';
import { TANK_CLASSES, TANK_CLASS_ORDER } from './tanks';
import { Terrain } from './terrain';

// Exercise the shipped meshes, including overhanging armour, gun collars and
// muzzle brakes. The renderer rotates the rig and pitches the barrel locally.
it.each(TANK_CLASS_ORDER)('keeps the %s GLB vertices above the surface', async cls => {
  const bytes = readFileSync('public/tanks/' + cls + '.glb');
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const gun = scene.getObjectByName('Barrel')!;
  const rnd = makeRng(148);
  const v = new Vector3();
  let worst = -Infinity;
  scene.scale.setScalar(TANK_CLASSES[cls].size);
  for (let i = 1; i <= 150; i++) {
    const terrain = Terrain.generate(i, ARENA_ORDER[i % 5]);
    const t = { x: 100 + rnd()*660, y: 0, tilt: 0, cls, facing: i%2 ? 1 : -1 };
    for (let n = 0; n < 3; n++) {
      terrain.carve(t.x + rnd()*140 - 70, terrain.y(t.x) + rnd()*52, 12 + rnd()*70);
    }
    for (let j = 0; j < i%5*14; j++) terrain.settle();
    t.y = support(t, terrain);
    scene.rotation.z = -t.tilt*t.facing;
    for (const angle of [0, (i*37)%91]) {
      gun.rotation.z = clearAngle(t, terrain, angle)*Math.PI/180 - scene.rotation.z;
      scene.updateMatrixWorld();
      scene.traverse(o => {
        if (!(o instanceof Mesh)) return;
        const vertices = o.geometry.attributes.position;
        for (let n = 0; n < vertices.count; n++) {
          v.fromBufferAttribute(vertices,n).applyMatrix4(o.matrixWorld);
          worst = Math.max(worst, t.y - v.y - terrain.y(t.x + v.x*t.facing));
        }
      });
    }
  }
  expect(Number.isFinite(worst)).toBe(true);
  expect(worst).toBeLessThan(0.001);
});

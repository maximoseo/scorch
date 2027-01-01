// Compare all five shipped models in real battles with identical framing.
import { launch, base, AFTER } from './browser.mjs';
import { battle, resume } from './scenarios.mjs';
import assert from 'node:assert/strict';
const browser = await launch();
const errors = [];
try {
  const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true,hasTouch:true});
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(base);
  // Barrel lengths in the normalized 50-unit track frame from the model generator.
  const barrels = { standard: 30, scout: 28.57, heavy: 27.12, artillery: 48.08, engineer: 21.15 };
  for (const [cls, expected] of Object.entries(barrels)) {
    await resume(page, battle({mode:'duel', seed:26, playerClass:cls}));
    await page.waitForFunction(cls => {
      const view = window.__scorchRenderer?.tankViews.get(0);
      return view?.tank.cls === cls && view.rig.getObjectByName('Muzzle');
    }, cls, {timeout:8000});
    for (const angle of [0,45,90,135,180]) {
      if (angle === 135) await page.click('[data-action="facing"]');
      await page.locator('[data-input="angle"]').evaluate((el,angle)=>{
        el.value = String(Math.min(angle,180-angle));
        el.dispatchEvent(new Event('input',{bubbles:true}));
      },angle);
      await page.waitForFunction(angle => {
        const v = window.__scorchRenderer.tankViews.get(0);
        return Math.abs(v.visAngle - Math.min(angle,180-angle)) < .2 && v.tank.facing === (angle>90?-1:1);
      },angle);
      const dims = await page.evaluate(()=>{
        const v = window.__scorchRenderer.tankViews.get(0);
        const track = v.rig.getObjectByName('Track_L');
        track.geometry.computeBoundingBox();
        const b = track.geometry.boundingBox;
        v.barrel.geometry.computeBoundingBox();
        const gun = v.barrel.geometry.boundingBox;
        return {length:(b.max.x-b.min.x)*v.group.scale.x, pivot:v.barrel.position.x, barrel:gun.max.x-gun.min.x};
      });
      assert.ok(dims.length>42 && dims.length<60 && dims.pivot>3);
      assert.ok(Math.abs(dims.barrel-expected)<0.05, cls+' unexpected barrel length '+dims.barrel);
      await page.screenshot({path:`${AFTER}/tank-${cls}-${angle}.png`});
      if (angle === 90) console.log(cls,dims);
    }
  }
} finally { await browser.close(); }
assert.deepEqual(errors,[]);

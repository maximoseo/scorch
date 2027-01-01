// Compare all five shipped models in real battles with identical framing.
import { launch, base, AFTER } from './browser.mjs';
import assert from 'node:assert/strict';
const browser = await launch();
const errors = [];
try {
  const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true,hasTouch:true});
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(base);
  for (const cls of ['standard','scout','heavy','artillery','engineer']) {
    await page.evaluate(cls => localStorage.setItem('scorch.campaign', JSON.stringify({
      v:2,stage:1,wins:10,battles:10,tankClass:cls,
    })), cls);
    await page.reload();
    await page.click('[data-action="open-quick"]');
    await page.click('[data-action="start-quick"]');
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
        return {width:(b.max.x-b.min.x)*v.group.scale.x, pivot:v.barrel.position.x};
      });
      assert.ok(dims.width>42 && dims.width<60 && dims.pivot>3);
      await page.screenshot({path:`${AFTER}/tank-${cls}-${angle}.png`});
      if (angle === 90) console.log(cls,dims);
    }
  }
} finally { await browser.close(); }
assert.deepEqual(errors,[]);

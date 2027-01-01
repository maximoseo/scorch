// Targeted visual checks. Supply [baseUrl] [outputDirectory] and optional --video.
import { launch, base, AFTER } from './browser.mjs';
import assert from 'node:assert/strict';
import { hotseatFinish, resume, aim } from './scenarios.mjs';

const errors = [];
const browser = await launch();
try {
  for (const [width,height] of [[390,844],[844,390]]) {
    const page = await browser.newPage({viewport:{width,height}, isMobile:true, hasTouch:true});
    page.on('pageerror', e=>errors.push(e.message));
    page.on('console', m=>{if (m.type()==='error') errors.push(m.text());});
    for (const arena of ['desert','snow','city','canyon','volcano']) {
      await page.goto(base);
      await page.click('[data-action="open-quick"]');
      await page.click('[data-action="pick-arena"][data-a="'+arena+'"]');
      await page.click('[data-action="start-quick"]');
      await page.waitForFunction(()=>window.__scorchRenderer?.tankViews.get(0)?.rig.getObjectByName('Muzzle'));
      await page.waitForTimeout(900);
      const tag = arena+'-'+(width===390?'phone':'land');
      await page.screenshot({path:AFTER+'/arena-'+tag+'.png'});
      const [crests,feet] = await page.evaluate(()=>[
        window.__scorchRenderer.debugRidgeCrests(),window.__scorchRenderer.debugRidgeFeet(),
      ]);
      assert.equal(crests.length,3,tag);
      assert.equal(feet.length,3,tag);
      assert.ok(crests.every(y=>y>0.03 && y<0.52),tag+' ridge crest '+crests);
      assert.ok(feet.every(y=>y>0.56),tag+' ridge foot '+feet);
    }
    if (width===390) {
      const {turn,shot,score}=hotseatFinish();
      await resume(page,turn);
      await aim(page,shot);
      await page.click('[data-action="fire"]');
      await page.waitForSelector('.result-title');
      const title = page.locator('.result-title');
      assert.equal(await title.innerText(),'שחקן 2 מנצח');
      assert.equal(await page.locator('.result-title.lose').count(),0);
      assert.deepEqual(await page.locator('.stat bdi').allTextContents(),
        ['100%',String(score.damage),String(score.shots),String(score.bestShot)]);
      await page.waitForTimeout(350);
      await page.screenshot({path:AFTER+'/player2-win.png'});
      console.log('PASS P2 win and stats',score.damage,score.shots,score.bestShot);
    }
    await page.context().close();
  }
} finally { await browser.close(); }
assert.deepEqual(errors,[]);
console.log('PASS 10 arena views');
await import('./impacts.mjs');

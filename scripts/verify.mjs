// Real production UI. Usage: node scripts/verify.mjs [baseUrl] [outputDirectory]
import assert from 'node:assert/strict';
import { launch, base, AFTER, pickWeapon } from './browser.mjs';
import { exchange, aim, resume } from './scenarios.mjs';

const errors = [];
const duel = exchange('desert', 'duel', 'nuke');
const browser = await launch();
const sizes = [[390,844],[844,390],[800,1280],[1280,800],[1920,1080]];

async function play(width, height, lang) {
  const tag = width+'x'+height+'-'+lang;
  const phone = width === 390 && lang === 'he';
  const page = await browser.newPage({viewport:{width,height},isMobile:width<1500,hasTouch:true});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(tag+' '+e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(tag+' '+m.text());});
  const click = (name,suffix='')=>page.click('[data-action="'+name+'"]'+suffix);
  const pic = async name=>{
    await page.waitForTimeout(360);
    await page.screenshot({path:AFTER+'/'+name+'.png'});
  };
  const back = async()=>assert.equal(await page.evaluate(()=>window.__scorchBack()),true);
  const ready = async count=>{
    await page.waitForFunction(n=>window.__scorchRenderer?.tankViews.size===n &&
      window.__scorchRenderer.tankViews.get(0)?.rig.getObjectByName('Muzzle'),count);
    assert.equal(await page.locator('.tank-chip').count(),count);
  };
  const quit = async()=>{await click('battle-pause'); await click('quit-menu');};
  try {
    await page.goto(base);
    assert.equal(await page.locator('.overlay').count(),0);
    if (lang==='en') await click('lang-toggle');
    if (phone) await pic('menu-phone-he');
    await click('open-quick');
    await back();
    await click('howto');
    await back();
    assert.equal(await page.locator('.overlay').count(),0);

    await click('tutorial-start');
    await ready(2);
    const step = page.locator('.tutorial-step');
    assert.equal(await step.innerText(),'1/4');
    if (phone) await pic('tutorial-phone-he');
    await page.tap('[data-drive="1"]');
    assert.equal(await step.innerText(),'2/4');
    await page.mouse.move(width*.42,height*.5);
    await page.mouse.down();
    await page.mouse.move(width*.63,height*.43,{steps:3});
    await page.mouse.up();
    assert.match(await step.innerText(),/^[34]\/4$/);
    await click('fire');
    assert.equal(await step.count(),0);
    await quit();

    await click('open-hotseat');
    await click('hotseat-pick','[data-n="3"]');
    await click('hotseat-start');
    await ready(3);
    await click('battle-pause');
    await click('settings');
    await back();
    await click('resume');
    await page.evaluate(()=>window.__scorchBackground());
    await page.waitForSelector('[data-action="resume"]');
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await click('resume');
    await page.reload();
    await click('continue-battle');
    await ready(3);
    await click('fire');
    await page.waitForFunction(()=>window.__scorchRenderer?.lastTurn===2);
    await quit();

    await click('open-campaign');
    if (phone) await pic('campaign-phone-he');
    await click('camp-shop');
    await click('camp-shop-back');
    await click('camp-play','[data-stage="1"]');
    await ready(2);
    await click('fire');
    await page.waitForFunction(()=>window.__scorchRenderer?.lastTurn===2);
    await quit();

    // Start at turn one. The same shot is computed with the real simulator for each build.
    await resume(page,duel.save);
    await ready(2);
    await page.waitForTimeout(900);
    await pic('battle-'+tag);
    if (phone) {
      await click('weapon-open');
      await pic('weapons-phone-he');
      await back();
    }
    await pickWeapon(page,'nuke');
    await aim(page,duel.shots[0]);
    await click('fire');
    await page.waitForSelector('.result-title');
    assert.equal(await page.locator('.result-title').innerText(),lang==='he'?'ניצחון!':'Victory!');
    await pic(phone ? 'win-screen' : 'win-'+tag);
    await back();
    await page.waitForSelector('[data-action="open-quick"]');

    if (phone || (width===1920 && lang==='en')) {
      for (const teams of [1,0]) {
        await click('open-quick');
        await click('pick-mode','[data-mode="rumble"]');
        await click('pick-tanks','[data-n="4"]');
        await click('pick-teams','[data-v="'+teams+'"]');
        await click('start-quick');
        await ready(4);
        const ids = await page.evaluate(()=>[...window.__scorchRenderer.tankViews.values()].map(v=>v.tank.team));
        assert.equal(new Set(ids).size, teams?2:4);
        if (teams) assert.equal(ids.filter(id=>id===0).length,2);
        await page.waitForTimeout(900);
        if (phone) await pic(teams?'two-vs-two-he':'free-for-all-he');
        if (!teams) {
          await pickWeapon(page,'nuke');
          await aim(page,{angle:38,power:38});
          const report = await page.evaluate(()=>new Promise(resolve=>{
            const samples=[];
            let previous, blast=false;
            document.querySelector('[data-action="fire"]').click();
            function tick(t) {
              if (previous) samples.push(t-previous);
              previous=t;
              if (window.__scorchRenderer.impactZoom>0) blast=true;
              if (samples.length<90) return requestAnimationFrame(tick);
              samples.sort((a,b)=>a-b);
              const mean = samples.reduce((a,b)=>a+b)/samples.length;
              resolve({mean:mean.toFixed(1),p95:samples[85].toFixed(1),fps:(1000/mean).toFixed(1),blast});
            }
            requestAnimationFrame(tick);
          }));
          console.log('SwiftShader 90 frames, 4 tanks + Nuke',tag,report);
          assert.ok(report.blast);
        }
        await quit();
      }
    }
    console.log('PASS',tag,'tutorial, hotseat, background, resume, campaign, victory');
  } catch(e) {
    console.error(tag,await page.locator('body').innerText().then(s=>s.slice(0,320)));
    await pic('error-'+tag);
    throw e;
  } finally {await page.context().close();}
}

const size = process.argv.find(s=>s.startsWith('--size='))?.slice(7);
try {
  if (size) assert.ok(sizes.some(([w,h])=>size===w+'x'+h), 'Unknown viewport '+size);
  for (const [width,height] of sizes) for (const lang of ['he','en']) {
    if (size && size!==width+'x'+height) continue;
    await play(width,height,lang);
  }
  const blocked = await browser.newPage();
  blocked.on('pageerror',e=>errors.push('blocked '+e.message));
  blocked.on('console',m=>{if(m.type()==='error') errors.push('blocked '+m.text());});
  await blocked.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new Error('blocked');}}));
  await blocked.goto(base);
  await blocked.click('[data-action="open-quick"]');
  await blocked.waitForSelector('[data-action="start-quick"]');
} finally {await browser.close();}
assert.deepEqual(errors,[]);
console.log('VERIFY PASS. Blocked storage passed, zero page or console errors.');

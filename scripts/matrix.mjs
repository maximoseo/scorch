// node scripts/matrix.mjs http://127.0.0.1:20500/ output-directory
// Local request interception only. Set BUILD_DIR to compare a preserved build.
import { launch, base, AFTER } from './browser.mjs';
import { exchange, aim } from './scenarios.mjs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

const browser = await launch();
const errors = [];
try {
  for (const arena of (process.env.ARENAS || 'desert,snow,canyon,city,volcano').split(',')) {
    const {save,shots} = exchange(arena);
    save.tanks[0].hp = 3;
    save.tanks[0].armor = 0;
    for (const lang of ['he','en']) {
      const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true, isMobile:true, serviceWorkers:'block'});
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console', msg => {
        if (msg.type() === 'error') errors.push(arena + ' ' + lang + ' ' + msg.text());
      });
      await page.route('**/*', route=>{
        const url = new URL(route.request().url());
        if(url.origin!==new URL(base).origin) return route.abort();
        return route.fulfill({path:resolve(process.env.BUILD_DIR||'dist',url.pathname.slice(1)||'index.html')});
      });
      await page.addInitScript(({save,lang})=>{
        localStorage.setItem('scorch.settings',JSON.stringify({lang,sound:false}));
        localStorage.setItem('scorch.battle',JSON.stringify(save));
        const raf = requestAnimationFrame.bind(window), now = performance.now.bind(performance);
        let time = 0, queue = [];
        window.requestAnimationFrame = fn => time ? queue.push(fn) : raf(fn);
        performance.now = () => time || now();
        window.freezeGame = () => {time=now()};
        window.tick = (ms=50) => {
          time+=ms;
          const batch=queue;
          queue=[];
          batch.forEach(fn=>fn(time));
        };
      },{save,lang});
      await page.goto(base);
      await page.click('[data-action="continue-battle"]');
      await page.waitForFunction(() => [0, 1].every(id =>
        window.__scorchRenderer?.tankViews.get(id)?.rig.getObjectByName('Muzzle')));
      await page.evaluate(()=>window.freezeGame());
      await page.waitForTimeout(250);
      const capture = async name=>{
        if (process.env.PHASES && !process.env.PHASES.split(',').includes(name)) return;
        for(const [width,height] of [[390,844],[412,915],[800,1280],[1440,900]]){
          await page.setViewportSize({width,height});
          await page.waitForTimeout(50);
          await page.evaluate(()=>{
            const r=window.__scorchRenderer;
            r.resize();
            if ("resized" in r) r.resized=true;
            else r.lastTurn=-1; // 1.1.0 snapped the camera only on a turn change
            window.tick(0);
          });
          await page.screenshot({path:AFTER+'/'+arena+'-'+lang+'-'+width+'x'+height+'-'+name+'.png'});
        }
        await page.setViewportSize({width:390,height:844});
        console.log(arena,lang,name);
      };
      const advance = async until=>page.evaluate(until=>{
        const r=window.__scorchRenderer;
        const draw=r.renderer.render;
        // Advance real simulation and camera at 20Hz; skip GPU submissions between captures.
        r.renderer.render=()=>{};
        for(let i=0;i<180;i++){
          window.tick();
          if(until==='flight' && r.projViews.size && i>=8 ||
             until==='explosion' && r.impactZoom>0 ||
             until==='crater' && r.lastTurn===2 && !r.impactZoom && !r.intro ||
             until==='end' && document.querySelector('.result-title')) {
            r.renderer.render=draw;
            window.tick();
            return;
          }
        }
        throw Error('missing '+until);
      },until);
      const fire=()=>page.evaluate(()=>document.querySelector('[data-action="fire"]').click());
      await aim(page,shots[0]);
      await page.evaluate(()=>{for(let i=0;i<6;i++)window.tick()});
      await page.evaluate(()=>window.__scorchRenderer.aimWide?.(true));
      await capture('aim');
      await page.evaluate(()=>window.__scorchRenderer.aimWide?.(false));
      await fire();
      for (const name of ['flight','explosion','crater']) {
        await advance(name);
        await capture(name);
      }
      await aim(page,shots[1]);
      await fire();
      await advance('end');
      await page.waitForTimeout(350);
      await capture('end');
      await page.context().close();
    }
  }
} finally {await browser.close()}
assert.deepEqual(errors,[]);

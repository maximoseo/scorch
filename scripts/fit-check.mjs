// Check the real battle HUD, including the optional sliders and the name plate.
import { launch, base, AFTER } from './browser.mjs';
const errors = [];
const browser = await launch();
const sizes = [[320,480],[320,568],[360,640],[390,844],[740,360],[844,390],[932,430],[800,1280],[1280,800],[1920,1080]];
try {
  for (const [width, height] of sizes) for (const lang of ['he','en']) {
    const tag = `${width}x${height}-${lang}`;
    const context = await browser.newContext({ viewport: {width,height}, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(tag + ' ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(tag + ' ' + m.text()); });
    await page.goto(base);
    if (await page.locator('html').getAttribute('lang') !== lang) await page.click('[data-action="lang-toggle"]');
    await page.click('[data-action="open-quick"]');
    await page.click('[data-action="start-quick"]');
    await page.waitForSelector('#battle-canvas');
    await page.waitForFunction(() => window.__scorchRenderer?.debugTankBox?.(), null, {timeout: 5000})
      .catch(() => errors.push(tag + ' missing tank box'));
    for (const sliders of [false,true]) {
      if (sliders) await page.click('[data-action="toggle-sliders"]');
      await page.waitForTimeout(sliders ? 800 : 650);
      const report = await page.evaluate(() => {
        const controls = [...document.querySelectorAll('.controls button, .hud button, .sliders:not([hidden]) input')].map(el => {
          const {left,right,top,bottom,width,height} = el.getBoundingClientRect();
          const hit = document.elementFromPoint((left+right)/2,(top+bottom)/2);
          return {id:el.dataset.action || el.dataset.input || el.dataset.drive, left,right,top,bottom,width,height, accessible:el.contains(hit)};
        });
        const top = document.querySelector('.top-stack').getBoundingClientRect().bottom;
        const bottom = document.querySelector('.sliders:not([hidden]), .controls');
        const sliders = document.querySelector('.sliders:not([hidden])');
        return {controls, top, bottom:(sliders || bottom).getBoundingClientRect().top, box:window.__scorchRenderer?.debugTankBox?.()};
      });
      const id = tag + (sliders ? '-sliders' : '');
      const {controls,box,top,bottom} = report;
      for (const c of controls) {
        if (c.left < 0 || c.top < 0 || c.right > width || c.bottom > height || c.width < 47.99 || c.height < 47.99 || !c.accessible)
          errors.push(id + ' ' + JSON.stringify(c));
      }
      const fire = controls.find(c => c.id === 'fire');
      if (!fire || fire.left < 8 || fire.right > width-8) errors.push(id+' missing Fire or margin');
      if (!box || box.top < top - 2 || box.bottom > bottom + 2 || box.left < 0 || box.right > width)
        errors.push(id + ' tank outside playfield ' + JSON.stringify({box,top,bottom}));
      await page.screenshot({path:`${AFTER}/hud-${id}.png`});
    }
    console.log(tag);
    await context.close();
  }
} finally { await browser.close(); }
if (errors.length) { console.error(errors.join('\n')); process.exitCode=1; }
else console.log('FIT PASS',sizes.length * 4,'layouts');

// Fast layout fit check: every control inside the screen + tank in the free area.
// Usage: node scripts/fit-check.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/home/gti/Projects/party-night/node_modules/playwright');
const base = process.argv[2] || 'http://127.0.0.1:20020/';
const errors = [];
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });

for (const vp of [
  { name: '740x360', width: 740, height: 360 },
  { name: '844x390', width: 844, height: 390 },
  { name: '932x430', width: 932, height: 430 },
  { name: '390x844', width: 390, height: 844 },
]) {
  for (const lang of ['he', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, locale: lang === 'he' ? 'he-IL' : 'en-US' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${vp.name}-${lang} pageerror: ${e.message}`));
    await page.goto(base, { waitUntil: 'networkidle' });
    if ((await page.evaluate(() => document.documentElement.lang)) !== lang) {
      await page.click('[data-action="lang-toggle"]');
      await page.waitForTimeout(150);
    }
    await page.click('[data-action="open-quick"]');
    await page.click('[data-action="start-quick"]');
    await page.waitForSelector('#battle-canvas');
    await page.waitForTimeout(2200);
    const r = await page.evaluate(() => {
      const W = window.innerWidth;
      const controls = [...document.querySelectorAll('.controls button, .controls .aim-group, .controls .drive-wrap')].map((el) => {
        const b = el.getBoundingClientRect();
        return { cls: el.className.split(' ')[0], left: b.left, right: b.right };
      });
      const top = document.querySelector('.top-stack')?.getBoundingClientRect();
      const ctl = document.querySelector('.controls')?.getBoundingClientRect();
      const box = window.__scorchRenderer?.debugTankBox?.();
      return { W, controls, topBottom: top?.bottom ?? 0, ctlTop: ctl?.top ?? window.innerHeight, box };
    });
    for (const c of r.controls) {
      if (c.left < 0 || c.right > r.W) errors.push(`${vp.name}-${lang}: control ${c.cls} outside screen (left=${c.left.toFixed(0)}, right=${c.right.toFixed(0)}, W=${r.W})`);
    }
    // fire button must have >=8px margin to the edge
    const fire = r.controls.find((c) => c.cls === 'fire-btn');
    if (fire && (fire.left < 8 || fire.right > r.W - 8)) errors.push(`${vp.name}-${lang}: fire button lacks 8px edge margin`);
    if (r.box) {
      if (r.box.top < r.topBottom - 2) errors.push(`${vp.name}-${lang}: tank overlaps top bar`);
      if (r.box.bottom > r.ctlTop + 2) errors.push(`${vp.name}-${lang}: tank overlaps controls`);
    }
    await ctx.close();
  }
}
await browser.close();
if (errors.length) {
  console.error('FIT FAIL:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log('FIT PASS');
// Retake the pictures changed by reviews 9-10: landscape (HE + one EN), soft
// impact, win screen, and a 30 s recording. Usage: node scripts/retake.mjs [base]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/home/gti/Projects/party-night/node_modules/playwright');
const base = process.argv[2] || 'http://127.0.0.1:20020/';
const AFTER = '/home/gti/.cache/scorch-brief/after';
const TMP = '/tmp/scorch-retake';
const errors = [];
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const LAND = { width: 844, height: 390 };
const PHONE = { width: 390, height: 844 };
const ARENAS = ['desert', 'snow', 'city', 'canyon', 'volcano'];

async function open(vp, lang, record = false) {
  const ctx = await browser.newContext({ viewport: vp, isMobile: true, hasTouch: true, locale: lang === 'he' ? 'he-IL' : 'en-US', ...(record ? { recordVideo: { dir: TMP, size: vp } } : {}) });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  await page.goto(base, { waitUntil: 'networkidle' });
  if ((await page.evaluate(() => document.documentElement.lang)) !== lang) { await page.click('[data-action="lang-toggle"]'); await page.waitForTimeout(150); }
  return { ctx, page };
}
async function start(page, arena) {
  await page.click('[data-action="open-quick"]');
  if (arena) await page.click(`[data-action="pick-arena"][data-a="${arena}"]`);
  await page.click('[data-action="start-quick"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(2300);
}

// landscape battle + arenas in Hebrew, one in English
{
  const { ctx, page } = await open(LAND, 'he');
  await start(page);
  await page.screenshot({ path: `${AFTER}/battle-land-he.png` });
  await ctx.close();
}
for (const a of ARENAS) {
  const { ctx, page } = await open(LAND, 'he');
  await start(page, a);
  await page.screenshot({ path: `${AFTER}/arena-${a}-land.png` });
  await ctx.close();
}
{
  const { ctx, page } = await open(LAND, 'en');
  await start(page, 'canyon');
  await page.screenshot({ path: `${AFTER}/battle-land-en.png` });
  await ctx.close();
}
// soft impact with damage number (phone)
{
  const { ctx, page } = await open(PHONE, 'he');
  await start(page);
  await page.click('[data-action="weapon-open"]'); await page.waitForTimeout(300);
  await page.click('[data-action="weapon-pick"][data-weapon="heavy"]');
  await page.click('[data-action="fire"]');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${AFTER}/impact-damage-phone-he.png` });
  // play to a result for the win screen
  const t0 = Date.now();
  while (Date.now() - t0 < 40000) {
    if (await page.locator('.result-title').count()) break;
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled().catch(() => false)) {
      await page.click('[data-action="weapon-open"]').catch(() => {});
      await page.click('[data-action="weapon-pick"][data-weapon="nuke"]').catch(() => {});
      await btn.click().catch(() => {});
    }
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${AFTER}/win-screen.png` });
  await ctx.close();
}
// 30 s recording (phone): drive, drag-aim, fire, impact, enemy turn
let videoPath = null;
{
  const { ctx, page } = await open(PHONE, 'he', true);
  await start(page, 'desert');
  const t0 = Date.now();
  let shot = 0;
  const weapons = ['missile', 'heavy', 'napalm', 'funky', 'nuke', 'mirv'];
  const drag = () => page.evaluate(() => {
    const c = document.getElementById('battle-canvas'); if (!c) return;
    const r = c.getBoundingClientRect();
    const x = r.left + r.width * 0.3, y = r.top + r.height * 0.6;
    const o = (cx, cy) => ({ bubbles: true, clientX: cx, clientY: cy, pointerId: 1, pointerType: 'touch' });
    c.dispatchEvent(new PointerEvent('pointerdown', o(x, y)));
    c.dispatchEvent(new PointerEvent('pointermove', o(x + 90, y - 70)));
    c.dispatchEvent(new PointerEvent('pointerup', o(x + 90, y - 70)));
  }).catch(() => {});
  while (Date.now() - t0 < 30000) {
    if (await page.locator('.result-title').count()) {
      await page.click('[data-action="result-rematch"]').catch(() => {});
      await page.waitForTimeout(1800); continue;
    }
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled().catch(() => false)) {
      if (shot % 3 === 0) {
        await page.evaluate(() => document.querySelector('[data-drive="1"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
        await page.waitForTimeout(500);
        await page.evaluate(() => document.querySelector('[data-drive="1"]')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
        await drag();
      }
      if (shot % 2 === 0) {
        await page.click('[data-action="weapon-open"]').catch(() => {});
        await page.click(`[data-action="weapon-pick"][data-weapon="${weapons[shot % weapons.length]}"]`).catch(() => {});
      }
      await btn.click().catch(() => {});
      shot++;
    }
    await page.waitForTimeout(1200);
  }
  const video = page.video();
  await ctx.close();
  if (video) {
    const p = await video.path();
    if (existsSync(p)) {
      videoPath = `${AFTER}/gameplay.mp4`;
      try { execSync(`ffmpeg -y -i "${p}" -t 32 -c:v libx264 -pix_fmt yuv420p -movflags +faststart "${videoPath}"`, { stdio: 'ignore' }); }
      catch { execSync(`cp "${p}" "${AFTER}/gameplay.webm"`); videoPath = `${AFTER}/gameplay.webm`; }
    }
  }
}
await browser.close();
console.log('video:', videoPath);
console.log('errors:', JSON.stringify(errors));
if (errors.length) { console.error('RETAKE FAIL'); process.exit(1); }
console.log('RETAKE PASS');
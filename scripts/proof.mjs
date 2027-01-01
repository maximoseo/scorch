// Final proof pass for Scorch (review 1 F + review 2).
// 5 viewports x 2 languages (zero console errors), all 5 arenas, 5 class
// close-ups, a motion recording, frame time, and the web-update banner.
// Replaces pictures + recording in ~/.cache/scorch-brief/after/.
// Usage: node scripts/proof.mjs [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/home/gti/Projects/party-night/node_modules/playwright');

const base = process.argv[2] || 'http://127.0.0.1:20020/';
const AFTER = '/home/gti/.cache/scorch-brief/after';
const TMP = '/tmp/scorch-proof';
mkdirSync(AFTER, { recursive: true });
mkdirSync(TMP, { recursive: true });

const errors = [];
const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844, mobile: true },
  { name: 'land', width: 844, height: 390, mobile: true },
  { name: 'tabl', width: 1280, height: 800, mobile: false },
  { name: 'tabp', width: 800, height: 1280, mobile: true },
  { name: 'desk', width: 1440, height: 900, mobile: false },
];
const ARENAS = ['desert', 'snow', 'city', 'canyon', 'volcano'];
const CLASSES = ['scout', 'standard', 'heavy', 'artillery', 'engineer'];

async function open(vp, lang, opts = {}) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    locale: lang === 'he' ? 'he-IL' : 'en-US',
    ...(opts.record ? { recordVideo: { dir: TMP, size: { width: vp.width, height: vp.height } } } : {}),
  });
  if (opts.init) await context.addInitScript(opts.init);
  const page = await context.newPage();
  const tag = `${vp.name}-${lang}`;
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${tag} console: ${m.text()}`);
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  const cur = await page.evaluate(() => document.documentElement.lang);
  if (cur !== lang) {
    await page.click('[data-action="lang-toggle"]');
    await page.waitForTimeout(150);
  }
  return { context, page, tag };
}

async function startQuick(page, mode = 'duel') {
  await page.click('[data-action="open-quick"]');
  if (mode === 'rumble') await page.click('[data-action="pick-mode"][data-mode="rumble"]');
  await page.click('[data-action="start-quick"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(2400);
}

// ---- 1) viewport x language matrix
for (const vp of VIEWPORTS) {
  for (const lang of ['he', 'en']) {
    const { context, page, tag } = await open(vp, lang);
    await startQuick(page, vp.name === 'desk' ? 'rumble' : 'duel');
    await page.screenshot({ path: `${TMP}/${tag}-battle.png` });
    if (lang === 'he') await page.screenshot({ path: `${AFTER}/battle-${vp.name}-he.png` });
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled()) {
      await btn.click();
      await page.waitForTimeout(1000);
    }
    await page.screenshot({ path: `${TMP}/${tag}-flight.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if ((await page.locator('.overlay [data-action="resume"]').count()) !== 1) errors.push(`${tag}: pause missing`);
    await page.keyboard.press('Escape');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) errors.push(`${tag}: overflow ${overflow}px`);
    await context.close();
  }
}

// ---- 2) menu + weapons + campaign + tutorial (phone he)
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await page.screenshot({ path: `${AFTER}/menu-phone-he.png` });
  await startQuick(page);
  await page.click('[data-action="weapon-open"]');
  await page.waitForSelector('.weapon-grid');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${AFTER}/weapons-phone-he.png` });
  await page.click('.overlay [data-action="close-overlay"]');
  await context.close();
}
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await page.click('[data-action="open-campaign"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${AFTER}/campaign-phone-he.png` });
  await context.close();
}
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await page.click('[data-action="tutorial-start"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${AFTER}/tutorial-phone-he.png` });
  await context.close();
}

// ---- 2b) impact with damage number + win screen (phone he duel)
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await startQuick(page);
  // aim a heavy shot at the enemy and capture the impact + damage number
  await page.click('[data-action="weapon-open"]');
  await page.waitForTimeout(300);
  await page.click('[data-action="weapon-pick"][data-weapon="heavy"]');
  await page.click('[data-action="fire"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${AFTER}/impact-damage-phone-he.png` });
  // play to a result for the win/lose screen
  const start = Date.now();
  while (Date.now() - start < 40000) {
    if (await page.locator('.result-title').count()) break;
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled().catch(() => false)) {
      await page.click('[data-action="weapon-open"]').catch(() => {});
      await page.click('[data-action="weapon-pick"][data-weapon="nuke"]').catch(() => {});
      await btn.click().catch(() => {});
    }
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${AFTER}/result-phone-he.png` });
  await context.close();
}

// ---- 3) all five arenas in portrait AND landscape (sun/moon must be visible)
for (const a of ARENAS) {
  for (const vp of [VIEWPORTS[0], VIEWPORTS[1]]) {
    const { context, page } = await open(vp, 'he');
    await page.click('[data-action="open-quick"]');
    await page.click(`[data-action="pick-arena"][data-a="${a}"]`);
    await page.click('[data-action="start-quick"]');
    await page.waitForSelector('#battle-canvas');
    await page.waitForTimeout(2400);
    await page.screenshot({ path: `${AFTER}/arena-${a}-${vp.name}.png` });
    // regression: ridge crests must be in frame and above the ground line (~0.56)
    const crests = await page.evaluate(() => window.__scorchRenderer?.debugRidgeCrests?.() ?? []);
    if (crests.length !== 3) errors.push(`arena ${a} ${vp.name}: expected 3 ridges, got ${crests.length}`);
    for (const f of crests) {
      if (!(f > 0.03 && f < 0.52)) errors.push(`arena ${a} ${vp.name}: ridge crest out of frame/above-ground (f=${f.toFixed(2)})`);
    }
    // feet must reach below the ground line so no sky shows under the ridge
    const feet = await page.evaluate(() => window.__scorchRenderer?.debugRidgeFeet?.() ?? []);
    for (const f of feet) {
      if (!(f > 0.56)) errors.push(`arena ${a} ${vp.name}: ridge foot above ground line, gap shows (f=${f.toFixed(2)})`);
    }
    await context.close();
  }
}

// ---- 4) five class close-ups (unlock all via wins, pick class, duel)
for (const c of CLASSES) {
  const init = `localStorage.setItem('scorch.campaign', JSON.stringify({v:2,stage:1,scrap:0,ammo:{},done:false,wins:10,battles:10,stars:{},tankClass:${JSON.stringify(c)},paint:'#3fd6b6'}));`;
  const { context, page } = await open(VIEWPORTS[0], 'he', { init });
  await startQuick(page);
  await page.screenshot({ path: `${AFTER}/class-${c}.png` });
  await context.close();
}

// ---- 5) frame time (busy: 4 tanks + nuke), desk + phone
async function measureFrame(vp, lang) {
  const { context, page, tag } = await open(vp, lang);
  await startQuick(page, 'rumble');
  await page.click('[data-action="weapon-open"]');
  await page.waitForTimeout(300);
  await page.click('[data-action="weapon-pick"][data-weapon="nuke"]');
  await page.waitForTimeout(200);
  await page.click('[data-action="fire"]');
  await page.waitForTimeout(500);
  const deltas = await page.evaluate(() => new Promise((res) => {
    const out = []; let last = performance.now(); let n = 0;
    function tick(t) { out.push(t - last); last = t; if (++n < 100) requestAnimationFrame(tick); else res(out); }
    requestAnimationFrame(tick);
  }));
  const s = deltas.slice(5).sort((a, b) => a - b);
  const avg = s.reduce((a, b) => a + b, 0) / s.length;
  await page.screenshot({ path: `${TMP}/nuke-${vp.name}.png` });
  await context.close();
  return { tag, avgMs: +avg.toFixed(1), p95Ms: +s[Math.floor(s.length * 0.95)].toFixed(1), fps: +(1000 / avg).toFixed(1) };
}
const frame = { desk: await measureFrame(VIEWPORTS[4], 'en'), phone: await measureFrame(VIEWPORTS[0], 'he'), note: 'headless software WebGL (SwiftShader), not a device GPU' };

// ---- 6) web update banner
{
  const { context, page, tag } = await open(VIEWPORTS[4], 'en');
  await page.route('**/version.json', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '9.9.9', notes: ['test'] }) }));
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1600);
  if ((await page.locator('[data-action="web-reload"]').count()) !== 1) errors.push(`${tag}: web reload banner missing`);
  await context.close();
}

// ---- 6b) HUD-overlap check: the active tank + plate must sit in the free area
for (const vp of [
  { name: 'land844', width: 844, height: 390, mobile: true },
  { name: 'land740', width: 740, height: 360, mobile: true },
  { name: 'land932', width: 932, height: 430, mobile: true },
  { name: 'phone', width: 390, height: 844, mobile: true },
]) {
  const { context, page, tag } = await open(vp, 'he');
  await startQuick(page);
  await page.waitForTimeout(1400); // let the establishing shot settle to aim
  const r = await page.evaluate(() => {
    const box = window.__scorchRenderer?.debugTankBox?.();
    const top = document.querySelector('.top-stack')?.getBoundingClientRect();
    const ctl = document.querySelector('.controls')?.getBoundingClientRect();
    return { box, topBottom: top?.bottom ?? 0, ctlTop: ctl?.top ?? window.innerHeight };
  });
  if (!r.box) errors.push(`${tag}: no tank box`);
  else {
    if (r.box.top < r.topBottom - 2) errors.push(`${tag}: tank/plate overlaps top bar (tankTop=${r.box.top.toFixed(0)} < barBottom=${r.topBottom.toFixed(0)})`);
    if (r.box.bottom > r.ctlTop + 2) errors.push(`${tag}: tank overlaps controls (tankBottom=${r.box.bottom.toFixed(0)} > ctlTop=${r.ctlTop.toFixed(0)})`);
  }
  await page.screenshot({ path: `${AFTER}/fit-${vp.name}.png` });
  await context.close();
}

// ---- 7) motion recording (phone he): drive, aim, fire, impacts, kill, win
let videoPath = null;
{
  const { context, page } = await open(VIEWPORTS[0], 'he', { record: true });
  await startQuick(page, 'rumble');
  const start = Date.now();
  // drive over the ground first
  await page.evaluate(() => document.querySelector('[data-drive="1"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await page.waitForTimeout(1100);
  await page.evaluate(() => document.querySelector('[data-drive="1"]').dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
  let shot = 0;
  const weapons = ['missile', 'heavy', 'napalm', 'funky', 'nuke', 'mirv'];
  const dragAim = async () => {
    // dispatch pointer events straight on the canvas (avoids mouse-capture hangs)
    await page.evaluate(() => {
      const c = document.getElementById('battle-canvas');
      if (!c) return;
      const r = c.getBoundingClientRect();
      const x = r.left + r.width * 0.3, y = r.top + r.height * 0.6;
      const opt = (cx, cy) => ({ bubbles: true, clientX: cx, clientY: cy, pointerId: 1, pointerType: 'touch' });
      c.dispatchEvent(new PointerEvent('pointerdown', opt(x, y)));
      c.dispatchEvent(new PointerEvent('pointermove', opt(x + 90, y - 70)));
      c.dispatchEvent(new PointerEvent('pointerup', opt(x + 90, y - 70)));
    }).catch(() => {});
    await page.waitForTimeout(250);
  };
  // run a full 30 s: drive on a slope, drag-aim, fire, impact, enemy turn; restart on result
  while (Date.now() - start < 30000) {
    if (await page.locator('.result-title').count()) {
      await page.screenshot({ path: `${AFTER}/win-screen.png` }).catch(() => {});
      await page.click('[data-action="result-rematch"]').catch(() => {});
      await page.waitForTimeout(1800);
      continue;
    }
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled().catch(() => false)) {
      if (shot % 3 === 0) {
        // drive a little on the ground
        await page.evaluate(() => document.querySelector('[data-drive="1"]')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
        await page.waitForTimeout(500);
        await page.evaluate(() => document.querySelector('[data-drive="1"]')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));
        await dragAim();
      }
      if (shot % 2 === 0) {
        await page.click('[data-action="weapon-open"]').catch(() => {});
        await page.click(`[data-action="weapon-pick"][data-weapon="${weapons[shot % weapons.length]}"]`).catch(() => {});
      }
      await btn.click().catch(() => {});
      shot++;
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${TMP}/rec-flight-${shot}.png` }).catch(() => {});
    }
    await page.waitForTimeout(1100); // includes the enemy's turn and shot
  }
  await page.screenshot({ path: `${AFTER}/result-or-late.png` });
  const video = page.video();
  await context.close();
  if (video) {
    const p = await video.path();
    if (existsSync(p)) {
      videoPath = `${AFTER}/gameplay.mp4`;
      try {
        execSync(`ffmpeg -y -i "${p}" -t 34 -c:v libx264 -pix_fmt yuv420p -movflags +faststart "${videoPath}"`, { stdio: 'ignore' });
      } catch {
        execSync(`cp "${p}" "${AFTER}/gameplay.webm"`);
        videoPath = `${AFTER}/gameplay.webm`;
      }
    }
  }
}

await browser.close();
console.log('frame:', JSON.stringify(frame));
console.log('video:', videoPath);
console.log('errors:', JSON.stringify(errors, null, 1));
if (errors.length) {
  console.error(`PROOF FAIL: ${errors.length} errors`);
  process.exit(1);
}
console.log('PROOF PASS');
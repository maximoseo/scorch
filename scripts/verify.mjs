// Full real-build verification for Scorch.
// 5 viewports x 2 languages, deep flows, zero-console-error gate, frame time,
// curated after screenshots and a gameplay recording.
// Usage: node scripts/verify.mjs [baseUrl]
import { createRequire } from 'node:module';
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || '/home/gti/Projects/party-night/node_modules/playwright');

const base = process.argv[2] || 'http://127.0.0.1:20020/';
const AFTER = '/home/gti/.cache/scorch-brief/after';
const TMP = '/tmp/scorch-verify';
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
  { name: 'tabp', width: 800, height: 1280, mobile: true },
  { name: 'tabl', width: 1280, height: 800, mobile: false },
  { name: 'desk', width: 1920, height: 1080, mobile: false },
];

async function open(vp, lang, record = false) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    locale: lang === 'he' ? 'he-IL' : 'en-US',
    ...(record ? { recordVideo: { dir: TMP, size: { width: vp.width, height: vp.height } } } : {}),
  });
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
  await page.waitForTimeout(2200); // let GLB models load
}

async function fire(page) {
  const btn = page.locator('[data-action="fire"]');
  if (await btn.isEnabled()) {
    await btn.click();
    await page.waitForTimeout(900);
  }
}

// ---- matrix: menu + battle + flight + pause for every viewport x language
for (const vp of VIEWPORTS) {
  for (const lang of ['he', 'en']) {
    const { context, page, tag } = await open(vp, lang);
    await page.screenshot({ path: `${TMP}/${tag}-menu.png` });
    await startQuick(page, vp.name === 'desk' ? 'rumble' : 'duel');
    await page.screenshot({ path: `${TMP}/${tag}-battle.png` });
    await fire(page);
    await page.screenshot({ path: `${TMP}/${tag}-flight.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const pauseCount = await page.locator('.overlay [data-action="resume"]').count();
    if (pauseCount !== 1) errors.push(`${tag}: pause overlay missing`);
    await page.screenshot({ path: `${TMP}/${tag}-pause.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    // overflow check
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) errors.push(`${tag}: horizontal overflow ${overflow}px`);
    await context.close();
  }
}

// ---- curated after screenshots (phone HE + desktop EN + landscape)
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await page.screenshot({ path: `${AFTER}/01-menu-phone-he.png` });
  await startQuick(page);
  await page.screenshot({ path: `${AFTER}/02-battle-phone-he.png` });
  // drive
  await page.evaluate(() => {
    const b = document.querySelector('[data-drive="1"]');
    b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const b = document.querySelector('[data-drive="1"]');
    b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  });
  await page.screenshot({ path: `${AFTER}/03-drive-phone-he.png` });
  // weapons
  await page.click('[data-action="weapon-open"]');
  await page.waitForSelector('.weapon-grid');
  await page.waitForTimeout(350);
  await page.screenshot({ path: `${AFTER}/04-weapons-phone-he.png` });
  await page.click('.overlay [data-action="close-overlay"]');
  await fire(page);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${AFTER}/05-impact-phone-he.png` });
  await context.close();
}
{
  const { context, page } = await open(VIEWPORTS[1], 'he');
  await startQuick(page);
  await page.screenshot({ path: `${AFTER}/06-battle-landscape-he.png` });
  await context.close();
}
{
  const { context, page } = await open(VIEWPORTS[3], 'en');
  await startQuick(page, 'rumble');
  await page.screenshot({ path: `${AFTER}/07-battle-tablet-en.png` });
  await context.close();
}
{
  const { context, page } = await open(VIEWPORTS[0], 'he');
  await page.click('[data-action="open-campaign"]');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${AFTER}/08-campaign-phone-he.png` });
  await page.click('[data-action="camp-play"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${AFTER}/09-campaign-battle-he.png` });
  await context.close();
}

// ---- deep flows: hotseat, tutorial, background/return, result, web update
{
  const { context, page, tag } = await open(VIEWPORTS[0], 'he');
  // hotseat 3
  await page.click('[data-action="open-hotseat"]');
  await page.click('[data-action="hotseat-go"][data-n="3"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(1800);
  const chips = await page.locator('.tank-chip').count();
  if (chips !== 3) errors.push(`${tag}: hotseat expected 3 chips, got ${chips}`);
  await page.screenshot({ path: `${TMP}/hotseat.png` });
  // background hook -> pause, then resume
  await page.evaluate(() => window.__scorchBackground && window.__scorchBackground());
  await page.waitForTimeout(200);
  if ((await page.locator('.overlay [data-action="resume"]').count()) !== 1) errors.push(`${tag}: background did not pause`);
  await page.click('[data-action="resume"]');
  await page.waitForTimeout(200);
  // quit, tutorial
  await page.keyboard.press('Escape');
  await page.click('[data-action="quit-menu"]');
  await page.click('[data-action="tutorial-start"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(1500);
  if ((await page.locator('.tutorial-card').count()) !== 1) errors.push(`${tag}: tutorial card missing`);
  await page.screenshot({ path: `${TMP}/tutorial.png` });
  await page.click('[data-action="tutorial-skip"]');
  await context.close();
}
{
  // web update banner via intercepted version.json (does not touch the real file)
  const { context, page, tag } = await open(VIEWPORTS[4], 'en');
  await page.route('**/version.json', (route) =>
    route.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '9.9.9', notes: ['test'] }) }),
  );
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1600);
  if ((await page.locator('[data-action="web-reload"]').count()) !== 1) errors.push(`${tag}: web reload banner missing`);
  await page.screenshot({ path: `${TMP}/web-update.png` });
  await context.close();
}

// ---- frame time in a busy moment (4 tanks + nuke + smoke), desk and phone
async function measureFrame(vp, lang) {
  const { context, page, tag } = await open(vp, lang);
  await startQuick(page, 'rumble');
  await page.click('[data-action="weapon-open"]');
  await page.waitForTimeout(300);
  await page.click('[data-action="weapon-pick"][data-weapon="nuke"]');
  await page.waitForTimeout(200);
  await page.click('[data-action="fire"]');
  await page.waitForTimeout(500);
  const deltas = await page.evaluate(
    () =>
      new Promise((res) => {
        const out = [];
        let last = performance.now();
        let n = 0;
        function tick(t) {
          out.push(t - last);
          last = t;
          if (++n < 100) requestAnimationFrame(tick);
          else res(out);
        }
        requestAnimationFrame(tick);
      }),
  );
  const sorted = deltas.slice(5).sort((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const p95 = sorted[Math.floor(sorted.length * 0.95)];
  await page.screenshot({ path: `${TMP}/nuke-busy-${vp.name}.png` });
  await context.close();
  return { tag, avgMs: +avg.toFixed(1), p95Ms: +p95.toFixed(1), fps: +(1000 / avg).toFixed(1) };
}
const frameReport = {
  desk: await measureFrame(VIEWPORTS[4], 'en'),
  phone: await measureFrame(VIEWPORTS[0], 'he'),
  note: 'headless Chromium software WebGL (SwiftShader), not a device GPU',
};

// ---- gameplay recording (phone, ~28s)
let videoPath = null;
{
  const { context, page } = await open(VIEWPORTS[0], 'he', true);
  await startQuick(page, 'rumble');
  const start = Date.now();
  let shot = 0;
  while (Date.now() - start < 26000) {
    const btn = page.locator('[data-action="fire"]');
    if (await btn.isEnabled().catch(() => false)) {
      // vary weapon occasionally
      if (shot % 3 === 1) {
        await page.click('[data-action="weapon-open"]').catch(() => {});
        const w = ['missile', 'heavy', 'napalm', 'funky'][shot % 4];
        await page.click(`[data-action="weapon-pick"][data-weapon="${w}"]`).catch(() => {});
      }
      await btn.click().catch(() => {});
      shot++;
    }
    await page.waitForTimeout(1400);
  }
  await page.screenshot({ path: `${AFTER}/10-recording-still.png` });
  const video = page.video();
  await context.close();
  if (video) {
    const p = await video.path();
    if (existsSync(p)) {
      videoPath = `${AFTER}/gameplay.mp4`;
      try {
        execSync(`ffmpeg -y -i "${p}" -t 32 -c:v libx264 -pix_fmt yuv420p -movflags +faststart "${videoPath}"`, { stdio: 'silent' });
      } catch {
        copyFileSync(p, `${AFTER}/gameplay.webm`);
        videoPath = `${AFTER}/gameplay.webm`;
      }
    }
  }
}

await browser.close();
console.log('frame:', JSON.stringify(frameReport));
console.log('video:', videoPath);
console.log('errors:', JSON.stringify(errors, null, 1));
if (errors.length) {
  console.error(`VERIFY FAIL: ${errors.length} errors`);
  process.exit(1);
}
console.log('VERIFY PASS');
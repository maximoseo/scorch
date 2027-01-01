// Playtest harness for Scorch: drives real UI gestures and verifies the core loop.
// Usage: node scripts/playtest.mjs [baseUrl] [outputDirectory]
import { launch, base, AFTER as outDir } from './browser.mjs';
const errors = [];
const browser = await launch();

async function open(viewport, name, mobile = true) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${name} console: ${m.text()}`);
  });
  await page.goto(base, { waitUntil: 'networkidle' });
  if (await page.locator('.overlay').count()) throw Error('Unexpected overlay on first launch');
  return { context, page };
}

// 1) Phone portrait: menu → quick battle → fire → AI turn
const phone = await open({ width: 390, height: 844 }, 'phone');
{
  const { page } = phone;
  await page.screenshot({ path: `${outDir}/01-menu-phone.png` });
  await page.click('[data-action="open-quick"]');
  await page.screenshot({ path: `${outDir}/02-quick-panel-phone.png` });
  await page.click('[data-action="start-quick"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${outDir}/03-battle-phone.png` });

  // Weapon sheet
  await page.click('[data-action="weapon-open"]');
  await page.waitForSelector('.weapon-grid');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${outDir}/04-weapons-phone.png` });
  await page.locator('.overlay [data-action="close-overlay"]').first().click();

  // Fire and let the shell land + AI take its turn.
  const turnBefore = await page.locator('.turn-pill').innerText();
  await page.click('[data-action="fire"]');
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${outDir}/05-flight-phone.png` });
  await page.waitForFunction(
    () => {
      const el = document.querySelector('.turn-pill');
      return el && /תור 2|Turn 2/.test(el.textContent || '');
    },
    null,
    { timeout: 15000 },
  );
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${outDir}/06-ai-turn-phone.png` });
  const turnAfter = await page.locator('.turn-pill').innerText();
  console.log('turn before:', turnBefore, '| after:', turnAfter);

  // Pause overlay
  await page.keyboard.press('Escape');
  const pauseVisible = await page.locator('.overlay [data-action="resume"]').count();
  await page.screenshot({ path: `${outDir}/07-pause-phone.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const pauseAfter = await page.locator('.overlay [data-action="resume"]').count();
  console.log('pause overlay:', pauseVisible, '→ after Esc:', pauseAfter);

  // Let the AI finish its shot and return the turn.
  await page.waitForFunction(
    () => /תור 3|Turn 3/.test(document.querySelector('.turn-pill')?.textContent || ''),
    null,
    { timeout: 20000 },
  ).catch(() => {});
  console.log('after AI:', await page.locator('.turn-pill').innerText());
  await page.screenshot({ path: `${outDir}/08-turn3-phone.png` });
  await phone.context.close();
}

// 2) Tablet landscape: layout check
const landscape = await open({ width: 1024, height: 720 }, 'landscape', false);
{
  const { page } = landscape;
  await page.click('[data-action="open-quick"]');
  await page.click('[data-action="pick-mode"][data-mode="rumble"]');
  await page.click('[data-action="start-quick"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${outDir}/09-rumble-landscape.png` });
  const ov = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log('landscape overflow:', ov);
  await landscape.context.close();
}

// 3) Desktop: English + how-to + settings
const desktop = await open({ width: 1440, height: 900 }, 'desktop', false);
{
  const { page } = desktop;
  await page.click('[data-action="lang-toggle"]');
  await page.screenshot({ path: `${outDir}/10-menu-en-desktop.png` });
  await page.click('[data-action="howto"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${outDir}/11-howto-en-desktop.png` });
  await page.locator('.overlay [data-action="close-overlay"]').first().click();
  await page.click('[data-action="settings"]');
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${outDir}/12-settings-en-desktop.png` });
  await desktop.context.close();
}

// 4) Phone landscape short screen
const short = await open({ width: 844, height: 390 }, 'short', true);
{
  const { page } = short;
  await page.click('[data-action="open-quick"]');
  await page.click('[data-action="start-quick"]');
  await page.waitForSelector('#battle-canvas');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/13-battle-short-landscape.png` });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  console.log('short landscape overflow:', overflow);
  await short.context.close();
}

// 5) Campaign + shop smoke test
const camp = await open({ width: 390, height: 844 }, 'campaign');
{
  const { page } = camp;
  await page.click('[data-action="open-campaign"]');
  await page.screenshot({ path: `${outDir}/14-campaign-phone.png` });
  await page.click('[data-action="camp-shop"]');
  await page.screenshot({ path: `${outDir}/15-shop-phone.png` });
  await camp.context.close();
}

await browser.close();
console.log('errors:', JSON.stringify(errors));
if (errors.length) process.exit(1);

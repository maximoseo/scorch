// Exercise saved games, model lifetime, range direction and update overlays in the built app.
import assert from 'node:assert/strict';
import { launch, base, AFTER } from './browser.mjs';
import { aim, battle, exchange, resume } from './scenarios.mjs';

const browser = await launch();
const errors = [];
async function check(name, test, viewport = { width: 390, height: 844 }) {
  if (process.env.CASE && !name.match(process.env.CASE)) return;
  const page = await browser.newPage({ viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', e => errors.push(name + ' ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(name + ' ' + m.text()); });
  try {
    await page.goto(base);
    await test(page, action => page.click('[data-action="' + action + '"]'));
    console.log('PASS', name);
  } catch (e) {
    console.error('FAIL', name, e.message);
    errors.push(name);
    await page.screenshot({ path: AFTER + '/failed-' + name + '.png' });
  } finally {
    await page.close();
  }
}
const back = page => page.evaluate(() => window.__scorchBack());
const frames = (page, n) => page.evaluate(n => new Promise(resolve => {
  function tick() { if (--n <= 0) resolve(); else requestAnimationFrame(tick); }
  requestAnimationFrame(tick);
}), n);

await check('fall', async page => {
  await resume(page, battle());
  await page.evaluate(() => {
    const tank = window.__scorchRenderer.tankViews.get(0).tank;
    tank.fallFrom = tank.y -= 100;
    tank.fallVy = 0;
  });
  await frames(page, 2);
  const fire = page.locator('[data-action="fire"]');
  const weapons = page.locator('[data-action="weapon-open"]');
  assert.ok(await fire.isDisabled() && await weapons.isDisabled());
  await page.keyboard.press('Space');
  await page.screenshot({ path: AFTER + '/falling.png' });
  await page.waitForFunction(() => window.__scorchRenderer.tankViews.get(0).tank.fallVy === null);
  assert.ok(await fire.isEnabled() && await weapons.isEnabled());
  await page.screenshot({ path: AFTER + '/landed.png' });
  assert.equal(await page.evaluate(() => window.__scorchRenderer.tankViews.get(0).tank.shots), 0);
});

for (const win of [true, false]) {
  const name = win ? 'depot-win' : 'depot-loss';
  await check(name, async (page, click) => {
    const { save, shots } = exchange('desert', 'campaign');
    await page.evaluate(() => localStorage.setItem('scorch.campaign', JSON.stringify({
      v: 2, stage: 1, scrap: 500, ammo: { missile: 3 },
    })));
    save.tanks[0].ammo.missile = 2; // one already spent
    Object.assign(save.tanks[win ? 1 : 0], { hp: 1, armor: 0 });
    if (!win) save.wind = 0;
    await resume(page, save);
    await click('battle-pause');
    await click('quit-menu');
    await click('open-campaign');
    await click('camp-shop');
    await page.click('[data-action="shop-buy"][data-weapon="missile"]');
    await click('camp-shop-back');
    await back(page);
    const rounds = [];
    for (let i = 0; i < 2; i++) {
      if (i) {
        await click('battle-pause');
        await click('quit-menu');
      }
      await click('continue-battle');
      await page.waitForFunction(() => window.__scorchRenderer?.tankViews.get(0));
      rounds.push(await page.evaluate(() => window.__scorchRenderer.tankViews.get(0).tank.ammo.missile));
    }
    await aim(page, win ? shots[0] : { angle: 90, power: 10 });
    await click('fire');
    await page.waitForSelector('.result-title', { timeout: 25000 });
    const stock = await page.evaluate(() => JSON.parse(localStorage.getItem('scorch.campaign')));
    const reward = win ? Number(await page.textContent('.reward-line bdi')) : 0;
    await page.screenshot({ path: AFTER + '/' + name + '.png' });
    assert.equal(stock.stage, win ? 2 : 1);
    assert.equal(stock.scrap, 380 + reward);
    assert.deepEqual([...rounds, stock.ammo.missile], [3, 3, 3]);
  });
}

await check('wreck', async (page, click) => {
  const { save, shots } = exchange('desert', 'hotseat', 'baby', 3);
  Object.assign(save.tanks[1], { hp: 1, armor: 0 });
  await resume(page, save);
  const ready = () => page.waitForFunction(() => {
    const views = [...window.__scorchRenderer.tankViews.values()];
    return views.length === 3 && views.every(v => v.rig.getObjectByName('Muzzle'));
  });
  await ready();
  await page.evaluate(() => {
    window.materials = id => {
      const set = new Set();
      window.__scorchRenderer.tankViews.get(id).rig.traverse(o => { if (o.isMesh) set.add(o.material); });
      return [...set];
    };
    window.before = [0, 1, 2].map(id => window.materials(id).map(m => {
      const item = { m, color: m.color.clone(), disposed: 0 };
      m.addEventListener('dispose', () => item.disposed++);
      return item;
    }));
  });
  await aim(page, shots[0]);
  await click('fire');
  await page.waitForFunction(() => window.__scorchRenderer.tankViews.get(1).dead, null, { timeout: 25000 });
  await page.waitForSelector('[data-action="fire"]:enabled');
  await frames(page, 20);
  await page.screenshot({ path: AFTER + '/wreck.png' });
  const result = await page.evaluate(() => window.before.map((list, i) =>
    list.filter(({ m, color }) => !m.color.equals(color.clone().multiplyScalar(i === 1 ? .28 : 1))).map(({ m }) => m.name)));
  await click('battle-pause');
  await click('restart-battle');
  await ready();
  await page.screenshot({ path: AFTER + '/wreck-restart.png' });
  const fresh = await page.evaluate(() => ({
    disposedOnce: window.before.flat().every(item => item.disposed === 1),
    sameColors: window.before.every((list, id) => list.every(({ color }, i) => window.materials(id)[i]?.color.equals(color))),
  }));
  assert.deepEqual({ result, ...fresh }, { result: [[], [], []], disposedOnce: true, sameColors: true });
}, { width: 1680, height: 900 });

async function offer(page, native) {
  await page.evaluate(native => {
    const signerSha256 = 'a'.repeat(64);
    if (native) window.ScorchNative = {
      getVersionCode: () => 1, getSignerSha256: () => signerSha256, downloadAndInstall: () => 'test rejection',
    };
    const original = window.fetch;
    window.fetch = (url, ...args) => String(url).endsWith('version.json')
      ? Promise.resolve(Response.json(native ? {
        versionCode: 2, versionName: 'test', apkUrl: 'https://example.invalid/test.apk',
        sha256: '1'.repeat(64), signerSha256, notes: [],
      } : { version: 'test' })) : original(url, ...args);
    document.dispatchEvent(new Event('visibilitychange'));
  }, native);
  await page.waitForSelector('[data-action="update-later"]');
}
const movement = page => page.evaluate(() => {
  const { x, fuel, shots } = window.__scorchRenderer.tankViews.get(0).tank;
  return { x, fuel, shots };
});
await check('update-drive', async (page, click) => {
  await resume(page, battle());
  await page.keyboard.down('d');
  await offer(page, true);
  const start = await movement(page);
  await frames(page, 12);
  const underOffer = await movement(page);
  await click('update-install');
  await page.getByText('test rejection', { exact: false }).waitFor();
  await frames(page, 10);
  const underError = await movement(page);
  await back(page);
  await frames(page, 8);
  await page.keyboard.up('d');
  assert.deepEqual(underOffer, start);
  assert.deepEqual(underError, start);
  assert.deepEqual(await movement(page), start);
  await page.keyboard.down('d');
  await frames(page, 8);
  await page.keyboard.up('d');
  assert.ok((await movement(page)).fuel < start.fuel);
  await offer(page, true);
  await page.evaluate(() => window.__scorchBackground());
  await click('update-later');
  await page.waitForSelector('[data-action="resume"]');
  assert.ok(await page.isDisabled('[data-action="fire"]'));
  await click('resume');
  assert.ok(await page.isEnabled('[data-action="fire"]'));
});
await check('update-ai', async (page, click) => {
  const save = battle({ mode: 'duel' });
  save.tanks[0].human = false;
  await resume(page, save);
  await offer(page, false);
  await frames(page, 85);
  assert.equal((await movement(page)).shots, 0);
  await click('update-later');
  await page.waitForFunction(() => window.__scorchRenderer.tankViews.get(0).tank.shots === 1);
});
for (const dir of ['rtl', 'ltr']) {
  await check('sliders-' + dir, async (page, click) => {
    if (dir === 'ltr') await click('lang-toggle');
    await resume(page, battle());
    await click('toggle-sliders');
    const order = await page.evaluate(() => {
      const left = selector => document.querySelector(selector).getBoundingClientRect().left;
      return ['input', 'val'].map(attr => left('[data-' + attr + '=angle]') < left('[data-' + attr + '=power]'));
    });
    assert.equal(order[0], order[1], 'Angle and power must stay in the same order as the readouts');
    await aim(page, { angle: 36, power: 64 });
    const png = await page.screenshot({ path: AFTER + '/sliders-' + dir + '.png' });
    // Sample both sides of each thumb so a missing gradient also fails the test.
    const pixels = await page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [...document.querySelectorAll('.sliders input')].map(el => {
        const box = el.getBoundingClientRect();
        return [.2, .8].map(ratio => {
          const [r, g, b] = ctx.getImageData(box.left + box.width * ratio, box.top + box.height / 2, 1, 1).data;
          return r > 220 && g > 130 && b < 120;
        });
      });
    }, png.toString('base64'));
    for (const samples of pixels) assert.deepEqual(samples, [dir === 'ltr', dir === 'rtl']);
    const fills = () => page.locator('.sliders input').evaluateAll(inputs =>
      inputs.map(el => [getComputedStyle(el).direction, parseFloat(getComputedStyle(el).getPropertyValue('--fill'))]));
    assert.deepEqual(await fills(), [[dir, 40], [dir, 60]]);
    await aim(page, { angle: 90, power: 10 });
    assert.deepEqual(await fills(), [[dir, 100], [dir, 0]]);
    await page.locator('[data-input="angle"]').press(dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft');
    assert.equal(await page.inputValue('[data-input="angle"]'), '89');
  });
}
await browser.close();
assert.deepEqual(errors, []);

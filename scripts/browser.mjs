import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const [baseUrl, output] = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
export const base = baseUrl || 'http://127.0.0.1:5178/';
export const AFTER = resolve(output || '.cache/scorch-proof');
export const TMP = join(AFTER, 'work');
mkdirSync(TMP, { recursive: true });
export const launch = () => chromium.launch({
  headless: true, executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
export async function pickWeapon(page, weapon) {
  await page.click('[data-action="weapon-open"]');
  const card = page.locator(`[data-weapon="${weapon}"]`);
  if (await card.isEnabled()) await card.click();
  else await page.click('[data-weapon="baby"]');
}

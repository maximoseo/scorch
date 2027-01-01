// A separate loopback server simulates successive deployments without changing dist.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
import { launch, AFTER, base } from './browser.mjs';
const url = new URL(base);
// A normal HTTPS URL has no explicit port. Keep the fixture on local loopback.
const port = Number(url.port || process.env.AGENT_PORT_BASE || 5178) + 1;
const mime = {'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.glb':'model/gltf-binary',
  '.html':'text/html','.json':'application/json','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
let generation = 'first';
const server = createServer((req,res)=>{
  const path = new URL(req.url,base).pathname;
  const file = resolve('dist', '.' + (path==='/' ? '/index.html' : path));
  if (!file.startsWith(resolve('dist')+sep)) return res.writeHead(403).end();
  try {
    let data = readFileSync(file);
    if (file.endsWith('sw.js')) data = String(data).replace("const CACHE = 'scorch-", "const CACHE = 'scorch-"+generation+"-");
    if (file.endsWith('index.html')) data = String(data).replace('<html','<html data-build="'+generation+'"');
    if (file.endsWith('version.json') && generation==='next') data = '{"version":"preview-update"}';
    if (generation==='broken' && file.endsWith('heavy.glb')) return res.writeHead(503).end();
    res.writeHead(200,{'Content-Type':mime[extname(file)] || 'application/octet-stream','Cache-Control':'no-store'}).end(data);
  } catch { res.writeHead(200,{'Content-Type':'text/html'}).end('<html>SPA fallback</html>'); }
});
await new Promise((ok,fail)=>server.on('error',fail).listen(port,'127.0.0.1',ok));
const browser = await launch();
try {
  const page = await browser.newPage({viewport:{width:390,height:844}, isMobile:true});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/');
  await page.waitForFunction(()=>navigator.serviceWorker.controller);
  assert.equal(await page.evaluate(async()=> (await fetch('missing.glb')).status),503);
  await page.evaluate(()=>caches.open('unrelated'));
  generation='broken';
  const tryUpdate = () => page.evaluate(async()=>{
    const reg = await navigator.serviceWorker.ready;
    await reg.update();
    const worker = reg.installing || reg.waiting;
    if (!worker) return reg.active.state;
    return new Promise(resolve=>worker.addEventListener('statechange',()=>{
      if (['activated','redundant'].includes(worker.state)) resolve(worker.state);
    }));
  });
  assert.equal(await tryUpdate(),'redundant');
  const cachedPage = () => page.evaluate(async()=>{
    const key = (await caches.keys()).find(k=>k.startsWith('scorch-first-'));
    return !!key && !!(await (await caches.open(key)).match('./index.html'));
  });
  assert.ok(await cachedPage());
  generation='next';
  assert.equal(await tryUpdate(),'activated');
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForSelector('[data-action="web-reload"]');
  await page.screenshot({path:AFTER+'/update-phone-he.png'});
  await page.click('[data-action="web-reload"]');
  await page.waitForSelector('html[data-build="next"]');
  await page.context().setOffline(true);
  await page.reload();
  await page.waitForSelector('html[data-build="next"]');
  const result = await page.evaluate(async()=>{
    const keys = await caches.keys();
    const cache = await caches.open(keys.find(k=>k.startsWith('scorch-next-')));
    const files = (await cache.keys()).map(r=>new URL(r.url).pathname);
    const magic = await Promise.all(files.filter(f=>f.endsWith('.glb')).map(async path=>
      new TextDecoder().decode((await (await fetch(path)).arrayBuffer()).slice(0,4))));
    return {keys, files, magic, missing:(await fetch('missing.glb')).status};
  });
  assert.equal(result.keys.length,2);
  assert.ok(result.keys.includes('unrelated'));
  assert.equal(result.missing,503);
  assert.deepEqual(result.magic,Array(5).fill('glTF'));
  assert.ok(!result.files.includes('/version.json'));
  await page.click('[data-action="open-quick"]');
  await page.click('[data-action="start-quick"]');
  await page.waitForFunction(()=>window.__scorchRenderer?.tankViews.get(0)?.rig.getObjectByName('Muzzle'));
  await page.screenshot({path:AFTER+'/offline-battle.png'});
  assert.deepEqual(errors,[]);
  console.log('OFFLINE PASS: failed update retained shell, complete upgrade and offline launch,', result.files.length, 'cached files, 5 GLBs, missing asset 503');
} finally {
  await browser.close();
  server.close();
}

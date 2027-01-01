// Run after Vite so a worker always installs one complete, content-bound shell.
import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
const files = readdirSync('dist', { recursive: true })
  .filter(name => !['sw.js', 'version.json'].includes(name) && statSync('dist/' + name).isFile()).sort();
const source = readFileSync('public/sw.js', 'utf8');
const digest = createHash('sha256').update(source);
for (const name of files) digest.update(name).update(readFileSync('dist/' + name));
const worker = source.replace('scorch-__BUILD__', 'scorch-' + digest.digest('hex').slice(0, 20))
  .replace('/* precache */ []', JSON.stringify(files.map(name => './' + name.replaceAll('\\','/'))));
if (!worker.includes('"./index.html"') || worker.includes('__BUILD__')) throw Error('Incomplete offline shell');
writeFileSync('dist/sw.js', worker);
console.log('Offline shell:', files.length, 'files');

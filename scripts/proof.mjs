// Full production proof. Usage: node scripts/proof.mjs [baseUrl] [outputDirectory]
// Run sequentially so only one Chromium instance ever uses the software GPU.
await import('./verify.mjs');  // includes a verified win, real hotseat controls and a busy Nuke shot
await import('./regressions.mjs');
await import('./fit-check.mjs');
await import('./models.mjs');
await import('./retake.mjs');  // arenas and the five impact sequences
await import('./offline.mjs'); // local deployment fixture on the next port
if (!process.argv.includes('--video')) {
  process.argv.push('--video');
  await import('./impacts.mjs?video');
}

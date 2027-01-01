# Scorch — Tanks at Dusk

A mobile-first, turn-based tank artillery game in the spirit of *Scorched Earth* (1991): drive,
aim angle/power across a 2D battlefield, account for shifting wind, and fire. Blasts cut into the ground.
Dirt Bomb raises cover, while Shield and EMP change tank defences. The simulation is pure 2D and deterministic; it is drawn in
2.5D with **Three.js (WebGL2)** using original low-poly tank models built in Blender. Bilingual
Hebrew (full RTL) / English, installable as a PWA and as a self-updating Capacitor Android app.

**Live:** https://scorch.maximo-seo.ai

## Gameplay

- **Turn-based artillery with driving:** each turn a tank can drive (limited fuel, slope-dependent
  speed, steep walls stop it, it tilts with the ground and takes fall damage off edges). Aim by
  dragging the field, with fine ±1° steps, sliders, or keyboard. Fire ends the turn.
- **Destructible terrain:** explosions carve real craters into a layered heightmap (topsoil / earth /
  rock, fresh faces inside craters). Tanks settle, fall and take damage. Dirt bombs add ground back.
- **17 weapons:** Baby Missile (unlimited), Missile, Heavy, Roller, Digger, Bouncer, Napalm, Dirt Bomb,
  EMP, Funky Bomb, Drill Cluster, MIRV, Homing, Baby Nuke, Airstrike, Nuke, Shield. Flight and blast effects
  vary by weapon family. Utility weapons act immediately.
- **Battlefield events:** parachute supply crates (ammo / repair / fuel), chain-reacting explosive
  barrels, breakable bridges, lava pools, and wind changes announced before they count.
- **5 arenas:** desert at dusk, slippery snow, night city ruins, bridge canyon, lava field — each with
  its own sky, light, ground layers and props.
- **5 tank classes** (Scout, Aluf, Heavy, Gunner, Engineer) with real armour/fuel/damage/size trade-offs
  and paint colours, unlocked by winning. Distinct seat shapes and grouped team health bars identify allies.
- **Modes:**
  - **Quick Battle** — Duel or Rumble (2–4 tanks), four AI difficulties, arena/wind/teams options.
  - **Campaign** — 12 stages across 3 regions with a boss at the end of each region, protect-the-tower
    and win-in-N-turns goals, stars, scrap, weapon unlocks and an ammo depot. 1.0.0 saves migrate.
  - **Hotseat** — 2–4 players on one device.
- **AI:** four tiers that drive, miss first and correct toward you, pick weapons for a reason, and take
  a turn within ~1.5 s. An under-60-second playable tutorial teaches drive → aim → wind → fire.
- **Feel:** fixed 120 Hz simulation with interpolated drawing, suspension/recoil/spinning tracks,
  camera that follows the shell and zooms on impact, brief slow-mo on near hits/kills (tap to skip),
  layered explosions, crumbling debris, screen shake/flash that respect `prefers-reduced-motion`.
- **Sound:** fully procedural Web Audio — engine/wind loops, per-weapon fire/impact, mood music,
  separate music & effects volumes; suspends in the background.

## Run / build / test

```bash
npm install
npm run dev        # http://127.0.0.1:5178
npm run build      # tsc --noEmit && vite build -> dist/
npm test           # vitest: physics, driving, weapons, events, AI, campaign, save migration
node scripts/balance.mjs   # 220 seeded all-AI matches: class win rates, weapon coverage, turn length
blender --background --python scripts/make-tanks.py   # rebuild the tank GLBs
```

### Browser checks

Use an existing Playwright installation with Chromium. Set `PLAYWRIGHT_PATH` to
the absolute path of its JavaScript package if Node cannot resolve `playwright`.
Set `CHROMIUM_PATH` to a Chromium executable if needed. Neither is bundled.
All browser scripts accept a URL and output directory as the first two arguments.
Defaults are `http://127.0.0.1:5178/` and `.cache/scorch-proof/`.

For the production checks, run `npm run build`, then start `npm run preview -- --port 5178`
with the dev server stopped. Use a free pair of loopback ports. The offline test
starts its own temporary fixture on the next port. Video capture also needs FFmpeg.

```sh
node scripts/verify.mjs http://127.0.0.1:5178/ .cache/scorch-proof
node scripts/fit-check.mjs   # 40 HUD layouts including the small portrait phones
node scripts/models.mjs      # 5 classes at 5 gun angles
node scripts/retake.mjs      # ridge checks and impact stills
node scripts/impacts.mjs http://127.0.0.1:5178/ .cache/scorch-proof --video
node scripts/offline.mjs     # failed and successful upgrades, then reload offline
node scripts/proof.mjs       # run all of the above in sequence
```

## Architecture

- `src/sim/` — pure, deterministic simulation (no DOM): `terrain.ts` (heightmap, craters, bridges,
  lava), `ballistics.ts`, `weapons.ts`, `tanks.ts` (classes/paints), `arenas.ts`, `ai.ts` (driving +
  correcting aim), `game.ts` (turns, projectiles, explosions, events, save/resume), `save.ts`
  (campaign migration). Unit tests cover the simulation and regression cases including 7,500 seeded spawn layouts.
- `src/render/renderer.ts` — Three.js 2.5D view layer: full-bleed camera, layered cut-away terrain,
  GLB tanks with animated turret/barrel/wheels/tracks, particles, explosions, arena skies/lighting,
  automatic quality tiers. Consumes game events; never mutates the sim.
- `src/audio.ts` — procedural Web Audio engine (separate music + SFX buses).
- `src/i18n.ts`, `src/version.ts` — Hebrew/English strings + version / What's New copy.
- `src/main.ts` — DOM HUD/screens, input (drag/hold/keyboard/pinch), overlays, tutorial, local saves.
- `src/platform/updater.ts` + `android/` — Capacitor shell with the native OTA bridge (versionCode,
  SHA-256, signer and https checks are pinned and must not change).
- `public/` — PWA manifest, service worker with a build-generated offline shell, icons, tank GLBs.

## Deploy (GTI)

Static site served by the host nginx behind the Cloudflare tunnel:

- Build output copied to `/opt/scorch/current` (owned by `gti`).
- nginx vhost: `/etc/nginx/conf.d/scorch.conf` — `listen 80; server_name scorch.maximo-seo.ai;`
- Cloudflare: proxied CNAME `scorch` → GTI tunnel + tunnel ingress rule to `http://localhost:80`.
- `public/version.json` carries version / build notes for the installable PWA.

Release versioning, signing and publication are owned by the release controller — not by feature work.

## Registration

- Dashboards Panel: `public/apps/apps.json` (category Games), `src/shared/realGamesRegistry.ts`,
  `src/shared/tabNavigator.ts`, logo at `public/logos/scorch.png` + `public/logos/PROVENANCE.json`.
- Kavana Native App: `.kavana-project.json` in this repo + `CliProjects.kt` catalog entry; game targets
  are derived from the Dashboards Panel games catalog.
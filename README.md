# Scorch — Tanks at Dusk

A mobile-first, turn-based tank artillery game in the spirit of *Scorched Earth* (1991): you aim angle,
power and barrel direction across a 2D battlefield, account for shifting wind, and every hit
permanently carves the terrain. Built with Vite + TypeScript + Canvas 2D — no runtime dependencies,
no external assets, bilingual Hebrew/English with full RTL support, installable as a PWA.

**Live:** https://scorch.maximo-seo.ai

## Gameplay

- **Turn-based artillery:** set angle (0–89°), power (10–100) and barrel direction, choose a weapon and
  fire. Each turn the wind changes (±10, shown in the HUD) and bends the shell.
- **Destructible terrain:** explosions carve real craters into the heightmap. Tanks settle into new
  ground, take fall damage, and die if the drop is too deep. Terrain never grows back.
- **11 weapons:** Baby Missile (unlimited), Missile, Heavy Missile, Roller (rolls downhill), Digger
  (tunnels and detonates underground), Napalm (leaves fires that keep burning), Funky Bomb (splits into
  6 bomblets), MIRV (splits into 5 warheads at the apex), Baby Nuke, Nuke, and Shield (halves damage
  until your next turn).
- **Modes:**
  - **Quick Battle** — Duel (1v1) or Rumble (you vs 3 AI), four AI difficulties.
  - **Campaign** — 4 stages (Dustline, Iron Ridge, Fury Canyon, The Core) with scrap rewards, weapon
    unlock tiers, carried ammo, and an Ammo Depot shop between battles. Progress is saved locally.
  - **Hotseat** — two players on one device.
- **AI:** searches angle/power against the live terrain & wind, then adds difficulty-scaled noise;
  picks heavier weapons when it smells blood and raises its shield when hurt.
- **Controls:** touch sliders (big thumbs), or keyboard: arrows = angle/power, `F` barrel direction,
  `W` weapon sheet, `Space` fire, `Esc`/`P` pause.

## Run / build / test

```bash
npm install
npm run dev        # http://127.0.0.1:5178
npm run build      # tsc --noEmit && vite build -> dist/
npm test           # vitest: physics, terrain, weapons, AI, turn flow
node scripts/playtest.mjs   # Playwright playtest against a running preview (see header)
```

## Architecture

- `src/sim/` — pure, deterministic simulation (no DOM): `terrain.ts` (procedural heightmap, crater
  carving), `ballistics.ts`, `weapons.ts`, `ai.ts`, `game.ts` (state machine: turns, projectiles,
  explosions, fires, victory). Unit-tested in `scorch.test.ts`.
- `src/render/renderer.ts` — Canvas 2D renderer: dusk sky, sun, ridges, terrain, procedurally drawn
  tanks, particles, camera shake, flash, scorch marks, shield bubbles, damage numbers. Consumes game
  events.
- `src/audio.ts` — tiny WebAudio synth (no audio files).
- `src/i18n.ts`, `src/version.ts` — Hebrew/English strings + version / What's New copy.
- `src/main.ts` — DOM HUD, screens (menu, quick, campaign, depot, battle), overlays, input, local save.
- `public/` — PWA manifest, service worker, SVG favicon, generated PNG icons.

## Deploy (GTI)

Static site served by the host nginx behind the Cloudflare tunnel:

- Build output copied to `/opt/scorch/current` (owned by `gti`).
- nginx vhost: `/etc/nginx/conf.d/scorch.conf` — `listen 80; server_name scorch.maximo-seo.ai;`
- Cloudflare: proxied CNAME `scorch` → GTI tunnel + tunnel ingress rule to `http://localhost:80`.
- `public/version.json` carries version / build notes for the installable PWA.

## Registration

- Dashboards Panel: `public/apps/apps.json` (category Games), `src/shared/realGamesRegistry.ts`,
  `src/shared/tabNavigator.ts`, logo at `public/logos/scorch.png` + `public/logos/PROVENANCE.json`.
- Kavana Native App: `.kavana-project.json` in this repo + `CliProjects.kt` catalog entry; game targets
  are derived from the Dashboards Panel games catalog.

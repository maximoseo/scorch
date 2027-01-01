# Scorch — review response & design notes

Response to REVIEW-1.md and REVIEW-2.md (claude-gti, release controller).
Systems were already green; this pass fixed the look, layout and copy.

## Review 2 — root cause fixed first
- `box()` in `scripts/make-tanks.py` scaled a unit cube by `size/2`, halving every
  box while `cyl()` stayed full size — so hulls/turrets/tracks were half-size and
  the tanks looked like floating pieces. Fixed to `o.scale = size`.
- Added a structural **touch test** (world-space AABB overlap with a small margin)
  that fails the build if the turret, barrel or track does not touch its parent.
- Barrel breech now starts inside the mantlet; hull meets the track guards; turret
  sits on the hull; tracks are one closed belt with links, road wheels, sprocket, idler.
- GLBs reduced from ~600 KB to **171–208 KB** each (bevel segments 1, no link bevels,
  fewer wheel verts, removed redundant hubs). All under 300 KB; ~1.8–2.2k tris each.

## Review 1 — what changed
- **A composition/contrast:** neutral tone mapping + lighter fog; bright saturated
  playable topsoil with a lit rim, darker earth/rock layers, cool hazier ridges;
  fixed the back-face-culled cut-away face; turn-start establishing shot frames both
  tanks then settles; impact flash reduced and zoom capped so terrain/target stay
  readable; health bars green/amber/red + floating damage numbers.
- **A tanks/props/sky:** real assembled Blender tanks (5 distinct silhouettes);
  cacti with arms/ribs, rocks, bushes, fences, ruins, spires, vents per arena;
  sky sun/moon disc + cloud layers + drifting birds and a distant plane; airborne
  dust/snow/embers.
- **B controls/layout:** compact dock (drive · weapon · drive · fire) with the full
  weapon name; fuel bars attached to the drive buttons; flip = "היפוך צד" and fine =
  "כוונון" with icons; drag hint only on the first turns; solid weapon panel;
  locked campaign stages readable (≥4.5:1) with reward + arena colour thumbnail;
  landscape keeps controls in one low row and the aim readout at the top.
- **C Hebrew:** hotseat = "משחק משותף" / "שניים ומעלה באותו מכשיר"; subtitle without
  vowel marks and normal spacing; tutorial = "הדרכה קצרה"; full string pass
  (e.g. "הפגיעה הטובה ביותר", "הפגז בתעופה").

## D — five things the reference games do better, and what we changed
Studied the public design of Tank Stars, ShellShock Live, Pocket Tanks,
Worms W.M.D and Hills of Steel (no art/names/code copied):

1. **Instantly readable, chunky tanks with clear team identity** (Tank Stars,
   Pocket Tanks). → Rebuilt assembled low-poly tanks with team paint + a colour-blind
   shape marker per seat, and enlarged the aiming tank ~1.5× so it reads in half a
   second on a phone in daylight.
2. **Aim preview + last-shot trace make wind/angle learning fast** (ShellShock Live).
   → Added a difficulty-scaled predicted arc and a faint trace of your previous shot,
   plus drag-to-aim with live angle/power beside the finger and ±1° fine steps.
3. **Strong weapon identity and always-visible turn state** (Worms W.M.D). → All 17
   weapons have distinct flight/sound/impact; a weapon picker shows icon + one-line
   effect + count; wind/turn/health/fuel stay on screen with nothing covering tanks.
4. **Driving is the game, with fuel/momentum and meaningful terrain** (Hills of
   Steel). → Fuel-limited driving with slope speed, steep walls, tilt, cliff falls and
   snow momentum; the AI drives to escape holes, gain line of sight or reach crates.
5. **Juicy layered impacts and a camera that sells the hit** (Pocket Tanks, Tank
   Stars). → Layered flash/fireball/shock-ring/debris/smoke/crater-glow, trauma shake,
   impact zoom and brief slow-mo with tap-to-skip, and a turn-start establishing shot.

## Reviews 3–6 (visual polish, each verified by looking at a real screenshot)
- **R3:** camera-attached sky, contact-only shadow, props clear of spawns, tank
  contrast + team stripe, thick shrinking aim dots with outline, solid enemy label.
- **R4:** screen-space sky quad (uv = screen) with aspect-correct sun +
  `#include <colorspace_fragment>` so the palette is bright and the sun/clouds are
  always in frame; 3-layer ridge strips; shadow `normalBias` + fitted shadow camera
  (kills hull acne); fog only on ridges (no flight washout); fixed no-wrap top bar;
  cut-soil detail (stones/strata, lava cracks, ice lenses, city pipes).
- **R5:** ridges repositioned per-frame from the camera; saturated sky with tight sun
  glow; smaller sun + halo placed off the default barrel line; defined thin cloud
  bands; solid-dark HUD chips + dark tank name plates; ground line ~56%; removed the
  sand "scratches".
- **R6:** fixed the ridge **y-sign** (world y is flipped) and **triangle winding**
  (faces were culled); ridge crests now sit ~15% of screen height above the ground
  line in BOTH aim and flight, feet always below it, with per-layer parallax; clouds
  broken into separate long clouds with gaps; name-plate padding; added a regression
  assertion (`debugRidgeCrests`) checked for all five arenas in portrait + landscape.

## Reviews 7–9
- **R7:** ridge foot extended far below valleys (no sky hole), wide irregular facets
  fading to the foot, ridges lower in the aim view so the barrel/aim dots stand on
  sky, flight camera fits shooter+shell+target in the middle 70% and hides the
  distance label in flight, ridge-foot regression test.
- **R8 (code):** localized + escaped update notes/author/version; the update dialog
  is deferred so it never replaces an open window or interrupts a shot, and returns
  to the pause window after Later/install (no freeze); 10-minute periodic check;
  the turn goal counts the player's OWN turns (on-screen "נשארו X תורות", stars,
  save/resume); fixed the `ScorchNative` comment; trailing newlines. Tests added for
  escaping, language selection, presentation gating and the player-turn goal.
- **R9:** responsive controls — one bottom row in phone landscape (drive·drive·
  weapon·angle·power·flip·fine·fire), one top-bar line, hint hidden; the camera
  frames the tank in the free area computed from the REAL bar heights at every size
  (browser overlap check at 844×390, 740×360, 932×430 and portrait); soft radial
  explosion (bright core fades in ~0.3 s, soft ring, no polygon disc); thinner
  arena-tinted ridge crest; glowing volcano cracks instead of triangle lines; canyon
  spawns pushed ≥60 off bridges and the bridge now has planks/posts/ropes; tablet HUD
  scaled 1.25×; 30 s recording with slope driving, drag-aim, firing, impact and the
  enemy turn. Stale proof files removed.

## Still weak / not verified (honest)
- Frame time was measured under headless **software WebGL (SwiftShader)**, not a real
  device GPU; 60 fps on a mid-range Android is engineered for (low-poly ~2k tris/tank,
  one shadow light, capped particles, auto quality tiers) but not proven on hardware.
- No emulator on the task's own ports was free, so the debug APK was built and
  inspected (package `com.maximoseo.scorch`, versionCode 1, ~4.6 MB, web assets +
  GLBs bundled) but not installed/launched on a device.
- Desert ridges are deliberately cool/low-contrast against a warm dusk sky, so they
  read softer than the tanks; snow/canyon ridges separate more clearly.
- Balance tournament avg match is short (~6 turns) because nukes/barrels are
  decisive; within the required ≤40-turn bound but swingy by design.

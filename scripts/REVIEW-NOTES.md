# Scorch — review response & design notes

Response to REVIEW-1.md and REVIEW-2.md (claude-gti, release controller).
Systems were already green; this pass fixed the look, layout and copy.

## Review 2 — root cause fixed first
- `box()` in `scripts/make-tanks.py` scaled a unit cube by `size/2`, halving every
  box while `cyl()` stayed full size — so hulls/turrets/tracks were half-size and
  the tanks looked like floating pieces. Fixed to `o.scale = size`.
- Added a structural **touch test** (world-space AABB overlap with a small margin)
  that fails Blender model generation if the turret, barrel or track does not touch its parent.
- Barrel breech now starts inside the mantlet; hull meets the track guards; turret
  sits on the hull; tracks are one closed belt with links, road wheels, sprocket, idler.
- GLBs reduced from ~600 KB to **179–217 KB** each (bevel segments 1, no link bevels,
  fewer wheel verts, removed redundant hubs). All under 300 KB; 1,816–2,216 triangles each.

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
   weapons have launch or utility sounds. Related shells share some impact effects.
   The picker shows an icon, effect and count. Wind, turn, health and fuel stay visible.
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
  sky, flight camera pairs the shell with the shooter on ascent and the landing area on descent. It hides the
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
  scaled 1.25×; recording with driving, drag-aim and firing.

## Reviews 12 and 13

- The cutaway keeps its original soil strata under the new surface. This prevents a
  rounded plug under the tracks. Damage labels use the victim's plate as the reference.
- Blender exports all five models at a common track length. Only the battle renderer
  applies the class scale. The barrel turns around the breech.
- A resumed drive starts with the button released. Stage and ammunition data are
  copied from known own keys. The build caches the complete set of offline assets.
- The two recordings use the same 20 Hz stepped Chromium session and the game's
  Web Audio effects. Frame pacing is measured separately during real-time play.

## Verification limits
- In the four-tank Nuke scenario, 90 headless SwiftShader frames averaged 36.3 ms
  at 390×844 and 120.2 ms at 1920×1080. These software rendering measurements
  cannot establish 60 fps on a mid-range Android phone.
- The 4.98 MB debug APK (`com.maximoseo.scorch`) launched on an isolated Android 15
  emulator. Back dismissed How to Play. Tutorial drive, aim and fire worked.
  A cold restart restored turn three with the same terrain, angle and power.
  Physical hardware and signed update delivery remain unverified.
- Desert ridges are deliberately cool/low-contrast against a warm dusk sky, so they
  read softer than the tanks; snow/canyon ridges separate more clearly.
- With class armour and the Engineer's spare shield, 220 fixed-seed battles
  averaged 12.9 turns after review 15. The longest took 28 turns. Every weapon was used.

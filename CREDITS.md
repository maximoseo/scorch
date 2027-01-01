# Credits & asset provenance

Scorch is built entirely from original, procedurally-generated assets and free
open-source software. No paid generation services (Tripo, Higgsfield, etc.), no
stock assets, and no externally-licensed art are used.

## Runtime libraries

| Component | Licence | Source |
| --- | --- | --- |
| three.js (WebGL2 renderer, r188) | MIT | https://threejs.org |
| Vite | MIT | https://vite.dev |
| TypeScript | Apache-2.0 | https://www.typescriptlang.org |
| Vitest | MIT | https://vitest.dev |
| Capacitor (Android shell) | MIT | https://capacitorjs.com |

## Fonts

| Asset | Licence | Source |
| --- | --- | --- |
| Rubik (Hebrew + Latin subsets, self-hosted woff2) | SIL Open Font License 1.1 | https://github.com/googlefonts/rubik |

## 3D models

All five tank classes (`public/tanks/{scout,standard,heavy,artillery,engineer}.glb`)
are **original procedural geometry** authored for this project in Blender 5.3.1 via
`scripts/make-tanks.py` (parametric hull, turret, barrel, road wheels and tracks as
separate named parts, 4,296–4,952 triangles and 320–366 KB each). No third-party models, scans or
AI-generated meshes are included. The script is reproducible:

```bash
blender --background --python scripts/make-tanks.py
```

## Graphics, audio & icons

- Sky, terrain strata, ridges, props, particles, explosions and the tread texture
  are generated in code at runtime (`src/render/renderer.ts`).
- Original cloud noise, cutaway layers, gravel and root textures are generated
  by `src/render/surface.ts`. The animated tread shoes and contact shadows
  are created by `src/render/runningGear.ts`.
- All sound is synthesised with the Web Audio API (`src/audio.ts`); there are no
  audio files.
- UI icons are hand-authored inline SVG (`src/main.ts`).
- The app icon / favicon (`public/favicon.svg`, `public/icons/*.png`) are original
  vector art rendered to PNG.

## Tools used during development (not shipped)

Blender (GPL, used as a tool to author original geometry — output is our own
work), FFmpeg (LGPL/GPL, used to encode the gameplay capture), Playwright
(Apache-2.0, automated browser verification). Using these tools does not impose
their licences on the original assets produced with them.

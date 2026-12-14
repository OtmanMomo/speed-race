# سباق السرعة — source

Editable source for the racing game published at https://otmanmomo.github.io/speed-race/

## What is in here

| File | What it is |
| --- | --- |
| `main.js` | The whole game: scene, track layout, car, driving, laps, HUD, input. |
| `index.template.html` | The page shell: canvas, Arabic RTL HUD, touch pads, menu and result panels. The build drops the game bundle in where `<!--GAME_JS-->` sits. |
| `build.mjs` | Builds the bundle: embeds the 3D models, bundles with esbuild, writes `out/` (standalone page, `index.html` shell, `game.js`). |

## Build it

```
npm install three esbuild puppeteer-core
KIT=/path/to/racing-kit/Models/"GLTF format" \
CAR=/path/to/car-kit/Models/"GLB format" \
BUILD=3 node build.mjs
```

- `KIT` and `CAR` point at the unzipped Kenney packs (see below). Defaults are the paths on the build machine.
- `BUILD=<n>` stamps `window.__BUILD` at the top of the bundle. Use the next number each publish.
- `node build.mjs --verify` also runs a headless test: loads the page, starts the race, drives one lap with a scripted autopilot, and fails if a lap is not counted, the best lap is not saved, or the page throws. Takes about 25 s. It needs Chrome at `/usr/bin/google-chrome`.

Output in `out/`:

- `standalone.html` — the whole game in one file, for local testing.
- `index.html` — the published page: the same shell plus a small loader.
- `game.js` — the bundle, about 1.0 MB.

## Publishing, and the loader numbering

GitHub Pages serves the repo root. `index.html` does not contain the game; it contains a loader that probes `1-game.js` … `24-game.js` and injects the highest number it finds. So a new build is published as the next number and the page picks it up with no other change:

1. Upload the new `game.js` to the repo.
2. Rename it to `<n>-game.js` (the upload page prefixes filenames, so it arrives as something like `1-game.js` and has to be renamed).
3. Wait about a minute for Pages to rebuild, then check `window.__BUILD` on the live page.

Old bundles can stay; the loader always takes the highest number. That is deliberate: it makes a rollback a matter of deleting or renaming one file.

## Assets and licences

Both packs are **CC0 (public domain)** by Kenney — free for personal and commercial use, credit optional. The licence file ships inside each pack and the licence was checked on the download pages.

- Kenney **Racing Kit** (v2.0, 2018) — https://kenney.nl/assets/racing-kit — track tiles, rails, barriers, grandstands, flags, pylons, banner towers.
- Kenney **Car Kit** (v3.1, 2026) — https://kenney.nl/assets/car-kit — the player car (`race.glb`) plus its `Textures/colormap.png`.

Models used, by name in the packs:

```
racing-kit: roadStraight, roadCornerLarger, grandStand, barrierRed, barrierWhite,
            lightPostLarge, bannerTowerRed, pylon, rail, grass, flagCheckers, billboard
car-kit:    race
```

The packs do not download with a plain request. Get the page, read its `data-download-id`, then request `/download-link/<id>` with the page as referer and the session cookie; that returns a JSON url that serves the zip.

## How the track is built

Tiles snap on a 1-unit grid. Each tile has an entry point in the middle of its local `z = 0` edge, and the layout walks a rectangle: 10 straights, one `roadCornerLarger` (a 3x3 tile with a quarter-arc of radii 2 to 3 around its corner), four times over. That is 44 tiles and a closed loop of about 56 units.

The Kenney GLBs carry a node offset, so the model does not sit on the tile origin in the file. `bake()` in `main.js` measures the merged geometry and re-origins it: road tiles to `x 0..w, z -d..0`, everything else centred with its base at `y = 0`. Without that, tiles land half a unit off and the road looks broken at the joins.

The centreline used for driving and lap counting is generated from the same walk, so the car, the lap logic and the visible road cannot drift apart.

## Performance notes

Target is a weak Android phone. The scene is a handful of `InstancedMesh` calls (one per model type), one shared vertex-coloured material for everything flat, `MeshLambertMaterial` (per-vertex lighting) instead of PBR, no shadow maps (one blob shadow under the car), and the canvas renders at 0.8 of the screen size and is stretched by CSS. Measured about 45 fps in headless software rendering and 25 fps in a cloud browser with no GPU.

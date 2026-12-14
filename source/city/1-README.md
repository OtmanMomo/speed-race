# City racer — source

Source for the game published at https://otmanmomo.github.io/speed-race/ (the city build, `4-game.js` and later).
The older closed circuit still lives in the same repo and is reachable at `?build=2`.

## What is in here

| File | What it is |
| --- | --- |
| `main.js` | The whole game: city grid, roads, kerbs and props, buildings with window facades, checkpoints, the player car, traffic, two rivals, synthesised sound, minimap, driving, chase camera with wall pull-in, HUD, input. |
| `index.template.html` | The page shell: canvas, Arabic RTL HUD, touch pads, menu, result panel. The build drops the bundle in where `<!--GAME_JS-->` sits. |
| `loader.html` | The published `index.html`: the same shell plus a small loader that fetches the newest `<n>-game.js`. |
| `build.mjs` | Builds everything: embeds the models as base64, bundles with esbuild, writes `out/`. |
| `shot_cam.mjs` | Headless test: drives a full checkpoint run in a 390x844 portrait viewport and reports the car's screen position, whether the camera ever sits inside a building, and the run time. |
| `shot_wall.mjs` | Headless test: parks the car at six tight spots, sweeps eight headings, and fails if the camera ends up inside a building or the car leaves the frame. |
| `shot_traffic.mjs` | Headless test: samples every traffic car's distance from the nearest street centre line over a run, to catch a car that wanders off the road. |
| `shot_race.mjs` | Headless test: taps start (which unlocks audio), drives a full run, and reports rival gate progress, the position pill, whether the audio context is running, and how much of the minimap is actually drawn. |

## Build it

```
npm install three esbuild puppeteer-core
CITY="/path/to/city-kit-roads/Models/GLB format" \
CAR="/path/to/car-kit/Models/GLB format" \
BUILD=5 node build.mjs
```

- `CITY` is the unzipped Kenney **City Kit (Roads)** pack, `CAR` the Kenney **Car Kit** pack. Both defaults point at the build machine.
- `BUILD=<n>` stamps `window.__BUILD` at the top of the bundle and names the file you publish as `<n>-game.js`. Use the next number each publish.
- Output in `out/`: `standalone.html` (whole game in one file, for local tests), `index.html` (the published shell plus loader), `game.js` (the bundle, about 1 MB).

## Publishing

The page is plain GitHub Pages from `main`. `index.html` probes `1-game.js` … `24-game.js` with HEAD requests and loads the highest number that exists, so a new build is a new file: upload it, and the page picks it up on the next load. `?build=N` pins a specific bundle.

## Sound

All of it is synthesised at runtime with WebAudio; there are no audio files and nothing to download. One engine voice (two detuned oscillators through a lowpass) follows speed, a looping noise source through a bandpass gives the tyre skid on hard turns, and short oscillator or noise bursts cover the traffic impact, the checkpoint chime and the finish. The context is created on the first pointer or key event because browsers block audio until a gesture, and a speaker button in the HUD mutes it.

## Rivals and minimap

Two rivals drive the gate route in the same order with a turn-limited heading and slow down for corners; they ignore traffic and the player. Position is worked out from gates passed minus distance to the next gate, and shown in the HUD. The minimap draws its static layer (streets and blocks) once into an offscreen canvas and only redraws the gates, rivals and player arrow.

## Models and licences

- **Kenney City Kit (Roads)** v2.2, CC0 — roads, intersections, corners, sidewalks, lamps, poles, fences, signs. https://kenney.nl/assets/city-kit-roads
- **Kenney Car Kit**, CC0 — the player car (`race.glb`) and the spare vehicles. https://kenney.nl/assets/car-kit

Both kits ship a `Textures/colormap.png` palette and their GLBs reference it by a relative path that does not survive being embedded. Each kit therefore gets its own `THREE.LoadingManager` whose `setURLModifier` swaps that path for a data URL, otherwise every mesh renders black.

Road pieces and props are baked into a single mesh per kit, with the palette texture kept. Buildings are one `InstancedMesh` of boxes with per-instance colours, and their footprints double as the collision boxes and as the camera's wall test.

## Performance rules

The user plays on a weak Android phone (Huawei P8 lite, Android 6). The limits are draw calls and fill rate, not triangle count: bake static geometry, instance repeats, keep materials flat, and degrade effects rather than drop frames. Both test scripts print fps under software rendering as a floor, not a target.

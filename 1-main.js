// سباق السرعة — closed-circuit racer. Kenney Racing Kit + Car Kit (CC0).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import MODELS from './models.js';

const $ = (id) => document.getElementById(id);
const b64ToBuf = (b64) => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u.buffer;
};

// ---------------- renderer / scene
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
const RS = 0.8;                       // render below native, CSS upscales
const scene = new THREE.Scene();
const SKY = 0x9fc9e6;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 26, 70);
const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 300);
const hemi = new THREE.HemisphereLight(0xffffff, 0x6d7f6a, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.05);
sun.position.set(18, 26, 10);
scene.add(sun);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(Math.round(w * RS), Math.round(h * RS), false);
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------------- model loading
const mgr = new THREE.LoadingManager();
mgr.setURLModifier((u) => (u && u.indexOf('colormap') >= 0 ? MODELS.__colormap : u));
const gltfLoader = new GLTFLoader(mgr);
const loadModel = (name) => new Promise((res, rej) => gltfLoader.parse(b64ToBuf(MODELS[name]), '', res, rej));

const UP = new THREE.Vector3(0, 1, 0);
const tileMat = new THREE.MeshLambertMaterial({ vertexColors: true });

// merge a loaded model into one vertex-coloured geometry (one draw call per model type)
function bake(root, mode, keepMap) {
  root.updateMatrixWorld(true);
  const geos = [];
  let map = null;
  root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    const keep = keepMap ? ['position', 'normal', 'uv'] : ['position', 'normal'];
    for (const k of Object.keys(g.attributes)) if (keep.indexOf(k) < 0) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (keepMap) {
      if (!g.attributes.uv) {
        const n0 = g.attributes.position.count;
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n0 * 2), 2));
      }
      if (!map && o.material && o.material.map) map = o.material.map;
    }
    if (!g.index) {
      const n = g.attributes.position.count;
      const idx = new Uint32Array(n);
      for (let i = 0; i < n; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    const c = (o.material && o.material.color) || new THREE.Color(0xffffff);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  });
  const merged = mergeGeometries(geos, false);
  merged.computeBoundingBox();
  const bb = merged.boundingBox;
  if (mode === 'tile') merged.translate(-bb.min.x, -bb.min.y, -bb.max.z);
  else merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return { geo: merged, map };
}

// ---------------- track layout (Racing Kit tiles snap on a 1-unit grid)
// every tile: entry point on its local z=0 edge centre, exits after a straight run or a 90° arc
const CORNER = 3;                                  // roadCornerLarger = 3x3 tile, centre radius 2.5
const STRAIGHTS = 10;                              // per side -> 40 straights + 4 corners = 44 tiles
const R = CORNER - 0.5;                            // corner centreline radius

const tiles = [];      // {model, pos:{x,z}, rot}
const centre = [];     // centreline samples {x,z}

const rot2 = (x, z, a) => [x * Math.cos(a) + z * Math.sin(a), -x * Math.sin(a) + z * Math.cos(a)];

function addTile(model, entry, dir, extra) {
  const phi = Math.atan2(-dir[0], -dir[1]);
  const [ox, oz] = rot2(0.5, 0, phi);              // local entry point -> world offset
  const pos = { x: entry[0] - ox, z: entry[1] - oz };
  const t = { model, pos, rot: phi, dir: dir.slice(), phi };
  tiles.push(t);
  if (extra) extra(t);
  return t;
}

function walk() {
  let entry = [0, 0];
  let dir = [0, -1];
  const lapPts = [];
  const push = (lx, lz, phi, px, pz) => {
    const [wx, wz] = rot2(lx, lz, phi);
    lapPts.push({ x: px + wx, z: pz + wz });
  };
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < STRAIGHTS; i++) {
      const t = addTile('roadStraight', entry, dir);
      // centreline for this straight: local (0.5,0) -> (0.5,-1)
      for (let k = 0; k < 4; k++) push(0.5, -k / 4, t.phi, t.pos.x, t.pos.z);
      entry = [entry[0] + dir[0], entry[1] + dir[1]];
    }
    const t = addTile('roadCornerLarger', entry, dir);
    // centreline arc: centre local (CORNER,0), radius R, angle PI -> 1.5PI
    for (let k = 0; k < 12; k++) {
      const a = Math.PI + (Math.PI / 2) * (k / 12);
      push(CORNER + R * Math.cos(a), R * Math.sin(a), t.phi, t.pos.x, t.pos.z);
    }
    // exit point and new heading
    const [ex, ez] = rot2(CORNER, -(CORNER - 0.5), t.phi);
    entry = [t.pos.x + ex, t.pos.z + ez];
    const [dx, dz] = rot2(1, 0, t.phi);
    dir = [dx, dz];
  }
  return lapPts;
}

const lapPts = walk();

// closed centreline with cumulative length
const centreline = [];
let lapLen = 0;
for (let i = 0; i < lapPts.length; i++) {
  const p = lapPts[i], q = lapPts[(i + 1) % lapPts.length];
  const d = Math.hypot(q.x - p.x, q.z - p.z);
  if (d < 1e-4) continue;
  centreline.push({ x: p.x, z: p.z, s: lapLen, tx: (q.x - p.x) / d, tz: (q.z - p.z) / d });
  lapLen += d;
}
const totalLen = lapLen + Math.hypot(lapPts[0].x - centreline[centreline.length - 1].x, lapPts[0].z - centreline[centreline.length - 1].z);
const trackCentre = { x: 0, z: 0 };
for (const p of centreline) { trackCentre.x += p.x; trackCentre.z += p.z; }
trackCentre.x /= centreline.length; trackCentre.z /= centreline.length;

// nearest point on the centreline: returns {s, lat, d}
function locate(x, z, hint) {
  let best = 1e9, bi = 0;
  const n = centreline.length;
  const start = hint == null ? 0 : Math.max(0, hint - 8), end = hint == null ? n : Math.min(n, hint + 12);
  for (let k = start; k < end; k++) {
    const p = centreline[k];
    const dx = x - p.x, dz = z - p.z;
    const d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = k; }
  }
  if (hint == null || best > 9) {                    // full scan fallback
    best = 1e9;
    for (let k = 0; k < n; k++) {
      const p = centreline[k];
      const dx = x - p.x, dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = k; }
    }
  }
  const p = centreline[bi];
  const dx = x - p.x, dz = z - p.z;
  const along = dx * p.tx + dz * p.tz;
  const lat = dx * -p.tz + dz * p.tx;                // + = right of travel
  return { i: bi, s: (p.s + along + totalLen) % totalLen, lat, d: Math.sqrt(best) };
}

// ---------------- scenery placement (visual only, no collision)
function sideOf(t) {
  // +1 = outer side of the loop, -1 = inner
  const [ox, oz] = rot2(0.5, -0.5, t.phi);
  const cx = t.pos.x + ox, cz = t.pos.z + oz;
  const dx = cx - trackCentre.x, dz = cz - trackCentre.z;
  const [nx, nz] = rot2(1, 0, t.phi);
  return (nx * dx + nz * dz) > 0 ? 1 : -1;
}

// ---------------- car
const carRoot = new THREE.Group();
scene.add(carRoot);
const CAR_SCALE = 0.46;
const carState = {
  x: 0, z: 0, h: Math.PI, v: 0, off: 0, spin: 0, steer: 0, idx: 0,
};
const CAR_LEN = 2.56 * CAR_SCALE;
const VMAX = 5.4, VMAX_GRASS = 2.2, ACCEL = 3.4, BRAKE = 6.0, REV = 1.6, DRAG = 0.7;

let wheels = [];
let shadow;

// ---------------- game state
const S = {
  phase: 'load',           // load | menu | count | race | done
  lap: 1, laps: 3,
  t: 0, lapT: 0, best: null, lastLap: null, total: 0,
  countdown: 3, cdT: 0,
  fps: 0,
};
try { S.best = JSON.parse(localStorage.getItem('race_best_v1') || 'null'); } catch (e) { S.best = null; }

const fmt = (ms) => {
  if (ms == null) return '--:--';
  const t = Math.max(0, ms);
  const m = Math.floor(t / 60000);
  const s = Math.floor((t % 60000) / 1000);
  const c = Math.floor((t % 1000) / 10);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(c).padStart(2, '0');
};

// ---------------- input
const input = { gas: false, brake: false, left: false, right: false };
function bindHold(el, key) {
  if (!el) return;
  const on = (e) => { e.preventDefault(); input[key] = true; el.classList.add('on'); };
  const off = (e) => { e.preventDefault(); input[key] = false; el.classList.remove('on'); };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointercancel', off);
  el.addEventListener('pointerleave', off);
}
bindHold($('gas'), 'gas');
bindHold($('brake'), 'brake');
bindHold($('left'), 'left');
bindHold($('right'), 'right');
window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'w') input.gas = true;
  if (e.key === 'ArrowDown' || e.key === 's') input.brake = true;
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') input.right = true;
});
window.addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'w') input.gas = false;
  if (e.key === 'ArrowDown' || e.key === 's') input.brake = false;
  if (e.key === 'ArrowLeft' || e.key === 'a') input.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') input.right = false;
});

// ---------------- build the world
async function build() {
  const names = ['roadStraight', 'roadCornerLarger', 'grandStand', 'barrierRed', 'barrierWhite',
    'lightPostLarge', 'bannerTowerRed', 'pylon', 'rail', 'grass', 'flagCheckers', 'billboard'];
  const TEXTURED = { flagCheckers: 1, billboard: 1 };
  const loaded = {};
  const [carGltf] = await Promise.all([
    loadModel('race'),
    ...names.map((n) => loadModel(n).then((g) => { loaded[n] = bake(g.scene); })),
  ]);

  // ground
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(400, 400),
    new THREE.MeshLambertMaterial({ color: 0x3f7350 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.02;
  scene.add(ground);

  // group tile placements by model -> one InstancedMesh each
  const byModel = {};
  for (const t of tiles) (byModel[t.model] = byModel[t.model] || []).push(t);
  for (const name in byModel) {
    const list = byModel[name];
    const entry = loaded[name];
    const mat = entry.map ? new THREE.MeshLambertMaterial({ map: entry.map, vertexColors: true }) : tileMat;
    const im = new THREE.InstancedMesh(entry.geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    list.forEach((t, i) => {
      q.setFromAxisAngle(UP, t.rot);
      v.set(t.pos.x, 0, t.pos.z);
      m.compose(v, q, sc);
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    scene.add(im);
  }

  // scenery: rails hug the road edge, stands/flags/lights sit further out
  const scenery = {};
  const put = (model, t, lx, lz, yawExtra, scale) => {
    const [wx, wz] = rot2(lx, lz, t.phi);
    (scenery[model] = scenery[model] || []).push({
      x: t.pos.x + wx, z: t.pos.z + wz, rot: t.phi + (yawExtra || 0), scale: scale || 1,
    });
  };
  tiles.forEach((t, ti) => {
    const side = sideOf(t);
    if (t.model === 'roadStraight') {
      for (const sgn of [-1, 1]) {
        put('rail', t, 0.5 + 0.5 * sgn, -0.5, Math.PI / 2);
        // mown grass band either side of the road
        put('grass', t, 0.5 + 1.5 * sgn, -0.5, 0);
      }
      // armco blocks along the outside, alternating colours
      if (ti % 2 === 0) put(ti % 4 === 0 ? 'barrierRed' : 'barrierWhite', t, 0.5 + 0.72 * side, -0.5, Math.PI / 2);
      if (ti % 4 === 0) put('flagCheckers', t, 0.5 + 1.45 * side, -0.5, 0);
      if (ti % 5 === 0) put('lightPostLarge', t, 0.5 + 2.1 * side, -0.5, Math.PI / 2 * side);
      if (ti === 14 || ti === 34) put('billboard', t, 0.5 + 2.6 * side, -0.5, Math.PI / 2 * side, 1.7);
      if (ti === 6 || ti === 26) put('grandStand', t, 0.5 + 3.4 * side, -0.5, Math.PI / 2 * side, 1.5);
    } else {
      const a45 = Math.PI * 1.25;
      put('bannerTowerRed', t, CORNER + (R + 2.2) * Math.cos(a45), (R + 2.2) * Math.sin(a45), 0, 1.8);
      for (let k = 0; k < 3; k++) {
        const a = Math.PI + (Math.PI / 2) * (0.2 + k * 0.3);
        put('pylon', t, CORNER + (R + 1.15) * Math.cos(a), (R + 1.15) * Math.sin(a), 0);
      }
    }
  });
  for (const name in scenery) {
    const list = scenery[name];
    const entry = loaded[name];
    const mat = entry.map ? new THREE.MeshLambertMaterial({ map: entry.map, vertexColors: true }) : tileMat;
    const im = new THREE.InstancedMesh(entry.geo, mat, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    list.forEach((p, i) => {
      q.setFromAxisAngle(UP, p.rot);
      v.set(p.x, 0, p.z);
      sc.setScalar(p.scale);
      m.compose(v, q, sc);
      im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    scene.add(im);
  }

  // the car
  const car = carGltf.scene;
  car.scale.setScalar(CAR_SCALE);
  car.traverse((o) => {
    if (!o.isMesh) return;
    const old = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: old && old.map ? old.map : null, color: 0xffffff });
    if (!o.material.map) o.material.color.set(0xdd2222);
    o.frustumCulled = false;
  });
  carRoot.add(car);
  wheels = [];
  car.traverse((o) => { if (/wheel/i.test(o.name)) wheels.push(o); });

  // blob shadow
  const shadowGeo = new THREE.CircleGeometry(0.62, 16);
  shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  carRoot.add(shadow);

  resetCar();
  S.phase = 'menu';
  $('loading').classList.add('hide');
  $('menu').classList.remove('hide');
}

function resetCar() {
  const p = centreline[0];
  carState.x = p.x;
  carState.z = p.z;
  carState.h = Math.atan2(p.tx, p.tz);
  carState.v = 0;
  carState.idx = 0;
  carState.steer = 0;
  S.lap = 1; S.lapT = 0; S.total = 0; S.lastLap = null;
  carRoot.position.set(carState.x, 0, carState.z);
  carRoot.rotation.y = carState.h + Math.PI;   // model faces -z locally
  placeCamera(true);
}

function placeCamera(snap) {
  const fx = Math.sin(carState.h), fz = Math.cos(carState.h);
  const px = carState.x - fx * 2.9, pz = carState.z - fz * 2.9;
  const py = 1.45;
  if (snap) cam.position.set(px, py, pz);
  else cam.position.lerp(new THREE.Vector3(px, py, pz), 0.16);
  cam.lookAt(carState.x + fx * 2.4, 0.45, carState.z + fz * 2.4);
}

// ---------------- loop
let last = performance.now();
let fpsAcc = 0, fpsN = 0;

function update(dt) {
  if (S.phase === 'count') {
    S.cdT += dt;
    if (S.cdT > 1) { S.cdT = 0; S.countdown--; if (S.countdown <= 0) { S.phase = 'race'; S.lapT = 0; } }
    $('count').textContent = S.countdown > 0 ? String(S.countdown) : 'انطلق!';
    if (S.countdown <= 0) setTimeout(() => { if (S.phase === 'race') $('count').classList.add('hide'); }, 550);
  }

  const drive = S.phase === 'race';
  const loc = locate(carState.x, carState.z, carState.idx);
  carState.idx = loc.i;
  carState.off = Math.abs(loc.lat);

  const vmax = carState.off > 0.56 ? VMAX_GRASS : VMAX;
  if (drive) {
    if (input.gas) carState.v += ACCEL * dt;
    else if (input.brake) carState.v -= BRAKE * dt;
    else carState.v -= DRAG * dt * (carState.v > 0 ? 1 : 0);
    if (input.brake && carState.v <= 0.02) carState.v = Math.max(carState.v - REV * dt, -1.6);
    if (carState.off > 0.56) carState.v *= (1 - 1.6 * dt);
    carState.v = Math.max(-1.6, Math.min(vmax, carState.v));
    if (Math.abs(carState.v) < 0.004) carState.v = 0;

    // steering: strongest at low speed, still usable at the top
    const sp = Math.abs(carState.v) / VMAX;
    const rate = 2.5 * (0.45 + 0.55 * (1 - Math.min(1, sp) * 0.75));
    let steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    carState.steer += (steer - carState.steer) * Math.min(1, dt * 12);
    carState.h += carState.steer * rate * dt * (carState.v < -0.05 ? -1 : 1);

    // generous outer bound: soft push back toward the track, no hard wall
    if (carState.off > 3.2) {
      const push = (carState.off - 3.2) * 2.2 * dt;
      const sgn = Math.sign(loc.lat) || 1;
      const p = centreline[loc.i];
      carState.x += p.tz * sgn * push;
      carState.z -= p.tx * sgn * push;
      carState.v *= (1 - 1.5 * dt);
    }
  } else {
    carState.v *= (1 - 3 * dt);
  }

  const fx = Math.sin(carState.h), fz = Math.cos(carState.h);
  carState.x += fx * carState.v * dt;
  carState.z += fz * carState.v * dt;
  carRoot.position.set(carState.x, 0, carState.z);
  carRoot.rotation.y = carState.h + Math.PI;
  carState.spin += (carState.v / (0.34)) * dt;
  for (const w of wheels) {
    w.rotation.x = -carState.spin;
    if (/front/i.test(w.name)) w.rotation.y = carState.steer * 0.42;
  }
  shadow.position.set(0, 0.03, 0);

  // lap progress
  if (drive) {
    S.lapT += dt * 1000;
    S.total += dt * 1000;
    const s = loc.s, prev = carState.sPrev == null ? s : carState.sPrev;
    const L = totalLen;
    if (prev > L * 0.75 && s < L * 0.25) {          // crossed the line forwards
      const lapMs = S.lapT;
      S.lastLap = lapMs;
      if (S.best == null || lapMs < S.best) {
        S.best = lapMs;
        try { localStorage.setItem('race_best_v1', JSON.stringify(lapMs)); } catch (e) { }
      }
      S.lap++;
      S.lapT = 0;
      if (S.lap > S.laps) finishRace();
    } else if (prev < L * 0.25 && s > L * 0.75 && S.lap > 1) {
      S.lap--;                                       // reversed over the line
    }
    carState.sPrev = s;
  }

  if (!window.__freeCam) placeCamera(false);
  updateHud();
}

function finishRace() {
  S.phase = 'done';
  carState.v = 0;
  $('res_total').textContent = fmt(S.total);
  $('res_best').textContent = fmt(S.best);
  $('result').classList.remove('hide');
}

function updateHud() {
  $('lap').textContent = 'اللفة ' + Math.min(S.lap, S.laps) + '/' + S.laps;
  $('time').textContent = fmt(S.lapT);
  $('best').textContent = 'أفضل ' + fmt(S.best);
  const kmh = Math.round(Math.abs(carState.v) * 22);
  $('speed').textContent = kmh + ' كم/س';
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { S.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; $('fpsbox').textContent = S.fps + ' fps'; }
  if (S.phase !== 'load') update(dt);
  renderer.render(scene, cam);
  requestAnimationFrame(frame);
}

function startRace() {
  resetCar();
  S.phase = 'count';
  S.countdown = 3;
  S.cdT = 0;
  S.lap = 1;
  S.total = 0;
  S.lapT = 0;
  carState.sPrev = null;
  $('menu').classList.add('hide');
  $('result').classList.add('hide');
  $('hud').classList.remove('hide');
  $('count').classList.remove('hide');
  $('count').textContent = '3';
}

$('start').addEventListener('click', startRace);
$('retry').addEventListener('click', startRace);

window.__g = {
  S, car: carState, cam, renderer, scene, input, startRace, resetCar, centreline, totalLen, tiles,
  get fps() { return S.fps; },
  drive: (o) => Object.assign(input, o),
  loc: () => locate(carState.x, carState.z, null),
};

resize();
requestAnimationFrame(frame);
build().catch((e) => {
  $('loading').textContent = 'تعذّر تحميل اللعبة: ' + (e && e.message ? e.message : e);
  window.__err = String(e && e.stack || e);
});

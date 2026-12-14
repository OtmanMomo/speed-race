// مدينة السرعة — city checkpoint run. Kenney City Kit (Roads) + Car Kit (both CC0).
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
const RS = 0.8;
const SKY = 0xa8cbe4;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 45, 120);
const cam = new THREE.PerspectiveCamera(62, 1, 0.1, 400);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6d7f6a, 1.3));
const sun = new THREE.DirectionalLight(0xffffff, 1.0);
sun.position.set(24, 40, 16);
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

// ---------------- loading
function loaderFor(palette) {
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier((u) => (u && u.indexOf('colormap') >= 0 ? palette : u));
  return new GLTFLoader(mgr);
}
const cityLoader = loaderFor(MODELS.__citymap);   // Kenney city kit palette
const carLoader = loaderFor(MODELS.__colormap);   // Kenney car kit palette
const loadModel = (name) => new Promise((res, rej) => {
  const l = name === 'race' ? carLoader : cityLoader;
  l.parse(b64ToBuf(MODELS[name]), '', res, rej);
});
const UP = new THREE.Vector3(0, 1, 0);

// bake a model into one geometry: keeps uv + texture when the kit uses a palette texture
function bake(root, keepMap) {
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
  merged.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); // centred, base at 0
  merged.computeBoundingSphere();
  return { geo: merged, map };
}

// ---------------- city layout
const S = 2.5;                       // world units per road tile
const GRID = 4;                      // tiles between street centres
const CROSS = [0, 4, 8, 12, 16];     // street lines in tile coords
const world = (t) => (t - 8) * S;    // tile coord -> world coord, district centred on the origin

const road = [];    // {model, x, z, rot}  (x,z in world units)
const props = [];
const addRoad = (model, tx, tz, rot) => road.push({ model, x: world(tx), z: world(tz), rot: rot || 0 });
const addProp = (model, tx, tz, rot, scale) => props.push({ model, x: world(tx), z: world(tz), rot: rot || 0, scale: scale || 1 });

for (const line of CROSS) {
  for (let i = 0; i < CROSS.length - 1; i++) {
    for (let k = 1; k < GRID; k++) {
      const t = CROSS[i] + k;
      addRoad('road-straight', t, line, 0);              // street running along x
      addRoad('road-straight', line, t, Math.PI / 2);    // street running along z
    }
  }
}
for (const x of CROSS) for (const z of CROSS) addRoad('road-crossroad', x, z, 0);

// street furniture on the corners of each block
for (const x of CROSS) {
  for (const z of CROSS) {
    if ((x + z) % 8 === 0) addProp('light-square', x + 0.62, z + 0.62, Math.PI * 0.25, 1);
    else addProp('electricity-pole', x - 0.7, z - 0.7, 0, 1);
  }
}
for (let i = 0; i < CROSS.length - 1; i++) {
  for (let j = 0; j < CROSS.length - 1; j++) {
    const bx = CROSS[i] + 1.4, bz = CROSS[j] + 1.4;
    addProp('dumpster', bx, bz + 1.2, 0.4, 1);
    addProp('construction-fence', bx + 0.9, bz + 1.35, Math.PI / 2, 1);
  }
}

// ---------------- checkpoints (tile coords, driven in order)
const GATES = [
  [8, 16], [16, 16], [16, 8], [16, 0], [8, 0], [0, 0],
].map(([tx, tz]) => ({ x: world(tx), z: world(tz) }));

// ---------------- car + state
const carRoot = new THREE.Group();
scene.add(carRoot);
const CAR_SCALE = 0.46;
const VMAX = 9.0, VMAX_OFF = 3.4, ACCEL = 5.5, BRAKE = 9.0, REV = 2.6, DRAG = 1.1;
const carState = { x: 0, z: 0, h: 0, v: 0, steer: 0, spin: 0 };
let wheels = [];
let shadow;

const S_ = {
  phase: 'load',           // load | menu | count | race | done
  gate: 0, gates: GATES.length,
  t: 0, best: null, countdown: 3, cdT: 0, fps: 0, started: false,
};
try { S_.best = JSON.parse(localStorage.getItem('city_best_v1') || 'null'); } catch (e) { S_.best = null; }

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

// ---------------- build
let gateMeshes = [];
let blocks = [];
const START = { x: world(0), z: world(16), h: Math.PI / 2 };   // facing +x

async function build() {
  const cityNames = ['road-straight', 'road-crossroad', 'light-square', 'dumpster',
    'construction-fence', 'electricity-pole'];
  const loaded = {};
  const [carGltf] = await Promise.all([
    loadModel('race'),
    ...cityNames.map((n) => loadModel(n).then((g) => { loaded[n] = bake(g.scene, true); })),
  ]);

  // ground
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshLambertMaterial({ color: 0x4a6b52 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.03;
  scene.add(ground);

  // every city piece shares the kit's palette texture, so bake all placements into one mesh
  const geos = [];
  const place = (list, scaleY) => {
    for (const p of list) {
      const src = loaded[p.model];
      const g = src.geo.clone();
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromAxisAngle(UP, p.rot);
      m.compose(new THREE.Vector3(p.x, 0, p.z), q, new THREE.Vector3(S * (p.scale || 1), S * (p.scale || 1), S * (p.scale || 1)));
      g.applyMatrix4(m);
      geos.push(g);
    }
  };
  place(road);
  place(props);
  const cityGeo = mergeGeometries(geos, false);
  const cityMat = new THREE.MeshLambertMaterial({ map: loaded['road-straight'].map, vertexColors: true });
  const cityMesh = new THREE.Mesh(cityGeo, cityMat);
  cityMesh.frustumCulled = false;
  scene.add(cityMesh);

  // buildings: one instanced box mesh, per-instance colour
  blocks = [];
  const PALETTE = [0xd8cfc0, 0xc2b6a3, 0xb0a89a, 0xa8785f, 0x8f9aa3, 0xcfc0a0, 0x9aa78c];
  for (let i = 0; i < CROSS.length - 1; i++) {
    for (let j = 0; j < CROSS.length - 1; j++) {
      const cx = CROSS[i] + GRID / 2, cz = CROSS[j] + GRID / 2;   // block centre in tiles
      const n = 1 + ((i * 3 + j) % 2);
      for (let k = 0; k < n; k++) {
        const ox = n === 1 ? 0 : (k === 0 ? -0.75 : 0.75);
        const oz = ((i + j + k) % 2 ? -0.55 : 0.55);
        const w = 1.5 + ((i + j + k) % 3) * 0.35;
        const d = 1.5 + ((i * j + k) % 3) * 0.35;
        const hgt = 1.6 + ((i * 5 + j * 3 + k * 7) % 6) * 0.75;
        blocks.push({
          x: world(cx + ox), z: world(cz + oz), w: w * S, d: d * S, h: hgt * S,
          c: PALETTE[(i * 3 + j * 5 + k) % PALETTE.length],
        });
      }
    }
  }
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const bMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const bMesh = new THREE.InstancedMesh(boxGeo, bMat, blocks.length);
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), col = new THREE.Color();
  blocks.forEach((b, i) => {
    m4.compose(new THREE.Vector3(b.x, 0, b.z), qq, new THREE.Vector3(b.w, b.h, b.d));
    bMesh.setMatrixAt(i, m4);
    bMesh.setColorAt(i, col.setHex(b.c));
  });
  bMesh.instanceMatrix.needsUpdate = true;
  if (bMesh.instanceColor) bMesh.instanceColor.needsUpdate = true;
  bMesh.frustumCulled = false;
  scene.add(bMesh);

  // checkpoint gates: two posts and a beam, colour tells you the state
  const postGeo = new THREE.BoxGeometry(0.22, 2.6, 0.22);
  const beamGeo = new THREE.BoxGeometry(3.0, 0.28, 0.22);
  GATES.forEach((g, i) => {
    const grp = new THREE.Group();
    const mat = new THREE.MeshLambertMaterial({ color: 0x2f7de0 });
    const a = new THREE.Mesh(postGeo, mat); a.position.set(-1.4, 1.3, 0);
    const b = new THREE.Mesh(postGeo, mat); b.position.set(1.4, 1.3, 0);
    const c = new THREE.Mesh(beamGeo, mat); c.position.set(0, 2.5, 0);
    grp.add(a, b, c);
    grp.position.set(g.x, 0, g.z);
    // face along the street: alternate orientation
    grp.rotation.y = (i % 2 === 0) ? Math.PI / 2 : 0;
    grp.userData.mat = mat;
    scene.add(grp);
    gateMeshes.push(grp);
  });
  paintGates();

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

  shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 16),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  carRoot.add(shadow);

  resetCar();
  S_.phase = 'menu';
  $('loading').classList.add('hide');
  $('menu').classList.remove('hide');
  $('menu_best').textContent = fmt(S_.best);
}

function paintGates() {
  gateMeshes.forEach((g, i) => {
    const m = g.userData.mat;
    if (i < S_.gate) m.color.setHex(0x2f9e57);          // passed
    else if (i === S_.gate) m.color.setHex(0xf0c419);    // next one, yellow
    else m.color.setHex(0x2f7de0);                       // later
    g.scale.setScalar(i === S_.gate ? 1.0 : 0.85);
  });
}

function resetCar() {
  carState.x = START.x; carState.z = START.z; carState.h = START.h;
  carState.v = 0; carState.steer = 0;
  carRoot.position.set(carState.x, 0, carState.z);
  carRoot.rotation.y = carState.h + Math.PI;
  placeCamera(true);
}

// how far along the car->camera line a building wall first gets in the way (1 = clear)
function wallHit(px, pz) {
  const x0 = carState.x, z0 = carState.z;
  const dx = px - x0, dz = pz - z0;
  let best = 1;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const minx = b.x - b.w / 2 - 0.4, maxx = b.x + b.w / 2 + 0.4;
    const minz = b.z - b.d / 2 - 0.4, maxz = b.z + b.d / 2 + 0.4;
    let t0 = 0, t1 = 1, miss = false;
    // slab test on the 2D segment (buildings are all taller than the camera)
    for (let a = 0; a < 2; a++) {
      const p = a ? z0 : x0, d = a ? dz : dx;
      const mn = a ? minz : minx, mx = a ? maxz : maxx;
      if (Math.abs(d) < 1e-6) { if (p < mn || p > mx) { miss = true; break; } continue; }
      let ta = (mn - p) / d, tb = (mx - p) / d;
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) { miss = true; break; }
    }
    if (!miss && t0 < best) best = t0;
  }
  return best;
}

const CAM_D = 6.0, CAM_H = 2.95, CAM_AIM = 4.8, CAM_AIM_Y = 0.78, CAM_MIN = 2.4;
const _camTarget = new THREE.Vector3();
function placeCamera(snap) {
  const fx = Math.sin(carState.h), fz = Math.cos(carState.h);
  const hit = wallHit(carState.x - fx * CAM_D, carState.z - fz * CAM_D);
  let d = CAM_D * hit - 0.45;
  if (d > CAM_D) d = CAM_D;
  let py = CAM_H;
  if (d < CAM_MIN) d = CAM_MIN;
  const px = carState.x - fx * d, pz = carState.z - fz * d;
  // shrink the whole rig with the distance so the framing (and the car's place in it) stays the same
  const s = d / CAM_D;
  py = CAM_H * s;
  if (snap) cam.position.set(px, py, pz);
  else {
    const k = d < CAM_D - 0.01 ? 0.45 : 0.16;     // pull in fast, ease back out
    cam.position.lerp(_camTarget.set(px, py, pz), k);
  }
  const aimD = CAM_AIM * s;
  cam.lookAt(carState.x + fx * aimD, CAM_AIM_Y * s, carState.z + fz * aimD);
}

// ---------------- loop
let last = performance.now();
let fpsAcc = 0, fpsN = 0;

function update(dt) {
  if (S_.phase === 'count') {
    S_.cdT += dt;
    if (S_.cdT > 1) {
      S_.cdT = 0; S_.countdown--;
      if (S_.countdown <= 0) { S_.phase = 'race'; S_.t = 0; S_.started = false; }
    }
    $('count').textContent = S_.countdown > 0 ? String(S_.countdown) : 'انطلق!';
    if (S_.countdown <= 0) setTimeout(() => { if (S_.phase === 'race') $('count').classList.add('hide'); }, 550);
  }

  const drive = S_.phase === 'race';
  if (drive) {
    if (input.gas) carState.v += ACCEL * dt;
    else if (input.brake) carState.v -= BRAKE * dt;
    else carState.v -= DRAG * dt * (carState.v > 0 ? 1 : 0);
    if (input.brake && carState.v <= 0.02) carState.v = Math.max(carState.v - REV * dt, -2.4);
    carState.v = Math.max(-2.4, Math.min(VMAX, carState.v));
    if (Math.abs(carState.v) < 0.004) carState.v = 0;

    const sp = Math.abs(carState.v) / VMAX;
    const rate = 2.6 * (0.42 + 0.58 * (1 - Math.min(1, sp) * 0.7));
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    carState.steer += (steer - carState.steer) * Math.min(1, dt * 12);
    carState.h += carState.steer * rate * dt * (carState.v < -0.05 ? -1 : 1);
    if (Math.abs(carState.v) > 0.1) S_.started = true;
    if (S_.started) S_.t += dt * 1000;
  } else {
    carState.v *= (1 - 3 * dt);
  }

  const fx = Math.sin(carState.h), fz = Math.cos(carState.h);
  carState.x += fx * carState.v * dt;
  carState.z += fz * carState.v * dt;

  // buildings are solid: push out along the shallower axis and scrub speed
  const CR = 0.75;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const hw = b.w / 2 + CR, hd = b.d / 2 + CR;
    const dx = carState.x - b.x, dz = carState.z - b.z;
    if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
      const ox = hw - Math.abs(dx), oz = hd - Math.abs(dz);
      if (ox < oz) carState.x = b.x + Math.sign(dx || 1) * hw;
      else carState.z = b.z + Math.sign(dz || 1) * hd;
      carState.v *= 0.25;
    }
  }
  carRoot.position.set(carState.x, 0, carState.z);
  carRoot.rotation.y = carState.h + Math.PI;
  carState.spin += (carState.v / 0.34) * dt;
  for (const w of wheels) {
    w.rotation.x = -carState.spin;
    if (/front/i.test(w.name)) w.rotation.y = carState.steer * 0.42;
  }
  shadow.position.set(0, 0.03, 0);

  // checkpoints, in order
  if (drive && S_.gate < GATES.length) {
    const g = GATES[S_.gate];
    if (Math.hypot(carState.x - g.x, carState.z - g.z) < 3.4) {
      S_.gate++;
      paintGates();
      if (S_.gate >= GATES.length) finishRun();
    }
  }

  if (!window.__freeCam) placeCamera(false);
  updateHud();
}

function finishRun() {
  S_.phase = 'done';
  carState.v = 0;
  const t = S_.t;
  if (S_.best == null || t < S_.best) {
    S_.best = t;
    try { localStorage.setItem('city_best_v1', JSON.stringify(t)); } catch (e) { }
  }
  $('res_total').textContent = fmt(t);
  $('res_best').textContent = fmt(S_.best);
  $('result').classList.remove('hide');
}

function updateHud() {
  $('lap').textContent = 'البوابة ' + Math.min(S_.gate + (S_.phase === 'done' ? 0 : 1), GATES.length) + '/' + GATES.length;
  $('time').textContent = fmt(S_.t);
  $('best').textContent = 'أفضل ' + fmt(S_.best);
  $('speed').textContent = Math.round(Math.abs(carState.v) * 14) + ' كم/س';
  const g = GATES[Math.min(S_.gate, GATES.length - 1)];
  const ang = Math.atan2(g.x - carState.x, g.z - carState.z) - carState.h;
  const arrow = $('arrow');
  if (arrow) arrow.style.transform = 'rotate(' + (-ang * 180 / Math.PI).toFixed(0) + 'deg)';
}

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  fpsAcc += dt; fpsN++;
  if (fpsAcc > 0.5) { S_.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; $('fpsbox').textContent = S_.fps + ' fps'; }
  if (S_.phase !== 'load') update(dt);
  renderer.render(scene, cam);
  requestAnimationFrame(frame);
}

function startRun() {
  S_.gate = 0;
  S_.t = 0;
  S_.started = false;
  S_.phase = 'count';
  S_.countdown = 3;
  S_.cdT = 0;
  resetCar();
  paintGates();
  $('menu').classList.add('hide');
  $('result').classList.add('hide');
  $('hud').classList.remove('hide');
  $('count').classList.remove('hide');
  $('count').textContent = '3';
}

$('start').addEventListener('click', startRun);
$('retry').addEventListener('click', startRun);

window.__g = {
  S: S_, car: carState, blocks: () => blocks, cam, renderer, scene, input, startRun, resetCar, gates: GATES, road, props,
  get fps() { return S_.fps; },
};

resize();
requestAnimationFrame(frame);
build().catch((e) => {
  $('loading').textContent = 'تعذّر تحميل اللعبة: ' + (e && e.message ? e.message : e);
  window.__err = String((e && e.stack) || e);
});

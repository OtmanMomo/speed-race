import puppeteer from 'puppeteer-core';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const out = '/tmp/g4/out';
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/favicon')) { res.writeHead(204); return res.end(); }
  const f = path.join(out, req.url === '/' ? 'standalone.html' : req.url.split('?')[0]);
  try { const b = fs.readFileSync(f); res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/javascript' }); res.end(b); }
  catch { res.writeHead(404); res.end('x'); }
});
await new Promise(r => srv.listen(8199, r));
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errs = [];
p.on('pageerror', e => errs.push(e.message.slice(0, 200)));
await p.goto('http://localhost:8199/', { waitUntil: 'load' });
await p.waitForFunction('window.__g && window.__g.S.phase==="menu" || window.__err', { timeout: 35000 }).catch(() => { });
console.log('boot', JSON.stringify(await p.evaluate(() => ({ phase: window.__g && window.__g.S.phase, err: window.__err || null, blocks: window.__g ? window.__g.blocks().length : 0 }))));

await p.evaluate(() => {
  const g = window.__g;
  window.__probe = () => {
    const c = g.car, cam = g.cam;
    const v = [c.x, 0.35, c.z];
    const m = cam.matrixWorldInverse.elements, pr = cam.projectionMatrix.elements;
    const ap = (M, x, y, z) => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14], M[3] * x + M[7] * y + M[11] * z + M[15]];
    const q = ap(pr, ...ap(m, ...v));
    const nx = q[0] / q[3], ny = q[1] / q[3];
    let inWall = 0;
    for (const bl of g.blocks()) {
      if (Math.abs(cam.position.x - bl.x) < bl.w / 2 && Math.abs(cam.position.z - bl.z) < bl.d / 2 && cam.position.y < bl.h) inWall++;
    }
    return { sx: Math.round((nx + 1) / 2 * 390), sy: Math.round((1 - ny) / 2 * 844), ndcZ: +q[2] / q[3], inWall, d: +Math.hypot(cam.position.x - c.x, cam.position.z - c.z).toFixed(2), gate: g.S.gate, t: Math.round(g.S.t), fps: g.fps };
  };
  window.__g.startRun();
  window.__ap = setInterval(() => {
    const c = g.car;
    const t = g.gates[Math.min(g.S.gate, g.gates.length - 1)];
    const want = Math.atan2(t.x - c.x, t.z - c.z);
    let d = want - c.h;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    g.input.left = d > 0.05; g.input.right = d < -0.05;
    g.input.gas = Math.abs(d) < 0.8;
    g.input.brake = Math.abs(d) > 1.1 && Math.abs(c.v) > 4;
  }, 30);
});
const probes = [];
let shots = 0;
for (let i = 0; i < 34; i++) {
  await new Promise(r => setTimeout(r, 700));
  const st = await p.evaluate(() => window.__probe());
  probes.push(st);
  if (i === 6 || i === 14 || i === 22) { await p.screenshot({ path: `/tmp/g4/v${shots}.png` }); shots++; }
  if (st.t > 16000) break;
}
const bad = probes.filter(s => s.sx < 60 || s.sx > 330 || s.sy < 200 || s.sy > 780 || s.inWall > 0);
const final = await p.evaluate(() => ({ phase: window.__g.S.phase, gate: window.__g.S.gate, t: Math.round(window.__g.S.t), best: window.__g.S.best && Math.round(window.__g.S.best), fps: window.__g.fps }));
console.log('probes', probes.length, 'bad', bad.length, JSON.stringify(bad.slice(0, 6)));
console.log('sy range', Math.min(...probes.map(s => s.sy)), Math.max(...probes.map(s => s.sy)), 'inWallMax', Math.max(...probes.map(s => s.inWall)), 'dmin', Math.min(...probes.map(s => s.d)));
console.log('final', JSON.stringify(final), 'errs', JSON.stringify(errs.slice(0, 3)));
await p.screenshot({ path: '/tmp/g4/v_end.png' });
await b.close(); srv.close();

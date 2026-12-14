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
await p.evaluate(() => {
  const g = window.__g;
  g.startRun();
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
    return { sx: Math.round((nx + 1) / 2 * 390), sy: Math.round((1 - ny) / 2 * 844), inWall, d: +Math.hypot(cam.position.x - c.x, cam.position.z - c.z).toFixed(2) };
  };
});
// park the car at several tight spots and sweep the heading, waiting for the camera to settle
const spots = [[0, 16], [10, 10], [20, 20], [0, 0], [20, 0], [10, 20]];
const rows = [];
for (const [tx, tz] of spots) {
  for (let k = 0; k < 8; k++) {
    await p.evaluate(([tx, tz, k]) => {
      const g = window.__g;
      g.input.gas = g.input.brake = g.input.left = g.input.right = false;
      g.car.x = tx * 2.5 + 0.1; g.car.z = tz * 2.5 + 0.1; g.car.v = 0;
      g.car.h = k * Math.PI / 4;
    }, [tx, tz, k]);
    await new Promise(r => setTimeout(r, 260));
    const st = await p.evaluate(() => window.__probe());
    rows.push({ tx, tz, k, ...st });
    if (st.inWall || st.sx < 60 || st.sx > 330 || st.sy < 200 || st.sy > 800) {
      await p.screenshot({ path: `/tmp/g4/w_${tx}_${tz}_${k}.png` });
    }
  }
}
const bad = rows.filter(r => r.inWall > 0 || r.sx < 60 || r.sx > 330 || r.sy < 200 || r.sy > 800);
console.log('cases', rows.length, 'bad', bad.length, JSON.stringify(bad.slice(0, 8)));
console.log('dmin', Math.min(...rows.map(r => r.d)), 'sy', Math.min(...rows.map(r => r.sy)), Math.max(...rows.map(r => r.sy)));
console.log('errs', JSON.stringify(errs.slice(0, 3)));
await b.close(); srv.close();

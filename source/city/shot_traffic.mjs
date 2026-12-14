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
await p.evaluate(() => { window.__g.startRun(); });
const rows = [];
for (let i = 0; i < 20; i++) {
  await new Promise(r => setTimeout(r, 800));
  const st = await p.evaluate(() => {
    const g = window.__g;
    const ST = [-20, -10, 0, 10, 20];
    return {
      t: Math.round(g.S.t), phase: g.S.phase, fps: g.fps,
      cars: g.traffic.map(t => {
        const dx = Math.min(...ST.map(s => Math.abs(t.x - s)));
        const dz = Math.min(...ST.map(s => Math.abs(t.z - s)));
        return { x: +t.x.toFixed(1), z: +t.z.toFixed(1), off: +Math.min(dx, dz).toFixed(2), still: +t.still.toFixed(1) };
      }),
    };
  });
  rows.push(st);
  if (st.t > 12000) break;
}
const last = rows[rows.length - 1];
const maxOff = Math.max(...rows.flatMap(r => r.cars.map(c => c.off)));
console.log('frames', rows.length, 'maxOffStreet', maxOff.toFixed(2), 'fps', last.fps, 'phase', last.phase, 'gate?', await p.evaluate(() => window.__g.S.gate));
console.log('last cars', JSON.stringify(last.cars));
console.log('errs', JSON.stringify(errs.slice(0, 3)));
await p.screenshot({ path: '/tmp/g4/t_view.png' });
await b.close(); srv.close();

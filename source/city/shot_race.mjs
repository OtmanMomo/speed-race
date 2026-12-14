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
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const errs = [];
p.on('pageerror', e => errs.push(e.message.slice(0, 200)));
p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 140)); });
await p.goto('http://localhost:8199/', { waitUntil: 'load' });
await p.waitForFunction('window.__g && window.__g.S.phase==="menu" || window.__err', { timeout: 35000 }).catch(() => { });
console.log('boot', JSON.stringify(await p.evaluate(() => ({
  phase: window.__g && window.__g.S.phase, err: window.__err || null,
  rivals: window.__g ? window.__g.rivals.length : 0, map: !!(window.__g && window.__g.map.base),
  sndBtn: !!document.getElementById('snd'), posPill: document.getElementById('pos') && document.getElementById('pos').textContent,
}))));

// a real touch to unlock audio, then start
await p.tap('#start').catch(() => p.click('#start'));
await new Promise(r => setTimeout(r, 1200));
await p.evaluate(() => {
  const g = window.__g;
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
const rows = [];
for (let i = 0; i < 26; i++) {
  await new Promise(r => setTimeout(r, 800));
  const st = await p.evaluate(() => {
    const g = window.__g;
    const cv = document.getElementById('map');
    const ctx = cv.getContext('2d');
    const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let lit = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 0) lit++;
    return {
      t: Math.round(g.S.t), gate: g.S.gate, phase: g.S.phase, fps: g.fps,
      aud: g.aud.ready, audState: g.aud.ctx ? g.aud.ctx.state : null,
      rivals: g.rivals.map(r => ({ gate: r.gate, done: !!r.done, x: +r.x.toFixed(1) })),
      pos: document.getElementById('pos').textContent, mapLit: lit,
    };
  });
  rows.push(st);
  if (i === 8) await p.screenshot({ path: '/tmp/g4/r_mid.png' });
  if (st.phase === 'done') break;
}
const last = rows[rows.length - 1];
console.log('samples', rows.length, 'mapLitMin', Math.min(...rows.map(r => r.mapLit)));
console.log('rival gates', JSON.stringify(rows.filter((r, i) => i % 5 === 0).map(r => r.rivals.map(x => x.gate))));
console.log('pos values', JSON.stringify([...new Set(rows.map(r => r.pos))]));
console.log('audio', JSON.stringify({ ready: last.aud, state: last.audState }), 'fps', last.fps, 'phase', last.phase, 'gate', last.gate, 't', last.t);
console.log('errs', JSON.stringify(errs.slice(0, 4)));
await p.screenshot({ path: '/tmp/g4/r_end.png' });
await b.close(); srv.close();

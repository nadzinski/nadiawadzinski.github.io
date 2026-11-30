// Local photo crop tool (dev server only, mounted by integration.mjs at /__crop).
// The source photo and last crop live in .astro/crop/ (gitignored); Save writes
// src/assets/avatar.jpg, which the site uses for the header photo.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

export function cropTool(ROOT, logger) {
  const DIR = resolve(ROOT, '.astro/crop');
  const SOURCE = resolve(DIR, 'source.jpg');
  const STATE = resolve(DIR, 'state.json');
  const AVATAR = resolve(ROOT, 'src/assets/avatar.jpg');

  const body = (req) => new Promise((ok, fail) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > 40_000_000) req.destroy(); else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });
  const json = (res, status, obj) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };

  /** /__edit/crop/* API. Returns true if it handled the request. */
  async function api(url, req, res) {
    if (url.pathname === '/crop/source' && req.method === 'GET') {
      try { const buf = await readFile(SOURCE); res.setHeader('Content-Type', 'image/jpeg'); res.setHeader('Cache-Control', 'no-store'); res.end(buf); }
      catch { json(res, 404, { error: 'no source photo yet' }); }
      return true;
    }
    if (url.pathname === '/crop/source' && req.method === 'POST') {
      const input = await body(req);
      await mkdir(DIR, { recursive: true });
      // .rotate() applies the phone's EXIF orientation so pixels match what you see.
      const info = await sharp(input).rotate().jpeg({ quality: 95 }).toFile(SOURCE);
      await writeFile(STATE, JSON.stringify({}), 'utf8');
      logger.info(`crop: new source photo ${info.width}×${info.height}`);
      json(res, 200, { width: info.width, height: info.height });
      return true;
    }
    if (url.pathname === '/crop/state' && req.method === 'GET') {
      let state = {};
      try { state = JSON.parse(await readFile(STATE, 'utf8')); } catch {}
      json(res, 200, state);
      return true;
    }
    if (url.pathname === '/crop/save' && req.method === 'POST') {
      const { x, y, size } = JSON.parse((await body(req)).toString('utf8'));
      const meta = await sharp(SOURCE).metadata();
      const s = Math.round(Math.min(size, meta.width, meta.height));
      const left = Math.round(Math.max(0, Math.min(x, meta.width - s)));
      const top = Math.round(Math.max(0, Math.min(y, meta.height - s)));
      await sharp(SOURCE).extract({ left, top, width: s, height: s }).resize(800, 800).jpeg({ quality: 88 }).toFile(AVATAR);
      await writeFile(STATE, JSON.stringify({ x: left, y: top, size: s }), 'utf8');
      logger.info(`crop: saved src/assets/avatar.jpg from ${s}px square at ${left},${top}`);
      json(res, 200, { x: left, y: top, size: s });
      return true;
    }
    return false;
  }

  function page(res) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(PAGE);
  }

  return { api, page };
}

const PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Crop photo · local</title>
<link href="https://fonts.googleapis.com/css2?family=PT+Serif:wght@400;700&family=Red+Hat+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
  :root { --bg: #f6f6f3; --ink: #1c1c1a; --soft: #4b4b46; --mute: #76766f; --rule: #dcdad3; --accent: #353b9e; --uline: #bdbfd8; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 14px/1.5 "Red Hat Mono", ui-monospace, monospace; }
  .wrap { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 28px; padding: 24px; max-width: 1300px; margin: 0 auto; }
  h1 { font: 700 18px/1.3 "PT Serif", Georgia, serif; margin: 0 0 4px; }
  .sub { color: var(--mute); margin: 0 0 16px; font-size: 12.5px; }
  .stage { position: relative; display: inline-block; user-select: none; touch-action: none; line-height: 0; }
  .stage img { display: block; max-width: 100%; max-height: calc(100vh - 140px); }
  .shade { position: absolute; inset: 0; pointer-events: none; }
  .box { position: absolute; border: 1px solid #fff; box-shadow: 0 0 0 1px rgb(0 0 0 / .4); cursor: move; }
  .box::after { content: ""; position: absolute; inset: 0; border-radius: 50%; box-shadow: 0 0 0 1px rgb(255 255 255 / .9); pointer-events: none; }
  .handle { position: absolute; width: 16px; height: 16px; background: #fff; border: 1px solid #333; border-radius: 50%; }
  .handle[data-h="se"] { right: -8px; bottom: -8px; cursor: nwse-resize; } .handle[data-h="nw"] { left: -8px; top: -8px; cursor: nwse-resize; }
  .handle[data-h="ne"] { right: -8px; top: -8px; cursor: nesw-resize; } .handle[data-h="sw"] { left: -8px; bottom: -8px; cursor: nesw-resize; }
  .side { display: grid; gap: 18px; align-content: start; }
  .card { border: 1px solid var(--rule); background: #fff; padding: 14px; }
  .label { font-size: 11.5px; color: var(--mute); margin: 0 0 10px; text-transform: uppercase; letter-spacing: .06em; }
  .head { display: grid; grid-template-columns: 112px 1fr; gap: 20px; align-items: center; background: var(--bg); padding: 16px; }
  .head canvas { width: 112px; height: 112px; border-radius: 50%; display: block; }
  .name { font: 700 21px/1.3 "PT Serif", Georgia, serif; margin: 0; }
  .desc { font-size: 13px; color: var(--soft); margin: 4px 0 10px; }
  .links { font-size: 13px; color: var(--soft); display: flex; gap: 14px; }
  .links span { text-decoration: underline; text-decoration-color: var(--uline); text-underline-offset: 3px; }
  .bar { display: flex; align-items: center; gap: 12px; background: var(--bg); padding: 12px 16px; font-size: 13px; }
  .bar canvas { width: 36px; height: 36px; border-radius: 50%; }
  .big canvas { width: 220px; height: 220px; border-radius: 50%; display: block; margin: 0 auto; }
  input[type=range] { width: 100%; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  button, .file { font: 500 13px/1 "Red Hat Mono", monospace; border: 1px solid var(--rule); background: #fff; color: var(--ink); padding: 8px 12px; border-radius: 2px; cursor: pointer; }
  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .file input { display: none; }
  .status { color: var(--accent); min-height: 1.5em; font-size: 12.5px; }
  .nums { color: var(--mute); font-size: 12px; }
  a { color: var(--soft); }
  @media (max-width: 900px) { .wrap { grid-template-columns: 1fr; } }
</style></head>
<body>
<div class="wrap">
  <div>
    <h1>Crop photo</h1>
    <p class="sub">Drag the square to move it, drag a corner to resize, scroll or use the slider to zoom, arrow keys to nudge (Shift for bigger steps). The circle is what shows on the site.</p>
    <div class="stage" id="stage"><img id="img" alt="Source photo"><canvas class="shade" id="shade"></canvas><div class="box" id="box" tabindex="0" aria-label="Crop area">
      <span class="handle" data-h="nw"></span><span class="handle" data-h="ne"></span><span class="handle" data-h="sw"></span><span class="handle" data-h="se"></span></div></div>
  </div>
  <div class="side">
    <div class="card"><p class="label">Homepage header</p>
      <div class="head"><canvas id="p112" width="224" height="224"></canvas><div><p class="name">Nadia Wadzinski</p><p class="desc">AI Engineer · Seattle</p><div class="links"><span>Email</span><span>GitHub</span><span>LinkedIn</span></div></div></div></div>
    <div class="card"><p class="label">Post top bar</p><div class="bar"><canvas id="p36" width="72" height="72"></canvas><span>Nadia Wadzinski</span></div></div>
    <div class="card big"><p class="label">Large</p><canvas id="p220" width="440" height="440"></canvas></div>
    <div class="card">
      <p class="label">Zoom</p><input type="range" id="zoom" min="5" max="100" step="0.1" aria-label="Crop size">
      <p class="nums" id="nums"></p>
      <div class="row"><button class="primary" id="save" type="button">Save</button><button id="reset" type="button">Reset to saved</button>
        <label class="file">Load another photo…<input type="file" id="file" accept="image/*"></label></div>
      <p class="status" id="status"></p>
      <p class="nums"><a href="/">← back to the site</a></p>
    </div>
  </div>
</div>
<script>
const H = { 'x-local-edit': '1' };
const img = document.getElementById('img'), box = document.getElementById('box'), shade = document.getElementById('shade');
const zoom = document.getElementById('zoom'), nums = document.getElementById('nums'), status = document.getElementById('status');
const previews = ['p112', 'p36', 'p220'].map((id) => document.getElementById(id));
let W = 0, Hh = 0, crop = { x: 0, y: 0, size: 0 }, saved = null;

const scale = () => img.clientWidth / W;
function clamp() {
  crop.size = Math.max(Math.min(W, Hh) * 0.05, Math.min(crop.size, W, Hh));
  crop.x = Math.max(0, Math.min(crop.x, W - crop.size));
  crop.y = Math.max(0, Math.min(crop.y, Hh - crop.size));
}
function draw() {
  clamp();
  const s = scale();
  Object.assign(box.style, { left: crop.x * s + 'px', top: crop.y * s + 'px', width: crop.size * s + 'px', height: crop.size * s + 'px' });
  shade.width = img.clientWidth; shade.height = img.clientHeight;
  const g = shade.getContext('2d');
  g.fillStyle = 'rgba(20,20,20,.55)'; g.fillRect(0, 0, shade.width, shade.height);
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc((crop.x + crop.size / 2) * s, (crop.y + crop.size / 2) * s, crop.size * s / 2, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'source-over';
  for (const c of previews) { const p = c.getContext('2d'); p.imageSmoothingQuality = 'high'; p.clearRect(0, 0, c.width, c.height); p.drawImage(img, crop.x, crop.y, crop.size, crop.size, 0, 0, c.width, c.height); }
  zoom.value = (crop.size / Math.min(W, Hh) * 100).toFixed(1);
  nums.textContent = 'square ' + Math.round(crop.size) + 'px at x ' + Math.round(crop.x) + ', y ' + Math.round(crop.y) + ' of ' + W + '×' + Hh;
}

// Dragging: move the box, or resize from a corner keeping it square.
let drag = null;
box.addEventListener('pointerdown', (e) => {
  e.preventDefault(); box.setPointerCapture(e.pointerId); box.focus();
  drag = { h: e.target.dataset.h, sx: e.clientX, sy: e.clientY, start: { ...crop } };
});
box.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const s = scale(), dx = (e.clientX - drag.sx) / s, dy = (e.clientY - drag.sy) / s, o = drag.start;
  if (!drag.h) { crop.x = o.x + dx; crop.y = o.y + dy; }
  else {
    const d = drag.h === 'se' ? Math.max(dx, dy) : drag.h === 'nw' ? -Math.min(dx, dy) : drag.h === 'ne' ? Math.max(dx, -dy) : Math.max(-dx, dy);
    crop.size = o.size + d;
    if (drag.h.includes('w')) crop.x = o.x + o.size - crop.size;
    if (drag.h.includes('n')) crop.y = o.y + o.size - crop.size;
  }
  draw();
});
box.addEventListener('pointerup', () => (drag = null));
function zoomTo(size) { const cx = crop.x + crop.size / 2, cy = crop.y + crop.size / 2; crop.size = size; crop.x = cx - size / 2; crop.y = cy - size / 2; draw(); }
document.getElementById('stage').addEventListener('wheel', (e) => { e.preventDefault(); zoomTo(crop.size * (e.deltaY > 0 ? 1.03 : 1 / 1.03)); }, { passive: false });
zoom.addEventListener('input', () => zoomTo(Math.min(W, Hh) * zoom.value / 100));
box.addEventListener('keydown', (e) => {
  const step = (e.shiftKey ? 40 : 4) / scale();
  const m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (m) { e.preventDefault(); crop.x += m[0]; crop.y += m[1]; draw(); }
});
addEventListener('resize', draw);

async function load() {
  status.textContent = 'loading…';
  const st = await (await fetch('/__edit/crop/state', { headers: H })).json();
  img.src = '/__edit/crop/source?t=' + Date.now();
  await img.decode().catch(() => { status.textContent = 'No source photo yet: use "Load another photo…"'; throw 0; });
  W = img.naturalWidth; Hh = img.naturalHeight;
  const def = { size: Math.min(W, Hh), x: (W - Math.min(W, Hh)) / 2, y: 0 };
  saved = st.size ? st : def; crop = { ...saved };
  draw(); status.textContent = '';
}
document.getElementById('reset').addEventListener('click', () => { if (saved) { crop = { ...saved }; draw(); } });
document.getElementById('save').addEventListener('click', async () => {
  status.textContent = 'saving…';
  const r = await fetch('/__edit/crop/save', { method: 'POST', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(crop) });
  if (r.ok) { saved = await r.json(); crop = { ...saved }; draw(); status.textContent = 'Saved to src/assets/avatar.jpg. Reload the site to see it.'; }
  else status.textContent = 'Save failed: ' + (await r.text());
});
document.getElementById('file').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  status.textContent = 'uploading…';
  const r = await fetch('/__edit/crop/source', { method: 'POST', headers: H, body: f });
  if (r.ok) load(); else status.textContent = 'Could not read that image.';
});
load();
</script>
</body></html>`;

// Side-by-side writing view (dev server only): /__write?path=<file>&url=<page>.
// Markdown on the left, the live page on the right. Saving writes the file;
// the page in the preview reloads itself (it is an ordinary dev-server page),
// while this view, which isn't, keeps its place, cursor and undo history.
//
// Moving the cursor scrolls the preview to the matching block and marks it;
// double-clicking a block in the preview puts the cursor on its source.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page a content file appears on, when the caller didn't say. */
export function pageFor(path) {
  const post = path.match(/^src\/content\/writing\/(.+)\.mdx?$/);
  if (post) return `/writing/${post[1]}/`;
  const page = path.match(/^src\/content\/pages\/(.+)\.md$/);
  if (page) return `/${page[1]}/`;
  return '/';
}

export function writePage({ path, url }) {
  const config = JSON.stringify({ path, url }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(path.split('/').pop())} · writing</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Red+Hat+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root { --bg: #f6f6f3; --ink: #1c1c1a; --soft: #4b4b46; --mute: #76766f; --rule: #dcdad3; --faint: #eae9e3;
  --accent: #353b9e; --acclt: #b8bae0; --str: #8a3b6e; --fig: #fbfbf9; --mono: "Red Hat Mono", ui-monospace, Menlo, monospace; }
@media (prefers-color-scheme: dark) { :root { --bg: #14171f; --ink: #e7e9ef; --soft: #b4b9c6; --mute: #8a90a0; --rule: #2b303c;
  --faint: #1d212b; --accent: #9ea8ff; --acclt: #3d4370; --str: #e39ac4; --fig: #191d26; color-scheme: dark; } }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { display: grid; grid-template-rows: auto minmax(0, 1fr); background: var(--bg); color: var(--ink); font: 12px/1.4 var(--mono); }
header { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--rule); }
header .file { color: var(--soft); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
header .status { color: var(--str); white-space: nowrap; }
header .status.ok { color: var(--mute); }
.actions { display: flex; gap: 6px; align-items: center; }
.b { font: 500 12px/1 var(--mono); border: 1px solid var(--rule); background: var(--bg); color: var(--ink); padding: 6px 10px;
  border-radius: 2px; cursor: pointer; text-decoration: none; white-space: nowrap; }
.b:hover { border-color: var(--acclt); }
.b.on, .b.primary { background: var(--accent); border-color: var(--accent); color: var(--bg); }
.b:disabled { opacity: .5; cursor: default; }
main { display: grid; grid-template-columns: var(--split, 44%) 7px minmax(0, 1fr); min-height: 0; }
textarea { display: block; width: 100%; height: 100%; margin: 0; border: 0; outline: 0; resize: none; padding: 22px 26px 50vh;
  background: var(--fig); color: var(--ink); font: 14px/1.7 var(--mono); tab-size: 2; }
.divider { cursor: col-resize; background: var(--faint); border-left: 1px solid var(--rule); border-right: 1px solid var(--rule); }
.divider:hover, .divider.drag { background: var(--acclt); }
.preview { position: relative; min-width: 0; overflow: hidden; display: flex; justify-content: center; background: var(--bg); }
.preview iframe { display: block; width: 100%; height: 100%; border: 0; background: var(--bg); }
.preview.phone { background: var(--faint); padding: 14px 0; }
.preview.phone iframe { width: 390px; border: 1px solid var(--rule); border-radius: 18px; }
main.dragging iframe { pointer-events: none; }
.hint { position: absolute; right: 12px; bottom: 10px; color: var(--mute); background: var(--bg); padding: 4px 7px; border: 1px solid var(--rule);
  border-radius: 2px; pointer-events: none; opacity: 0; transition: opacity .3s; }
.hint.show { opacity: 1; }
@media (max-width: 900px) { main { grid-template-columns: 1fr; grid-template-rows: 50% 0 50%; } .divider { display: none; } }
</style>
</head>
<body>
<header>
  <span class="file" id="file"></span>
  <span class="status ok" id="status"></span>
  <div class="actions">
    <button class="b on" type="button" id="desk" title="Preview at the window's width">Desktop</button>
    <button class="b" type="button" id="phone" title="Preview at phone width (390 px)">Phone</button>
    <a class="b" id="open" target="_blank" rel="noopener">Open page</a>
    <button class="b primary" type="button" id="save" title="⌘⇧F adds a footnote at the cursor">Save ⌘S</button>
  </div>
</header>
<main id="main">
  <textarea id="src" spellcheck="true" aria-label="Markdown source"></textarea>
  <div class="divider" id="divider" title="Drag to resize"></div>
  <div class="preview" id="pane"><iframe id="view" name="side-by-side" title="Preview"></iframe><span class="hint" id="hint">Double-click a block to find it in the source</span></div>
</main>
<script type="module">
import { sourceBlocks, renderedKey, matches } from '/src/editor/blocks.ts';
const { path, url } = ${config};
const H = { 'x-local-edit': '1' };
const $ = (id) => document.getElementById(id);
const ta = $('src'), view = $('view'), status = $('status'), save = $('save'), main = $('main'), pane = $('pane');
$('file').textContent = path;
$('file').title = path;
$('open').href = url;

let disk = '';          // the file as last read from or written to disk
const setStatus = (text, ok = false) => { status.textContent = text; status.classList.toggle('ok', ok); };
const dirty = () => ta.value !== disk;
const paintDirty = () => setStatus(dirty() ? 'unsaved' : 'saved', !dirty());

async function readDisk() {
  const r = await fetch('/__edit/file?path=' + encodeURIComponent(path), { headers: H });
  if (!r.ok) throw new Error(await r.text());
  return r.text();
}

// ── Load, save, and changes made elsewhere ────────────────────────────────
async function load() {
  disk = await readDisk();
  ta.value = disk;
  const saved = sessionStorage.getItem('wr-cursor:' + path);
  if (saved) { const [a, top] = saved.split(':').map(Number); ta.setSelectionRange(a, a); ta.scrollTop = top; }
  paintDirty();
  view.src = url;
  ta.focus({ preventScroll: true });
}

let saving = false;
async function doSave() {
  if (saving) return;
  if (!dirty()) { setStatus('no changes', true); return; }
  saving = true; save.disabled = true; setStatus('saving…');
  try {
    const now = await readDisk();
    if (now !== disk && !confirm(path + ' changed on disk since you opened it. Overwrite those changes?')) { setStatus('not saved: file changed on disk'); return; }
    const text = ta.value;
    const put = (anyway) => fetch('/__edit/file?path=' + encodeURIComponent(path) + anyway, { method: 'PUT', headers: H, body: text });
    let r = await put('');
    if (r.status === 422) { // it would lose a lot (check-save.ts)
      if (!confirm(await r.text() + '\\n\\nSave anyway?')) { setStatus('not saved'); return; }
      r = await put('&anyway');
    }
    if (!r.ok) { setStatus('error: ' + await r.text()); return; }
    disk = text;
    setStatus('saved ' + new Date().toTimeString().slice(0, 5) + ', updating preview…', true);
    expectReload();
  } catch (e) { setStatus('error: ' + e.message); }
  finally { saving = false; save.disabled = false; }
}

// When you come back from another editor (or Claude has edited the file),
// pick up the new text if there's nothing unsaved here.
addEventListener('focus', async () => {
  const now = await readDisk().catch(() => null);
  if (now === null || now === disk) return;
  if (dirty()) { setStatus('changed on disk; saving will ask before overwriting'); return; }
  const a = ta.selectionStart, top = ta.scrollTop;
  disk = now; ta.value = now; ta.setSelectionRange(a, a); ta.scrollTop = top;
  setStatus('reloaded from disk', true);
  expectReload();
});
addEventListener('beforeunload', (e) => { if (dirty()) e.preventDefault(); });
setInterval(() => sessionStorage.setItem('wr-cursor:' + path, ta.selectionStart + ':' + Math.round(ta.scrollTop)), 1000);

// ── Preview ───────────────────────────────────────────────────────────────
// The dev server reloads the preview after a save; if it hasn't within a few
// seconds, reload it here. Keep its scroll position either way.
let reloadTimer = 0, keepScroll = 0;
function expectReload() {
  keepScroll = view.contentWindow?.scrollY ?? 0;
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => view.contentWindow?.location.reload(), 2500);
}
view.addEventListener('load', () => {
  clearTimeout(reloadTimer);
  const win = view.contentWindow, doc = view.contentDocument;
  if (!win || !doc) return;
  if (keepScroll && win.scrollY < 5) win.scrollTo(0, keepScroll);
  keepScroll = 0;
  if (status.textContent.endsWith('updating preview…')) paintDirty();
  const style = doc.createElement('style');
  style.textContent = '.wr-here { outline: 1px solid var(--c-acclt); outline-offset: 7px; border-radius: 1px; } .wr-flash { outline-color: var(--c-accent); }';
  doc.head.append(style);
  doc.addEventListener('dblclick', (e) => fromPreview(e.target));
  doc.addEventListener('keydown', saveKey);
  current = null;
  follow(false);
  const hint = $('hint');
  if (!sessionStorage.getItem('wr-hinted')) { hint.classList.add('show'); setTimeout(() => hint.classList.remove('show'), 4000); sessionStorage.setItem('wr-hinted', '1'); }
});

// ── Matching source blocks to rendered blocks (src/editor/blocks.ts) ──────
// Prose blocks: a post's body, or the paragraphs of other editable blocks (not a post's header or contents line).
const CANDIDATES = '.prose p, [data-edit-src]:not(article) p, .prose h2, .prose h3, .prose h4, .prose ul, .prose ol, .prose blockquote, .prose figure, .prose pre, .prose table, .prose .footnotes li';

// ── Cursor → preview ──────────────────────────────────────────────────────
let current = null;
function follow(scroll = true) {
  const doc = view.contentDocument;
  if (!doc?.body) return;
  const blocks = sourceBlocks(ta.value);
  const at = ta.selectionStart;
  // On a blank line between blocks, use the block above.
  const block = blocks.find((b) => at >= b.start && at <= b.end) ?? [...blocks].reverse().find((b) => b.start <= at);
  if (!block) return;
  // Repeated text: pick the same occurrence on both sides.
  const nth = blocks.slice(0, blocks.indexOf(block)).filter((b) => b.kind === block.kind && b.key === block.key).length;
  const els = [...doc.querySelectorAll(CANDIDATES)].filter((el) => matches(block, el));
  const el = els[nth] ?? els[0];
  if (!el) return;
  if (current !== el) { current?.classList.remove('wr-here'); el.classList.add('wr-here'); current = el; }
  if (!scroll) return;
  const r = el.getBoundingClientRect(), h = view.contentWindow.innerHeight;
  if (r.top < h * .12 || r.top > h * .7) el.scrollIntoView({ block: r.height > h * .6 ? 'start' : 'center', behavior: 'smooth' });
}
let followTimer = 0;
const queueFollow = () => { clearTimeout(followTimer); followTimer = setTimeout(follow, 120); };
ta.addEventListener('keyup', queueFollow);
ta.addEventListener('click', queueFollow);
ta.addEventListener('focus', queueFollow);

// ── Preview → cursor ──────────────────────────────────────────────────────
const mirror = document.createElement('div');
function caretTop(pos) {
  const cs = getComputedStyle(ta);
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', top: 0, left: '-9999px',
    width: ta.clientWidth + 'px', font: cs.font, padding: cs.padding, tabSize: cs.tabSize, letterSpacing: cs.letterSpacing });
  mirror.textContent = ta.value.slice(0, pos) + '\\u200b';
  document.body.append(mirror);
  const h = mirror.scrollHeight - parseFloat(cs.paddingBottom);
  mirror.remove();
  return h;
}
function fromPreview(target) {
  const doc = view.contentDocument;
  const el = target.closest?.(CANDIDATES);
  if (!el) return;
  const blocks = sourceBlocks(ta.value);
  const peers = [...doc.querySelectorAll(CANDIDATES)];
  const p = renderedKey(el);
  const nth = peers.slice(0, peers.indexOf(el)).filter((o) => { const q = renderedKey(o); return q.kind === p.kind && q.key === p.key; }).length;
  const found = blocks.filter((b) => matches(b, el));
  const block = found[nth] ?? found[0];
  if (!block) { setStatus("couldn't find that block in the source"); return; }
  view.contentWindow.getSelection()?.removeAllRanges();
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(block.start, block.start);
  ta.scrollTop = Math.max(0, caretTop(block.start) - ta.clientHeight * .3);
  if (current !== el) { current?.classList.remove('wr-here'); el.classList.add('wr-here'); current = el; }
  el.classList.add('wr-flash'); setTimeout(() => el.classList.remove('wr-flash'), 600);
}

// ── Keys, layout ──────────────────────────────────────────────────────────
ta.addEventListener('input', paintDirty);
ta.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); document.execCommand('insertText', false, '  '); }
  // ⌘⇧F: a footnote at the cursor (around the selection, if any), with the cursor inside it.
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    const picked = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    document.execCommand('insertText', false, '[^footnote: ' + picked + ']');
    ta.setSelectionRange(ta.selectionStart - 1, ta.selectionStart - 1);
    paintDirty();
  }
});
const saveKey = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); doSave(); } };
addEventListener('keydown', saveKey);
save.addEventListener('click', doSave);

const setPhone = (on) => {
  pane.classList.toggle('phone', on);
  $('phone').classList.toggle('on', on); $('desk').classList.toggle('on', !on);
  localStorage.setItem('wr-phone', on ? '1' : '0');
};
$('phone').addEventListener('click', () => setPhone(true));
$('desk').addEventListener('click', () => setPhone(false));
setPhone(localStorage.getItem('wr-phone') === '1');

const split = localStorage.getItem('wr-split');
if (split) main.style.setProperty('--split', split);
$('divider').addEventListener('pointerdown', (e) => {
  const d = e.currentTarget; d.setPointerCapture(e.pointerId); d.classList.add('drag'); main.classList.add('dragging');
  const move = (ev) => { const pct = Math.min(75, Math.max(20, ev.clientX / innerWidth * 100)); main.style.setProperty('--split', pct.toFixed(1) + '%'); };
  const up = () => { d.removeEventListener('pointermove', move); d.classList.remove('drag'); main.classList.remove('dragging');
    localStorage.setItem('wr-split', main.style.getPropertyValue('--split')); };
  d.addEventListener('pointermove', move); d.addEventListener('pointerup', up, { once: true });
});

load().catch((e) => setStatus('error: ' + e.message));
</script>
</body>
</html>`;
}

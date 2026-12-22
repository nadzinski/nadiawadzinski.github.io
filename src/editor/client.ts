// Local edit mode (dev server only; injected by src/editor/integration.mjs).
// Blocks marked with data-edit-src get an Edit button that swaps the block for
// its Markdown source. Saving writes the file; the dev server then reloads.

import { TOPIC_NAMES } from '../lib/topics';
import { enterLive, resumeLive, undoLastSave } from './live';

const HEADERS = { 'x-local-edit': '1' };

const css = `
.le-on [data-edit-src] { position: relative; }
.le-on [data-edit-src]:hover { outline: 1px dashed var(--c-acclt); outline-offset: 8px; }
.le-btns { position: absolute; top: -6px; right: -6px; z-index: 5; display: flex; gap: 4px; opacity: 0; transition: opacity .12s; }
.le-btn { font: 500 11px/1 var(--mono); letter-spacing: .02em; text-decoration: none;
  background: var(--c-accent); color: var(--c-bg); border: 0; border-radius: 2px; padding: 5px 8px; cursor: pointer; }
a.le-btn:hover { color: var(--c-bg); }
:root:not(.le-on) .le-btns { display: none; }
.le-on [data-edit-src]:hover > .le-btns, .le-btns:focus-within { opacity: 1; }
.le-panel { grid-column: 1 / -1; margin: 8px 0 16px; border: 1px solid var(--c-accent); background: var(--c-fig); }
.le-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; padding: 7px 10px;
  border-bottom: 1px solid var(--c-rule); font: 12px/1.4 var(--mono); color: var(--c-mute); }
.le-bar .le-actions { display: flex; gap: 8px; align-items: center; }
.le-panel textarea { display: block; width: 100%; min-height: 160px; border: 0; outline: 0; resize: vertical; padding: 14px 16px;
  background: transparent; color: var(--c-ink); font: 13.5px/1.6 var(--mono); tab-size: 2; }
.le-b { text-decoration: none; display: inline-block; font: 500 12px/1 var(--mono); border: 1px solid var(--c-rule); background: var(--c-bg); color: var(--c-ink); padding: 6px 10px; border-radius: 2px; cursor: pointer; }
.le-b.primary { background: var(--c-accent); border-color: var(--c-accent); color: var(--c-bg); }
.le-b:disabled { opacity: .5; cursor: default; }
.le-status { color: var(--c-str); }
.le-dock { position: fixed; right: 16px; bottom: 16px; z-index: 50; display: flex; gap: 6px; align-items: center; font: 12px/1 var(--mono);
  background: var(--c-bg); border: 1px solid var(--c-rule); padding: 6px; border-radius: 3px; box-shadow: 0 2px 10px rgb(0 0 0 / .08); }
.le-dock .le-tag { color: var(--c-mute); padding: 0 4px; }
/* While live edit is on, the dock keeps only what still applies (its own bar has Save and Done). */
.le-live .le-dock .le-not-live { display: none; }
.to-top { bottom: 64px !important; }
.le-new { position: fixed; right: 16px; bottom: 60px; z-index: 50; width: min(360px, calc(100vw - 32px)); background: var(--c-bg);
  border: 1px solid var(--c-accent); padding: 12px; display: grid; gap: 8px; font: 12px/1.4 var(--mono); }
.le-new input, .le-new select { font: 13px/1.4 var(--mono); padding: 6px 8px; border: 1px solid var(--c-rule); background: var(--c-fig); color: var(--c-ink); }
.le-new .row2 { display: flex; gap: 8px; justify-content: flex-end; }
.le-drafts { position: fixed; right: 16px; bottom: 60px; z-index: 50; width: min(380px, calc(100vw - 32px)); max-height: 60vh; overflow: auto;
  background: var(--c-bg); border: 1px solid var(--c-accent); padding: 10px 12px; font: 12px/1.4 var(--mono); }
.le-drafts ul { list-style: none; margin: 6px 0 0; padding: 0; }
.le-drafts li { display: flex; gap: 10px; padding: 6px 0; border-top: 1px solid var(--c-faint); }
.le-drafts li time { color: var(--c-mute); flex: none; }
.le-drafts a { font: 14px/1.35 var(--serif); }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  n.append(...kids);
  return n;
}

let enabled = localStorage.getItem('le-enabled') !== '0';

function setEnabled(v: boolean) {
  enabled = v;
  try { localStorage.setItem('le-enabled', v ? '1' : '0'); } catch {}
  document.documentElement.classList.toggle('le-on', v);
  toggleBtn.textContent = v ? 'Edit mode: on' : 'Edit mode: off';
}

async function openEditor(block: HTMLElement) {
  if (block.dataset.leOpen) return;
  const path = block.dataset.editSrc!;
  const res = await fetch(`/__edit/file?path=${encodeURIComponent(path)}`, { headers: HEADERS });
  if (!res.ok) { alert(await res.text()); return; }
  const original = await res.text();
  block.dataset.leOpen = '1';

  const ta = el('textarea', { value: original, spellcheck: true });
  const status = el('span', { className: 'le-status' });
  const save = el('button', { className: 'le-b primary', textContent: 'Save  ⌘S', type: 'button' });
  const cancel = el('button', { className: 'le-b', textContent: 'Cancel  Esc', type: 'button' });
  const panel = el('div', { className: 'le-panel' },
    el('div', { className: 'le-bar' }, el('span', {}, path), el('div', { className: 'le-actions' }, status, cancel, save)),
    ta,
  );

  const hidden = [...block.children].filter((c) => !c.classList.contains('le-btns')) as HTMLElement[];
  hidden.forEach((c) => (c.style.display = 'none'));
  block.append(panel);
  // Grow the textarea to fit its text. It has to shrink to be measured; hold the
  // panel's height meanwhile, or the page gets shorter for a moment, the browser
  // pulls it up to the top, and then scrolls back down to the cursor.
  const fit = () => {
    panel.style.minHeight = `${panel.offsetHeight}px`;
    ta.style.height = 'auto';
    ta.style.height = `${Math.max(160, ta.scrollHeight + 4)}px`;
    panel.style.minHeight = '';
  };
  fit();
  ta.addEventListener('input', () => { fit(); status.textContent = ta.value === original ? '' : 'unsaved'; });
  ta.focus();

  const close = () => {
    if (ta.value !== original && !confirm('Discard unsaved changes?')) return;
    panel.remove();
    hidden.forEach((c) => (c.style.display = ''));
    delete block.dataset.leOpen;
  };

  const doSave = async () => {
    save.disabled = true;
    status.textContent = 'saving…';
    const r = await fetch(`/__edit/file?path=${encodeURIComponent(path)}`, { method: 'PUT', headers: HEADERS, body: ta.value });
    if (!r.ok) { status.textContent = `error: ${await r.text()}`; save.disabled = false; return; }
    status.textContent = 'saved, reloading…';
    // The dev server reloads on content changes; this is a fallback.
    setTimeout(() => location.reload(), 1500);
  };

  save.addEventListener('click', doSave);
  cancel.addEventListener('click', close);
  ta.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); doSave(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      const { selectionStart: a, selectionEnd: b } = ta;
      ta.setRangeText('  ', a, b, 'end');
    }
  });
}

function newPostForm() {
  document.querySelector('.le-new')?.remove();
  const title = el('input', { placeholder: 'Post title', id: 'le-new-title' });
  const topic = el('select', { id: 'le-new-topic' }, ...TOPIC_NAMES.map((t) => el('option', { value: t, textContent: t })));
  const msg = el('span', { className: 'le-status' });
  const create = el('button', { className: 'le-b primary', textContent: 'Create draft', type: 'button' });
  const cancel = el('button', { className: 'le-b', textContent: 'Cancel', type: 'button' });
  const form = el('div', { className: 'le-new' }, el('span', {}, 'New post (saved as a draft)'), title, topic, msg, el('div', { className: 'row2' }, cancel, create));
  document.body.append(form);
  title.focus();
  cancel.addEventListener('click', () => form.remove());
  const go = async () => {
    const r = await fetch('/__edit/new', { method: 'POST', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ title: title.value, topic: topic.value }) });
    if (!r.ok) { msg.textContent = await r.text(); return; }
    const { url } = await r.json();
    msg.textContent = 'created, opening…';
    setTimeout(() => (location.href = url), 800);
  };
  create.addEventListener('click', go);
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') form.remove(); });
}

async function draftsList() {
  const open = document.querySelector('.le-drafts');
  document.querySelector('.le-new')?.remove();
  if (open) { open.remove(); return; }
  const r = await fetch('/__edit/drafts', { headers: HEADERS });
  const drafts: { title: string; date: string; url: string }[] = r.ok ? await r.json() : [];
  const list = el('ul', {}, ...drafts.map((d) => el('li', {}, el('time', { textContent: d.date }), el('a', { href: d.url, textContent: d.title }))));
  const head = el('span', { textContent: drafts.length ? `Drafts (${drafts.length}). Not on the homepage until draft: false` : 'No drafts.' });
  document.body.append(el('div', { className: 'le-drafts' }, head, list));
}

// Inside the phone preview frame, show the page as a visitor would: no editor UI.
const inPhoneFrame = window.self !== window.top;
let toggleBtn: HTMLButtonElement;
let phoneBtn: HTMLButtonElement;

// Phone preview: the current page in a 390×844 frame (iPhone CSS size).
const PHONE_W = 390, PHONE_H = 844, BEZEL = 12, STATUS = 50; // STATUS: status bar above the page
const phoneCss = `
.le-phone { position: fixed; top: 16px; left: 16px; z-index: 60; display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
.le-phone .le-pbar { display: flex; gap: 6px; align-items: center; font: 12px/1 var(--mono); color: var(--c-mute);
  background: var(--c-bg); border: 1px solid var(--c-rule); padding: 5px 6px 5px 10px; border-radius: 3px; }
.le-phone .le-bezel { position: relative; width: ${PHONE_W + 2 * BEZEL}px; height: ${PHONE_H + 2 * BEZEL}px; padding: ${BEZEL}px; border-radius: 56px;
  background: #1b1b1d; box-shadow: 0 12px 40px rgb(0 0 0 / .35), inset 0 0 0 2px #3b3b40; transform-origin: top left; }
.le-phone .le-island { position: absolute; top: ${BEZEL + 11}px; left: 50%; transform: translateX(-50%); width: 112px; height: 32px; border-radius: 18px; background: #000; z-index: 2; pointer-events: none; }
.le-phone .le-screen { width: ${PHONE_W}px; height: ${PHONE_H}px; border-radius: 44px; overflow: hidden; background: #fff; display: flex; flex-direction: column; }
.le-phone .le-sbar { flex: none; height: ${STATUS}px; display: flex; align-items: center; justify-content: space-between; padding: 6px 30px 0 34px;
  font: 600 15px/1 -apple-system, "SF Pro Text", system-ui, sans-serif; color: #111; background: #fff; }
.le-phone .le-sbar span:last-child { font-size: 12px; letter-spacing: 1px; }
.le-phone iframe { display: block; flex: 1; width: ${PHONE_W}px; border: 0; background: var(--c-bg); }
`;
let phoneOpen = (() => { try { return localStorage.getItem('le-phone') === '1'; } catch { return false; } })();

function renderPhone() {
  document.querySelector('.le-phone')?.remove();
  phoneBtn.classList.toggle('primary', phoneOpen);
  if (!phoneOpen) return;
  const frame = el('iframe', { src: location.href, title: 'Phone preview' });
  const screen = el('div', { className: 'le-screen' }, el('div', { className: 'le-sbar' }, el('span', { textContent: '9:41' }), el('span', { textContent: '●●● ▮' })), frame);
  const bezel = el('div', { className: 'le-bezel' }, el('div', { className: 'le-island' }), screen);
  const reload = el('button', { className: 'le-b', textContent: 'Reload', type: 'button' });
  reload.addEventListener('click', () => frame.contentWindow?.location.reload());
  const close = el('button', { className: 'le-b', textContent: 'Close', type: 'button' });
  close.addEventListener('click', () => setPhone(false));
  const wrap = el('div', { className: 'le-phone' }, el('div', { className: 'le-pbar' }, el('span', { textContent: `${PHONE_W} × ${PHONE_H - STATUS}` }), reload, close), bezel);
  document.body.append(wrap);
  const fit = () => {
    const s = Math.min(1, (innerHeight - 16 - 44 - 16) / (PHONE_H + 2 * BEZEL));
    bezel.style.transform = `scale(${s})`;
    bezel.style.marginBottom = `${-(1 - s) * (PHONE_H + 2 * BEZEL)}px`;
    bezel.style.marginRight = `${-(1 - s) * (PHONE_W + 2 * BEZEL)}px`;
  };
  fit();
  addEventListener('resize', fit);
}

function setPhone(v: boolean) {
  phoneOpen = v;
  try { localStorage.setItem('le-phone', v ? '1' : '0'); } catch {}
  renderPhone();
}


// Alignment guides: boxes and centre lines for the header photo and text block,
// plus faint column lines. Shared with the phone frame via localStorage.
const GUIDES_KEY = 'le-guides';
const guidesOn = () => { try { return localStorage.getItem(GUIDES_KEY) === '1'; } catch { return false; } };
const measureCtx = document.createElement('canvas').getContext('2d')!;

/** Baseline and ink extent of the first line of text inside `el`. */
function textInk(el: Element) {
  const cs = getComputedStyle(el);
  measureCtx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const text = (el.textContent ?? '').trim();
  const m = measureCtx.measureText(text);
  const range = document.createRange();
  range.selectNodeContents(el);
  const r = range.getClientRects()[0] ?? el.getBoundingClientRect();
  const baseline = r.bottom - m.fontBoundingBoxDescent * (r.height / (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent));
  return { top: baseline - m.actualBoundingBoxAscent, bottom: baseline + m.actualBoundingBoxDescent, baseline, underline: parseFloat(cs.textUnderlineOffset) || 0, thickness: parseFloat(cs.textDecorationThickness) || 1 };
}

function drawGuides() {
  document.querySelector('.le-guides')?.remove();
  guidesBtn?.classList.toggle('primary', guidesOn());
  if (!guidesOn()) return;
  const sx = scrollX, sy = scrollY;
  const layer = el('div', { className: 'le-guides' });
  const add = (css: string, label?: string) => { const d = el('div'); d.style.cssText = 'position:absolute;pointer-events:none;' + css; if (label) d.textContent = label; layer.append(d); return d; };
  const box = (r: DOMRect, color: string) => add(`left:${r.left + sx}px;top:${r.top + sy}px;width:${r.width}px;height:${r.height}px;outline:1px solid ${color};`);
  const hline = (y: number, x1: number, x2: number, color: string, dashed = false) => add(`left:${x1 + sx}px;top:${y + sy}px;width:${x2 - x1}px;border-top:1px ${dashed ? 'dashed' : 'solid'} ${color};`);

  // Columns: edges of each cell in the first row of the layout grid.
  const row = document.querySelector('.row');
  if (row) for (const c of row.children) {
    const r = c.getBoundingClientRect();
    for (const x of [r.left, r.right]) add(`left:${x + sx}px;top:0;width:0;height:${document.documentElement.scrollHeight}px;border-left:1px solid rgb(0 160 200 / .18);`);
  }

  const img = document.querySelector('header.top img, .site img');
  const textBlock = img?.closest('header')?.querySelector(':scope > div');
  if (img && textBlock) {
    const ir = img.getBoundingClientRect(), tr = textBlock.getBoundingClientRect();
    box(ir, '#e0218a'); box(tr, '#0aa6c9');
    const x1 = ir.left - 12, x2 = tr.right + 12;
    const photoC = (ir.top + ir.bottom) / 2, boxC = (tr.top + tr.bottom) / 2;
    hline(photoC, x1, x2, '#e0218a'); hline(boxC, x1, x2, '#0aa6c9');
    // Visible text: top of the name's capitals to the bottom of the links' underline.
    const name = textBlock.querySelector('.name, a');
    const lastLink = textBlock.querySelector('.links a');
    let inkC: number | undefined;
    if (name) {
      const top = textInk(name).top;
      const bottomInk = lastLink ? (() => { const t = textInk(lastLink); return t.baseline + t.underline + t.thickness; })() : textInk(name).bottom;
      inkC = (top + bottomInk) / 2;
      hline(top, tr.left - 6, tr.right + 6, '#f08a00', true); hline(bottomInk, tr.left - 6, tr.right + 6, '#f08a00', true);
      hline(inkC, x1, x2, '#f08a00', true);
    }
    const f = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(1);
    const lines = [
      `photo centre        ${photoC.toFixed(1)}`,
      `text box centre     ${boxC.toFixed(1)}  (${f(boxC - photoC)})`,
      ...(inkC !== undefined ? [`visible text centre ${inkC.toFixed(1)}  (${f(inkC - photoC)})`] : []),
    ];
    const read = add(`left:${tr.right + sx + 20}px;top:${ir.top + sy}px;white-space:pre;font:11px/1.5 ui-monospace,Menlo,monospace;background:rgb(255 255 255 / .92);color:#222;padding:6px 8px;border:1px solid #ccc;border-radius:3px;z-index:1;`);
    read.innerHTML = lines.map((l, i) => `<span style="color:${['#e0218a', '#0aa6c9', '#f08a00'][i]}">■</span> ${l}`).join('\n') + '\n<span style="color:#888">px from top of page; (Δ vs photo)</span>';
    if (tr.right + 20 + 260 > innerWidth) { read.style.left = `${tr.left + sx}px`; read.style.top = `${ir.bottom + sy + 10}px`; }
  }
  layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:55;pointer-events:none;';
  document.body.append(layer);
}

let guidesBtn: HTMLButtonElement | undefined;
function setGuides(v: boolean) {
  try { localStorage.setItem(GUIDES_KEY, v ? '1' : '0'); } catch {}
  drawGuides();
}
addEventListener('resize', () => drawGuides());
addEventListener('storage', (e) => { if (e.key === GUIDES_KEY) drawGuides(); }); // keeps the phone frame in sync
document.fonts.ready.then(() => drawGuides());

if (!inPhoneFrame) {
  // Styles, buttons and the dock
  document.head.append(el('style', { textContent: css }));
  for (const block of document.querySelectorAll<HTMLElement>('[data-edit-src]')) {
    const b = el('button', { className: 'le-btn', textContent: 'Edit', type: 'button', title: block.dataset.editSrc });
    b.addEventListener('click', (e) => { e.preventDefault(); openEditor(block); });
    // Markdown beside the live page, so figures stay in view (src/editor/write-page.mjs).
    const side = el('a', { className: 'le-btn', textContent: 'Side by side', title: 'Edit the Markdown beside the live page',
      href: `/__write?path=${encodeURIComponent(block.dataset.editSrc!)}&url=${encodeURIComponent(location.pathname)}` });
    const buttons = el('div', { className: 'le-btns' }, side, b);
    // Posts only: type straight into the page (src/editor/live.ts).
    if (block.tagName === 'ARTICLE' && block.querySelector('.prose')) {
      const live = el('button', { className: 'le-btn', textContent: 'Live edit', type: 'button', title: 'Experimental: edit the post as it looks' });
      live.addEventListener('click', (e) => { e.preventDefault(); if (!block.dataset.leOpen) enterLive(block); });
      buttons.prepend(live);
    }
    block.prepend(buttons);
  }
  toggleBtn = el('button', { className: 'le-b le-not-live', type: 'button' });
  toggleBtn.addEventListener('click', () => setEnabled(!enabled));
  const newBtn = el('button', { className: 'le-b le-not-live', textContent: 'New post', type: 'button' });
  newBtn.addEventListener('click', () => { document.querySelector('.le-drafts')?.remove(); newPostForm(); });
  const draftsBtn = el('button', { className: 'le-b le-not-live', textContent: 'Drafts', type: 'button' });
  draftsBtn.addEventListener('click', draftsList);
  const samplesBtn = el('button', { className: 'le-b le-not-live', type: 'button', title: 'List draft posts on the homepage, as if published (local only)' });
  let showDrafts = false;
  const paintSamples = () => { samplesBtn.textContent = showDrafts ? 'Drafts in listings: shown' : 'Drafts in listings: hidden'; samplesBtn.classList.toggle('primary', showDrafts); };
  samplesBtn.addEventListener('click', async () => {
    samplesBtn.disabled = true;
    const r = await fetch('/__edit/show-drafts', { method: 'POST', headers: { ...HEADERS, 'content-type': 'application/json' }, body: JSON.stringify({ on: !showDrafts }) });
    if (r.ok) location.reload(); else samplesBtn.disabled = false;
  });
  fetch('/__edit/state', { headers: HEADERS }).then((r) => r.json()).then((s) => { showDrafts = s.showDrafts; paintSamples(); }).catch(() => paintSamples());
  paintSamples();
  phoneBtn = el('button', { className: 'le-b', textContent: 'Phone', type: 'button', title: 'Show this page in a phone-sized frame' });
  phoneBtn.addEventListener('click', () => setPhone(!phoneOpen));
  document.head.append(el('style', { textContent: phoneCss }));
  guidesBtn = el('button', { className: 'le-b', textContent: 'Guides', type: 'button', title: 'Show alignment guides' });
  const cropLink = el('a', { className: 'le-b le-not-live', textContent: 'Crop photo', href: '/__crop', title: 'Re-crop the header photo' });
  // Live edit from the dock, on a post's page (the same as the post's own hover button). While it's on,
  // the button says so; Save and Done are in live edit's bar.
  const post = document.querySelector<HTMLElement>('article[data-edit-src]');
  const liveBtn = post?.querySelector('.prose') ? el('button', { className: 'le-b', type: 'button' }) : null;
  if (liveBtn && post) {
    const paintLive = () => {
      const on = document.documentElement.classList.contains('le-live');
      liveBtn.textContent = on ? 'Live edit: on' : 'Live edit';
      liveBtn.classList.toggle('primary', on);
      liveBtn.disabled = on;
      liveBtn.title = on ? 'Save or leave with the live edit bar (bottom left)' : 'Edit the post as it looks';
    };
    liveBtn.addEventListener('click', () => { if (!post.dataset.leOpen) enterLive(post); });
    new MutationObserver(paintLive).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    paintLive();
  }
  // Undo the post's last save, from any of the editors (live edit's bar has its own, so this one hides then).
  const undoBtn = post ? el('button', { className: 'le-b le-not-live', type: 'button', textContent: 'Undo last save',
    title: 'Put this post back as it was before its last save (the dev server keeps its last 20 versions)' }) : null;
  if (undoBtn && post) {
    undoBtn.addEventListener('click', async () => {
      undoBtn.disabled = true;
      const why = await undoLastSave(post.dataset.editSrc!, { unsaved: !!document.querySelector('[data-le-open]') }).catch((e) => `error: ${e.message}`);
      undoBtn.disabled = false;
      if (why === 'not undone') return;
      undoBtn.textContent = why || 'Undone, reloading…';
      if (why) setTimeout(() => (undoBtn.textContent = 'Undo last save'), 3000);
    });
  }
  guidesBtn.addEventListener('click', () => setGuides(!guidesOn()));
  document.body.append(el('div', { className: 'le-dock' }, el('span', { className: 'le-tag' }, 'local'), ...(liveBtn ? [liveBtn] : []), toggleBtn, samplesBtn, draftsBtn, newBtn, ...(undoBtn ? [undoBtn] : []), phoneBtn, guidesBtn, cropLink));
  drawGuides();
  renderPhone();
  setEnabled(enabled);
  resumeLive();
}

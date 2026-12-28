// Margin notes. From 1024px up they sit to the right of their passages, and all
// this does is keep them from landing on each other (stack()). Below that there's
// no margin: each note becomes a hand-drawn brace beside its passage,
// with the words it's about underlined in dots; tapping either raises the note
// in a panel at the bottom of the screen, half its height at most. The text
// never moves.
//
// The page arrives with the notes in the text, under their passages, and that
// is what readers without JavaScript, feed readers, reader views and print get.
// MarginNotes.astro hides them before the first paint (html.js-notes) and puts
// them back if this script never runs. Live edit works on the page as it
// arrived: it sends 'plain-notes', and everything here is taken out again.
//
// Where a note belongs: `[^margin "some words": …]` arrives as
// <p data-words="some words">. The words are looked for in the note's own
// passage, then further up its section, then below. The brace runs from the start of the
// sentence they're in to its end, MAX_LINES at most. A note without words, or
// whose words aren't there any more, gets a brace beside its whole paragraph.

const WIDE = matchMedia('(min-width: 1024px)');
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
const MAX_LINES = 5;
const root = document.documentElement;

interface Note {
  /** The note as it arrived. */
  src: HTMLElement;
  words: string;
  /** The paragraph or list item it belongs to. */
  block: HTMLElement;
  /** Its words, underlined; null if it has none. */
  link: HTMLAnchorElement | null;
  brace: HTMLButtonElement;
  /** Where its passage starts and stops. */
  from: Place;
  to: Place;
  height: number;
}
type Place = [node: Text, offset: number];

const SVG = 'http://www.w3.org/2000/svg';
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}
/** A drawn icon: uneven strokes, like the figures. */
function icon(paths: string) {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 20 20');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<path d="${paths}"/>`;
  return s;
}
const LEFT = 'M12.6 4.5C10.9 6.4 9.1 8.2 7.2 10.1C9.1 11.8 10.9 13.6 12.7 15.5';
const RIGHT = 'M7.4 4.5C9.1 6.4 10.9 8.2 12.8 10.1C10.9 11.8 9.1 13.6 7.3 15.5';
const CROSS = 'M5.1 5C8.1 8.3 11.8 11.7 15 15.1M14.9 4.9C11.7 8.2 8.2 11.9 5 14.9';

/** A pen brace, `h` tall; `seed` makes each a little different. */
function bracePath(h: number, seed: number) {
  const r = (k: number) => ((Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453) % 1) * .9;
  const f = (x: number) => x.toFixed(1);
  const mid = h / 2 + r(1), c = Math.min(11, h * .24);
  return `M2 1.6C${f(6.2 + r(2))} 1.6 ${f(6 + r(3) * .5)} ${f(c * .6)} ${f(5.8 + r(4) * .4)} ${f(c)}`
    + `L${f(5.7 + r(5) * .4)} ${f(mid - c * .7)}C5.6 ${f(mid - c * .3)} 7 ${f(mid - 1)} 11.4 ${f(mid)}`
    + `C7 ${f(mid + 1)} 5.7 ${f(mid + c * .3)} ${f(5.8 + r(6) * .4)} ${f(mid + c * .7)}`
    + `L${f(5.9 + r(7) * .4)} ${f(h - c)}C${f(6 + r(8) * .5)} ${f(h - c * .6)} 6.2 ${f(h - 1.6)} 2 ${f(h - 1.4)}`;
}

// ── Finding the passage ───────────────────────────────────────────────────

/** The text of a block, without the notes' own marks. */
function textNodes(block: Element) {
  const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, (n) =>
    n.parentElement!.closest('.margin-notes, .mn-brace') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
  const out: Text[] = [];
  while (walk.nextNode()) out.push(walk.currentNode as Text);
  return out;
}
/** Same length as `s`, so that places in one are places in the other. */
const straight = (s: string) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s/g, ' ');
/** Where words start and end in a block. They can run through italics or bold: “assume *causality*”. */
const findWords = (block: Element, words: string): [Place, Place] | null => {
  const nodes = textNodes(block);
  const at = straight(nodes.map((n) => n.data).join('')).indexOf(straight(words));
  if (at < 0) return null;
  const find = (offset: number, atEnd: boolean): Place => {
    for (const n of nodes) {
      if (atEnd ? offset <= n.length : offset < n.length) return [n, offset];
      offset -= n.length;
    }
    throw new Error('Past the end of the block');
  };
  return [find(at, false), find(at + words.length, true)];
};
/**
 * Put words into `link`, whole elements at a time, so that taking the link out
 * leaves the text as it was. False if they start or stop partway through
 * italics, say, or have a link among them.
 */
function wrap([from, to]: [Place, Place], link: Element): boolean {
  let first: Node = from[0], last: Node = to[0];
  if (first === last) {
    const words = from[0].splitText(from[1]);
    words.splitText(to[1] - from[1]);
    words.replaceWith(link);
    link.firstElementChild!.append(words);
    return true;
  }
  if (from[1]) first = from[0].splitText(from[1]);
  if (to[1] < to[0].length) to[0].splitText(to[1]);
  const range = document.createRange();
  range.setStartBefore(first);
  range.setEndAfter(last);
  const all = range.commonAncestorContainer;
  while (first.parentNode !== all && !first.previousSibling) first = first.parentNode!;
  while (last.parentNode !== all && !last.nextSibling) last = last.parentNode!;
  const inside: Node[] = [];
  for (let n: Node | null = first; n; n = n === last ? null : n.nextSibling) inside.push(n);
  if (first.parentNode !== all || last.parentNode !== all || inside.some((n) => n instanceof Element && (n.matches('a, sup') || n.querySelector('a, sup')))) {
    all.normalize();
    return false;
  }
  all.insertBefore(link, first);
  link.firstElementChild!.append(...inside);
  return true;
}
/** A formula, link or footnote marker can hold a full stop that ends nothing. */
const inPiece = (n: Text) => !!n.parentElement!.closest('.math, a, sup');

function sentenceStart(block: Element, link: Element): Place {
  let at: Place | null = null;
  for (const n of textNodes(block)) {
    if (link.contains(n)) break;
    at ??= [n, 0];
    if (!inPiece(n)) for (const m of n.data.matchAll(/[.!?][”’")\]]*\s+(?=[“"(]?[A-Z]|$)/g)) at = [n, m.index + m[0].length];
  }
  return at ?? [textNodes(link)[0], 0];
}
function sentenceEnd(block: Element, link: Element): Place {
  const nodes = textNodes(block);
  const last = nodes.findLastIndex((n) => link.contains(n));
  for (const n of nodes.slice(last + 1)) {
    if (inPiece(n)) continue;
    const m = /[.!?][”’")\]]*(?=\s+[“"(]?[A-Z]|\s*$)/.exec(n.data);
    if (m) return [n, m.index + m[0].length];
  }
  const end = nodes.at(-1)!;
  return [end, end.length];
}
/** The top and bottom of the lines from one place to another. */
function lines(block: Element, from: Place, to: Place): [number, number] {
  const range = document.createRange();
  let top = Infinity, bottom = -Infinity, on = false;
  for (const n of textNodes(block)) {
    if (n === from[0]) on = true;
    if (!on) continue;
    range.selectNodeContents(n);
    if (n === from[0]) range.setStart(n, Math.min(from[1], n.length));
    if (n === to[0]) range.setEnd(n, Math.min(to[1], n.length));
    for (const r of range.getClientRects()) if (r.width > 1) { top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
    if (n === to[0]) break;
  }
  return [top, bottom];
}

// ── The page ──────────────────────────────────────────────────────────────

function build(prose: HTMLElement) {
  const undo: (() => void)[] = [];
  const listen = (t: EventTarget, type: string, f: (e: any) => void, o?: AddEventListenerOptions) => {
    t.addEventListener(type, f, o);
    undo.push(() => t.removeEventListener(type, f, o));
  };

  const parts = [...prose.querySelectorAll<HTMLElement>('h2, p, li')]
    .filter((b) => !b.closest('.margin-notes, figure, .footnotes') && !(b.tagName === 'LI' && b.querySelector('p')) && (b.textContent ?? '').trim());
  /** Where a note can belong: its own passage first, then what's above it in its section, nearest first, then what's below. */
  const passages = (src: HTMLElement) => {
    const host = src.closest('.noted')?.firstElementChild ?? null;
    const upTo = parts.filter((b) => host?.contains(b) || (b.compareDocumentPosition(src) & Node.DOCUMENT_POSITION_FOLLOWING));
    const from = upTo.findLastIndex((b) => b.tagName === 'H2'), below = parts.slice(parts.indexOf(upTo.at(-1)!) + 1), end = below.findIndex((b) => b.tagName === 'H2');
    return [...upTo.slice(from + 1).reverse(), ...(end < 0 ? below : below.slice(0, end))];
  };

  const notes: Note[] = [];
  for (const src of prose.querySelectorAll<HTMLElement>('.margin-notes > p')) {
    const near = passages(src), wanted = src.dataset.words ?? '';
    const block = (wanted && near.find((b) => findWords(b, wanted))) || near[0];
    if (!block) continue;
    const at = wanted ? findWords(block, wanted) : null;
    let link: Note['link'] = el('a', { class: 'mn-word', href: '#', role: 'button', 'aria-expanded': 'false', 'aria-haspopup': 'dialog', 'aria-description': 'opens a margin note' }, el('span'));
    if (at && wrap(at, link)) {
      const a = link;
      undo.push(() => { const p = a.parentNode; a.replaceWith(...a.firstElementChild!.childNodes); p?.normalize(); });
    } else {
      link = null;
      if (wanted && import.meta.env.DEV) console.warn(`[margin note] “${wanted}” ${at ? 'starts or stops partway through a piece of the text, or has a link in it' : "isn't in the note's section"}, so the note marks its whole paragraph.`);
    }
    // With words to tap, the brace is a second way in to the same note, so only the words are announced.
    const brace = el('button', { class: 'mn-brace', type: 'button', ...(link ? { 'aria-hidden': 'true', tabindex: '-1' } : { 'aria-label': 'Margin note on this paragraph', 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }) });
    block.classList.add('mn-block');
    block.append(brace);
    undo.push(() => { brace.remove(); block.classList.remove('mn-block'); });
    notes.push({ src, words: link ? wanted : '', block, link, brace, from: [textNodes(block)[0], 0], to: [textNodes(block).at(-1)!, Infinity], height: 0 });
  }
  if (!notes.length) return () => {};
  // Only now, with every note's words split off, do places in the text stay put.
  for (const t of notes) {
    if (t.link) { t.from = sentenceStart(t.block, t.link); t.to = sentenceEnd(t.block, t.link); }
    else { const n = textNodes(t.block); t.from = [n[0], 0]; t.to = [n.at(-1)!, n.at(-1)!.length]; }
  }

  const place = (t: Note, i: number) => {
    let [top, bottom] = lines(t.block, t.from, t.to);
    if (!(bottom > top)) return;
    const box = t.block.getBoundingClientRect(), max = parseFloat(getComputedStyle(t.block).lineHeight) * (MAX_LINES - .1);
    if (bottom - top > max) {
      // Too long: the lines round the words, or else the last ones.
      const w = t.link?.getBoundingClientRect();
      bottom = w ? Math.min(bottom, Math.max(top + max, w.bottom - 12)) : bottom;
      top = bottom - max;
    }
    t.brace.style.top = `${top - box.top - 2}px`;
    const height = Math.round(bottom - top + 4);
    if (height === t.height) return;
    t.height = height;
    t.brace.style.height = `${height}px`;
    t.brace.innerHTML = `<svg viewBox="0 0 14 ${height}" width="14" height="${height}" aria-hidden="true"><path d="${bracePath(height, i + 1)}"/></svg>`;
  };
  const placeAll = () => notes.forEach(place);
  placeAll();
  const sizes = new ResizeObserver(placeAll);
  sizes.observe(prose);
  undo.push(() => sizes.disconnect());
  document.fonts.ready.then(() => { if (notes[0].brace.isConnected) placeAll(); });

  // ── The panel ──
  const order = [...notes].sort((a, b) => {
    const [x, y] = [a.link ?? a.brace, b.link ?? b.brace];
    return x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  let now: Note | null = null;
  const count = el('span', { class: 'mn-count' });
  const body = el('div', { class: 'mn-body', tabindex: '-1' });
  const button = (label: string, paths: string, f: () => void, cls = '') => {
    const b = el('button', { type: 'button', class: `mn-button ${cls}`.trim(), 'aria-label': label }, icon(paths));
    b.addEventListener('click', f);
    return b;
  };
  const prev = button('Previous margin note', LEFT, () => step(-1));
  const next = button('Next margin note', RIGHT, () => step(1));
  const bar = el('div', { class: 'mn-bar' }, el('span', { class: 'mn-grab' }), prev, count, next, button('Close', CROSS, () => close(true), 'mn-close'));
  const panel = el('div', { class: 'mn-panel', role: 'dialog', 'aria-label': 'Margin note', 'data-open': 'false' }, bar, body);
  panel.inert = true;
  document.body.append(panel);
  undo.push(() => panel.remove());

  const mark = (t: Note, on: boolean) => {
    t.link?.setAttribute('aria-expanded', String(on));
    if (!t.link) t.brace.setAttribute('aria-expanded', String(on));
    t.brace.toggleAttribute('data-on', on);
  };
  /** The last line fades while there's more to scroll to. */
  const more = () => body.toggleAttribute('data-more', body.scrollHeight - body.scrollTop - body.clientHeight > 6);
  body.addEventListener('scroll', more, { passive: true });
  const bodySize = new ResizeObserver(more);
  bodySize.observe(body);
  undo.push(() => bodySize.disconnect());

  // An entry in the history, so that the phone's Back closes the panel and stays on the page.
  let entry = false, going = false; // (going back takes a moment)
  const enter = () => {
    if (entry || going) return;
    history.scrollRestoration = 'manual';
    history.pushState({ ...history.state, marginNote: true }, '');
    entry = true;
  };
  const leave = (stay: boolean) => {
    if (!entry) return;
    entry = false;
    if (!stay) { going = true; history.back(); }
  };
  listen(window, 'popstate', () => {
    history.scrollRestoration = 'auto';
    if (going) { going = false; if (now) enter(); }
    else if (entry) { entry = false; close(false); }
  });

  /** Scroll only if the panel would cover the note's passage, or it's off the screen. */
  const seat = (t: Note) => {
    const r = (t.link ?? t.brace).getBoundingClientRect(), room = innerHeight - panel.offsetHeight - 24;
    const dy = r.bottom > room ? r.bottom - room : r.top < 40 ? r.top - 90 : 0;
    if (dy) scrollBy({ top: dy, behavior: CALM.matches ? 'instant' : 'smooth' });
  };
  const fill = (t: Note) => {
    if (now) mark(now, false);
    now = t;
    mark(t, true);
    body.replaceChildren(...[...t.src.childNodes].map((n) => n.cloneNode(true)));
    body.scrollTop = 0;
    more();
    const i = order.indexOf(t);
    count.textContent = `${i + 1} of ${order.length}`;
    prev.disabled = !i;
    next.disabled = i === order.length - 1;
    panel.setAttribute('aria-label', t.words ? `Margin note on “${t.words}”` : 'Margin note');
  };
  const open = (t: Note) => {
    fill(t);
    panel.inert = false;
    panel.style.transform = '';
    panel.dataset.open = 'true';
    root.toggleAttribute('data-note-open', true);
    enter();
    seat(t);
    body.focus({ preventScroll: true });
  };
  const step = (by: number) => {
    const t = now && order[order.indexOf(now) + by];
    if (!t) return;
    fill(t);
    if (!CALM.matches) body.animate([{ opacity: 0, transform: `translateX(${by * 14}px)` }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    seat(t);
  };
  /** `focus`: back to the note's words. `stay`: a link is about to take the reader elsewhere, so leave the history alone. */
  const close = (focus: boolean, stay = false) => {
    if (!now) return;
    const t = now;
    now = null;
    mark(t, false);
    leave(stay);
    panel.dataset.open = 'false';
    panel.style.transform = '';
    root.removeAttribute('data-note-open');
    if (focus) (t.link ?? t.brace).focus({ preventScroll: true });
    panel.inert = true;
  };
  undo.push(() => close(false, true));

  for (const t of notes) {
    const toggle = () => (now === t ? close(false) : open(t));
    t.link?.addEventListener('click', (e) => { e.preventDefault(); toggle(); });
    t.link?.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); toggle(); } });
    t.brace.addEventListener('click', (e) => {
      // The brace's tap area reaches over the ends of the lines. A link there wins, unless the tap is on the brace itself.
      const box = t.brace.getBoundingClientRect();
      const link = e.detail && e.clientX < box.left - 3 ? document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest('a')).find((a) => a && prose.contains(a)) : null;
      if (link) link.click(); else toggle();
    });
  }
  listen(document, 'click', (e: MouseEvent) => {
    const at = e.target as Element;
    if (now && !panel.contains(at) && !at.closest('.mn-word, .mn-brace')) close(false, !!at.closest('a[href]'));
  });
  listen(document, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Escape' && now) { e.preventDefault(); close(true); } });

  // Swipe down to close: from the bar at any time, from the text when it's at its top.
  let y0: number | null = null, t0 = 0, dy = 0;
  panel.addEventListener('touchstart', (e) => {
    y0 = bar.contains(e.target as Node) || body.scrollTop <= 0 ? e.touches[0].clientY : null;
    t0 = e.timeStamp;
    dy = 0;
  }, { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { panel.style.transform = ''; if (dy < -4 && !bar.contains(e.target as Node)) y0 = null; return; }
    if (e.cancelable) e.preventDefault();
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const drop = (e: TouchEvent) => {
    panel.style.transition = '';
    if (y0 === null) return;
    y0 = null;
    if (dy > 80 || (dy > 24 && dy / (e.timeStamp - t0) > .5)) close(false); else panel.style.transform = '';
  };
  panel.addEventListener('touchend', drop);
  panel.addEventListener('touchcancel', drop);

  return () => { for (const f of undo.reverse()) f(); };
}

/** In the margin, each note starts level with its passage; one that would land on the note above it moves down. */
function stack(prose: HTMLElement) {
  const GAP = 20;
  const all = () => [...prose.querySelectorAll<HTMLElement>('.margin-notes')];
  const lay = () => {
    const notes = all();
    for (const n of notes) n.style.top = '';
    const boxes = notes.map((n) => n.getBoundingClientRect());
    let floor = -Infinity;
    notes.forEach((n, i) => {
      const { top, height } = boxes[i], down = Math.max(0, floor - top);
      if (!height) return;
      if (down) n.style.top = `calc(3px + ${down}px)`;
      floor = top + down + height + GAP;
    });
  };
  lay();
  const sizes = new ResizeObserver(lay);
  sizes.observe(prose);
  for (const n of all()) sizes.observe(n);
  prose.addEventListener('input', lay); // Live edit
  document.fonts.ready.then(() => { if (WIDE.matches) lay(); });
  return () => {
    sizes.disconnect();
    prose.removeEventListener('input', lay);
    for (const n of all()) n.style.top = '';
  };
}

export function marginNotes(prose: HTMLElement) {
  // The side-by-side editor follows the cursor from note to note, so it shows them in the text.
  if (window.name === 'side-by-side') root.classList.add('plain-notes');
  let off: (() => void) | null = null;
  const fit = () => {
    off?.();
    off = WIDE.matches ? stack(prose) : root.classList.contains('plain-notes') ? null : build(prose);
  };
  try {
    fit();
    root.classList.add('notes-ready');
  } catch (error) {
    root.classList.remove('js-notes'); // the notes show in the text
    console.error('Margin notes:', error);
    return;
  }
  WIDE.addEventListener('change', fit);
  document.addEventListener('plain-notes', fit, { once: true });
}

// Live edit (experimental; dev server only): type straight into a rendered post.
//
// The post's body becomes one editable area that looks exactly like the page.
// Paragraphs, headings, simple lists and quotes are edited as they appear, and
// so are the title, figure captions and margin notes written on their own line.
// Figures, code, and blocks whose Markdown can't be rebuilt from the page (a
// paragraph with a note inside it, say) stay as they are; a click opens their
// Markdown instead.
//
// Saving changes only the blocks you touched. Each is turned back into Markdown
// (**bold**, *italic*, `code`, [text](link)) and spliced into the file; every
// other line stays exactly as it was. Text goes into the file as typed, so
// typing Markdown works too: *word* comes back in italics after the save.
//
// The page reloads after a save (the dev server re-renders it), and live edit
// resumes with the cursor where it was: Save never leaves live edit; Done does.

import { sourceBlocks, align, bodyStart, sameText, scanNotes, withoutNotes, type SourceBlock } from './blocks';

const H = { 'x-local-edit': '1' };
const RESUME = 'le-live-resume';

/**
 * text: edited as it looks. figure: fixed, but its caption is editable.
 * note: a margin note on its own line, edited as it looks.
 * markdown: fixed; a click opens its Markdown. fixed: not matched to the source.
 * footnotes: the list of footnotes at the end, written inside the paragraphs.
 */
type Kind = 'text' | 'figure' | 'note' | 'markdown' | 'fixed' | 'footnotes';
type SupFn = (sup: HTMLElement) => string;
interface Caret { path: string; unit: number; offset: number }

const css = `
.le-live [data-edit-src]:hover { outline: none !important; }
.le-live .le-btns { display: none !important; }
.le-live .prose[contenteditable] { outline: none; caret-color: var(--c-accent); }
.le-live .head h1[contenteditable] { outline: none; caret-color: var(--c-accent); }
.le-live [data-le-kind="markdown"], .le-live [data-le-kind="fixed"] { outline: 1px dashed var(--c-rule); outline-offset: 6px; cursor: default; }
.le-live [data-le-kind="markdown"]:hover, .le-live [data-le-kind="figure"]:hover { outline: 1px dashed var(--c-acclt); outline-offset: 6px; }
.le-live figcaption[contenteditable="true"], .le-live .margin-notes p[contenteditable="true"], .le-live .footnotes p[contenteditable="true"] { outline: none; caret-color: var(--c-accent); cursor: text; }
.le-live .footnotes li:focus-within { outline: 1px solid var(--c-acclt); outline-offset: 5px; border-radius: 1px; }
.le-live .footnotes p[contenteditable="true"]:empty::before { content: "Footnote text"; color: var(--c-mute); }
.le-live [data-footnote-ref], .le-live [data-footnote-backref] { cursor: pointer; }
.le-live-chip { position: absolute; z-index: 45; font: 500 11px/1 var(--mono); letter-spacing: .02em; background: var(--c-accent); color: var(--c-bg);
  border: 0; border-radius: 2px; padding: 5px 8px; cursor: pointer; }
.le-live-chip:disabled { background: var(--c-mute); cursor: help; }
.le-live-bar { position: fixed; bottom: 16px; left: 16px; z-index: 60; display: flex; gap: 10px; align-items: center;
  max-width: calc(100vw - 20px); font: 12px/1.3 var(--mono); color: var(--c-mute); background: var(--c-bg); border: 1px solid var(--c-accent);
  padding: 6px 6px 6px 12px; border-radius: 3px; box-shadow: 0 2px 12px rgb(0 0 0 / .1); }
.le-live-bar > * { flex: none; white-space: nowrap; }
.le-live-bar b { color: var(--c-ink); font-weight: 500; }
.le-live-bar .st { color: var(--c-str); white-space: nowrap; }
.le-live-bar .st.ok { color: var(--c-mute); }
.le-live-md { margin: 0 0 1.05em; border: 1px solid var(--c-accent); background: var(--c-fig); }
.le-live-md .bar { display: flex; justify-content: space-between; gap: 8px; align-items: center; padding: 5px 6px 5px 10px;
  border-bottom: 1px solid var(--c-rule); font: 12px/1.3 var(--mono); color: var(--c-mute); }
.le-live-md textarea { display: block; width: 100%; min-height: 70px; border: 0; outline: 0; resize: vertical; padding: 12px 14px;
  background: transparent; color: var(--c-ink); font: 13.5px/1.6 var(--mono); }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, any> = {}, ...kids: (Node | string)[]) {
  const n = document.createElement(tag);
  Object.assign(n, props);
  n.append(...kids);
  return n;
}

// ── The page's blocks ─────────────────────────────────────────────────────
// Units are the prose's blocks in page order; a paragraph with margin notes
// (div.noted) contributes the paragraph and then each note.
function walkUnits(prose: HTMLElement): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const c of prose.children) {
    if (!(c instanceof HTMLElement) || c.classList.contains('le-x')) continue;
    if (!c.classList.contains('noted')) { out.push(c); continue; }
    for (const d of c.children) {
      if (!(d instanceof HTMLElement) || d.classList.contains('le-x')) continue;
      if (d.classList.contains('margin-notes')) out.push(...[...d.children].filter((p): p is HTMLElement => p instanceof HTMLElement));
      else out.push(d);
    }
  }
  return out;
}

// Footnotes: a paragraph's markers keep the Markdown they came from, and the
// notes of paragraphs edited as they look are edited in place at the bottom.
// ⌘⇧F (or the Footnote button) adds one at the cursor.

// Markdown that a page block can be turned back into without losing anything.
const UNSAFE = /\[\^|<[a-z!/]|!\[|\]\[|^\s*\[[^\]]+\]:\s|\\|^ {4}|^\s*\||^\s*(?:```|~~~)/im;
const simpleList = (u: HTMLElement) =>
  !u.querySelector('ul, ol, pre, blockquote, table') && [...u.children].every((li) => li.tagName === 'LI' && li.querySelectorAll('p').length <= 1);
const simpleQuote = (u: HTMLElement) => [...u.children].every((c) => c.tagName === 'P');

function kindOf(u: HTMLElement, block: SourceBlock | undefined, md: string): Kind {
  if (u.matches('section.footnotes')) return 'footnotes';
  if (!block) return 'fixed';
  if (block.kind === 'figure') {
    const caption = md.replace(/^::figure\[[^\]]*\]/i, '');
    const shown = u.querySelector('figcaption');
    return u.matches('figure[data-figure]') && !UNSAFE.test(caption) && (shown ? sameText(caption, shown) : !caption.trim()) ? 'figure' : 'markdown';
  }
  if (u.closest('.margin-notes')) {
    const body = md.replace(/^\s*\[\^margin:\s*/i, '').replace(/\]\s*$/, '');
    return block.kind === 'margin' && !UNSAFE.test(body) && sameText(body, u) ? 'note' : 'markdown';
  }
  // Footnotes are fine (each marker keeps its Markdown); a note inside a paragraph isn't.
  const notes = scanNotes(md);
  const refs = notes.filter((n) => n.kind !== 'margin');
  if (refs.length < notes.length || UNSAFE.test(withoutNotes(md)) || refs.some((n) => UNSAFE.test(n.body))) return 'markdown';
  if (!sameText(md, u) || u.querySelectorAll('a[data-footnote-ref]').length !== refs.length) return 'markdown';
  if (block.kind === 'heading' && /^H[1-6]$/.test(u.tagName)) return 'text';
  if (block.kind === 'list' && u.matches('ul, ol') && simpleList(u)) return 'text';
  if (block.kind === 'text' && (u.tagName === 'P' || (u.tagName === 'BLOCKQUOTE' && simpleQuote(u)))) return 'text';
  return 'markdown';
}

// ── HTML back to Markdown ─────────────────────────────────────────────────
const around = (mark: string, s: string) => {
  const core = s.trim();
  if (!core) return s;
  return s.slice(0, s.indexOf(core)) + mark + core + mark + s.slice(s.indexOf(core) + core.length);
};
const codeSpan = (s: string) => (s.includes('`') ? '`` ' + s + ' ``' : '`' + s + '`');

/** `sup` turns a footnote marker back into its Markdown. */
function inline(node: Node, sup?: SupFn): string {
  let out = '';
  for (const c of node.childNodes) {
    if (c.nodeType === Node.TEXT_NODE) { out += (c.nodeValue ?? '').replace(/ /g, ' ').replace(/\s*\n\s*/g, ' '); continue; }
    if (!(c instanceof HTMLElement) || c.classList.contains('le-x') || c.hasAttribute('data-footnote-backref')) continue;
    switch (c.tagName) {
      case 'BR': out += c.nextSibling ? '\\\n' : ''; break; // a trailing <br> only holds an empty line open
      case 'STRONG': case 'B': out += around('**', inline(c, sup)); break;
      case 'EM': case 'I': out += around('*', inline(c, sup)); break;
      case 'DEL': case 'S': out += around('~~', inline(c, sup)); break;
      case 'CODE': out += codeSpan(c.textContent ?? ''); break;
      case 'A': out += `[${inline(c, sup)}](${c.getAttribute('href') ?? ''})`; break;
      case 'IMG': out += `![${c.getAttribute('alt') ?? ''}](${c.getAttribute('src') ?? ''})`; break;
      case 'SUP': out += c.querySelector('[data-footnote-ref]') ? sup?.(c) ?? '' : inline(c, sup); break;
      default: out += inline(c, sup); // spans and the like that editing leaves behind
    }
  }
  return out;
}
const line = (n: Node, sup?: SupFn) => inline(n, sup).replace(/[ \t]+/g, ' ').trim();

function toMarkdown(u: HTMLElement, kind: Kind, sup?: SupFn): string {
  if (kind === 'figure') {
    const caption = u.querySelector('figcaption');
    return `::figure[${u.dataset.figure}]` + (caption && line(caption) ? ' ' + line(caption) : '');
  }
  if (kind === 'note') return line(u) ? `[^margin: ${line(u)}]` : '';
  const t = u.tagName;
  if (/^H[1-6]$/.test(t)) return line(u, sup) ? '#'.repeat(Number(t[1])) + ' ' + line(u, sup) : '';
  if (t === 'UL' || t === 'OL') {
    const first = Number(u.getAttribute('start') ?? 1);
    return [...u.children].map((li) => line(li, sup)).filter(Boolean).map((s, i) => (t === 'OL' ? `${first + i}. ` : '- ') + s).join('\n');
  }
  if (t === 'BLOCKQUOTE') return [...u.children].map((p) => line(p, sup)).filter(Boolean).map((s) => '> ' + s).join('\n>\n');
  return line(u, sup);
}

// ── Cursor position, kept across the reload after a save ──────────────────
function caretNow(units: HTMLElement[], path: string): Caret | null {
  const sel = getSelection();
  if (!sel?.rangeCount) return null;
  const r = sel.getRangeAt(0);
  const unit = units.findIndex((u) => u.contains(r.startContainer));
  if (unit < 0) return null;
  const before = document.createRange();
  before.selectNodeContents(units[unit]);
  before.setEnd(r.startContainer, r.startOffset);
  return { path, unit, offset: before.toString().length };
}
function placeCaret(target: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
  let left = offset;
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const n = node.nodeValue?.length ?? 0;
    if (left <= n) { getSelection()?.collapse(node, left); return; }
    left -= n;
  }
  getSelection()?.collapse(target, target.childNodes.length);
}

// ── Live edit ─────────────────────────────────────────────────────────────
let active = false;

/**
 * Come back into live edit after the reload that follows a save. The note
 * left by save() is kept for a few seconds after resuming, not removed at
 * once: the dev server can reload the page more than once for one save, and
 * each reload should resume. A note older than RESUME_FOR is stale and ignored.
 */
const RESUME_FOR = 20_000, KEEP_NOTE = 6_000;
export function resumeLive() {
  let note: (Caret & { at?: number }) | null = null;
  try { note = JSON.parse(sessionStorage.getItem(RESUME) ?? 'null'); } catch {}
  if (!note || !(Date.now() - (note.at ?? 0) < RESUME_FOR)) { sessionStorage.removeItem(RESUME); return; }
  const article = [...document.querySelectorAll<HTMLElement>('article[data-edit-src]')].find((a) => a.dataset.editSrc === note!.path);
  if (!article) { console.warn('live edit: saved, but this page has no article for', note.path); return; }
  console.info('live edit: resuming after save');
  enterLive(article, note);
  const at = note.at;
  setTimeout(() => {
    try { if (JSON.parse(sessionStorage.getItem(RESUME) ?? 'null')?.at === at) sessionStorage.removeItem(RESUME); } catch {}
  }, KEEP_NOTE);
}

export async function enterLive(article: HTMLElement, resume?: Caret) {
  if (active) return;
  const path = article.dataset.editSrc!;
  const found = article.querySelector<HTMLElement>('.prose');
  const title = article.querySelector<HTMLElement>('h1');
  if (!found) return;
  const prose: HTMLElement = found;
  const res = await fetch(`/__edit/file?path=${encodeURIComponent(path)}`, { headers: H });
  if (!res.ok) { alert(await res.text()); return; }
  active = true;
  const source = await res.text();
  const blocks = sourceBlocks(source);
  const original = (k: number) => source.slice(blocks[k].start, blocks[k].end);

  // Match the page to the source, and decide what can be edited how.
  const units = walkUnits(prose);
  const idx = align(units, blocks);
  units.forEach((u, i) => {
    // Notes written inside a paragraph belong to that paragraph's source.
    if (idx[i] < 0 && u.closest('.margin-notes')) {
      const host = units.indexOf(u.closest('.noted')?.firstElementChild as HTMLElement);
      if (host >= 0) idx[i] = idx[host];
    }
  });
  units.forEach((u, i) => {
    const k = idx[i];
    const kind = kindOf(u, blocks[k], k >= 0 ? original(k) : '');
    u.dataset.leKind = kind;
    if (k >= 0) u.dataset.leSrc = String(k);
    if (kind === 'text') return;
    u.contentEditable = kind === 'note' ? 'true' : 'false';
    if (kind === 'figure') { const cap = u.querySelector('figcaption'); if (cap) cap.contentEditable = 'true'; }
  });
  for (const aside of prose.querySelectorAll<HTMLElement>('.margin-notes')) aside.contentEditable = 'false';
  for (const f of prose.querySelectorAll<HTMLElement>('.footnotes')) f.contentEditable = 'false';

  // Footnotes. Each marker remembers the Markdown it came from; the notes of
  // paragraphs edited as they look can be edited at the bottom.
  const refs = () => [...prose.querySelectorAll<HTMLElement>('a[data-footnote-ref]')].filter((a) => !a.closest('.footnotes'));
  const noteFor = (marker: Element) => {
    const a = marker.matches('a') ? marker : marker.querySelector('a[data-footnote-ref]');
    const href = a?.getAttribute('href') ?? '';
    return href.startsWith('#') ? prose.querySelector<HTMLElement>(`.footnotes li[id="${CSS.escape(href.slice(1))}"]`) : null;
  };
  const markerSource = new WeakMap<Element, { source: string; inline: boolean }>();
  units.forEach((u, i) => {
    if (u.dataset.leKind !== 'text') return;
    const md = original(idx[i]);
    const found = scanNotes(md).filter((n) => n.kind !== 'margin');
    u.querySelectorAll('a[data-footnote-ref]').forEach((a, j) => {
      const n = found[j];
      if (!n || !a.parentElement) return;
      markerSource.set(a.parentElement, { source: md.slice(n.start, n.end), inline: n.kind === 'footnote' });
      const text = n.kind === 'footnote' ? noteFor(a)?.querySelector('p') : null;
      if (text) text.contentEditable = 'true';
    });
  });
  for (const a of refs()) if (a.parentElement) a.parentElement.contentEditable = 'false';
  for (const a of prose.querySelectorAll<HTMLElement>('a[data-footnote-backref]')) a.contentEditable = 'false';

  // What each source block looked like on the page, to tell later which changed:
  // its elements, plus the text of its footnotes. Footnote numbers are left
  // out, since adding a footnote renumbers the ones after it.
  const own = (u: HTMLElement) => u.outerHTML.replace(/(<a [^>]*data-footnote-ref[^>]*>)[^<]*(<\/a>)/g, '$1$2');
  const withNotes = (u: HTMLElement) => own(u) + [...u.querySelectorAll('a[data-footnote-ref]')].map((a) => noteFor(a)?.outerHTML ?? '').join('');
  const before = new WeakMap<HTMLElement, string>();
  const groupHtml = (k: number, list: HTMLElement[]) => list.filter((u) => u.dataset.leSrc === String(k)).map(withNotes).join('');
  const snapshot = new Map<number, string>();
  for (const k of new Set(idx.filter((k) => k >= 0))) snapshot.set(k, groupHtml(k, units));
  for (const u of units) before.set(u, own(u));
  const noteBefore = new WeakMap<Element, string>();
  for (const li of prose.querySelectorAll('.footnotes li')) noteBefore.set(li, li.outerHTML);

  /** A footnote marker as Markdown: as written, unless its note was edited or is new. */
  const footnoteMarkdown: SupFn = (marker) => {
    const known = markerSource.get(marker);
    const li = noteFor(marker);
    if (known && (!known.inline || !li || noteBefore.get(li) === li.outerHTML)) return known.source;
    const text = li?.querySelector('p');
    return text && line(text) ? `[^footnote: ${line(text)}]` : '';
  };
  /** A paragraph's own Markdown, with only its edited footnotes rewritten. */
  const withEditedNotes = (u: HTMLElement, md: string) => {
    const found = scanNotes(md).filter((n) => n.kind !== 'margin');
    const markers = [...u.querySelectorAll('a[data-footnote-ref]')].map((a) => a.parentElement!);
    let out = md;
    for (let j = found.length - 1; j >= 0; j--) {
      if (!markers[j]) continue;
      const next = footnoteMarkdown(markers[j]);
      if (next !== md.slice(found[j].start, found[j].end)) out = out.slice(0, found[j].start) + next + out.slice(found[j].end);
    }
    return out;
  };
  const overrides = new Map<number, string>();
  const titleText = title?.textContent ?? '';

  document.head.append(el('style', { textContent: css, className: 'le-live-style' }));
  document.documentElement.classList.add('le-live');
  document.execCommand('defaultParagraphSeparator', false, 'p');
  document.execCommand('styleWithCSS', false, 'false');
  prose.contentEditable = 'true';
  prose.spellcheck = true;
  if (title) title.contentEditable = 'true';

  // Toolbar
  const status = el('span', { className: 'st ok', textContent: 'no changes' });
  const saveBtn = el('button', { className: 'le-b primary', type: 'button', textContent: 'Save ⌘S' });
  const doneBtn = el('button', { className: 'le-b', type: 'button', textContent: 'Done' });
  const tag = el('span', { textContent: 'experimental' });
  const keys = el('span', { textContent: '⌘B bold · ⌘I italic · ⌘K link · ⌘E code' });
  const noteBtn = el('button', { className: 'le-b', type: 'button', textContent: 'Footnote', title: 'Add a footnote at the cursor (⌘⇧F)' });
  const bar = el('div', { className: 'le-live-bar le-x',
    title: '⌘B bold · ⌘I italic · ⌘K link · ⌘E code · ⌘⇧F footnote. Text goes into the Markdown as typed, so *stars* and [links](…) work too. Blocks with a dashed outline open as Markdown.' },
    el('b', { textContent: 'Live edit' }), tag, status, keys, noteBtn, saveBtn, doneBtn);
  document.body.append(bar);
  // Bottom left, stopping short of the editor's dock in the bottom-right
  // corner. When it's short of room it drops the label, then the key hints.
  const fitBar = () => {
    const dock = document.querySelector('.le-dock');
    bar.style.maxWidth = `${Math.max(240, (dock ? dock.getBoundingClientRect().left : innerWidth) - 28)}px`;
    for (const n of [tag, keys]) n.style.removeProperty('display');
    for (const n of [tag, keys]) if (bar.scrollWidth > bar.clientWidth) n.style.display = 'none';
  };
  fitBar();
  addEventListener('resize', fitBar);

  let dirty = false;
  const setStatus = (text: string, ok = false) => { status.textContent = text; status.classList.toggle('ok', ok); };
  const touch = () => { dirty = true; setStatus('unsaved'); };
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // ── Markdown for blocks that can't be edited as they look ──
  const topLevel = (u: HTMLElement) => { let n: HTMLElement = u; while (n.parentElement && n.parentElement !== prose) n = n.parentElement; return n; };
  const openBoxes = new Map<number, HTMLElement>();
  function openMarkdown(k: number) {
    if (openBoxes.has(k)) { openBoxes.get(k)!.querySelector('textarea')!.focus(); return; }
    const members = walkUnits(prose).filter((u) => u.dataset.leSrc === String(k));
    if (!members.length) return;
    const ta = el('textarea', { value: overrides.get(k) ?? original(k), spellcheck: true });
    const revert = el('button', { className: 'le-b', type: 'button', textContent: 'Revert' });
    const box = el('div', { className: 'le-live-md le-x', contentEditable: 'false' },
      el('div', { className: 'bar' }, el('span', { textContent: 'Markdown · shown on the page after you save' }), revert), ta);
    topLevel(members.at(-1)!).after(box);
    members.forEach((u) => (u.style.display = 'none'));
    // Hold the box's height while the textarea shrinks to be measured, so the page doesn't jump (see fit() in client.ts).
    const fit = () => {
      box.style.minHeight = `${box.offsetHeight}px`;
      ta.style.height = 'auto';
      ta.style.height = `${ta.scrollHeight + 4}px`;
      box.style.minHeight = '';
    };
    ta.addEventListener('input', () => { overrides.set(k, ta.value); fit(); touch(); });
    revert.addEventListener('click', () => {
      overrides.delete(k); box.remove(); openBoxes.delete(k);
      members.forEach((u) => u.style.removeProperty('display'));
      if (!anyChanges()) { dirty = false; setStatus('no changes', true); }
    });
    openBoxes.set(k, box);
    fit();
    ta.focus();
  }
  const anyChanges = () => overrides.size > 0 || (title?.textContent ?? '') !== titleText
    || [...snapshot].some(([k, html]) => groupHtml(k, walkUnits(prose)) !== html);

  // A chip on blocks that aren't edited as they look.
  const chip = el('button', { className: 'le-live-chip le-x', type: 'button' });
  let chipFor: HTMLElement | null = null;
  let hideTimer = 0;
  prose.addEventListener('mouseover', (e) => {
    if (!(e.target instanceof Element)) return;
    const u = e.target.closest<HTMLElement>('[data-le-kind="markdown"], [data-le-kind="fixed"], [data-le-kind="figure"]');
    if (!u || !prose.contains(u)) return;
    clearTimeout(hideTimer);
    chipFor = u;
    const fixed = u.dataset.leKind === 'fixed';
    chip.textContent = fixed ? 'Not editable here' : u.dataset.leKind === 'figure' ? 'Figure Markdown' : 'Edit Markdown';
    chip.disabled = fixed;
    chip.title = fixed ? "This block couldn't be matched to the Markdown file. Use Side by side or Edit." : '';
    const r = u.getBoundingClientRect();
    Object.assign(chip.style, { top: `${r.top + scrollY - 8}px`, left: `${r.right + scrollX - 110}px` });
    document.body.append(chip);
    chip.style.left = `${r.right + scrollX - chip.offsetWidth + 6}px`;
  });
  prose.addEventListener('mouseout', () => { hideTimer = window.setTimeout(() => chip.remove(), 400); });
  chip.addEventListener('mouseenter', () => clearTimeout(hideTimer));
  chip.addEventListener('mouseleave', () => { hideTimer = window.setTimeout(() => chip.remove(), 200); });
  chip.addEventListener('click', () => { if (chipFor?.dataset.leSrc) openMarkdown(Number(chipFor.dataset.leSrc)); chip.remove(); });

  // ── Footnotes: adding, numbering, moving between marker and note ──
  // Numbers follow the order of first mention, as the page will after saving.
  const renumber = () => {
    const list = prose.querySelector<HTMLElement>('section.footnotes ol');
    if (!list) return;
    const order: HTMLElement[] = [];
    for (const a of refs()) {
      const li = noteFor(a);
      if (!li) continue;
      if (!order.includes(li)) order.push(li);
      const n = String(order.indexOf(li) + 1);
      if (a.textContent !== n) a.textContent = n;
    }
    for (const li of list.querySelectorAll<HTMLElement>(':scope > li')) {
      if (!order.includes(li)) li.style.display = 'none';
      else if (li.style.display) { li.style.removeProperty('display'); if (!li.getAttribute('style')) li.removeAttribute('style'); }
    }
    const shown = [...list.children].filter((li) => order.includes(li as HTMLElement));
    if (shown.some((li, i) => li !== order[i])) for (const li of order) list.append(li);
  };
  const toNote = (li: HTMLElement) => {
    const text = li.querySelector<HTMLElement>('p[contenteditable="true"]');
    if (!text) { setStatus("this footnote is edited in its paragraph's Markdown"); return; }
    text.focus({ preventScroll: true });
    const r = document.createRange();
    const back = text.querySelector('[data-footnote-backref]');
    if (back) r.setStartBefore(back); else { r.selectNodeContents(text); r.collapse(false); }
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
    li.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  const toMarker = (li: HTMLElement) => {
    const a = refs().find((x) => noteFor(x) === li);
    if (!a?.parentElement) return;
    prose.focus({ preventScroll: true });
    const r = document.createRange();
    r.setStartAfter(a.parentElement);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
    a.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  let added = 0;
  function addFootnote() {
    const sel = getSelection();
    const r = sel?.rangeCount ? sel.getRangeAt(0) : null;
    const at = r && (r.endContainer.nodeType === Node.ELEMENT_NODE ? (r.endContainer as Element) : r.endContainer.parentElement);
    const unit = at && walkUnits(prose).find((u) => u.contains(at));
    if (!r || !at || at.closest('[contenteditable="true"]') !== prose || !unit || (unit.dataset.leKind ?? 'text') !== 'text') {
      setStatus('put the cursor in the text where the footnote goes');
      return;
    }
    r.collapse(false);
    const link = at.closest('a');
    if (link && unit.contains(link)) r.setStartAfter(link); // not inside a link
    const id = `user-content-fn-new-${++added}`;
    const a = el('a', { href: `#${id}`, id: `user-content-fnref-new-${added}` });
    a.setAttribute('data-footnote-ref', '');
    const marker = el('sup', { contentEditable: 'false' }, a);
    r.insertNode(marker);
    let list = prose.querySelector<HTMLElement>('section.footnotes ol');
    if (!list) {
      list = el('ol');
      const label = el('h2', { className: 'sr-only', id: 'footnote-label', textContent: 'Footnotes' });
      const section = el('section', { className: 'footnotes', contentEditable: 'false' }, label, list);
      section.setAttribute('data-footnotes', '');
      section.dataset.leKind = 'footnotes';
      prose.append(section);
    }
    list.append(el('li', { id }, el('p', { contentEditable: 'true' })));
    renumber();
    touch();
    toNote(noteFor(a)!);
    setStatus('type the footnote; Enter goes back to the text');
  }
  noteBtn.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the text
  noteBtn.addEventListener('click', addFootnote);
  prose.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const marker = e.target.closest('a[data-footnote-ref]');
    const back = e.target.closest('a[data-footnote-backref]');
    if (marker) { e.preventDefault(); const li = noteFor(marker); if (li) toNote(li); }
    else if (back) { e.preventDefault(); const li = back.closest('li'); if (li) toMarker(li); }
  });

  // ── Typing ──
  const singleLine = (t: EventTarget | null) => t instanceof Element && !!t.closest('figcaption, .margin-notes p, .footnotes p, h1');
  prose.addEventListener('input', () => { renumber(); touch(); });
  title?.addEventListener('input', touch);
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === 'Enter' && singleLine(e.target)) {
      e.preventDefault();
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>('.footnotes li') : null;
      if (li) toMarker(li);
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); addFootnote(); return; }
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      const sel = getSelection();
      if (!sel || sel.isCollapsed) { setStatus('select the text to link first'); return; }
      const url = prompt('Link to:', 'https://');
      if (url) document.execCommand('createLink', false, url);
    }
    if (mod && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      const sel = getSelection();
      if (!sel || sel.isCollapsed) return;
      const esc = sel.toString().replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
      document.execCommand('insertHTML', false, `<code>${esc}</code>`);
    }
  };
  prose.addEventListener('keydown', onKey);
  title?.addEventListener('keydown', onKey);
  // Paste plain text only; a blank line in it starts a new paragraph.
  const onPaste = (e: ClipboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (singleLine(e.target)) { document.execCommand('insertText', false, text.replace(/\s+/g, ' ')); return; }
    text.split(/\n\s*\n/).forEach((chunk, i) => {
      if (i) document.execCommand('insertParagraph');
      document.execCommand('insertText', false, chunk.replace(/\s*\n\s*/g, ' '));
    });
  };
  prose.addEventListener('paste', onPaste);
  title?.addEventListener('paste', onPaste);
  prose.addEventListener('drop', (e) => e.preventDefault());

  // ── Saving ──
  async function save() {
    // Stray text typed straight into the body becomes a paragraph.
    for (const n of [...prose.childNodes]) {
      if (n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()) { const p = el('p'); n.replaceWith(p); p.append(n); }
    }
    const now = walkUnits(prose).filter((u) => u.dataset.leKind !== 'fixed' && u.dataset.leKind !== 'footnotes');
    // New blocks (a paragraph started with Enter) belong with the block above them.
    const groups = new Map<number, HTMLElement[]>();
    let current = -1;
    const leading: HTMLElement[] = [];
    for (const u of now) {
      if (u.dataset.leSrc !== undefined && snapshot.has(Number(u.dataset.leSrc))) current = Number(u.dataset.leSrc);
      if (current < 0) { leading.push(u); continue; }
      if (!groups.has(current)) groups.set(current, []);
      groups.get(current)!.push(u);
    }
    if (leading.length && groups.size) groups.get([...groups.keys()][0])!.unshift(...leading);

    const edits: { start: number; end: number; text: string }[] = [];
    for (const [k, html] of snapshot) {
      let text = overrides.get(k);
      if (text === undefined) {
        const members = groups.get(k) ?? [];
        if (members.map(withNotes).join('') === html) continue;
        // The block's own element keeps its Markdown unless it was edited (or
        // can't be rebuilt); a paragraph started with Enter is new Markdown.
        const parts: string[] = [];
        let keptOriginal = false;
        for (const u of members) {
          const was = before.get(u);
          const kind = (u.dataset.leKind ?? 'text') as Kind;
          if (was !== undefined && (kind === 'markdown' || was === own(u))) {
            if (!keptOriginal) parts.push(kind === 'text' ? withEditedNotes(u, original(k)) : original(k));
            keptOriginal = true;
          } else parts.push(toMarkdown(u, kind === 'markdown' ? 'text' : kind, footnoteMarkdown));
        }
        text = parts.filter(Boolean).join('\n\n');
      }
      if (text !== original(k)) edits.push({ start: blocks[k].start, end: blocks[k].end, text });
    }

    let out = source;
    for (const e of edits.sort((a, b) => b.start - a.start)) {
      let { start, end } = e;
      if (!e.text) {
        // Deleting a block: take the blank line after it too (or before it, at the end of the file).
        while (out[end] === '\n' && end < out.length - 1) end++;
        if (end >= out.length - 1) while (start > 0 && out[start - 1] === '\n') start--;
      }
      out = out.slice(0, start) + e.text + out.slice(end);
    }
    const newTitle = (title?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (title && newTitle && newTitle !== titleText.trim()) {
      const fm = bodyStart(out);
      out = out.slice(0, fm).replace(/^title:.*$/m, `title: ${JSON.stringify(newTitle)}`) + out.slice(fm);
    }
    if (out === source) { dirty = false; setStatus('no changes', true); return; }

    saveBtn.disabled = true;
    setStatus('saving…');
    const caret = caretNow(walkUnits(prose), path);
    try {
      const disk = await fetch(`/__edit/file?path=${encodeURIComponent(path)}`, { headers: H }).then((r) => r.text());
      if (disk !== source && !confirm(`${path} changed on disk since live edit started. Save anyway, replacing those changes?`)) {
        setStatus('not saved: the file changed on disk'); return;
      }
      // The dev server reloads the page as soon as the file changes, which can
      // be before the reply to this request arrives. So before writing, leave
      // the note that brings live edit back after the reload, and stop
      // guarding against leaving with unsaved changes (they are being saved).
      sessionStorage.setItem(RESUME, JSON.stringify({ ...(caret ?? { path, unit: -1, offset: 0 }), at: Date.now() }));
      dirty = false;
      const r = await fetch(`/__edit/file?path=${encodeURIComponent(path)}`, { method: 'PUT', headers: H, body: out });
      if (!r.ok) {
        sessionStorage.removeItem(RESUME);
        dirty = true;
        setStatus(`error: ${await r.text()}`);
        return;
      }
      setStatus('saved, reloading…', true);
      // The dev server reloads the page; this is a fallback.
      setTimeout(() => location.reload(), 2000);
    } catch (err) {
      sessionStorage.removeItem(RESUME);
      dirty = true;
      setStatus(`error: ${(err as Error).message}`);
    } finally { saveBtn.disabled = false; }
  }

  saveBtn.addEventListener('click', save);
  doneBtn.addEventListener('click', () => {
    if (dirty && anyChanges() && !confirm('Discard unsaved changes?')) return;
    dirty = false;
    sessionStorage.removeItem(RESUME);
    location.reload();
  });
  addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); }
  });

  if (resume && resume.unit >= 0) {
    const target = walkUnits(prose)[resume.unit];
    if (target) {
      (target.closest('[contenteditable="true"]') as HTMLElement | null)?.focus({ preventScroll: true });
      placeCaret(target, resume.offset);
    }
  }
}

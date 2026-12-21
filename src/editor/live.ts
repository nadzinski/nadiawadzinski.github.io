// Live edit (experimental; dev server only): type straight into a rendered post.
//
// The post's body becomes one editable area that looks exactly like the page.
// Paragraphs, headings, simple lists and quotes are edited as they appear, and
// so are the title, figure captions and margin notes written on their own line.
// Figures, code, and blocks whose Markdown can't be rebuilt from the page (a
// paragraph with a note inside it, say) stay as they are; a click opens their
// Markdown instead.
//
// A formula ($q_i$) is one piece in the text: a click opens its TeX in a small
// box, and Enter (or clicking away) draws it again.
//
// Saving changes only the blocks you touched. Each is turned back into Markdown
// (**bold**, *italic*, `code`, [text](link), $maths$) and spliced into the file; every
// other line stays exactly as it was. Text goes into the file as typed, so
// typing Markdown works too: *word* comes back in italics after the save.
//
// The page reloads after a save (the dev server re-renders it), and live edit
// resumes with the cursor where it was: Save never leaves live edit; Done does.
//
// Copying or cutting across blocks (or a whole block) puts their Markdown on
// the clipboard, margin notes and figures included, and pasting it back puts
// the blocks in as Markdown; see "Copy, cut and paste" below.

import { sourceBlocks, align, bodyStart, sameText, scanNotes, withoutNotes, type SourceBlock } from './blocks';
import { MATH, DISPLAY, mathHTML } from '../lib/math.mjs';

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
.le-live .margin-notes p[contenteditable="true"]:empty::before { content: "Margin note"; color: var(--c-mute); }
.le-live .margin-notes p[contenteditable="true"]:focus { outline: 1px solid var(--c-acclt); outline-offset: 4px; border-radius: 1px; }
.le-note-add { position: absolute; z-index: 45; font: 500 11px/1 var(--mono); letter-spacing: .02em; color: var(--c-accent); background: var(--c-bg);
  border: 1px dashed var(--c-acclt); border-radius: 2px; padding: 4px 7px; cursor: pointer; }
.le-note-add:hover { border: 1px solid var(--c-accent); }
.le-note-tools { position: absolute; z-index: 46; display: flex; gap: 2px; padding: 2px; background: var(--c-bg); border: 1px solid var(--c-acclt);
  border-radius: 3px; box-shadow: 0 1px 6px rgb(0 0 0 / .08); }
.le-note-tools button { font: 500 12px/1 var(--mono); color: var(--c-accent); background: none; border: 0; border-radius: 2px; padding: 3px 7px; cursor: pointer; }
.le-note-tools button:hover:not(:disabled) { background: var(--c-acclt); }
.le-note-tools button:disabled { color: var(--c-rule); cursor: default; }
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
.le-live .math[contenteditable="false"] { cursor: pointer; border-radius: 2px; }
.le-live .math[contenteditable="false"]:hover { background: var(--c-fig); box-shadow: 0 0 0 2px var(--c-fig); }
.le-math-in { font: .8em/1.2 var(--mono); padding: 1px 4px; border: 1px solid var(--c-accent); border-radius: 2px; background: var(--c-bg); color: var(--c-ink); }
.le-live-md { margin: 0 0 1.05em; border: 1px solid var(--c-accent); background: var(--c-fig); }
.le-live-md .bar { display: flex; justify-content: space-between; gap: 8px; align-items: center; padding: 5px 6px 5px 10px;
  border-bottom: 1px solid var(--c-rule); font: 12px/1.3 var(--mono); color: var(--c-mute); }
.le-live-md textarea { display: block; width: 100%; min-height: 70px; border: 0; outline: 0; resize: vertical; padding: 12px 14px;
  background: transparent; color: var(--c-ink); font: 13.5px/1.6 var(--mono); }
.le-live .le-pasted { margin: 0 0 1.05em; white-space: pre-wrap; overflow-wrap: anywhere; font: 13px/1.6 var(--mono); color: var(--c-ink); }
.le-live .le-pasted:not(.le-pasted + .le-pasted)::before { content: "Pasted Markdown · shown on the page after you save"; display: block;
  margin-bottom: 8px; font: 11px/1.3 var(--mono); color: var(--c-mute); white-space: normal; }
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
/** UNSAFE outside formulas: a formula's TeX (backslashes and all) comes back whole from its data-tex. */
const unsafe = (md: string) => UNSAFE.test(md.replace(MATH, 'x'));
const simpleList = (u: HTMLElement) =>
  !u.querySelector('ul, ol, pre, blockquote, table') && [...u.children].every((li) => li.tagName === 'LI' && li.querySelectorAll('p').length <= 1);
const simpleQuote = (u: HTMLElement) => [...u.children].every((c) => c.tagName === 'P');

function kindOf(u: HTMLElement, block: SourceBlock | undefined, md: string): Kind {
  if (u.matches('section.footnotes')) return 'footnotes';
  if (!block) return 'fixed';
  if (block.kind === 'figure') {
    const caption = md.replace(/^::figure\[[^\]]*\]/i, '');
    const shown = u.querySelector('figcaption');
    return u.matches('figure[data-figure]') && !unsafe(caption) && (shown ? sameText(caption, shown) : !caption.trim()) ? 'figure' : 'markdown';
  }
  if (u.closest('.margin-notes')) {
    const body = md.replace(/^\s*\[\^margin:\s*/i, '').replace(/\]\s*$/, '');
    return block.kind === 'margin' && !unsafe(body) && sameText(body, u) ? 'note' : 'markdown';
  }
  // Footnotes are fine (each marker keeps its Markdown); a note inside a paragraph isn't.
  const notes = scanNotes(md);
  const refs = notes.filter((n) => n.kind !== 'margin');
  if (refs.length < notes.length || unsafe(withoutNotes(md)) || refs.some((n) => unsafe(n.body))) return 'markdown';
  if (DISPLAY.test(md)) return 'markdown'; // a formula on its own line: its $$ is kept by editing the Markdown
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
      case 'SPAN': out += c.classList.contains('math') ? `$${c.dataset.tex ?? ''}$` : inline(c, sup); break;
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

// ── Markdown on the clipboard ─────────────────────────────────────────────
/** Blocks copied in live edit, as Markdown. The same text goes on the clipboard as plain text too. */
const MD_TYPE = 'text/x-live-edit-markdown';

/** Markdown split at its blank lines into blocks, each as written (a fenced code block stays whole). */
function mdBlocks(md: string): string[] {
  const out: string[] = [];
  let buf: string[] = [];
  let fence: string | null = null;
  for (const line of md.replace(/\r\n?/g, '\n').split('\n')) {
    if (fence) {
      buf.push(line);
      if (line.trim().startsWith(fence)) fence = null;
    } else if (!line.trim()) {
      if (buf.length) out.push(buf.join('\n'));
      buf = [];
    } else {
      fence = line.trim().match(/^(```|~~~)/)?.[1] ?? null;
      buf.push(line);
    }
  }
  if (buf.length) out.push(buf.join('\n'));
  return out;
}
/** The text of a block that is only a margin note, `[^margin: …]`; otherwise null. */
function marginNoteBody(md: string) {
  const n = scanNotes(md);
  return n.length === 1 && n[0].kind === 'margin' && n[0].start === 0 && n[0].end === md.trimEnd().length ? n[0].body : null;
}
/** A line that starts a Markdown block: a heading, list item, quote, margin note or footnote line, figure, code fence or display formula. */
const BLOCK_LINE = /^(?:\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>)|\[\^(?:margin|footnote):|::figure\[|\s*(?:```|~~~|\$\$))/i;
const looksLikeBlocks = (text: string) => text.split(/\r?\n/).some((l) => BLOCK_LINE.test(l));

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

// ── Keeping the source's own typography ───────────────────────────────────
// The page shows typographic quotes, ellipses and dashes where the Markdown
// may have straight ones (the renderer converts them), so a block rebuilt
// from the page would quietly change ' to ’ all through it. keepTypography()
// compares the rebuilt Markdown with the original with those treated as the
// same, and keeps the original's characters outside the span that changed.
const TYPO: [RegExp, string][] = [[/[‘’]/g, "'"], [/[“”]/g, '"'], [/…/g, '...'], [/—/g, '---'], [/–/g, '--']];
/** A string with typography made plain, and for each plain character the index it came from. */
function plain(s: string) {
  let out = '';
  const from: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let rep = s[i];
    for (const [re, r] of TYPO) if (re.test(s[i])) { rep = r; re.lastIndex = 0; break; }
    for (const c of rep) { out += c; from.push(i); }
  }
  from.push(s.length);
  return { out, from };
}
export function keepTypography(original: string, rebuilt: string) {
  if (original === rebuilt) return rebuilt;
  const a = plain(original), b = plain(rebuilt);
  let pre = 0;
  while (pre < a.out.length && pre < b.out.length && a.out[pre] === b.out[pre]) pre++;
  let suf = 0;
  while (suf < a.out.length - pre && suf < b.out.length - pre && a.out[a.out.length - 1 - suf] === b.out[b.out.length - 1 - suf]) suf++;
  // Back to whole characters of each string (an ellipsis is one character but three plain ones).
  const aStart = a.from[pre], bStart = b.from[pre];
  const aEnd = a.from[a.out.length - suf], bEnd = b.from[b.out.length - suf];
  return original.slice(0, aStart) + rebuilt.slice(bStart, bEnd) + original.slice(aEnd);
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
  // Formulas are one piece each: typed around, not into (a click edits their TeX).
  for (const m of prose.querySelectorAll<HTMLElement>('span.math')) m.contentEditable = 'false';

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
  // An empty style attribute is left out too: setting a style and removing it
  // again leaves one behind (browser tools and extensions do this), and it
  // would make an untouched block look edited. A figure is compared by its
  // caption, not its drawing, which isn't edited here: an interactive figure
  // redraws itself as it is used, and may first draw after this snapshot.
  const html = (e: Element) => {
    let n = e;
    if (e.matches('figure[data-figure]')) {
      n = e.cloneNode(false) as Element;
      const caption = e.querySelector('figcaption');
      if (caption) n.append(caption.cloneNode(true));
    }
    return n.outerHTML.replace(/ style=""/g, '');
  };
  const own = (u: HTMLElement) => html(u).replace(/(<a [^>]*data-footnote-ref[^>]*>)[^<]*(<\/a>)/g, '$1$2');
  const withNotes = (u: HTMLElement) => own(u) + [...u.querySelectorAll('a[data-footnote-ref]')].map((a) => { const li = noteFor(a); return li ? html(li) : ''; }).join('');
  const before = new WeakMap<HTMLElement, string>();
  const groupHtml = (k: number, list: HTMLElement[]) => list.filter((u) => u.dataset.leSrc === String(k)).map(withNotes).join('');
  const snapshot = new Map<number, string>();
  for (const k of new Set(idx.filter((k) => k >= 0))) snapshot.set(k, groupHtml(k, units));
  for (const u of units) before.set(u, own(u));
  const noteBefore = new WeakMap<Element, string>();
  for (const li of prose.querySelectorAll('.footnotes li')) noteBefore.set(li, html(li));

  /** A footnote marker as Markdown: as written, unless its note was edited or is new. */
  const footnoteMarkdown: SupFn = (marker) => {
    const known = markerSource.get(marker);
    const li = noteFor(marker);
    if (known && (!known.inline || !li || noteBefore.get(li) === html(li))) return known.source;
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
  const marginBtn = el('button', { className: 'le-b', type: 'button', textContent: 'Margin note', title: 'Add a margin note beside the paragraph or figure with the cursor (⌘⇧M)' });
  const bar = el('div', { className: 'le-live-bar le-x',
    title: '⌘B bold · ⌘I italic · ⌘K link · ⌘E code · ⌘⇧F footnote · ⌘⇧M margin note. Text goes into the Markdown as typed, so *stars* and [links](…) work too. Blocks with a dashed outline open as Markdown. Hover a paragraph or figure for “+ note”, and a margin note for ↑ ↓ ×.' },
    el('b', { textContent: 'Live edit' }), tag, status, keys, noteBtn, marginBtn, saveBtn, doneBtn);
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
  // The dock can change width while live edit is on (its Live edit button now reads "Live edit: on").
  const dockEl = document.querySelector('.le-dock');
  if (dockEl) new ResizeObserver(fitBar).observe(dockEl);

  let dirty = false;
  const setStatus = (text: string, ok = false) => { status.textContent = text; status.classList.toggle('ok', ok); };
  // Cut and paste change the page themselves, so the browser's undo doesn't
  // know about them: ⌘Z undoes them here (see keep()), but only while nothing
  // else has changed since. `spot` is where a paste goes if the cursor hasn't
  // moved since the last cut or paste.
  const ourUndo: (() => void)[] = [];
  let spot: { node: Node; offset: number; before: Element | null } | null = null;
  const changed = () => { dirty = true; setStatus('unsaved'); };
  const touch = () => { ourUndo.length = 0; spot = null; changed(); };
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // ── Markdown for blocks that can't be edited as they look ──
  const topLevel = (u: HTMLElement) => { let n: HTMLElement = u; while (n.parentElement && n.parentElement !== prose) n = n.parentElement; return n; };
  const openBoxes = new Map<number, HTMLElement>();
  function openMarkdown(k: number) {
    if (openBoxes.has(k)) { openBoxes.get(k)!.querySelector('textarea')!.focus(); return; }
    const members = walkUnits(prose).filter((u) => u.dataset.leSrc === String(k));
    if (!members.length) return;
    ourUndo.length = 0;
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
      ourUndo.length = 0;
      overrides.delete(k); box.remove(); openBoxes.delete(k);
      members.forEach((u) => u.style.removeProperty('display'));
      if (!anyChanges()) { dirty = false; setStatus('no changes', true); }
    });
    openBoxes.set(k, box);
    fit();
    ta.focus();
  }
  let notesChanged = false; // a margin note added, moved or deleted (see below)
  const anyChanges = () => notesChanged || overrides.size > 0 || !!prose.querySelector('.le-pasted') || (title?.textContent ?? '') !== titleText
    || [...snapshot].some(([k, html]) => groupHtml(k, walkUnits(prose)) !== html);

  // A chip on blocks that aren't edited as they look.
  const chip = el('button', { className: 'le-live-chip le-x', type: 'button' });
  let chipFor: HTMLElement | null = null;
  let hideTimer = 0;
  prose.addEventListener('mouseover', (e) => {
    if (!(e.target instanceof Element)) return;
    const u = e.target.closest<HTMLElement>('[data-le-kind="markdown"], [data-le-kind="fixed"], [data-le-kind="figure"]');
    if (!u || !prose.contains(u) || u.classList.contains('le-pasted')) return; // pasted Markdown shows as written already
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

  // ── Margin notes: add one beside a paragraph or figure, move it, delete it ──
  // A note on its own line in the Markdown, `[^margin: …]`, sits beside the
  // block before it. Adding a note puts a new line after its block; moving one
  // takes its line out and puts it after the block it now sits beside;
  // deleting one takes its line out. save() does all three from the page: a
  // note without a source block of its own (data-le-src) is new Markdown in
  // the group of the block before it, and a note block with nothing left in
  // its group is deleted.
  const isHost = (u: HTMLElement) => u.dataset.leSrc !== undefined && (u.tagName === 'P' || u.tagName === 'FIGURE')
    && !u.closest('.margin-notes, .footnotes') && u.style.display !== 'none';
  const hostOf = (note: HTMLElement) => (note.closest('.noted')?.firstElementChild as HTMLElement | null) ?? null;
  // Only notes on a line of their own can move; a note written inside a paragraph is edited in that paragraph's Markdown.
  const movable = (note: HTMLElement) => note.dataset.leSrc === undefined || blocks[Number(note.dataset.leSrc)]?.kind === 'margin';
  /** The block's aside, made (with its div.noted wrapper) if it has none yet. */
  function asideFor(host: HTMLElement, make = true): HTMLElement | null {
    const wrap = host.parentElement;
    if (wrap?.classList.contains('noted') && wrap.firstElementChild === host) return wrap.querySelector<HTMLElement>(':scope > .margin-notes');
    if (!make) return null;
    const w = el('div', { className: 'noted' }), aside = el('aside', { className: 'margin-notes', contentEditable: 'false' });
    host.replaceWith(w);
    w.append(host, aside);
    return aside;
  }
  /** An aside left with no notes goes, and its block comes out of the wrapper. */
  function tidy(aside: HTMLElement | null) {
    if (!aside || aside.querySelector('p')) return;
    const w = aside.parentElement;
    if (w?.classList.contains('noted') && w.firstElementChild) w.replaceWith(w.firstElementChild);
  }
  /** The host block before (-1) or after (1) a note's own host, in page order. */
  function neighbour(note: HTMLElement, step: -1 | 1): HTMLElement | null {
    const all = walkUnits(prose), at = all.indexOf(hostOf(note) ?? note);
    if (at < 0) return null;
    for (let i = at + step; i >= 0 && i < all.length; i += step) if (isHost(all[i])) return all[i];
    return null;
  }
  /** A note leaving its line in the Markdown: from now on it's saved afresh, after the block it sits beside. */
  function release(note: HTMLElement) {
    if (note.dataset.leSrc !== undefined) {
      // One that can't be rebuilt from the page keeps its Markdown as written.
      if (note.dataset.leKind === 'markdown') note.dataset.leMd = original(Number(note.dataset.leSrc));
      delete note.dataset.leSrc;
    }
    before.delete(note);
  }

  const tools = el('div', { className: 'le-note-tools le-x', contentEditable: 'false' });
  const upBtn = el('button', { type: 'button', textContent: '↑', title: 'Move beside the paragraph or figure above' });
  const downBtn = el('button', { type: 'button', textContent: '↓', title: 'Move beside the paragraph or figure below' });
  const delBtn = el('button', { type: 'button', textContent: '×', title: 'Delete this margin note' });
  tools.append(upBtn, downBtn, delBtn);
  let toolsFor: HTMLElement | null = null;
  let toolsTimer = 0;
  function showTools(note: HTMLElement) {
    clearTimeout(toolsTimer);
    if (!movable(note)) { hideTools(); return; }
    toolsFor = note;
    upBtn.disabled = !neighbour(note, -1);
    downBtn.disabled = !neighbour(note, 1);
    document.body.append(tools);
    // Above the note in the margin; beside it when notes sit under their
    // paragraph and there's room to the right of the column, else above it.
    const r = note.getBoundingClientRect(), inMargin = getComputedStyle(note.parentElement!).position === 'absolute';
    const beside = !inMargin && r.right + 10 + tools.offsetWidth < innerWidth - 8;
    tools.style.top = `${(beside ? r.top : r.top - tools.offsetHeight - 6) + scrollY}px`;
    tools.style.left = `${(beside ? r.right + 10 : r.right - tools.offsetWidth + 4) + scrollX}px`;
  }
  function hideTools() { tools.remove(); toolsFor = null; }
  const hideToolsSoon = () => { toolsTimer = window.setTimeout(() => { if (toolsFor && document.activeElement === toolsFor) return; hideTools(); }, 500); };

  const focusEnd = (note: HTMLElement) => { note.focus({ preventScroll: true }); placeCaret(note, (note.textContent ?? '').length); };
  function newNote(host: HTMLElement) {
    const aside = asideFor(host)!;
    const p = el('p', { contentEditable: 'true' });
    p.dataset.leKind = 'note';
    aside.append(p);
    notesChanged = true;
    touch();
    hideAdd();
    focusEnd(p);
    showTools(p);
  }
  function moveNote(note: HTMLElement, step: -1 | 1) {
    const to = neighbour(note, step);
    if (!to) return;
    const from = note.parentElement as HTMLElement;
    hideAdd(); // the page moves under it
    release(note);
    const aside = asideFor(to)!;
    // Moving down, it goes first among the notes already there (nearest where it came from); moving up, last.
    if (step > 0) aside.prepend(note); else aside.append(note);
    tidy(from);
    notesChanged = true;
    touch();
    focusEnd(note);
    note.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    setTimeout(() => showTools(note), 260);
  }
  function deleteNote(note: HTMLElement) {
    if ((note.textContent ?? '').trim() && !confirm('Delete this margin note?')) return;
    const from = note.parentElement as HTMLElement;
    hideAdd();
    note.remove();
    tidy(from);
    hideTools();
    notesChanged = true;
    touch();
  }
  for (const [b, act] of [[upBtn, (n: HTMLElement) => moveNote(n, -1)], [downBtn, (n: HTMLElement) => moveNote(n, 1)], [delBtn, deleteNote]] as const) {
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor in the note
    b.addEventListener('click', () => { if (toolsFor) act(toolsFor); });
  }
  tools.addEventListener('mouseenter', () => clearTimeout(toolsTimer));
  tools.addEventListener('mouseleave', hideToolsSoon);
  prose.addEventListener('focusin', (e) => {
    const note = e.target instanceof Element ? e.target.closest<HTMLElement>('.margin-notes p') : null;
    if (note) showTools(note); else if (toolsFor) hideTools();
  });

  // “+ note” beside the paragraph or figure under the pointer: in the margin
  // where notes sit on a wide screen, below the block where they sit under it.
  const addBtn = el('button', { className: 'le-note-add le-x', type: 'button', textContent: '+ note', title: 'Add a margin note beside this' });
  let addFor: HTMLElement | null = null;
  let addTimer = 0;
  function showAdd(host: HTMLElement) {
    clearTimeout(addTimer);
    addFor = host;
    document.body.append(addBtn);
    const hr = host.getBoundingClientRect(), aside = asideFor(host, false), ar = aside?.getBoundingClientRect();
    const wide = !!aside ? getComputedStyle(aside).position === 'absolute' : innerWidth >= 1220;
    // Under its paragraph a note runs the column's width: put the button beside the column if there's room.
    const roomRight = hr.right + 10 + addBtn.offsetWidth < innerWidth - 8;
    const top = wide ? (ar && ar.height ? ar.bottom + 8 : hr.top + 3)
      : roomRight ? (ar && ar.height ? ar.bottom - addBtn.offsetHeight : hr.top + 3) : (ar && ar.height ? ar.bottom : hr.bottom) + 2;
    const left = wide ? hr.right + 32 : roomRight ? hr.right + 10 : hr.right - addBtn.offsetWidth;
    Object.assign(addBtn.style, { top: `${top + scrollY}px`, left: `${left + scrollX}px` });
  }
  function hideAdd() { addBtn.remove(); addFor = null; }
  prose.addEventListener('mouseover', (e) => {
    if (!(e.target instanceof Element)) return;
    const note = e.target.closest<HTMLElement>('.margin-notes p');
    if (note && prose.contains(note)) showTools(note);
    const block = e.target.closest<HTMLElement>('p, figure');
    const host = note ? hostOf(note) : block && isHost(block) ? block : null;
    if (host && isHost(host)) showAdd(host);
  });
  prose.addEventListener('mouseout', () => { addTimer = window.setTimeout(hideAdd, 600); hideToolsSoon(); });
  addBtn.addEventListener('mouseenter', () => clearTimeout(addTimer));
  addBtn.addEventListener('mouseleave', () => { addTimer = window.setTimeout(hideAdd, 300); });
  addBtn.addEventListener('mousedown', (e) => e.preventDefault());
  addBtn.addEventListener('click', () => { if (addFor) newNote(addFor); });

  /** ⌘⇧M and the bar's button: a note beside the paragraph or figure with the cursor. */
  function addMarginNote() {
    const sel = getSelection();
    const at = sel?.anchorNode ? (sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    const note = at?.closest<HTMLElement>('.margin-notes p');
    const block = at?.closest<HTMLElement>('p, figure');
    const host = note ? hostOf(note) : block && prose.contains(block) && isHost(block) ? block : null;
    if (!host || !isHost(host)) { setStatus('put the cursor in a paragraph first, or hover one for “+ note”'); return; }
    newNote(host);
  }
  marginBtn.addEventListener('mousedown', (e) => e.preventDefault());
  marginBtn.addEventListener('click', addMarginNote);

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
  /** Open a formula's TeX in a small box in its place; Enter or a click away draws it again, Escape leaves it as it was. */
  function editMath(span: HTMLElement) {
    if (span.querySelector('input')) return;
    const was = span.dataset.tex ?? '';
    const input = el('input', { className: 'le-math-in', value: was, spellcheck: false });
    const fit = () => { input.size = Math.max(3, input.value.length + 1); };
    fit();
    span.replaceChildren(input);
    input.focus();
    input.select();
    let finished = false;
    const finish = (keep: boolean) => {
      if (finished) return;
      finished = true;
      const tex = keep ? input.value.trim() : was;
      if (!tex) { span.remove(); touch(); return; }
      const t = document.createElement('template');
      t.innerHTML = mathHTML(tex);
      const drawn = t.content.firstElementChild as HTMLElement;
      drawn.contentEditable = 'false';
      span.replaceWith(drawn);
      if (tex !== was) touch();
    };
    input.addEventListener('input', (e) => { e.stopPropagation(); span.dataset.tex = input.value; fit(); });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
  }
  prose.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    // A formula in text being edited as it looks (not in a block shown as Markdown).
    const math = e.target.closest<HTMLElement>('span.math');
    if (math && math.parentElement?.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true') { e.preventDefault(); editMath(math); return; }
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
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && ourUndo.length) { e.preventDefault(); undoOurs(); return; }
    if (e.key === 'Enter' && singleLine(e.target)) {
      e.preventDefault();
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>('.footnotes li') : null;
      if (li) toMarker(li);
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); addFootnote(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); addMarginNote(); return; }
    if (e.key === 'Backspace' && e.target instanceof Element) {
      const note = e.target.closest<HTMLElement>('.margin-notes p');
      if (note && !(note.textContent ?? '').length && movable(note)) { e.preventDefault(); deleteNote(note); return; }
    }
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
  // Undo from the Edit menu, when the last change was a cut or paste of ours.
  prose.addEventListener('beforeinput', (e) => {
    if (e.inputType !== 'historyUndo' || !ourUndo.length || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    undoOurs();
  });

  // ── Copy, cut and paste ──
  // A selection across blocks, or of a whole block, is copied as the Markdown
  // it came from: each block as written in the file unless it was edited here
  // (then rebuilt, as save() does), margin notes as their [^margin: …] lines,
  // figures as ::figure[…], with a blank line between blocks. The first or
  // last block, if only part of it is selected, gives the Markdown of that
  // part. Notes go with the block they sit beside: all of them when it's
  // taken whole, and a note written inside a paragraph's Markdown only then.
  // Cut then takes the selection off the page itself, and save() deletes the
  // lines of the blocks that went.
  //
  // Pasting that Markdown, or plain text that reads as Markdown blocks, puts
  // each block in as a unit of its own (shown as written until the save
  // renders it), splitting the paragraph at the cursor. A few words inside one
  // paragraph copy as their inline Markdown (*italic*, $maths$, links,
  // footnotes) if plain text would lose something, and paste as typed text.
  interface Pick { u: HTMLElement; whole: boolean; inner: Range }
  const kindOfUnit = (u: HTMLElement) => (u.dataset.leKind ?? 'text') as Kind;
  const isPara = (u: HTMLElement) => /^(P|H[1-6])$/.test(u.tagName);
  const contentsOf = (n: Node) => { const r = document.createRange(); r.selectNodeContents(n); return r; };
  /** Nothing in it but white space. */
  const blank = (n: Element | DocumentFragment) => !(n.textContent ?? '').trim() && !n.querySelector('.math, sup, img, svg, figure');
  /**
   * A margin note on its own line that was matched to the block it sits
   * beside, not to its line (a link or formula early in it can do that): the
   * notes of a block beyond those written inside its Markdown. Its line can't
   * be found to delete, so it can be copied (rebuilt from the page) but not cut.
   */
  const stray = (u: HTMLElement) => {
    if (!u.closest('.margin-notes') || u.dataset.leSrc === undefined || movable(u)) return false;
    const k = u.dataset.leSrc;
    const mine = [...u.parentElement!.children].filter((n) => (n as HTMLElement).dataset.leSrc === k);
    return mine.indexOf(u) >= scanNotes(original(Number(k))).filter((n) => n.kind === 'margin').length;
  };
  /** A margin note written inside its paragraph's Markdown. */
  const inlineNote = (u: HTMLElement) => !!u.closest('.margin-notes') && !movable(u) && !stray(u);

  /** The units a selection takes in, in page order, each whole or in part. */
  function pick(r: Range): Pick[] {
    const out: Pick[] = [];
    for (const u of walkUnits(prose)) {
      if (u.matches('section.footnotes') || !r.intersectsNode(u)) continue;
      const inner = contentsOf(u);
      const from = r.comparePoint(u, 0) < 0, to = r.comparePoint(u, u.childNodes.length) > 0; // the selection starts or ends inside it
      if (from) inner.setStart(r.startContainer, r.startOffset);
      if (to) inner.setEnd(r.endContainer, r.endOffset);
      const head = contentsOf(u), tail = contentsOf(u);
      head.setEnd(inner.startContainer, inner.startOffset);
      tail.setStart(inner.endContainer, inner.endOffset);
      const whole = (!from || blank(head.cloneContents())) && (!to || blank(tail.cloneContents()));
      if (!whole && blank(inner.cloneContents())) continue; // touched only at its edge
      out.push({ u, whole, inner });
    }
    return out;
  }
  /** The picks as blocks: only text is taken in part, and notes go with the block they sit beside. */
  function asBlocks(raw: Pick[]): Pick[] {
    const got = new Map(raw.map((p) => [p.u, { ...p, whole: p.whole || kindOfUnit(p.u) !== 'text' }]));
    for (const p of [...got.values()]) {
      if (!p.whole || p.u.closest('.margin-notes')) continue;
      for (const n of asideFor(p.u, false)?.querySelectorAll<HTMLElement>(':scope > p') ?? []) {
        if (!got.has(n)) got.set(n, { u: n, whole: true, inner: contentsOf(n) });
      }
    }
    for (const u of [...got.keys()]) if (inlineNote(u) && !got.get(hostOf(u)!)?.whole) got.delete(u);
    return walkUnits(prose).filter((u) => got.has(u)).map((u) => got.get(u)!);
  }
  /** Why the picks can't be cut (save() couldn't find a line to delete), or ''. */
  const cantCut = (picks: Pick[]) => {
    const u = picks.find((p) => p.u.dataset.leKind === 'fixed' || stray(p.u))?.u;
    return u ? `can't cut “${(u.textContent ?? '').trim().slice(0, 32)}…”: it isn't matched to its Markdown (use Side by side or Edit)` : '';
  };

  /** A unit's Markdown, as save() would write it: as in the file unless edited here. */
  function unitMarkdown(u: HTMLElement, done: Set<number>): string {
    if (u.dataset.leMd !== undefined) return u.dataset.leMd;
    const kind = kindOfUnit(u);
    const rebuilt = () => toMarkdown(u, kind === 'markdown' || kind === 'fixed' ? 'text' : kind, footnoteMarkdown);
    if (u.dataset.leSrc === undefined) return rebuilt();
    if (stray(u)) return toMarkdown(u, 'note');
    const k = Number(u.dataset.leSrc);
    if (done.has(k) && kind !== 'text') return ''; // a note written inside its paragraph came with the paragraph
    if (overrides.has(k)) { done.add(k); return overrides.get(k)!; }
    const was = before.get(u);
    if (was !== undefined && (kind === 'markdown' || was === own(u))) {
      done.add(k);
      return kind === 'text' ? withEditedNotes(u, original(k)) : original(k);
    }
    return keepTypography(original(k), rebuilt());
  }
  /** The Markdown of part of a text block: as a block of the same kind, or (asLine) only its text. */
  function partMarkdown(u: HTMLElement, inner: Range, asLine = false): string {
    const tmp = document.createElement(u.tagName);
    tmp.append(inner.cloneContents());
    if (u.tagName === 'OL') {
      const first = [...u.children].findIndex((li) => inner.intersectsNode(li));
      tmp.setAttribute('start', String(Number(u.getAttribute('start') ?? 1) + Math.max(0, first)));
    }
    // Footnote markers in the copy keep the Markdown of the ones they were copied from.
    const mine = [...u.querySelectorAll('a[data-footnote-ref]')].filter((a) => inner.intersectsNode(a)).map((a) => a.parentElement!);
    const copies = [...tmp.querySelectorAll('a[data-footnote-ref]')].map((a) => a.parentElement!);
    const sup: SupFn = (s) => { const m = mine[copies.indexOf(s)]; return m ? footnoteMarkdown(m) : ''; };
    const md = asLine ? line(tmp, sup) : toMarkdown(tmp, 'text', sup);
    return u.dataset.leSrc !== undefined ? keepTypography(original(Number(u.dataset.leSrc)), md) : md;
  }
  function blocksMarkdown(picks: Pick[]) {
    const done = new Set<number>();
    return picks.map((p) => (p.whole ? unitMarkdown(p.u, done) : partMarkdown(p.u, p.inner))).filter(Boolean).join('\n\n');
  }
  /** The selection as HTML, for pasting into other programs. */
  function clipHtml(r: Range) {
    const box = el('div');
    box.append(r.cloneContents());
    for (const n of box.querySelectorAll('.le-x')) n.remove();
    for (const n of box.querySelectorAll('[contenteditable]')) n.removeAttribute('contenteditable');
    return box.innerHTML;
  }

  /**
   * The page as it is now, for undo: the body's list of blocks, plus all that's
   * inside the blocks given to add() before they change. restore() puts back
   * the very same nodes, so everything that remembers them (what each block
   * looked like, its footnotes' Markdown) still holds.
   */
  function keep() {
    const kids = new Map<Node, Node[]>([[prose, [...prose.childNodes]]]);
    const texts = new Map<Node, string>();
    const sel = getSelection();
    const at = sel?.anchorNode && sel.focusNode ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] as const : null;
    const was = { overrides: new Map(overrides), boxes: new Map(openBoxes), notesChanged, spot };
    const add = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) { if (!texts.has(n)) texts.set(n, n.nodeValue ?? ''); return; }
      if (!(n instanceof Element) || kids.has(n) || n.matches('svg, .math')) return; // drawings and formulas aren't changed inside
      kids.set(n, [...n.childNodes]);
      n.childNodes.forEach(add);
    };
    const restore = () => {
      for (const [n, list] of kids) (n as Element).replaceChildren(...list);
      for (const [n, v] of texts) if (n.nodeValue !== v) n.nodeValue = v;
      overrides.clear(); was.overrides.forEach((v, k) => overrides.set(k, v));
      openBoxes.clear(); was.boxes.forEach((v, k) => openBoxes.set(k, v));
      notesChanged = was.notesChanged;
      spot = was.spot;
      renumber();
      if (at) {
        const host = (at[0] instanceof Element ? at[0] : at[0].parentElement)?.closest<HTMLElement>('[contenteditable="true"]') ?? prose;
        host.focus({ preventScroll: true });
        try { getSelection()?.setBaseAndExtent(at[0], at[1], at[2], at[3]); } catch {}
      }
    };
    return { add, restore };
  }
  function undoOurs() {
    ourUndo.pop()?.();
    hideTools(); hideAdd(); chip.remove();
    if (anyChanges()) changed(); else { dirty = false; setStatus('no changes', true); }
  }

  const caret = (node: Node, offset: number) => {
    const host = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('[contenteditable="true"]') ?? prose;
    host.focus({ preventScroll: true });
    getSelection()?.collapse(node, offset);
  };
  /** The cursor at the start of the first paragraph or heading from `ref` on; else at the end of the last one before it. */
  function caretNear(ref: Element | null) {
    const list = walkUnits(prose).filter((u) => isPara(u) && kindOfUnit(u) === 'text' && !u.closest('.margin-notes') && u.style.display !== 'none');
    const next = ref ? list.find((u) => u === ref || !!(ref.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING)) : undefined;
    const target = next ?? list.filter((u) => !ref || !!(ref.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_PRECEDING)).at(-1);
    if (!target) { prose.focus({ preventScroll: true }); return; }
    const r = contentsOf(target);
    r.collapse(!!next);
    caret(r.startContainer, r.startOffset);
  }
  /**
   * Takes the picks off the page: whole units go (with an aside they leave
   * empty, or the whole wrapper when its block goes too), and text taken in
   * part is trimmed. The paragraphs either side aren't joined.
   */
  function cutPicks(picks: Pick[]) {
    const first = picks[0], last = picks.at(-1)!;
    let next = topLevel(last.u).nextElementSibling;
    while (next?.classList.contains('le-live-md')) next = next.nextElementSibling;
    const wraps = new Set<HTMLElement>(), keys = new Set<number>();
    for (const p of picks) {
      if (!p.whole) { p.inner.deleteContents(); continue; }
      const w = p.u.closest<HTMLElement>('.noted');
      if (w) wraps.add(w);
      if (p.u.dataset.leSrc !== undefined) keys.add(Number(p.u.dataset.leSrc));
      p.u.remove();
    }
    for (const w of wraps) {
      if (w.querySelector('.margin-notes p')) continue;
      const host = [...w.children].find((c) => !c.matches('.margin-notes, .le-x'));
      if (host) w.replaceWith(host); else w.remove();
    }
    // A block open as Markdown goes with its box, and what was typed there.
    const left = new Set(walkUnits(prose).map((u) => u.dataset.leSrc));
    for (const k of keys) if (!left.has(String(k)) && openBoxes.has(k)) { openBoxes.get(k)!.remove(); openBoxes.delete(k); overrides.delete(k); }
    renumber();
    hideTools(); hideAdd(); chip.remove();
    // The cursor goes where the selection was. When whole blocks went, a paste
    // before the cursor moves goes back exactly there, figures or not.
    spot = null;
    if (!first.whole) caret(first.inner.startContainer, first.inner.startOffset);
    else if (!last.whole) caret(last.inner.startContainer, last.inner.startOffset);
    else {
      caretNear(next);
      const sel = getSelection();
      if (sel?.anchorNode) spot = { node: sel.anchorNode, offset: sel.anchorOffset, before: next };
    }
  }

  function onClip(e: ClipboardEvent, cut: boolean) {
    const sel = getSelection();
    if (!e.clipboardData || !sel?.rangeCount || sel.isCollapsed || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const r = sel.getRangeAt(0);
    if (!prose.contains(r.startContainer) || !prose.contains(r.endContainer)) return;
    const raw = pick(r);
    if (!raw.length) return;
    const data = e.clipboardData;
    if (raw.length === 1 && !raw[0].whole) {
      // A few words: their inline Markdown when plain text would lose
      // something (and a cut is an ordinary delete); otherwise as the browser does it.
      const { u, inner } = raw[0];
      const kind = kindOfUnit(u);
      if (!isPara(u) || (kind !== 'text' && kind !== 'note') || !inner.cloneContents().querySelector('em, i, strong, b, code, a, del, s, .math, sup')) return;
      e.preventDefault();
      data.setData('text/plain', partMarkdown(u, inner, true));
      data.setData('text/html', clipHtml(r));
      if (cut) document.execCommand('delete');
      return;
    }
    e.preventDefault();
    const picks = asBlocks(raw);
    const why = cut ? cantCut(picks) : '';
    if (why) { setStatus(why); return; }
    const md = blocksMarkdown(picks);
    data.setData('text/plain', md);
    data.setData(MD_TYPE, md);
    data.setData('text/html', clipHtml(r));
    if (!cut) return;
    const rec = keep();
    for (const p of picks) rec.add(topLevel(p.u));
    cutPicks(picks);
    changed();
    ourUndo.push(rec.restore);
  }
  prose.addEventListener('copy', (e) => onClip(e, false));
  prose.addEventListener('cut', (e) => onClip(e, true));

  /**
   * Markdown pasted as blocks at the cursor, each a unit of its own whose
   * Markdown save() writes as it is (with the blocks before it, like a new
   * paragraph). Inside a paragraph or heading, it's split there; at its start
   * the blocks go before it, at its end after it (after its notes). Margin
   * notes alone go after the block with the cursor, so they sit beside it.
   */
  function pasteBlocks(source: string) {
    const parts = mdBlocks(source);
    const sel = getSelection();
    if (!parts.length || !sel?.rangeCount) return;
    const rec = keep();
    if (!sel.isCollapsed) {
      const raw = pick(sel.getRangeAt(0));
      const single = raw.length === 1 && !raw[0].whole;
      const picks = single ? raw : asBlocks(raw);
      if (single ? kindOfUnit(raw[0].u) === 'text' : picks.length && !cantCut(picks)) {
        for (const p of picks) rec.add(topLevel(p.u));
        cutPicks(picks);
      } else sel.collapseToEnd();
    }
    const at = sel.getRangeAt(0);
    const made = parts.map((md) => {
      const d = el('div', { className: 'le-pasted', contentEditable: 'false', textContent: md });
      d.dataset.leKind = 'markdown';
      d.dataset.leMd = md;
      return d;
    });
    const end = prose.querySelector(':scope > section.footnotes');
    const putBefore = (ref: Node | null) => { for (const d of made) prose.insertBefore(d, ref ?? end); };
    let rest: HTMLElement | null = null, emptied = false;
    const u = walkUnits(prose).find((x) => x.contains(at.startContainer));
    if (spot && sel.anchorNode === spot.node && sel.anchorOffset === spot.offset && (!spot.before || spot.before.parentElement === prose)) {
      putBefore(spot.before);
    } else if (!u || u.closest('.margin-notes')) {
      // Between blocks, in the body itself.
      let n: Node = at.startContainer;
      while (n.parentNode && n.parentNode !== prose) n = n.parentNode;
      putBefore(n === prose ? prose.childNodes[at.startOffset] ?? null : n.nextSibling);
    } else {
      const top = topLevel(u);
      let last: Element = top; // after the block, its notes and its Markdown box
      while (last.nextElementSibling?.classList.contains('le-live-md')) last = last.nextElementSibling;
      const text = kindOfUnit(u) === 'text' && isPara(u);
      const head = contentsOf(u), tail = contentsOf(u);
      head.setEnd(at.startContainer, at.startOffset);
      tail.setStart(at.startContainer, at.startOffset);
      if (text && top === u && blank(u)) { u.replaceWith(...made); emptied = true; } // an empty paragraph: they take its place
      else if (parts.every((p) => marginNoteBody(p) !== null)) last.after(...made);
      else if (blank(head.cloneContents())) top.before(...made);
      else if (!text || blank(tail.cloneContents())) last.after(...made);
      else {
        rec.add(top);
        rest = document.createElement(u.tagName);
        rest.append(tail.extractContents());
        last.after(...made, rest);
      }
    }
    // Straight after a note that wasn't matched to its line, save() would put the paste before that line, between a block and its notes.
    const units = walkUnits(prose);
    const above = units.slice(0, units.indexOf(made[0])).reverse().find((x) => !x.classList.contains('le-pasted'));
    if (above && stray(above)) { rec.restore(); setStatus("can't paste here: the margin note above isn't matched to its Markdown (use Side by side or Edit)"); return; }
    if (rest) caret(rest, 0);
    else if (emptied) caretNear(made.at(-1)!);
    spot = sel.anchorNode ? { node: sel.anchorNode, offset: sel.anchorOffset, before: made.at(-1)!.nextElementSibling } : null;
    hideTools(); hideAdd(); chip.remove();
    changed();
    ourUndo.push(rec.restore);
  }

  // Paste: Markdown blocks as above; else plain text, a blank line in it starting a new paragraph.
  const onPaste = (e: ClipboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    const md = e.clipboardData?.getData(MD_TYPE) ?? '';
    if (singleLine(e.target)) {
      // A margin note copied whole pastes into a field as its text.
      const one = md ? mdBlocks(md) : [];
      const note = one.length === 1 ? marginNoteBody(one[0]) : null;
      document.execCommand('insertText', false, (note ?? text).replace(/\s+/g, ' '));
      return;
    }
    if (e.target instanceof Node && prose.contains(e.target) && (md || looksLikeBlocks(text))) { pasteBlocks(md || text); return; }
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
    // (With no block left on the page, a paste is all there is: it takes the first block's place.)
    if (leading.length) {
      const k = groups.size ? [...groups.keys()][0] : [...snapshot.keys()][0];
      if (k !== undefined) groups.set(k, [...leading, ...(groups.get(k) ?? [])]);
    }

    const edits: { start: number; end: number; text: string }[] = [];
    for (const [k, html] of snapshot) {
      let text = overrides.get(k);
      if (text !== undefined) {
        // A block opened as Markdown is saved as typed there, followed by any note now beside it, and anything pasted after it.
        const added = (groups.get(k) ?? []).filter((u) => u.dataset.leSrc === undefined && (u.dataset.leMd !== undefined || u.closest('.margin-notes')))
          .map((u) => u.dataset.leMd ?? toMarkdown(u, 'note', footnoteMarkdown)).filter(Boolean);
        if (added.length) text = [text, ...added].join('\n\n');
      } else {
        const members = groups.get(k) ?? [];
        if (members.map(withNotes).join('') === html) continue;
        // The block's own element keeps its Markdown unless it was edited (or
        // can't be rebuilt); a paragraph started with Enter is new Markdown.
        const parts: string[] = [];
        let keptOriginal = false;
        for (const u of members) {
          if (u.dataset.leMd !== undefined) { parts.push(u.dataset.leMd); continue; }
          const was = before.get(u);
          const kind = (u.dataset.leKind ?? 'text') as Kind;
          if (was !== undefined && (kind === 'markdown' || was === own(u))) {
            if (!keptOriginal) parts.push(kind === 'text' ? withEditedNotes(u, original(k)) : original(k));
            keptOriginal = true;
          } else parts.push(toMarkdown(u, kind === 'markdown' ? 'text' : kind, footnoteMarkdown));
        }
        text = parts.filter(Boolean).join('\n\n');
      }
      if (text && overrides.get(k) === undefined) text = keepTypography(original(k), text);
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

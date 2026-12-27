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
// Lists: "- " or "1. " typed at the start of a paragraph makes one there and
// then; see "Lists" below. An edited list is saved as one list, numbered in
// order and evenly spaced, without its empty items (see listMarkdown()).
//
// The page reloads after a save (the dev server re-renders it), and live edit
// resumes with the cursor where it was: Save never leaves live edit; Done does.
//
// Copying or cutting across blocks (or a whole block) puts their Markdown on
// the clipboard, margin notes and figures included, and pasting it back puts
// the blocks in as Markdown; see "Copy, cut and paste" below.
//
// Safeguards: a selection that runs into a margin note stops short of it
// before typing, deleting or cutting (see "Margin notes and stray
// selections"); before writing, save() asks about any note the file would
// lose, and won't write a footnote standing on its own line; the dev server
// won't write a save that loses other blocks not deleted here, unless told to
// (see writeFile() and check-save.ts); and it keeps the file's earlier
// versions, so "Undo last save" can put the last one back (see undoLastSave()).
//
// The browser's own editing can't be trusted beside a block it can't edit (a
// figure, a formula, code): Backspace after one would delete it unseen and
// join what's around it, or leave the paragraph's text loose in the body,
// where the next Enter moved the rest of the post inside one paragraph. So
// those keys are handled here (see "Beside blocks that aren't edited as they
// look"), and settle() puts right anything of the kind that still happens.

import { sourceBlocks, align, bodyStart, sameText, scanNotes, marginStart, withoutNotes, squash, notesIn, loneFootnote, firstWords, listOf, listMarkdown, TAG, type SourceBlock, type Note } from './blocks';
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
.le-live [data-le-picked] { outline: 2px solid var(--c-accent) !important; outline-offset: 6px; }
.le-live figcaption[contenteditable="true"], .le-live .margin-notes p[contenteditable="true"], .le-live .footnotes p[contenteditable="true"] { outline: none; caret-color: var(--c-accent); cursor: text; }
.le-live .footnotes li:focus-within { outline: 1px solid var(--c-acclt); outline-offset: 5px; border-radius: 1px; }
.le-live .footnotes p[contenteditable="true"]:empty::before { content: "Footnote text"; color: var(--c-mute); }
.le-live [data-footnote-ref], .le-live [data-footnote-backref] { cursor: pointer; }
.le-live .margin-notes p[contenteditable="true"]:empty::before { content: "Margin note"; color: var(--c-mute); }
.le-live .margin-notes p[contenteditable="true"]:focus { outline: 1px solid var(--c-acclt); outline-offset: 4px; border-radius: 1px; }
.le-live :is(li, p):has(> .le-item-note) { position: relative; }
.le-live .le-item-note { line-height: 0; vertical-align: super; font-size: 75%; color: var(--c-accent); }
.le-live .le-item-note::before { content: "*"; }
.le-live .le-item-note > span { display: block; margin: .4em 0 .8em; padding: 1px 0 1px 14px; border-left: 2px solid var(--c-rule); font-size: 14.5px; line-height: 1.5;
  color: var(--c-soft); outline: none; caret-color: var(--c-accent); }
.le-live .le-item-note > span:empty::before { content: "Margin note"; color: var(--c-mute); }
@media (min-width: 1024px) {
  .le-live .le-item-note > span { position: absolute; top: 3px; left: calc(100% + var(--note-gap)); width: var(--note-width); margin: 0; padding: 0; border: 0; font-size: 15px; line-height: 1.45; }
}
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
.le-live-bar .st { color: var(--c-str); white-space: nowrap; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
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
const UNSAFE = new RegExp(String.raw`\[\^|<[!?]|<[a-z][a-z0-9+.-]*:[^\s<>]*>|<[^\s<>@]+@[^\s<>]+>|!\[|\]\[|^\s*\[[^\]]+\]:\s|\\(?!<)|^ {4}|^\s*\||^\s*(?:` + '```|~~~)|' + TAG.source, 'im');
/** UNSAFE outside formulas: a formula's TeX (backslashes and all) comes back whole from its data-tex. */
const unsafe = (md: string) => UNSAFE.test(md.replace(MATH, 'x'));
const simpleList = (u: HTMLElement) =>
  !u.querySelector('ul, ol, pre, blockquote, table, input') && [...u.children].every((li) => li.tagName === 'LI' && li.querySelectorAll('p:not(.margin-notes p)').length <= 1);
/** The margin notes written inside a list's items, each beside the text of its item. */
const itemNotes = (u: HTMLElement) => (u.matches('ul, ol') ? [...u.querySelectorAll<HTMLElement>('li > .noted > p + .margin-notes > p')] : []);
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
    const body = marginNoteBody(md.trim()) ?? '';
    return block.kind === 'margin' && !unsafe(body) && sameText(body, u) ? 'note' : 'markdown';
  }
  // Footnotes are fine (each marker keeps its Markdown), and so are margin notes in list items; one inside a paragraph isn't.
  const notes = scanNotes(md);
  const refs = notes.filter((n) => n.kind !== 'margin');
  if (refs.length + itemNotes(u).length !== notes.length || unsafe(withoutNotes(md)) || refs.some((n) => unsafe(n.body))) return 'markdown';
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

/**
 * Text as typed, except that words in angle brackets which Markdown would take
 * for a tag, and not show, are escaped: <add size here>, <table of sizes>.
 * Real tags are left, so typing H<sub>2</sub>O works.
 */
const typed = (s: string) => s.replace(TAG, (all, name?: string, attributes = '') =>
  (name && (/\s[^\s=]+(?=\s|$)/.test(attributes.replace(/\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/g, '=')) || document.createElement(name) instanceof HTMLUnknownElement) ? `\\${all}` : all));

/** `sup` turns a footnote marker, or the mark of a list item's margin note, back into its Markdown. */
function inline(node: Node, sup?: SupFn): string {
  let out = '';
  for (const c of node.childNodes) {
    if (c.nodeType === Node.TEXT_NODE) { out += typed((c.nodeValue ?? '').replace(/\u00a0/g, ' ').replace(/\s*\n\s*/g, ' ')); continue; }
    if (!(c instanceof HTMLElement) || c.classList.contains('le-x') || c.hasAttribute('data-footnote-backref')) continue;
    switch (c.tagName) {
      case 'BR': out += c.nextSibling ? '\\\n' : ''; break; // a trailing <br> only holds an empty line open
      case 'STRONG': case 'B': out += around('**', inline(c, sup)); break;
      case 'EM': case 'I': out += around('*', inline(c, sup)); break;
      case 'DEL': case 'S': out += around('~~', inline(c, sup)); break;
      case 'CODE': out += codeSpan(c.textContent ?? ''); break;
      case 'A': out += `[${inline(c, sup)}](${c.getAttribute('href') ?? ''})`; break;
      case 'IMG': out += `![${c.getAttribute('alt') ?? ''}](${c.getAttribute('src') ?? ''})`; break;
      case 'SUP': out += c.matches('.le-item-note') || c.querySelector('[data-footnote-ref]') ? sup?.(c) ?? '' : inline(c, sup); break;
      case 'SPAN': out += c.classList.contains('math') ? `$${c.dataset.tex ?? ''}$` : inline(c, sup); break;
      default: out += inline(c, sup); // spans and the like that editing leaves behind
    }
  }
  return out;
}
/** One line of text. Line breaks at either end (⇧Enter there) go: as Markdown they'd show a backslash. */
const line = (n: Node, sup?: SupFn) => inline(n, sup).replace(/[ \t]+/g, ' ').replace(/^(?:\s*\\\n)+|(?:\\\n\s*)+$/g, '').trim();

/** Blocks of Markdown one after another, a blank line between them. Lists with nothing between them, and items of a list typed as paragraphs (“1. …”, “2. …”), are one list. */
function inOrder(parts: string[]) {
  const out: string[] = [];
  for (const md of parts) {
    const a = listOf(out.at(-1) ?? ''), b = listOf(md);
    if (a && b && a.mark === b.mark) out[out.length - 1] = listMarkdown({ ...a, items: [...a.items, ...b.items] });
    else out.push(md);
  }
  return out.join('\n\n');
}
/** A list marker typed with nothing after it. (A longer number is likelier a year.) */
const BARE_MARKER = /^(?:[-*+]|\d{1,3}[.)])$/;

/** How a list is written in Markdown: its marker, then “spaced” if there are blank lines between its items. Kept on the element, so that a list split in two is written the same way. */
const listStyle = (u: HTMLElement) => u.dataset.leList ?? (u.tagName === 'OL' ? '.' : '-');

/** `asWritten` gives the Markdown of a list item that hasn't been edited. */
function toMarkdown(u: HTMLElement, kind: Kind, sup?: SupFn, asWritten?: (li: Element) => string | undefined): string {
  if (kind === 'figure') {
    const caption = u.querySelector('figcaption');
    return `::figure[${u.dataset.figure}]` + (caption && line(caption) ? ' ' + line(caption) : '');
  }
  if (kind === 'note') return line(u) ? `${marginStart(u.dataset.words)}${line(u)}]` : '';
  const t = u.tagName;
  if (/^H[1-6]$/.test(t)) return line(u, sup) ? '#'.repeat(Number(t[1])) + ' ' + line(u, sup) : '';
  if (t === 'UL' || t === 'OL') {
    const [mark, spaced] = listStyle(u).split(' ');
    return listMarkdown({ mark, first: Number(u.getAttribute('start') ?? 1), spaced: !!spaced, items: [...u.children].map((li) => asWritten?.(li) ?? line(li, sup).replace(BARE_MARKER, '')) });
  }
  if (t === 'BLOCKQUOTE') return [...u.children].map((p) => line(p, sup)).filter(Boolean).map((s) => '> ' + s).join('\n>\n');
  return line(u, sup);
}

// ── Markdown on the clipboard ─────────────────────────────────────────────
/** Blocks copied in live edit, as Markdown. The same text goes on the clipboard as plain text too. */
const MD_TYPE = 'text/x-live-edit-markdown';
/** Words copied from inside a paragraph, as inline Markdown: pasted back as text in the line, whatever they start with. */
const INLINE_TYPE = 'text/x-live-edit-inline';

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
/**
 * A line that starts a Markdown block: a heading, list item, quote, margin
 * note, figure, code fence or display formula. Not a footnote: one is always
 * written inside its paragraph, and on a line of its own shows only its number.
 */
const BLOCK_LINE = /^(?:\s{0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>)|\[\^margin(?:[ \t]+[\"“][^\"”\n]+[\"”])?:|::figure\[|\s*(?:```|~~~|\$\$))/i;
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

/**
 * "Undo last save" (live edit's bar, and the dock): after a confirm, put the
 * file back as it was before its last save. The dev server keeps a version of
 * the file before every write (src/editor/integration.mjs) and does the
 * putting back, keeping the version it replaces too; a second undo goes back
 * one save further. As after a save, the dev server then reloads the page.
 * `beforeWrite` runs once the undo is confirmed, just before the file changes.
 * Returns what to tell the writer if nothing was written, or '' once it was.
 */
export async function undoLastSave(path: string, { unsaved = false, beforeWrite }: { unsaved?: boolean; beforeWrite?: () => void } = {}) {
  const file = `/__edit/file?path=${encodeURIComponent(path)}`;
  const r = await fetch(`${file}&versions`, { headers: H });
  if (!r.ok) return `error: ${await r.text()}`;
  const { undo } = (await r.json()) as { undo: { name: string; at: string } | null };
  if (!undo) return 'no earlier save to undo';
  const when = new Date(undo.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  if (!confirm(`Undo the last save of ${path.split('/').pop()} (${when})?\n\nThe file goes back to how it was before that save. The version there now is kept as a backup.`
    + (unsaved ? '\n\nYour unsaved changes on this page will be lost.' : ''))) return 'not undone';
  beforeWrite?.();
  const w = await fetch(`${file}&restore=${encodeURIComponent(undo.name)}`, { method: 'PUT', headers: H });
  if (!w.ok) return `error: ${await w.text()}`;
  setTimeout(() => location.reload(), 2000); // the dev server reloads the page; this is a fallback
  return '';
}

/**
 * Writes the file. If the dev server won't, because the save would lose
 * something (422, saying what: see check-save.ts), asks whether to save
 * anyway. `removed`: the source blocks deleted from on purpose, which live
 * edit knows. Returns '' once written, else what to tell the writer.
 */
export async function writeFile(path: string, text: string, removed?: Iterable<number>): Promise<string> {
  const headers: Record<string, string> = removed ? { ...H, 'x-removed': [...removed].join(',') } : H;
  const put = (anyway = '') => fetch(`/__edit/file?path=${encodeURIComponent(path)}${anyway}`, { method: 'PUT', headers, body: text });
  let r = await put();
  if (r.status === 422) {
    if (!confirm(`${await r.text()}\n\nSave anyway?`)) return 'not saved: the file is as it was, and your text is still here';
    r = await put('&anyway');
  }
  return r.ok ? '' : `error: ${await r.text()}`;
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
  // On narrow screens a script turns the notes into marks and a panel (src/scripts/margin-notes.ts): here they show in the text, as written.
  document.documentElement.classList.add('plain-notes');
  document.dispatchEvent(new Event('plain-notes'));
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
    if (kind === 'text') {
      const list = u.matches('ul, ol') ? listOf(original(k)) : null;
      if (list) u.dataset.leList = list.mark + (list.spaced ? ' spaced' : '');
      for (const n of list ? u.children : [u]) if (!n.hasChildNodes()) n.append(el('br')); // an empty heading or item needs a line for the cursor
      return;
    }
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

  // The file's notes, for the check before saving (see lostNotes()): each
  // margin note and footnote, with the element that shows it where there's
  // one to follow (a margin note's paragraph, a footnote's marker).
  interface FileNote { kind: Note['kind']; body: string; k: number; el: Element | null }
  const fileNotes: FileNote[] = [];
  blocks.forEach((_, k) => { for (const n of scanNotes(original(k))) fileNotes.push({ kind: n.kind, body: n.body, k, el: null }); });
  /** The j-th margin note (or footnote) of block k is shown by el. */
  const shownBy = (k: number, margin: boolean, j: number, el: Element) => {
    const n = fileNotes.filter((f) => f.k === k && (f.kind === 'margin') === margin)[j];
    if (n && !n.el) n.el = el;
  };
  units.forEach((u) => {
    if (!u.closest('.margin-notes') || u.dataset.leSrc === undefined) return;
    const k = Number(u.dataset.leSrc);
    // A note on its own line, or one written inside the paragraph it sits beside.
    const mine = [...u.parentElement!.children].filter((n) => (n as HTMLElement).dataset.leSrc === u.dataset.leSrc);
    shownBy(k, true, blocks[k].kind === 'margin' ? 0 : mine.indexOf(u), u);
  });
  /** Notes of the file taken out on purpose: by a note's × or Backspace in it when empty, or with their whole block in a cut. */
  const meant = new Set<FileNote>();
  /** Source blocks deleted from, or opened as Markdown: any other that a save would lose, the dev server objects to (see writeFile()). */
  const removed = new Set<number>();
  const deletedFrom = (u: HTMLElement | null | undefined) => { if (u?.dataset.leSrc !== undefined) removed.add(Number(u.dataset.leSrc)); };
  /** The notes shown by u or inside it go on purpose; with `block`, so do the rest of its block's (those not followed to an element). */
  const goneOnPurpose = (u: HTMLElement, block = false) => {
    deletedFrom(u);
    for (const n of fileNotes) {
      if (n.el ? n.el === u || u.contains(n.el) : block && String(n.k) === u.dataset.leSrc) meant.add(n);
    }
  };

  // A margin note written inside a list item goes into the item's text while
  // it's edited, as a mark with the note in it (shown where the note was): so
  // it moves, splits off and is copied with that text, as a footnote's number
  // is, and the browser has one paragraph to edit. (Known by number, not by
  // element: joining two items, the browser puts a copy of the mark in.)
  const noteMarks: { source: string; looked: string }[] = [];
  units.forEach((u, i) => {
    if (u.dataset.leKind !== 'text') return;
    const written = scanNotes(original(idx[i])).filter((n) => n.kind === 'margin');
    itemNotes(u).forEach((note, j) => {
      const { start, end, body } = written[j], text = el('span', {}, ...[...note.childNodes]);
      text.contentEditable = String(!unsafe(body) && sameText(body, text)); // else it stays as written
      const mark = el('sup', { className: 'le-item-note', contentEditable: 'false' }, text);
      mark.dataset.leNote = String(noteMarks.push({ source: original(idx[i]).slice(start, end), looked: text.innerHTML }) - 1);
      note.closest('.noted')!.firstElementChild!.append(mark);
      shownBy(idx[i], true, j, text);
    });
    for (const wrap of u.querySelectorAll('li > .noted')) wrap.replaceWith(wrap.firstElementChild!);
  });

  units.forEach((u, i) => {
    if (u.dataset.leKind !== 'text') return;
    const md = original(idx[i]);
    const found = scanNotes(md).filter((n) => n.kind !== 'margin');
    u.querySelectorAll('a[data-footnote-ref]').forEach((a, j) => {
      const n = found[j];
      if (!n || !a.parentElement) return;
      markerSource.set(a.parentElement, { source: md.slice(n.start, n.end), inline: n.kind === 'footnote' });
      shownBy(idx[i], false, j, a.parentElement);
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
  // would make an untouched block look edited; so is the mark on a selected
  // block. A figure is compared by its caption, not its drawing, which isn't
  // edited here: an interactive figure redraws itself as it is used, and may
  // first draw after this snapshot.
  const html = (e: Element) => {
    let n = e;
    if (e.matches('figure[data-figure]')) {
      n = e.cloneNode(false) as Element;
      const caption = e.querySelector('figcaption');
      if (caption) n.append(caption.cloneNode(true));
    }
    return n.outerHTML.replace(/ (?:style|data-le-picked)=""/g, '');
  };
  const own = (u: HTMLElement) => html(u).replace(/(<a [^>]*data-footnote-ref[^>]*>)[^<]*(<\/a>)/g, '$1$2');
  const withNotes = (u: HTMLElement) => own(u) + [...u.querySelectorAll('a[data-footnote-ref]')].map((a) => { const li = noteFor(a); return li ? html(li) : ''; }).join('');
  const before = new WeakMap<HTMLElement, string>();
  const groupHtml = (k: number, list: HTMLElement[]) => list.filter((u) => u.dataset.leSrc === String(k)).map(withNotes).join('');
  const snapshot = new Map<number, string>();
  for (const k of new Set(idx.filter((k) => k >= 0))) snapshot.set(k, groupHtml(k, units));
  for (const u of units) before.set(u, own(u));
  /** The items of the file's lists: how each looked, and its Markdown. */
  const itemBefore = new WeakMap<Element, { looked: string; md: string }>();
  units.forEach((u, i) => {
    const list = u.dataset.leList === undefined ? null : listOf(original(idx[i]));
    if (list?.items.length === u.children.length) list.items.forEach((md, j) => itemBefore.set(u.children[j], { looked: own(u.children[j] as HTMLElement), md }));
  });
  const noteBefore = new WeakMap<Element, string>();
  for (const li of prose.querySelectorAll('.footnotes li')) noteBefore.set(li, html(li));

  /** A footnote marker (or an item's margin note) as Markdown: as written, unless its note was edited or is new. */
  const footnoteMarkdown: SupFn = (marker) => {
    if (marker.dataset.leNote !== undefined) {
      const { source, looked } = noteMarks[Number(marker.dataset.leNote)], text = marker.firstElementChild;
      return text?.innerHTML === looked ? source : text && line(text) ? keepTypography(source, `${marginStart(scanNotes(source)[0]?.words)}${line(text)}]`) : '';
    }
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
  const itemAsWritten = (li: Element) => {
    const was = itemBefore.get(li);
    return was?.looked === own(li as HTMLElement) ? withEditedNotes(li as HTMLElement, was!.md) : undefined;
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
  const undoSaveBtn = el('button', { className: 'le-b', type: 'button', textContent: 'Undo last save', title: 'Put the file back as it was before its last save (the dev server keeps its last 20 versions)' });
  const bar = el('div', { className: 'le-live-bar le-x',
    title: '⌘B bold · ⌘I italic · ⌘K link · ⌘E code · ⌘⇧F footnote · ⌘⇧M margin note. Text goes into the Markdown as typed, so *stars* and [links](…) work too. Blocks with a dashed outline open as Markdown. Hover a paragraph or figure for “+ note”, and a margin note for ↑ ↓ ×.' },
    el('b', { textContent: 'Live edit' }), tag, status, keys, noteBtn, marginBtn, undoSaveBtn, saveBtn, doneBtn);
  document.body.append(bar);
  // Bottom left, stopping short of the editor's dock in the bottom-right
  // corner. When it's short of room it drops the label, then the key hints,
  // shortens "Undo last save", and then takes two lines. A long message is
  // cut short (all of it shows on hover).
  const fitBar = () => {
    const dock = document.querySelector('.le-dock');
    bar.style.maxWidth = `${Math.max(240, (dock ? dock.getBoundingClientRect().left : innerWidth) - 28)}px`;
    // Short of room: the last button runs past the bar's padding (scrollWidth misses a small overrun).
    const over = () => {
      const cs = getComputedStyle(bar);
      return doneBtn.getBoundingClientRect().right > bar.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) + 0.5;
    };
    status.style.flex = 'none';
    bar.style.removeProperty('flex-wrap');
    undoSaveBtn.textContent = 'Undo last save';
    for (const n of [tag, keys]) n.style.removeProperty('display');
    for (const n of [tag, keys]) if (over()) n.style.display = 'none';
    if (over()) undoSaveBtn.textContent = 'Undo save';
    if (over()) bar.style.flexWrap = 'wrap'; // two lines, rather than running under the dock
    status.style.removeProperty('flex');
  };
  fitBar();
  document.fonts.ready.then(fitBar); // measured again in the bar's own font
  addEventListener('resize', fitBar);
  // The dock can change width while live edit is on (its Live edit button now reads "Live edit: on").
  const dockEl = document.querySelector('.le-dock');
  if (dockEl) new ResizeObserver(fitBar).observe(dockEl);

  let dirty = false;
  const setStatus = (text: string, ok = false) => {
    status.classList.toggle('ok', ok);
    if (status.textContent === text) return;
    status.textContent = status.title = text;
    fitBar();
  };
  // A message that typing doesn't replace with "unsaved" straight away.
  let holdUntil = 0;
  const hint = (text: string) => { setStatus(text); holdUntil = Date.now() + 5000; };
  // Cut and paste, and deleting a figure or the like, change the page
  // themselves, so the browser's undo doesn't know about them: ⌘Z undoes them
  // here (see keep()) when the page is as the last of them left it, so first
  // the browser undoes whatever was typed since. `spot` is where a paste goes
  // if the cursor hasn't moved since the last cut or paste.
  // ⌘⇧Z does one again, on the page as undoing it left it.
  interface Ours { restore: () => void; after: string }
  const ourUndo: Ours[] = [], ourRedo: (Ours & { undo: Ours })[] = [];
  const looks = () => walkUnits(prose).map(html).join('');
  const didOurs = (restore: () => void) => { changed(); ourRedo.length = 0; ourUndo.push({ restore, after: looks() }); };
  const oursIsNext = (list: Ours[] = ourUndo) => list.length > 0 && list.at(-1)!.after === looks();
  let spot: { node: Node; offset: number; before: Element | null } | null = null;
  const changed = () => { dirty = true; if (Date.now() >= holdUntil) setStatus('unsaved'); };
  const touch = () => { spot = null; changed(); };
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

  // ── Markdown for blocks that can't be edited as they look ──
  const topLevel = (u: HTMLElement) => { let n: HTMLElement = u; while (n.parentElement && n.parentElement !== prose) n = n.parentElement; return n; };
  const openBoxes = new Map<number, HTMLElement>();
  function openMarkdown(k: number) {
    if (openBoxes.has(k)) { openBoxes.get(k)!.querySelector('textarea')!.focus(); return; }
    const members = walkUnits(prose).filter((u) => u.dataset.leSrc === String(k));
    if (!members.length) return;
    ourUndo.length = ourRedo.length = 0;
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
      ourUndo.length = ourRedo.length = 0;
      overrides.delete(k); box.remove(); openBoxes.delete(k);
      members.forEach((u) => u.style.removeProperty('display'));
      if (!anyChanges()) { dirty = false; setStatus('no changes', true); }
    });
    openBoxes.set(k, box);
    fit();
    ta.focus();
  }
  let notesChanged = false; // a margin note added, moved or deleted (see below)
  const anyChanges = () => notesChanged || overrides.size > 0 || (title?.textContent ?? '') !== titleText
    || walkUnits(prose).some((u) => !before.has(u) && !blank(u) && !u.matches('.footnotes')) // new, or pasted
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
  const movable = (note: HTMLElement) => !note.closest('li') && (note.dataset.leSrc === undefined || blocks[Number(note.dataset.leSrc)]?.kind === 'margin');
  /** The block's aside, made (with its div.noted wrapper) if it has none yet. */
  function asideFor(host: HTMLElement, make = true): HTMLElement | null {
    const wrap = host.parentElement;
    if (wrap?.classList.contains('noted') && wrap.firstElementChild === host) return wrap.querySelector<HTMLElement>(':scope > .margin-notes');
    if (!make) return null;
    const w = el('div', { className: 'noted' }), aside = el('div', { className: 'margin-notes', contentEditable: 'false' });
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
    goneOnPurpose(note);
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
    const wide = !!aside ? getComputedStyle(aside).position === 'absolute' : innerWidth >= 1024;
    // Under its paragraph a note runs the column's width: put the button beside the column if there's room.
    const roomRight = hr.right + 10 + addBtn.offsetWidth < innerWidth - 8;
    const top = wide ? (ar && ar.height ? ar.bottom + 8 : hr.top + 3)
      : roomRight ? (ar && ar.height ? ar.bottom - addBtn.offsetHeight : hr.top + 3) : (ar && ar.height ? ar.bottom : hr.bottom) + 2;
    const left = wide ? hr.right + 40 : roomRight ? hr.right + 10 : hr.right - addBtn.offsetWidth;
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
    const list = e.target.closest<HTMLElement>('ul[data-le-kind="markdown"], ol[data-le-kind="markdown"]');
    if (marker) { e.preventDefault(); const li = noteFor(marker); if (li) toNote(li); }
    else if (back) { e.preventDefault(); const li = back.closest('li'); if (li) toMarker(li); }
    else if (list?.dataset.leSrc && getSelection()?.isCollapsed) { e.preventDefault(); openMarkdown(Number(list.dataset.leSrc)); }
  });

  // ── Margin notes and stray selections ──
  // A block's notes sit in an aside that isn't editable itself (each note in
  // it is), so typing over, deleting or cutting a selection that runs from
  // the block into one of its notes would take the whole aside, notes and
  // all. Such a selection is first cut short at the end of the block's own
  // text (its caption, for a figure), or, if it started in a note, at the end
  // of that note. A selection inside one note is left alone, and so is a cut
  // that takes the note's block whole: that takes the block's notes with it,
  // as before. Otherwise a note goes only by its × or by Backspace when it's
  // empty.
  const elOf = (n: Node) => (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement);
  const CLAMPED = 'margin note kept: the selection stopped at the end of the paragraph';
  /**
   * Cuts the selection short of any margin note it runs into, as above;
   * `cut`: unless it takes the note's block whole. Returns what to tell the
   * writer if the selection changed, else ''.
   */
  function clampToNotes(cut: boolean): string {
    const sel = getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return '';
    const r = sel.getRangeAt(0);
    if (!prose.contains(r.commonAncestorContainer)) return '';
    const from = elOf(r.startContainer)?.closest<HTMLElement>('.margin-notes p') ?? null;
    if (from && from === elOf(r.endContainer)?.closest('.margin-notes p')) return ''; // inside one note
    const aside = [...prose.querySelectorAll<HTMLElement>('.margin-notes')].find((a) => r.intersectsNode(a));
    if (!aside) return '';
    let stop: Element | null = null, why = CLAMPED;
    if (aside.contains(r.startContainer)) { stop = from; why = 'the selection stopped at the end of the margin note'; }
    else {
      const host = aside.parentElement?.classList.contains('noted') ? aside.parentElement.firstElementChild : null;
      if (!host || host === aside) return '';
      // (The body's own offsets: a block selected as one, by selectLocked().)
      if ((cut || (r.startContainer === prose && r.endContainer === prose)) && pick(r).some((p) => p.u === host && p.whole)) return '';
      const caption = elOf(r.startContainer)?.closest('figcaption');
      stop = caption && host.contains(caption) ? caption : host;
      if (cut) why += ' (to cut a block with its notes, select all of it)';
    }
    const start = r.startContainer, offset = r.startOffset; // focusing can replace the selection's range
    const editing = elOf(start)?.closest<HTMLElement>('[contenteditable="true"]');
    if (editing && document.activeElement !== editing) editing.focus({ preventScroll: true });
    if (!stop) { sel.collapse(start, offset); return why; }
    const end = contentsOf(stop);
    end.collapse(false);
    sel.setBaseAndExtent(start, offset, end.endContainer, end.endOffset);
    return why;
  }
  /** The block with the cursor at its very end (forward) or start; null anywhere else, and in a margin note. */
  function atEdge(forward: boolean): HTMLElement | null {
    const sel = getSelection();
    if (!sel?.rangeCount || !sel.isCollapsed) return null;
    const at = sel.getRangeAt(0);
    const u = walkUnits(prose).find((x) => x.contains(at.startContainer));
    if (!u || u.closest('.margin-notes')) return null;
    const rest = contentsOf(u);
    if (forward) rest.setStart(at.startContainer, at.startOffset); else rest.setEnd(at.startContainer, at.startOffset);
    const between = rest.cloneContents(); // a line break counts, but for the one that holds the last line open
    return blank(between) && between.querySelectorAll('br').length <= (forward ? 1 : 0) ? u : null;
  }
  /**
   * With the cursor at the end of a block with notes (forward: Delete), or at
   * the start of the block after one (Backspace), the browser would delete
   * the notes' aside: what to tell the writer instead, else ''.
   */
  function besideNotes(forward: boolean): string {
    const u = atEdge(forward);
    if (!u || (!forward && isList(u))) return ''; // (the first item leaves its list: see leaveList())
    if (forward) return u.nextElementSibling?.matches('.margin-notes') ? 'margin note kept: Delete stops at the end of a paragraph with notes' : '';
    const top = topLevel(u);
    return (top === u || top.firstElementChild === u) && top.previousElementSibling?.matches('.noted')
      ? 'margin note kept: Backspace stops at the start of a paragraph after notes' : '';
  }
  /** Part of the page that takes in some of a margin note's aside, and isn't inside one note. */
  const reachesNotes = (r: StaticRange | Range) => {
    const note = (n: Node) => elOf(n)?.closest('.margin-notes p');
    if (note(r.startContainer) && note(r.startContainer) === note(r.endContainer)) return false;
    const live = document.createRange();
    try { live.setStart(r.startContainer, r.startOffset); live.setEnd(r.endContainer, r.endOffset); } catch { return false; }
    return [...prose.querySelectorAll('.margin-notes')].some((a) => live.intersectsNode(a));
  };

  // ── Beside blocks that aren't edited as they look ──
  // Backspace at the start of the paragraph after a figure, formula, code or
  // the like (or Delete at the end of the one before) selects it, and pressed
  // again deletes it. A selection that starts or ends with one is taken off
  // the page as a cut takes it: the browser would leave it there, and put
  // what's typed somewhere else.
  const isLocked = (n: Element) => n.getAttribute('contenteditable') === 'false';
  /** The body's child just beyond the cursor, which the browser would delete, or delete past, if it isn't edited as it looks. */
  function lockedBeside(forward: boolean): HTMLElement | null {
    const u = atEdge(forward), beyond = (n: Element) => (forward ? n.nextElementSibling : n.previousElementSibling);
    let n = u && beyond(topLevel(u));
    while (n instanceof HTMLElement && n.style.display === 'none') n = beyond(n);
    return n instanceof HTMLElement && isLocked(n.matches('.noted') ? n.firstElementChild ?? n : n) ? n : null;
  }
  /** Where the cursor was when selectLocked() selected a block, to go back to for anything but deleting it. */
  let cameFrom: { node: Node; offset: number; block: HTMLElement } | null = null;
  const lockedSelected = () => {
    const sel = getSelection();
    return !!cameFrom && !!sel?.rangeCount && !sel.isCollapsed && sel.anchorNode === prose && prose.childNodes[sel.anchorOffset] === cameFrom.block;
  };
  function backFromLocked() {
    if (cameFrom?.node.isConnected) caret(cameFrom.node, cameFrom.offset);
    cameFrom = null;
  }
  /** Selects such a block, for a second press to delete. Returns what to tell the writer. */
  function selectLocked(n: HTMLElement): string {
    if (n.matches('.footnotes')) return 'nothing deleted: a footnote goes with its number in the text';
    if (n.matches('.le-live-md')) return 'nothing deleted: the block here is open as Markdown';
    const r = document.createRange();
    r.selectNode(n);
    const why = cantCut(asBlocks(pick(r)), 'delete');
    if (why) return why;
    const sel = getSelection()!;
    cameFrom = { node: sel.anchorNode!, offset: sel.anchorOffset, block: n };
    sel.setBaseAndExtent(prose, r.startOffset, prose, r.endOffset);
    const what = n.matches('.noted') ? 'block and its margin notes' : n.tagName === 'FIGURE' ? 'figure' : n.matches('.math-display') ? 'formula' : 'block';
    return `${what} selected: press again to delete`;
  }
  /**
   * A selection that starts or ends with such a block (or takes in one that
   * has no Markdown to delete): deletes it, with `text` in its place unless
   * that's null. False for any other selection, which the browser can do.
   */
  function replaceLocked(text: string | null): boolean {
    const sel = getSelection();
    const r = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    if (!r || elOf(r.commonAncestorContainer)?.closest('[contenteditable="true"]') !== prose) return false;
    const raw = pick(r), ends = raw.length ? [raw[0], raw.at(-1)!] : [];
    if (!ends.some((p) => p.whole && isLocked(p.u)) && !raw.some((p) => kindOfUnit(p.u) === 'fixed')) return false;
    const picks = asBlocks(raw), why = cantCut(picks, 'delete');
    if (why) { hint(why); return true; }
    const rec = keep(), byKey = lockedSelected();
    for (const p of picks) rec.add(topLevel(p.u));
    cutPicks(picks);
    if (byKey) backFromLocked();
    else if (text !== null) {
      const words = document.createTextNode(text);
      if (spot) { // whole blocks went: a paragraph in their place
        const p = el('p', {}, text ? words : el('br'));
        prose.insertBefore(p, spot.before ?? prose.querySelector(':scope > .footnotes'));
        caret(text ? words : p, text.length);
      } else {
        sel!.getRangeAt(0).insertNode(words);
        caret(words, text.length);
      }
      spot = null;
    }
    holdUntil = 0;
    didOurs(rec.restore);
    return true;
  }
  // Such blocks don't show the browser's selection: outline the ones it takes whole.
  document.addEventListener('selectionchange', () => {
    const sel = getSelection(), r = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    const on = r && prose.contains(r.commonAncestorContainer) ? pick(r).filter((p) => p.whole && isLocked(p.u)).map((p) => p.u) : [];
    for (const n of prose.querySelectorAll<HTMLElement>('[data-le-picked]')) if (!on.includes(n)) delete n.dataset.lePicked;
    for (const n of on) n.dataset.lePicked = '';
  });
  /**
   * Backspace after an empty heading, or Delete in one: the heading goes, and
   * the text beside it stays what it was (the browser would make it the heading).
   */
  function dropHeading(forward: boolean): boolean {
    const u = atEdge(forward), units = walkUnits(prose);
    const [head, text] = u && forward ? [u, units[units.indexOf(u) + 1]] : u ? [units[units.indexOf(u) - 1], u] : [];
    if (!head || !text || !/^H[1-6]$/.test(head.tagName) || !blank(head) || kindOfUnit(text) !== 'text') return false;
    const rec = keep();
    deletedFrom(head);
    head.remove();
    const start = contentsOf(text);
    caret(start.startContainer, 0);
    didOurs(rec.restore);
    return true;
  }
  /**
   * Backspace at the start of a heading after an empty paragraph, or Delete in
   * that paragraph: the empty paragraph goes (the browser would put the
   * heading's text in it, and lose the heading).
   */
  function dropEmptyAbove(forward: boolean): boolean {
    const u = atEdge(forward), units = walkUnits(prose);
    const [empty, head] = u && forward ? [u, units[units.indexOf(u) + 1]] : u ? [units[units.indexOf(u) - 1], u] : [];
    if (!empty || !head || empty.tagName !== 'P' || !blank(empty) || kindOfUnit(empty) !== 'text' || !/^H[1-6]$/.test(head.tagName) || blank(head)
      || empty.nextElementSibling !== topLevel(head)) return false;
    const rec = keep();
    deletedFrom(empty);
    empty.remove();
    caret(contentsOf(head).startContainer, 0);
    didOurs(rec.restore);
    return true;
  }
  /**
   * Enter at the start of a heading: an empty paragraph above it, with the
   * cursor in it (the browser would make another heading there). It's the way
   * to put a paragraph between a figure and the heading after it.
   */
  function paragraphAbove(): boolean {
    const h = atEdge(false);
    if (!h || !/^H[1-6]$/.test(h.tagName) || blank(h)) return false;
    const rec = keep(), p = el('p', {}, el('br'));
    topLevel(h).before(p);
    caret(p, 0);
    didOurs(rec.restore);
    return true;
  }

  // ── Lists ──
  // The browser adds, splits and joins items well enough by itself (Enter in
  // an item, Backspace at the start of one but the first), and undoes that.
  // Done here: making a list, leaving one, and putting two together.
  /** A list edited as it looks. */
  const isList = (n: Element | null | undefined): n is HTMLElement => n instanceof HTMLElement && n.matches('ul, ol') && kindOfUnit(n) === 'text';
  /** The item of such a list with the cursor in it. */
  function itemAtCursor(): HTMLElement | null {
    const sel = getSelection(), at = sel?.isCollapsed && sel.anchorNode ? elOf(sel.anchorNode) : null, li = at?.closest<HTMLElement>('li');
    return li?.isContentEditable && isList(li.parentElement) && !at!.closest('.le-item-note') ? li : null; // (not a footnote's: its list isn't editable)
  }
  /** Whether all there is of an item after a place in it is its margin note. */
  function onlyNoteAfter(li: HTMLElement, node: Node, offset: number) {
    const rest = contentsOf(li);
    rest.setStart(node, offset);
    const after = rest.cloneContents(), marks = after.querySelectorAll('.le-item-note');
    for (const m of marks) m.remove();
    return marks.length > 0 && blank(after);
  }
  /** Delete with an item's margin note next: the browser would take the note, and the text before it. */
  function noteNext(li: HTMLElement): boolean {
    const { anchorNode, anchorOffset } = getSelection()!, mark = [...li.querySelectorAll('.le-item-note')].find((m) => anchorNode!.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (!mark) return false;
    const between = document.createRange();
    between.setStart(anchorNode!, anchorOffset);
    between.setEndBefore(mark);
    return blank(between.cloneContents());
  }
  /** Enter with only an item's margin note after the cursor: the note stays with its item, and the new one starts empty. */
  function enterBeforeNote(li: HTMLElement): boolean {
    const { anchorNode, anchorOffset } = getSelection()!;
    if (!onlyNoteAfter(li, anchorNode!, anchorOffset)) return false;
    const end = contentsOf(li.querySelector(':scope > p') ?? li);
    end.collapse(false);
    caret(end.startContainer, end.startOffset);
    document.execCommand('insertParagraph');
    return true;
  }
  /** Two lists of a kind with nothing between them are one in Markdown: `list` is put together with one directly above it, and one below. */
  function joinLists(list: HTMLElement, rec: ReturnType<typeof keep>) {
    for (const [to, from] of [[list, list.nextElementSibling], [list.previousElementSibling, list]]) {
      if (!isList(to) || !isList(from) || to.tagName !== from.tagName) continue;
      rec.add(to === list ? from : to); // (not `list`: a new one holds what was elsewhere)
      deletedFrom(to); deletedFrom(from);
      if (before.has(from) && !before.has(to)) to.dataset.leList = listStyle(from); // written as the file's list is
      to.append(...from.children);
      from.remove();
    }
  }
  /**
   * “- ” or “1. ” just typed at the start of a paragraph: it becomes a list
   * (⌘Z gives back what was typed, as text). Typed in an item, which has its
   * marker already, it goes.
   */
  function markerTyped() {
    const sel = getSelection(), at = sel?.isCollapsed ? sel.anchorNode : null;
    const li = itemAtCursor(), u = li ?? walkUnits(prose).find((x) => x.contains(at));
    if (!at || !u || (!li && (u.tagName !== 'P' || kindOfUnit(u) !== 'text' || u.closest('.margin-notes')))) return;
    const typed = contentsOf(u);
    typed.setEnd(at, sel!.anchorOffset);
    const m = typed.toString().match(/^\s*(?:([-*+])|(\d{1,3})([.)]))\s$/);
    if (!m) return;
    const rec = keep();
    rec.add(topLevel(u));
    typed.deleteContents();
    if (blank(u)) (u.querySelector('p') ?? u).append(el('br'));
    if (li) caret(typed.startContainer, typed.startOffset);
    else {
      const item = el('li', {}, ...[...u.childNodes]), list = el(m[1] ? 'ul' : 'ol', {}, item);
      list.dataset.leList = m[1] ?? m[3];
      if (m[2] && Number(m[2]) !== 1) list.setAttribute('start', String(Number(m[2])));
      if (u.dataset.leSrc !== undefined) list.dataset.leSrc = u.dataset.leSrc;
      deletedFrom(u);
      u.replaceWith(list);
      joinLists(list, rec);
      caret(item, 0);
    }
    didOurs(rec.restore);
  }
  /**
   * An item leaves its list as a paragraph: the first at Backspace at its
   * start, to go above the list, and an empty one at Enter, to go below. Items
   * after it carry on in a list of their own, with the numbers they had.
   */
  function leaveList(li: HTMLElement) {
    const list = li.parentElement!, top = topLevel(list), rec = keep();
    rec.add(top);
    const items = [...list.children], i = items.indexOf(li), after = items.slice(i + 1);
    const p = el('p', {}, ...[...(li.querySelector(':scope > p') ?? li).childNodes]);
    if (!p.hasChildNodes()) p.append(el('br'));
    li.remove();
    if (i > 0) {
      top.after(p); // (after its margin notes too)
      if (after.length) {
        const rest = list.cloneNode(false) as HTMLElement;
        delete rest.dataset.leSrc;
        if (rest.tagName === 'OL') rest.setAttribute('start', String(Number(list.getAttribute('start') ?? 1) + items.slice(0, i).filter((x) => !blank(x)).length));
        rest.append(...after);
        p.after(rest);
      }
    } else if (after.length) top.before(p);
    else {
      deletedFrom(list);
      if (list.dataset.leSrc !== undefined) p.dataset.leSrc = list.dataset.leSrc;
      list.replaceWith(p);
    }
    caret(p, 0);
    didOurs(rec.restore);
  }
  /** Backspace or Delete in an empty paragraph between two lists of a kind (as leaving one in the middle makes): it goes, and they're one list again. */
  function rejoin(forward: boolean): boolean {
    const p = atEdge(forward), prev = p?.previousElementSibling, next = p?.nextElementSibling;
    if (p?.tagName !== 'P' || !blank(p) || !isList(prev) || !isList(next) || prev.tagName !== next.tagName) return false;
    const rec = keep();
    rec.add(prev);
    const at = contentsOf((forward ? next.firstElementChild : prev.lastElementChild) ?? prev);
    at.collapse(forward);
    deletedFrom(p);
    p.remove();
    joinLists(prev, rec);
    caret(at.startContainer, at.startOffset);
    didOurs(rec.restore);
    return true;
  }

  /** The browser is about to delete at the cursor, or the selection: the blocks that takes from were deleted from on purpose. */
  function deleting(forward: boolean) {
    const sel = getSelection();
    if (!sel?.rangeCount || !prose.contains(sel.getRangeAt(0).commonAncestorContainer)) return;
    if (!sel.isCollapsed) { for (const p of pick(sel.getRangeAt(0))) deletedFrom(p.u); return; }
    const units = walkUnits(prose), i = units.findIndex((u) => u.contains(sel.anchorNode));
    deletedFrom(units[i]);
    if (atEdge(forward)) deletedFrom(units[i + (forward ? 1 : -1)]); // the two join
  }
  /**
   * Puts right what the browser can do to the body's own blocks: a block it
   * moved inside another comes back out, with all that followed it, and text
   * left loose in the body becomes a paragraph.
   */
  function settle() {
    const sel = getSelection(), at = sel?.anchorNode, offset = sel?.anchorOffset ?? 0;
    const nested = () => [...prose.querySelectorAll<HTMLElement>('[data-le-kind]')]
      .map((u) => u.closest<HTMLElement>('.noted') ?? u.closest<HTMLElement>('.margin-notes') ?? u).find((u) => u.parentElement !== prose);
    let last: HTMLElement | null = null, moved = false;
    for (let n = nested(); n; n = nested(), moved = true) {
      const rest: Node[] = [];
      for (let s: Node | null = n; s; s = s.nextSibling) rest.push(s);
      topLevel(n).after(...rest);
    }
    let run: ChildNode[] = [];
    for (const n of [...prose.childNodes, null]) {
      if (n && (n.nodeType === Node.TEXT_NODE ? run.length || n.nodeValue?.trim() : /^(BR|B|STRONG|I|EM|S|DEL|CODE|A|SPAN|SUP|IMG)$/.test(n.nodeName))) { run.push(n); continue; }
      if (!run.length) continue;
      last = el('p');
      run[0].before(last);
      last.append(...run);
      run = [];
      moved = true;
    }
    if (!moved || !at) return;
    if (at !== prose) caret(at, offset);
    else if (last) caret(last, last.lastChild?.nodeName === 'BR' ? last.childNodes.length - 1 : last.childNodes.length);
  }

  // Typing over or deleting a selection: what beforeinput would do, done again on the selection cut short.
  prose.addEventListener('beforeinput', (e) => {
    if (!/^(insert|delete)/.test(e.inputType) || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const forward = e.inputType.endsWith('Forward'), text = e.data ?? e.dataTransfer?.getData('text/plain') ?? '';
    if (e.isComposing) { if (!getSelection()?.isCollapsed) deleting(false); return; }
    const li = itemAtCursor();
    if (e.inputType.startsWith('delete') && getSelection()?.isCollapsed) {
      if (li && !forward && atEdge(false) === li.parentElement) { e.preventDefault(); leaveList(li); return; }
      if (rejoin(forward)) { e.preventDefault(); return; }
      const beside = lockedBeside(forward);
      if (beside) { e.preventDefault(); hint(selectLocked(beside)); return; }
      // A delete from the cursor that would reach into a note's aside (keydown catches the usual ones).
      if (e.getTargetRanges().some(reachesNotes)) { e.preventDefault(); hint('margin note kept: nothing deleted'); return; }
      if (li && forward && noteNext(li)) { e.preventDefault(); hint('margin note kept: to delete it, delete its text'); return; }
      if (dropEmptyAbove(forward) || dropHeading(forward)) { e.preventDefault(); return; }
      deleting(forward);
      return;
    }
    if (e.inputType === 'insertParagraph' && li && blank(li)) { e.preventDefault(); leaveList(li); return; }
    if (e.inputType === 'insertParagraph' && li && enterBeforeNote(li)) { e.preventDefault(); return; }
    if (e.inputType === 'insertParagraph' && paragraphAbove()) { e.preventDefault(); return; }
    const why = clampToNotes(false);
    if (replaceLocked(e.inputType.startsWith('insert') ? text : null)) { e.preventDefault(); return; }
    if (!getSelection()?.isCollapsed) deleting(false);
    if (!why) return;
    e.preventDefault();
    const collapsed = getSelection()!.isCollapsed;
    if (e.inputType === 'insertParagraph') document.execCommand('insertParagraph');
    else if (e.inputType === 'insertLineBreak') document.execCommand('insertLineBreak');
    else if (e.inputType.startsWith('insert') && text) document.execCommand('insertText', false, text);
    else if (!collapsed) document.execCommand('delete');
    hint(why);
  });

  // ── Typing ──
  const singleLine = (t: EventTarget | null) => t instanceof Element && !!t.closest('figcaption, .margin-notes p, .le-item-note, .footnotes p, h1');
  prose.addEventListener('input', (e) => {
    const { inputType, data } = e as InputEvent;
    if (!inputType.startsWith('history')) ourRedo.length = 0;
    settle(); renumber(); touch();
    if (inputType === 'insertText' && data === ' ') markerTyped();
  });
  title?.addEventListener('input', touch);
  const onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    const mod = e.metaKey || e.ctrlKey;
    // A figure or the like selected by Backspace or Delete: pressed again it goes; any other key carries on from where the cursor was.
    if (lockedSelected() && !/^(Backspace|Delete|Meta|Control|Alt|Shift)$/.test(e.key) && !(mod && /^[cx]$/i.test(e.key))) { backFromLocked(); holdUntil = 0; setStatus(dirty ? 'unsaved' : 'no changes', !dirty); }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z' && oursIsNext()) { e.preventDefault(); undoOurs(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'z' && oursIsNext(ourRedo)) { e.preventDefault(); redoOurs(); return; }
    if (e.key === 'Enter' && singleLine(e.target)) {
      e.preventDefault();
      const li = e.target instanceof Element ? e.target.closest<HTMLElement>('.footnotes li') : null;
      if (li) toMarker(li);
      return;
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); addFootnote(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); addMarginNote(); return; }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      // A selection running into a margin note: delete only up to it (or nothing, if all of it was in the note).
      const why = clampToNotes(false);
      if (replaceLocked(null)) { e.preventDefault(); return; } // (the browser may not try, so not left to beforeinput)
      if (why) { if (getSelection()?.isCollapsed) e.preventDefault(); hint(why); return; }
      const beside = besideNotes(e.key === 'Delete');
      if (beside) { e.preventDefault(); hint(beside); return; }
    }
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
  // Undo and Redo from the Edit menu, when the last change was a cut or paste of ours.
  prose.addEventListener('beforeinput', (e) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    if (e.inputType === 'historyUndo' && oursIsNext()) { e.preventDefault(); undoOurs(); }
    else if (e.inputType === 'historyRedo' && oursIsNext(ourRedo)) { e.preventDefault(); redoOurs(); }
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
  // renders it), splitting the paragraph at the cursor. Words inside one
  // paragraph (or heading, note, list item) copy as their inline Markdown
  // (*italic*, $maths$, links, footnotes), marked as inline (INLINE_TYPE), and
  // paste back as typed text in the line, whatever they start with: a
  // footnote marker cut and pasted stays a footnote inside its new paragraph.
  // Words in a footnote at the bottom or in a figure's caption copy the same way.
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
  const cantCut = (picks: Pick[], verb = 'cut') => {
    const u = picks.find((p) => p.u.dataset.leKind === 'fixed' || stray(p.u))?.u;
    return u ? `can't ${verb} “${(u.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32)}…”: it isn't matched to its Markdown (use Side by side or Edit)` : '';
  };

  /** A unit's Markdown, as save() would write it: as in the file unless edited here. */
  function unitMarkdown(u: HTMLElement, done: Set<number>): string {
    if (u.dataset.leMd !== undefined) return u.dataset.leMd;
    const kind = kindOfUnit(u);
    const rebuilt = () => toMarkdown(u, kind === 'markdown' || kind === 'fixed' ? 'text' : kind, footnoteMarkdown, itemAsWritten);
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
    const tmp = u.cloneNode(false) as HTMLElement;
    tmp.removeAttribute('start'); // items taken from a list are numbered from 1, or on from those they're pasted after
    tmp.append(inner.cloneContents());
    // Footnote markers in the copy keep the Markdown of the ones they were copied from.
    const mine = [...u.querySelectorAll('a[data-footnote-ref]')].filter((a) => inner.intersectsNode(a)).map((a) => a.parentElement!);
    const copies = [...tmp.querySelectorAll('a[data-footnote-ref]')].map((a) => a.parentElement!);
    const sup: SupFn = (s) => { const m = s.dataset.leNote !== undefined ? s : mine[copies.indexOf(s)]; return m ? footnoteMarkdown(m) : ''; };
    const md = asLine ? inline(tmp, sup).replace(/[ \t]+/g, ' ') : toMarkdown(tmp, 'text', sup); // words keep the space at either end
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
    const was = { overrides: new Map(overrides), boxes: new Map(openBoxes), notesChanged, spot, meant: new Set(meant) };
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
      meant.clear(); was.meant.forEach((n) => meant.add(n));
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
    const undo = ourUndo.pop();
    if (!undo) return;
    const now = keep();
    for (const n of prose.children) now.add(n);
    undo.restore();
    ourRedo.push({ restore: now.restore, after: looks(), undo });
    afterUndo();
  }
  function redoOurs() {
    const redo = ourRedo.pop();
    if (!redo) return;
    redo.restore();
    ourUndo.push(redo.undo);
    afterUndo();
  }
  function afterUndo() {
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
      if (!p.whole) {
        const items = isList(p.u) ? [...p.u.children].filter((li) => p.inner.intersectsNode(li)) : [];
        deletedFrom(p.u);
        p.inner.deleteContents();
        for (const li of items) if (blank(li)) li.remove();
        continue;
      }
      goneOnPurpose(p.u, true); // its notes go with it (see lostNotes())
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
    if (!first.whole) {
      const { startContainer: n, startOffset: i } = first.inner;
      if (!(n instanceof Element && isList(n))) caret(n, i);
      else { // whole items went: the start of the one after them, or the end of the one before
        const next = [...n.childNodes].slice(i).find((c) => c.nodeName === 'LI'), at = contentsOf(next ?? n.lastElementChild ?? n);
        at.collapse(!!next);
        caret(at.startContainer, at.startOffset);
      }
    } else if (!last.whole) caret(last.inner.startContainer, last.inner.startOffset);
    else {
      caretNear(next);
      const sel = getSelection();
      if (sel?.anchorNode) spot = { node: sel.anchorNode, offset: sel.anchorOffset, before: next };
    }
  }

  /** Part of a unit that is inside one line of it: the paragraph, heading or note itself, or one list item or quoted paragraph. */
  const inOneLine = (u: HTMLElement, inner: Range) => {
    if (isPara(u)) return true;
    const line = elOf(inner.commonAncestorContainer)?.closest('li, p');
    return !!line && line !== u && u.contains(line);
  };

  /** The footnote or caption a selection is inside: text edited in place, but not a unit of its own, so pick() can't give it. */
  const fieldOf = (r: Range) =>
    elOf(r.commonAncestorContainer)?.closest<HTMLElement>('.footnotes p[contenteditable="true"], figcaption[contenteditable="true"], .le-item-note > span') ?? null;
  /** A selection of all of a link's words, widened to the link itself: the range is inside the <a>, so its contents alone are only the words. */
  function withLink(r: Range): Range {
    const a = elOf(r.commonAncestorContainer)?.closest('a:not([data-footnote-ref], [data-footnote-backref])');
    if (!a || !prose.contains(a) || r.toString().trim() !== (a.textContent ?? '').trim()) return r;
    const all = document.createRange();
    all.selectNode(a);
    return all;
  }

  function onClip(e: ClipboardEvent, cut: boolean) {
    const sel = getSelection();
    if (!e.clipboardData || !sel?.rangeCount || sel.isCollapsed || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    if (!prose.contains(sel.getRangeAt(0).startContainer) || !prose.contains(sel.getRangeAt(0).endContainer)) return;
    // A cut running into a margin note stops short of it, unless it takes the note's block whole.
    const clamped = cut ? clampToNotes(true) : '';
    if (clamped) hint(clamped);
    if (sel.isCollapsed) { e.preventDefault(); return; }
    // All the text of a list item with a margin note: that's the item, note and all.
    const at = sel.getRangeAt(0), li = elOf(at.commonAncestorContainer)?.closest<HTMLElement>('li'), head = li && contentsOf(li);
    head?.setEnd(at.startContainer, at.startOffset);
    if (li && head && isList(li.parentElement) && blank(head.cloneContents()) && onlyNoteAfter(li, at.endContainer, at.endOffset)) {
      sel.setBaseAndExtent(at.startContainer, at.startOffset, li.parentElement, [...li.parentElement.childNodes].indexOf(li) + 1);
    }
    const r = withLink(sel.getRangeAt(0));
    const field = fieldOf(r);
    const raw = field ? [{ u: field, whole: false, inner: r }] : pick(r);
    if (!raw.length) return;
    const data = e.clipboardData;
    if (raw.length === 1 && !raw[0].whole && (field || !isList(raw[0].u) || inOneLine(raw[0].u, raw[0].inner))) {
      // A few words: their inline Markdown, marked as inline, and a cut is an
      // ordinary delete (which the browser can undo). In a block that isn't
      // edited as it looks, as the browser does it.
      const { u, inner } = raw[0];
      const kind = kindOfUnit(u);
      if (!field && ((kind !== 'text' && kind !== 'note') || !inOneLine(u, inner))) return;
      e.preventDefault();
      const md = partMarkdown(u, inner, true);
      data.setData('text/plain', md);
      data.setData(INLINE_TYPE, md);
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
    didOurs(rec.restore);
  }
  prose.addEventListener('copy', (e) => onClip(e, false));
  prose.addEventListener('cut', (e) => onClip(e, true));

  /** Pasted Markdown that is a list, as a list: each item's Markdown typed out, as pasted words are. Null for anything else. */
  function pastedList(md: string): HTMLElement | null {
    const list = /\\\n/.test(md) ? null : listOf(md); // (a line break inside an item can't be typed out)
    if (!list) return null;
    const ordered = /[.)]/.test(list.mark);
    const made = el(ordered ? 'ol' : 'ul', {}, ...list.items.filter((s) => s.trim()).map((s) => el('li', { textContent: s.replace(/\s*\n\s*/g, ' ') })));
    if (ordered && list.first !== 1) made.setAttribute('start', String(list.first));
    made.dataset.leList = list.mark + (list.spaced ? ' spaced' : '');
    return made.hasChildNodes() ? made : null;
  }
  /**
   * Markdown pasted as blocks at the cursor, each a unit of its own whose
   * Markdown save() writes as it is (with the blocks before it, like a new
   * paragraph). Inside a paragraph or heading, it's split there; at its start
   * the blocks go before it, at its end after it (after its notes). Margin
   * notes alone go after the block with the cursor, so they sit beside it.
   * A list goes in as one, edited as it looks, and in a list as items of it.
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
      const list = pastedList(md);
      if (list) return list;
      const d = el('div', { className: 'le-pasted', contentEditable: 'false', textContent: md });
      d.dataset.leKind = 'markdown';
      d.dataset.leMd = md;
      return d;
    });
    const lastItem = isList(made.at(-1)) ? made.at(-1)!.lastElementChild : null;
    const end = prose.querySelector(':scope > section.footnotes');
    const putBefore = (ref: Node | null) => { for (const d of made) prose.insertBefore(d, ref ?? end); };
    let rest: HTMLElement | null = null, emptied = false;
    const u = walkUnits(prose).find((x) => x.contains(at.startContainer));
    const li = itemAtCursor();
    if (spot && sel.anchorNode === spot.node && sel.anchorOffset === spot.offset && (!spot.before || spot.before.parentElement === prose)) {
      putBefore(spot.before);
    } else if (li && made.every(isList)) {
      const items = made.flatMap((list) => [...list.children]), head = contentsOf(li), tail = contentsOf(li);
      rec.add(topLevel(li));
      deletedFrom(li.parentElement);
      head.setEnd(at.startContainer, at.startOffset);
      tail.setStart(at.startContainer, at.startOffset);
      if (blank(li)) li.replaceWith(...items);
      else if (blank(head.cloneContents())) li.before(...items);
      else {
        if (!blank(tail.cloneContents()) && !onlyNoteAfter(li, at.startContainer, at.startOffset)) items.push(el('li', {}, tail.extractContents()));
        li.after(...items);
      }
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
      if (text && top === u && blank(u)) { deletedFrom(u); u.replaceWith(...made); emptied = true; } // an empty paragraph: they take its place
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
    const above = made[0].isConnected ? units.slice(0, units.indexOf(made[0])).reverse().find((x) => !x.classList.contains('le-pasted')) : null;
    if (above && stray(above)) { rec.restore(); setStatus("can't paste here: the margin note above isn't matched to its Markdown (use Side by side or Edit)"); return; }
    for (const list of made) if (list.isConnected && isList(list)) joinLists(list, rec);
    if (lastItem) { // to carry on with the list
      const end = contentsOf(lastItem);
      end.collapse(false);
      caret(end.startContainer, end.startOffset);
      spot = null;
    } else {
      if (rest) caret(rest, 0);
      else if (emptied) caretNear(made.at(-1)!);
      spot = sel.anchorNode ? { node: sel.anchorNode, offset: sel.anchorOffset, before: made.at(-1)!.nextElementSibling } : null;
    }
    hideTools(); hideAdd(); chip.remove();
    didOurs(rec.restore);
  }

  // Paste: Markdown blocks as above; words copied inside a paragraph as typed
  // text; else plain text, a blank line in it starting a new paragraph.
  const onPaste = (e: ClipboardEvent) => {
    if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    const plainText = e.clipboardData?.getData('text/plain') ?? '';
    const text = singleLine(e.target) ? plainText : plainText.replace(/^([ \t]*)[•◦▪‣][ \t]+/gm, '$1- '); // bullets as other programs write them
    const md = e.clipboardData?.getData(MD_TYPE) ?? '';
    const words = md ? '' : e.clipboardData?.getData(INLINE_TYPE) ?? '';
    const asBlocks = !singleLine(e.target) && e.target instanceof Node && prose.contains(e.target) && !!(md || (!words && looksLikeBlocks(text)));
    // Over a selection running into a margin note: blocks replace it as a cut would; text is typed over it.
    const clamped = clampToNotes(asBlocks);
    if (!asBlocks && !getSelection()?.isCollapsed) {
      if (!replaceLocked('')) deleting(false);
      else if (!getSelection()?.isCollapsed) return; // it can't be deleted
    }
    if (singleLine(e.target)) {
      // A margin note copied whole pastes into a field as its text.
      const one = md ? mdBlocks(md) : [];
      const note = one.length === 1 ? marginNoteBody(one[0]) : null;
      document.execCommand('insertText', false, (note ?? text).replace(/\s+/g, ' '));
    } else if (asBlocks) pasteBlocks(md || text);
    else if (words) document.execCommand('insertText', false, words.replace(/\s*\n\s*/g, ' '));
    else {
      text.split(/\n\s*\n/).forEach((chunk, i) => {
        if (i) document.execCommand('insertParagraph');
        document.execCommand('insertText', false, chunk.replace(/\s*\n\s*/g, ' '));
      });
    }
    if (clamped) hint(clamped);
  };
  prose.addEventListener('paste', onPaste);
  title?.addEventListener('paste', onPaste);
  prose.addEventListener('drop', (e) => e.preventDefault());

  // ── Saving ──
  // Before writing, the Markdown is checked against the file as it was loaded.
  const noteName = (n: { kind: Note['kind']; body: string }) =>
    `${n.kind === 'margin' ? 'margin note' : 'footnote'} “${n.kind === 'ref' ? `[^${n.body}]` : firstWords(n.body)}”`;
  /**
   * The file's notes that `out` would lose without being asked to: each
   * margin note and footnote that is no longer in it, unless it was taken out
   * on purpose (`meant`) or is still on the page, edited there (its element
   * shown, and not emptied).
   */
  function lostNotes(out: string): FileNote[] {
    const key = (n: { kind: string; body: string }) => `${n.kind}:${squash(n.body) || n.body.trim()}`;
    const left = new Map<string, number>();
    for (const n of notesIn(out)) left.set(key(n), (left.get(key(n)) ?? 0) + 1);
    const take = (n: FileNote) => { const c = left.get(key(n)) ?? 0; if (c) left.set(key(n), c - 1); return c > 0; };
    const editedHere = (n: FileNote) => !!n.el && prose.contains(n.el) && n.el.getClientRects().length > 0
      && (n.kind === 'margin' ? !!(n.el.textContent ?? '').trim() : !!footnoteMarkdown(n.el as HTMLElement));
    const rest = fileNotes.filter((n) => { if (!editedHere(n)) return true; take(n); return false; });
    return rest.filter((n) => !take(n) && !meant.has(n));
  }
  /** Footnotes that would stand on a line of their own (not counting any the file had already). */
  function loneFootnotes(out: string): string[] {
    const lone = (text: string) => sourceBlocks(text).map((b) => text.slice(b.start, b.end)).filter(loneFootnote);
    const had = lone(source);
    return lone(out).filter((md) => { const i = had.indexOf(md); if (i >= 0) had.splice(i, 1); return i < 0; });
  }

  async function save() {
    settle(); // no block inside another, no text loose in the body
    // New blocks (a paragraph started with Enter) belong with the block above
    // them; so does a list with nothing left between it and a list like it.
    const groups = new Map<number, HTMLElement[]>();
    let current = -1;
    let above: { list: HTMLElement; k: number } | null = null;
    const leading: HTMLElement[] = [];
    for (const u of walkUnits(prose)) {
      if (u.dataset.leKind === 'fixed' || u.dataset.leKind === 'footnotes') { above = null; continue; }
      if (u.dataset.leSrc !== undefined && snapshot.has(Number(u.dataset.leSrc))) current = Number(u.dataset.leSrc);
      if (above && above.k >= 0 && above.k !== current && isList(u) && u.tagName === above.list.tagName && listStyle(u)[0] === listStyle(above.list)[0]) {
        removed.add(current).add(above.k);
        current = above.k;
      }
      if (kindOfUnit(u) !== 'text' || !blank(u)) above = isList(u) ? { list: u, k: current } : null;
      if (current < 0) { leading.push(u); continue; }
      if (!groups.has(current)) groups.set(current, []);
      groups.get(current)!.push(u);
    }
    // (With no block left on the page, a paste is all there is: it takes the first block's place.)
    if (leading.length) {
      const k = groups.size ? [...groups.keys()][0] : [...snapshot.keys()][0];
      if (k !== undefined) groups.set(k, [...leading, ...(groups.get(k) ?? [])]);
    }

    /** No blank line between block k and the one before it. */
    const touching = (k: number) => !!blocks[k - 1] && !!blocks[k] && blocks[k - 1].end + 1 === blocks[k].start;
    const edits: { start: number; end: number; text: string }[] = [];
    for (const [k, html] of snapshot) {
      let text = overrides.get(k);
      if (text !== undefined) {
        // A block opened as Markdown is saved as typed there, followed by any note now beside it, and anything new after it.
        const added = (groups.get(k) ?? []).filter((u) => u.dataset.leSrc !== String(k))
          .map((u) => u.dataset.leMd ?? toMarkdown(u, kindOfUnit(u), footnoteMarkdown)).filter(Boolean);
        if (added.length) text = [text, ...added].join('\n\n');
      } else {
        const members = groups.get(k) ?? [];
        if (members.map(withNotes).join('') === html) continue;
        // The block's own element keeps its Markdown unless it was edited (or
        // can't be rebuilt); a paragraph started with Enter is new Markdown.
        const parts: string[] = [];
        const kept = new Set<number>();
        for (const u of members) {
          if (u.dataset.leMd !== undefined) { parts.push(u.dataset.leMd); continue; }
          const was = before.get(u);
          const kind = kindOfUnit(u);
          if (was !== undefined && (kind === 'markdown' || was === own(u))) {
            const from = Number(u.dataset.leSrc ?? k); // (a list put with the one above it comes from another block)
            if (!kept.has(from)) parts.push(kind === 'text' ? withEditedNotes(u, original(from)) : original(from));
            kept.add(from);
          } else {
            const md = toMarkdown(u, kind === 'markdown' ? 'text' : kind, footnoteMarkdown, itemAsWritten);
            if (!BARE_MARKER.test(md)) parts.push(md);
          }
        }
        text = inOrder(parts.filter(Boolean));
      }
      if (text && overrides.get(k) === undefined) text = keepTypography(original(k), text);
      if (text === original(k)) continue;
      // A list written straight under a paragraph, or over another list, needs a blank line there once it's anything else.
      if (text && blocks[k].kind === 'list' && !listOf(text)) text = (touching(k) ? '\n' : '') + text + (touching(k + 1) ? '\n' : '');
      edits.push({ start: blocks[k].start - (!text && touching(k) ? 1 : 0), end: blocks[k].end, text });
    }

    let out = source;
    for (const e of edits.sort((a, b) => b.start - a.start)) {
      let { start, end } = e;
      if (!e.text && (start === 0 || out[start - 1] === '\n')) {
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

    const lone = loneFootnotes(out);
    if (lone.length) {
      const which = lone.map((md) => noteName(scanNotes(md)[0])).join(', ');
      setStatus(`not saved: ${which} would be a paragraph of its own, showing only its number. Undo (⌘Z), or put it inside a paragraph`);
      return;
    }
    const lost = lostNotes(out);
    if (lost.length && !confirm(`This save would remove: ${lost.map(noteName).join(', ')}. Save anyway?`)) {
      setStatus('not saved');
      return;
    }
    for (const n of lost) removed.add(n.k); // agreed to: the dev server needn't ask again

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
      // The blocks removed on purpose are counted in the file as loaded: no use if it has changed since.
      const why = await writeFile(path, out, disk === source ? [...removed, ...overrides.keys()] : undefined);
      if (why) {
        sessionStorage.removeItem(RESUME);
        dirty = true;
        setStatus(why);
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

  // Both keep the cursor in the text: to come back to after the reload, and so
  // that ⌘Z still undoes there when save() refuses.
  saveBtn.addEventListener('mousedown', (e) => e.preventDefault());
  saveBtn.addEventListener('click', save);
  undoSaveBtn.addEventListener('mousedown', (e) => e.preventDefault());
  undoSaveBtn.addEventListener('click', async () => {
    undoSaveBtn.disabled = true;
    const caret = caretNow(walkUnits(prose), path), wasDirty = dirty;
    let wrote = false;
    try {
      const why = await undoLastSave(path, {
        unsaved: dirty && anyChanges(),
        // As save() does: come back into live edit after the reload, and don't hold the page.
        beforeWrite: () => {
          wrote = true;
          sessionStorage.setItem(RESUME, JSON.stringify({ ...(caret ?? { path, unit: -1, offset: 0 }), at: Date.now() }));
          dirty = false;
        },
      });
      if (!why) { setStatus('last save undone, reloading…', true); return; }
      if (wrote) { sessionStorage.removeItem(RESUME); dirty = wasDirty; }
      setStatus(why, !why.startsWith('error'));
    } catch (err) {
      if (wrote) { sessionStorage.removeItem(RESUME); dirty = wasDirty; }
      setStatus(`error: ${(err as Error).message}`);
    } finally { undoSaveBtn.disabled = false; }
  });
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

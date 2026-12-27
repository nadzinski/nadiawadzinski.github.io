// Lines up a Markdown file's blocks with the blocks of its rendered page, for
// the local editors (the side-by-side view in write-page.mjs, and live.ts).
// Both sides are reduced to letters and digits, which survives Markdown syntax,
// smart quotes and dashes, and is good enough to match paragraphs.

import { withMathText } from '../lib/math.mjs';

export type BlockKind = 'text' | 'heading' | 'list' | 'figure' | 'margin' | 'footnote' | 'code';
export interface SourceBlock {
  /** First character of the block. */
  start: number;
  /** End of its last line (the position of that line's newline). */
  end: number;
  kind: BlockKind;
  key: string;
}

export const squash = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '');
const KEY = 48;
/** What a block is matched by: its squashed text, or, when that leaves nothing (a lone “.” or “…”, an emoji, Chinese), its characters as they are. */
const keyOf = (s: string) => (squash(s) || s.normalize('NFKD').replace(/\s+/g, '')).slice(0, KEY);
/**
 * A list item's line: indent, bullet or number and its . or ), then its text.
 * A marker with nothing after it is one too, an empty item; a rule written as
 * stars or dashes (* * *) isn't.
 */
const ITEM = /^(\s{0,3})(?!(?:[-*]\s*){3,}$)(?:([-*+])|(\d{1,9})([.)]))(?:(\s+)(.*))?$/;
/** `mark`: - * + . or ). `width`: how far a line must be indented to be inside the item. */
interface Item { mark: string; number: number; width: number; text: string }
function itemOf(line: string): Item | null {
  const m = ITEM.exec(line);
  if (!m) return null;
  const end = m[1].length + (m[2] ?? m[3] + m[4]).length;
  return { mark: m[2] ?? m[4], number: Number(m[3] ?? 1), width: end + (m[6] && m[5].length < 5 ? m[5].length : 1), text: m[6] ?? '' };
}
const indentOf = (line: string) => line.search(/\S/);
/** A heading's line. `##` alone is one too: it renders as an empty heading. */
const HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;

/** `words`: what a margin note is about, `[^margin "these words": …]`. */
export interface Note { start: number; end: number; kind: 'margin' | 'footnote' | 'ref'; body: string; words?: string }
/** How a note starts (also NOTE in src/lib/markdown-post.mjs). Groups: 1 margin, 2 or 3 its words, 4 footnote. */
const NOTE_START = String.raw`\[\^(?:(margin)(?:[ \t]+(?:"([^"\n]+)"|“([^”\n]+)”))?|(footnote)):[ \t]*`;
/** The start of a margin note, with its words if it has any. */
export const marginStart = (words?: string) => `[^margin${words ? ` "${words}"` : ''}: `;

/**
 * The notes written in a block, in order: [^margin: …] and [^footnote: …]
 * (each running to its matching bracket, so links inside are fine), and
 * references to named footnotes like [^tokenizers].
 */
export function scanNotes(md: string): Note[] {
  const out: Note[] = [];
  const re = new RegExp(String.raw`${NOTE_START}|\[\^([^\]\s]+)\](?!:)`, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m[5]) { out.push({ start: m.index, end: re.lastIndex, kind: 'ref', body: m[5] }); continue; }
    let depth = 0;
    let k = re.lastIndex;
    for (; k < md.length; k++) {
      if (md[k] === '[') depth++;
      else if (md[k] === ']' && depth-- === 0) break;
    }
    if (k >= md.length) continue; // unclosed: the page shows it as written
    out.push({ start: m.index, end: k + 1, kind: m[1] ? 'margin' : 'footnote', body: md.slice(re.lastIndex, k), ...(m[1] && (m[2] ?? m[3]) ? { words: (m[2] ?? m[3]).trim() } : {}) });
    re.lastIndex = k + 1;
  }
  return out;
}

/** The block with its notes taken out. */
export function withoutNotes(md: string) {
  let out = md;
  for (const n of scanNotes(md).reverse()) out = out.slice(0, n.start) + ' ' + out.slice(n.end);
  return out;
}

/** True for a block that is only footnotes: on a line of its own, a footnote shows as a lone number. */
export function loneFootnote(md: string) {
  const notes = scanNotes(md);
  return notes.length > 0 && notes.every((n) => n.kind === 'footnote') && !withoutNotes(md).trim();
}

/** Every note written in a Markdown file's body, block by block. */
export function notesIn(text: string): Note[] {
  return sourceBlocks(text).flatMap((b) => scanNotes(text.slice(b.start, b.end)));
}

/** The first few words of a note, to name it in a message. */
export function firstWords(body: string, n = 5) {
  const words = body.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim().split(/\s+/);
  return words.slice(0, n).join(' ').replace(/[,.;:!?]+$/, '') + (words.length > n ? '…' : '');
}

/** HTML in Markdown: a tag as Markdown reads one, or a comment. Not all that's in angle brackets is: <a guess?> shows as typed, and so does \\<this>. */
export const TAG = /(?<!\\)(?:<\/?([a-z][a-z0-9-]*)((?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*)\s*\/?>|<!--[\s\S]*?-->)/gi;

/** Roughly the text a block renders to. */
export function plain(md: string) {
  return withMathText(withoutNotes(md)) // notes leave the paragraph; formulas become the text they show
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images: keep the text
    .replace(TAG, ' ')
    .replace(/\\</g, '<')
    .replace(/^\s{0,3}(?:#{1,6}(?:\s|$)|>\s?|(?:[-*+]|\d+[.)])(?:\s|$))/gm, '');
}

/** A list of one level, each item a single paragraph: what live edit takes apart and puts together. */
export interface List {
  mark: string;
  first: number;
  /** A blank line between every two items. */
  spaced: boolean;
  /** The items' Markdown, without markers. */
  items: string[];
}
/** What makes a line in an item more than its paragraph's text. */
const NESTED = /^(?:(?:[-*+]|\d+[.)]|#{1,6})(?:\s|$)|>|```|~~~|\$\$)/;

/** The list some Markdown is, or null if it's anything else, or more than that. */
export function listOf(md: string): List | null {
  let list: List | null = null;
  let width = 0, gap = false, gaps = 0;
  for (const line of md.split('\n')) {
    if (!line.trim()) { gap = true; continue; }
    const item = itemOf(line);
    if (item && !(list && indentOf(line) >= width)) {
      if (list && item.mark !== list.mark) return null;
      if (list && gap) gaps++;
      list ??= { mark: item.mark, first: item.number, spaced: false, items: [] };
      list.items.push(item.text);
      width = item.width;
    } else {
      if (!list || gap || NESTED.test(line.trim())) return null;
      list.items.push(`${list.items.pop()}\n${line}`);
    }
    gap = false;
  }
  if (!list || list.items.some((s) => NESTED.test(s))) return null;
  list.spaced = gaps > 0 && gaps === list.items.length - 1;
  return list;
}

/** A list as Markdown: numbered in order, evenly spaced, and without its empty items. */
export const listMarkdown = ({ mark, first, spaced, items }: List) =>
  items.filter((s) => s.trim()).map((s, i) => `${/[.)]/.test(mark) ? first + i : ''}${mark} ${s}`).join(spaced ? '\n\n' : '\n');

/** Where the body starts, after any frontmatter. */
export function bodyStart(text: string) {
  const m = text.match(/^---\n[\s\S]*?\n---(?:\n|$)/);
  return m ? m[0].length : 0;
}

/**
 * The blocks of a Markdown body: separated by blank lines, except that a list
 * is one block even when its items are spaced out, and a heading, or a list
 * straight under a paragraph or under a list with another marker, starts one
 * without a blank line, as it does on the page.
 */
export function sourceBlocks(text: string): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  let offset = bodyStart(text);
  const lines = text.slice(offset).split('\n');
  let start = -1;
  let first = '';
  let fence: string | null = null;
  let buf: string[] = [];
  let list: Item | null = null; // the last item of the list being read
  let goesOn = false; // this block is more of that list: a later item of a spaced-out one, or a paragraph indented under an item
  const close = (end: number) => {
    if (start < 0) return;
    const body = buf.join('\n');
    const raw = buf[0];
    const fig = first.match(/^::figure\[([a-z0-9-]+)\]/i);
    const note = first.match(new RegExp('^' + NOTE_START, 'i'));
    let kind: BlockKind = 'text';
    let key: string;
    if (fig) { kind = 'figure'; key = fig[1].toLowerCase(); }
    else if (note) {
      kind = note[1] ? 'margin' : 'footnote';
      // Links count by their text, as in plain(): the page doesn't show their URLs.
      const text = body.replace(new RegExp(String.raw`^\s*${NOTE_START}\s*`, 'i'), '').replace(/\]\s*$/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
      key = keyOf(withMathText(text));
    }
    else if (/^(```|~~~)/.test(first)) { kind = 'code'; key = squash(buf.slice(1).join('\n')).slice(0, KEY); }
    else {
      key = keyOf(plain(body));
      if (HEADING.test(first)) kind = 'heading';
      else if (itemOf(raw)) kind = 'list';
    }
    const prev = blocks.at(-1);
    if (prev && goesOn) {
      prev.end = end;
      prev.key = keyOf(plain(text.slice(prev.start, end))); // the page shows it as one list, so match by all of it
    } else blocks.push({ start, end, kind, key });
    start = -1;
    buf = [];
  };
  for (const line of lines) {
    const lineEnd = offset + line.length;
    if (fence) {
      buf.push(line);
      if (line.trim().startsWith(fence)) { fence = null; close(lineEnd); }
    } else if (!line.trim()) {
      close(offset - 1);
    } else {
      const heading = HEADING.test(line), item = itemOf(line), inside = !!list && indentOf(line) >= list.width;
      // (Only a bullet or a 1, with text after it, ends a paragraph; and nothing but a blank line ends HTML.)
      const newList = item && !inside && (list ? item.mark !== list.mark : item.number === 1 && item.text && !first.startsWith('<'));
      if (heading || newList) close(offset - 1);
      if (start < 0) {
        start = offset;
        first = line.trim();
        goesOn = inside || (!!item && item.mark === list?.mark);
        if (!goesOn) list = null;
      }
      if (item && !inside && (list || !buf.length)) list = item;
      buf.push(line);
      const f = line.trim().match(/^(```|~~~)/);
      if (f && buf.length === 1) fence = f[1];
      if (heading) close(lineEnd);
    }
    offset = lineEnd + 1;
  }
  close(text.length);
  return blocks;
}

const SKIP = 'svg, sup, .margin-notes, .fig-missing, .le-x';
// The side-by-side view reads a page in an iframe, whose elements aren't
// instances of this window's Element: test node types, not instanceof.
const isElement = (n: Node): n is Element => n.nodeType === Node.ELEMENT_NODE;

/** The text of an element, leaving out figures' drawings, footnote markers and margin notes. */
function textOf(el: Element) {
  let out = '';
  const walk = (n: Node) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) out += c.nodeValue;
      else if (isElement(c) && !c.matches(SKIP)) walk(c);
    }
  };
  walk(el);
  return out;
}

export interface RenderedKey { kind: 'figure' | 'margin' | 'other'; key: string }

export function renderedKey(el: Element): RenderedKey {
  if (el.matches('figure[data-figure]')) return { kind: 'figure', key: el.getAttribute('data-figure') ?? '' };
  if (el.closest('.margin-notes')) return { kind: 'margin', key: keyOf(el.textContent ?? '') };
  // A captioned code listing: match on the code, not the caption.
  const target = el.matches('.listing') ? el.querySelector('pre') ?? el : el;
  return { kind: 'other', key: keyOf(textOf(target)) };
}

/** Loose: one key starts the other (good for following a cursor through text being typed). Strict: the keys are equal. */
const same = (a: string, b: string, strict: boolean) => {
  if (strict) return a === b && a !== '';
  const n = Math.min(a.length, b.length);
  return n >= 6 ? a.slice(0, n) === b.slice(0, n) : a === b && a !== '';
};

export function matches(block: SourceBlock, el: Element, strict = false) {
  const r = renderedKey(el);
  if (block.kind === 'figure' || r.kind === 'figure') return block.kind === r.kind && block.key === r.key;
  if ((block.kind === 'margin') !== (r.kind === 'margin')) return false;
  if (block.kind === 'heading' && !block.key) return /^H[1-6]$/.test(el.tagName) && !r.key; // an empty heading has no text to compare
  return same(block.key, r.key, strict);
}

/** For each rendered element (in page order), the index of its source block, or -1. */
export function align(els: Element[], blocks: SourceBlock[], reach = 12): number[] {
  let next = 0;
  const found = els.map((el) => {
    for (let j = next; j < Math.min(blocks.length, next + reach); j++) {
      if (matches(blocks[j], el, true)) { next = j + 1; return j; }
    }
    return -1;
  });
  // A list whose text doesn't match (there's an &amp; in it, say): the only one
  // in the file between the blocks matched either side of it is still the one.
  return found.map((k, i) => {
    if (k >= 0 || !els[i].matches('ul, ol')) return k;
    const from = found.slice(0, i).findLast((j) => j >= 0) ?? -1, to = found.slice(i).find((j) => j >= 0) ?? blocks.length;
    const lists = blocks.flatMap((b, j) => (b.kind === 'list' && j > from && j < to ? [j] : []));
    return lists.length === 1 ? lists[0] : -1;
  });
}

/**
 * True when a block's Markdown renders to exactly this element's text, so the
 * element can be turned back into Markdown without losing anything (a
 * paragraph written straight above a list, say, renders as two elements).
 */
export function sameText(md: string, el: Element) {
  const a = plain(md), b = textOf(el);
  return squash(a) === squash(b) && (squash(a) !== '' || keyOf(a) === keyOf(b));
}

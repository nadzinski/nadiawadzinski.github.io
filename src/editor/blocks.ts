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
const LIST = /^\s{0,3}(?:[-*+]|\d+[.)])\s/;
/** A heading's line. `##` alone is one too: it renders as an empty heading. */
const HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;

export interface Note { start: number; end: number; kind: 'margin' | 'footnote' | 'ref'; body: string }

/**
 * The notes written in a block, in order: [^margin: …] and [^footnote: …]
 * (each running to its matching bracket, so links inside are fine), and
 * references to named footnotes like [^tokenizers].
 */
export function scanNotes(md: string): Note[] {
  const out: Note[] = [];
  const re = /\[\^(?:(margin|footnote):[ \t]*|([^\]\s]+)\](?!:))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(md))) {
    if (m[2]) { out.push({ start: m.index, end: re.lastIndex, kind: 'ref', body: m[2] }); continue; }
    let depth = 0;
    let k = re.lastIndex;
    for (; k < md.length; k++) {
      if (md[k] === '[') depth++;
      else if (md[k] === ']' && depth-- === 0) break;
    }
    if (k >= md.length) continue; // unclosed: the page shows it as written
    out.push({ start: m.index, end: k + 1, kind: m[1].toLowerCase() as Note['kind'], body: md.slice(re.lastIndex, k) });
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

/** Roughly the text a block renders to. */
export function plain(md: string) {
  return withMathText(withoutNotes(md)) // notes leave the paragraph; formulas become the text they show
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1') // links and images: keep the text
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s{0,3}(?:#{1,6}(?:\s|$)|>\s?|[-*+]\s|\d+[.)]\s)/gm, '');
}

/** Where the body starts, after any frontmatter. */
export function bodyStart(text: string) {
  const m = text.match(/^---\n[\s\S]*?\n---(?:\n|$)/);
  return m ? m[0].length : 0;
}

/** The blank-line separated blocks of a Markdown body. A list is one block even when its items are spaced out. */
export function sourceBlocks(text: string): SourceBlock[] {
  const blocks: SourceBlock[] = [];
  let offset = bodyStart(text);
  const lines = text.slice(offset).split('\n');
  let start = -1;
  let first = '';
  let fence: string | null = null;
  let buf: string[] = [];
  const close = (end: number) => {
    if (start < 0) return;
    const body = buf.join('\n');
    const raw = buf[0];
    const fig = first.match(/^::figure\[([a-z0-9-]+)\]/i);
    const note = first.match(/^\[\^(margin|footnote):\s*/i);
    let kind: BlockKind = 'text';
    let key: string;
    if (fig) { kind = 'figure'; key = fig[1].toLowerCase(); }
    else if (note) {
      kind = note[1].toLowerCase() as BlockKind;
      // Links count by their text, as in plain(): the page doesn't show their URLs.
      const text = body.replace(/^\s*\[\^(?:margin|footnote):\s*/i, '').replace(/\]\s*$/, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1');
      key = keyOf(withMathText(text));
    }
    else if (/^(```|~~~)/.test(first)) { kind = 'code'; key = squash(buf.slice(1).join('\n')).slice(0, KEY); }
    else {
      key = keyOf(plain(body));
      if (HEADING.test(first)) kind = 'heading';
      else if (LIST.test(raw)) kind = 'list';
    }
    const prev = blocks.at(-1);
    // A later item of a spaced-out list, or a paragraph indented under an item.
    if (prev?.kind === 'list' && (LIST.test(raw) || /^ {2,}\S/.test(raw))) {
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
      const heading = HEADING.test(line);
      if (heading) close(offset - 1);
      if (start < 0) { start = offset; first = line.trim(); }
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
  return els.map((el) => {
    for (let j = next; j < Math.min(blocks.length, next + reach); j++) {
      if (matches(blocks[j], el, true)) { next = j + 1; return j; }
    }
    return -1;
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

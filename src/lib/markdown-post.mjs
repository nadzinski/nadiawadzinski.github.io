// Markdown extras for posts, in the Inference Engineering Primer's syntax so
// passages can move between the book and the blog unchanged.
//
//   ::figure[latency-chart]                  a drawing from src/figures/<post>/ (own paragraph)
//   ::figure[latency-chart] Caption text.     …with a caption (numbered "Figure N.")
//   Some text.[^margin: An aside.]           a margin note beside the paragraph
//   [^margin: An aside.]                     on its own: a note on the paragraph before
//   [^margin "some words": An aside.]        a note about those words, in that paragraph or elsewhere in its section
//   Some text.[^footnote: A reference.]      a numbered note at the end of the post
//   The vectors $q_i$ and $k_j$.              inline maths (see math.mjs)
//   $$q_i = W_Q x_i$$                        a formula on its own line (own paragraph)
//
// Figures are left as an empty marker here; the post page fills in the SVGs
// when it renders (src/lib/figures.ts), so a redrawn figure shows on reload.
//
// This is a Sätteri plugin (Astro's Markdown processor). Documents that use none
// of the syntax are left alone; the rest are rewritten as a plain mdast tree.

import { MATH, DISPLAY, texOf, mathNode } from './math.mjs';

const FIGURE = /^::figure\[([a-z0-9-]+)\][ \t]*/i;
/** Groups: 1 margin, 2 or 3 the words it's about, 4 footnote. The editor reads the same form: scanNotes() in src/editor/blocks.ts. */
const NOTE = /\[\^(?:(margin)(?:[ \t]+(?:"([^"\n]+)"|“([^”\n]+)”))?|(footnote)):[ \t]*/i;
const USES_EXTRAS = new RegExp(String.raw`^::figure\[|\[\^(margin|footnote)\b|` + MATH.source, 'im');

const el = (type, hName, hProperties, children = []) => ({ type, data: { hName, hProperties }, children });
const isBlank = (nodes) => nodes.every((n) => n.type === 'text' && !n.value.trim());
const trimEnd = (nodes) => {
  const last = nodes.at(-1);
  if (last?.type === 'text') last.value = last.value.trimEnd();
  return nodes;
};
// Recurse into block containers (lists, quotes), not into paragraphs or headings.
const isContainer = (node) => Array.isArray(node.children) && !['paragraph', 'heading', 'table'].includes(node.type);

/** `::figure[name] optional caption` paragraphs become <figure> markers. */
export function transformFigures(parent) {
  parent.children = parent.children.map((node) => {
    if (node.type !== 'paragraph') {
      if (isContainer(node)) transformFigures(node);
      return node;
    }
    const [first, ...rest] = node.children;
    const m = first?.type === 'text' ? first.value.match(FIGURE) : null;
    if (!m) return node;
    const name = m[1].toLowerCase();
    const caption = trimEnd([{ type: 'text', value: first.value.slice(m[0].length) }, ...rest].filter((n) => n.type !== 'text' || n.value));
    return el('penFigure', 'figure', { className: ['pen-figure'], id: `figure-${name}`, dataFigure: name }, [
      el('penFigureArt', 'span', { dataFigureArt: name }),
      ...(isBlank(caption) ? [] : [el('penFigureCaption', 'figcaption', {}, caption)]),
    ]);
  });
}

/**
 * Pull `[^margin: …]` and `[^footnote: …]` out of a paragraph's inline nodes.
 * A note runs to its matching `]`; links and emphasis inside it are kept.
 * An unclosed note is left as literal text, so the slip shows on the page.
 */
function splitNotes(children, footnote) {
  const out = [];
  const margins = [];
  const queue = [...children];
  while (queue.length) {
    const node = queue.shift();
    const m = node.type === 'text' ? NOTE.exec(node.value) : null;
    if (!m) { out.push(node); continue; }
    const body = [];
    const consumed = [];
    let current = { type: 'text', value: node.value.slice(m.index + m[0].length) };
    let depth = 0;
    let closed = false;
    for (;;) {
      if (current.type === 'text') {
        let end = -1;
        for (let k = 0; k < current.value.length; k++) {
          const c = current.value[k];
          if (c === '[') depth++;
          else if (c === ']' && depth-- === 0) { end = k; break; }
        }
        if (end >= 0) {
          if (end > 0) body.push({ type: 'text', value: current.value.slice(0, end) });
          const after = current.value.slice(end + 1);
          if (after) queue.unshift({ type: 'text', value: after });
          closed = true;
          break;
        }
      }
      body.push(current);
      if (!queue.length) break;
      current = queue.shift();
      consumed.push(current);
    }
    if (!closed) { out.push(node, ...consumed); continue; }
    if (m.index > 0) out.push({ type: 'text', value: node.value.slice(0, m.index) });
    trimEnd(body);
    if (m[4]) out.push(footnote(body));
    else margins.push({ body, words: (m[2] ?? m[3])?.trim() });
  }
  return { out, margins };
}

/** Curly quotes and apostrophes count as straight ones: the page shows them curly however they're typed. */
const straight = (s) => s.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ');
const texts = (node) => (node.type === 'text' ? [node.value] : (node.children ?? []).flatMap(texts));

/**
 * Margin notes sit beside their passage; footnotes become ordinary Markdown footnotes.
 * The words a note is about go on its paragraph as data-words, for src/scripts/margin-notes.ts
 * to find. `lost(words)` is told of words that aren't in the note's section.
 */
export function transformNotes(tree, lost = () => {}) {
  const definitions = [];
  const footnote = (body) => {
    const identifier = `note-${definitions.length + 1}`;
    definitions.push({ type: 'footnoteDefinition', identifier, label: identifier, children: [{ type: 'paragraph', children: body }] });
    return { type: 'footnoteReference', identifier, label: identifier };
  };
  // A div, not an aside: Firefox's reader view takes asides out.
  const aside = (margins) => el('marginNotes', 'div', { className: ['margin-notes'], role: 'note' },
    margins.map(({ body, words }) => el('marginNote', 'p', words ? { dataWords: words } : {}, body)));
  let section = [], wanted = []; // the text of each paragraph since the last heading, and the words its notes are about
  const endSection = () => {
    for (const words of wanted) if (!section.some((t) => straight(t).includes(straight(words)))) lost(words);
    section = [];
    wanted = [];
  };
  const attach = (node, margins) => {
    if (node.type === 'noted') { node.children[1].children.push(...aside(margins).children); return node; }
    return el('noted', 'div', { className: ['noted'] }, [node, aside(margins)]);
  };
  const visit = (parent) => {
    const kept = [];
    for (const node of parent.children) {
      if (node.type === 'heading') endSection();
      if (node.type !== 'paragraph') {
        if (isContainer(node)) visit(node);
        kept.push(node);
        continue;
      }
      const { out, margins } = splitNotes(node.children, footnote);
      node.children = out;
      section.push(out.flatMap(texts).join(''));
      wanted.push(...margins.flatMap((m) => m.words ?? []));
      if (!margins.length) kept.push(node);
      // A note on its own line belongs to the passage before it.
      else if (isBlank(out)) kept.push(kept.length ? attach(kept.pop(), margins) : aside(margins));
      else kept.push(attach(node, margins));
    }
    parent.children = kept;
  };
  visit(tree);
  endSection();
  tree.children.push(...definitions);
}

/** `$…$` in text becomes a formula (math.mjs), anywhere but code. */
/** Neighbouring text nodes as one: the parser can leave a run of text in pieces (around an unmatched _ or *, say). */
function joinText(children) {
  const joined = [];
  for (const node of children) {
    const last = joined.at(-1);
    if (node.type === 'text' && last?.type === 'text') joined[joined.length - 1] = { type: 'text', value: last.value + node.value };
    else joined.push(node);
  }
  return joined;
}

export function transformMath(parent) {
  if (!Array.isArray(parent.children)) return;
  parent.children = joinText(parent.children).flatMap((node) => {
    // A paragraph that is only $$…$$: the formula on its own line.
    if (node.type === 'paragraph') {
      const kids = joinText(node.children);
      const m = kids.length === 1 && kids[0].type === 'text' ? DISPLAY.exec(kids[0].value) : null;
      if (m) return [el('mathDisplay', 'p', { className: ['math-display'] }, [mathNode(m[1].trim())])];
    }
    if (node.type === 'inlineMath') return [mathNode(node.value)];
    if (node.type === 'text') {
      const out = [];
      let last = 0;
      for (const m of node.value.matchAll(MATH)) {
        if (m.index > last) out.push({ type: 'text', value: node.value.slice(last, m.index) });
        out.push(mathNode(texOf(m)));
        last = m.index + m[0].length;
      }
      if (!out.length) return [node];
      if (last < node.value.length) out.push({ type: 'text', value: node.value.slice(last) });
      return out;
    }
    if (!['code', 'inlineCode', 'html', 'math'].includes(node.type)) transformMath(node);
    return [node];
  });
}

/** The Sätteri plugin: `markdown.processor: satteri({ mdastPlugins: [postExtras] })`. */
export const postExtras = {
  name: 'post-extras',
  before(root, ctx) {
    if (!USES_EXTRAS.test(ctx.source)) return;
    const tree = JSON.parse(JSON.stringify(root));
    transformFigures(tree);
    transformNotes(tree, (words) => console.warn(`[margin note] “${words}” isn't in the note's section, so the note marks its whole paragraph.${ctx.fileURL ? ` (${String(ctx.fileURL).split('/').pop()})` : ''}`));
    transformMath(tree);
    ctx.replaceNode(root, tree);
  },
};

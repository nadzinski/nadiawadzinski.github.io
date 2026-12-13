// Markdown extras for posts, in the Inference Engineering Primer's syntax so
// passages can move between the book and the blog unchanged.
//
//   ::figure[latency-chart]                  a drawing from src/figures/<post>/ (own paragraph)
//   ::figure[latency-chart] Caption text.     …with a caption (numbered "Figure N.")
//   Some text.[^margin: An aside.]           a margin note beside the paragraph
//   [^margin: An aside.]                     on its own: a note on the paragraph before
//   Some text.[^footnote: A reference.]      a numbered note at the end of the post
//
// Figures are left as an empty marker here; the post page fills in the SVGs
// when it renders (src/lib/figures.ts), so a redrawn figure shows on reload.
//
// This is a Sätteri plugin (Astro's Markdown processor). Documents that use none
// of the syntax are left alone; the rest are rewritten as a plain mdast tree.

const FIGURE = /^::figure\[([a-z0-9-]+)\][ \t]*/i;
const NOTE = /\[\^(margin|footnote):[ \t]*/i;
const USES_EXTRAS = /^::figure\[|\[\^(margin|footnote):/im;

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
    if (m[1].toLowerCase() === 'footnote') out.push(footnote(body));
    else margins.push(body);
  }
  return { out, margins };
}

/** Margin notes sit beside their passage; footnotes become ordinary Markdown footnotes. */
export function transformNotes(tree) {
  const definitions = [];
  const footnote = (body) => {
    const identifier = `note-${definitions.length + 1}`;
    definitions.push({ type: 'footnoteDefinition', identifier, label: identifier, children: [{ type: 'paragraph', children: body }] });
    return { type: 'footnoteReference', identifier, label: identifier };
  };
  const aside = (margins) => el('marginNotes', 'aside', { className: ['margin-notes'] }, margins.map((b) => ({ type: 'paragraph', children: b })));
  const attach = (node, margins) => {
    if (node.type === 'noted') { node.children[1].children.push(...aside(margins).children); return node; }
    return el('noted', 'div', { className: ['noted'] }, [node, aside(margins)]);
  };
  const visit = (parent) => {
    const kept = [];
    for (const node of parent.children) {
      if (node.type !== 'paragraph') {
        if (isContainer(node)) visit(node);
        kept.push(node);
        continue;
      }
      const { out, margins } = splitNotes(node.children, footnote);
      node.children = out;
      if (!margins.length) kept.push(node);
      // A note on its own line belongs to the passage before it.
      else if (isBlank(out)) kept.push(kept.length ? attach(kept.pop(), margins) : aside(margins));
      else kept.push(attach(node, margins));
    }
    parent.children = kept;
  };
  visit(tree);
  tree.children.push(...definitions);
}

/** The Sätteri plugin: `markdown.processor: satteri({ mdastPlugins: [postExtras] })`. */
export const postExtras = {
  name: 'post-extras',
  before(root, ctx) {
    if (!USES_EXTRAS.test(ctx.source)) return;
    const tree = JSON.parse(JSON.stringify(root));
    transformFigures(tree);
    transformNotes(tree);
    ctx.replaceNode(root, tree);
  },
};

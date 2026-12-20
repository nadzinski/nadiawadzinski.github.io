// Inline maths for posts: `$W_Q$`, `$q_i \cdot k_j$`, `$x_1, \ldots, x_n$`.
//
// A small subset of TeX, set in the body font rather than a maths font, so
// symbols sit in the text like the words around them: letters in italic, digits
// and operators upright, subscripts and superscripts as <sub> and <sup>, and a
// little space around operators and after commas. Used by the post's Markdown
// plugin (markdown-post.mjs) to render, and by live edit to compare a block's
// Markdown with the page and to redraw a formula after it is edited.
//
// A paragraph that is only $$…$$ is a formula on its own line, centred.
//
// Supported: letters, digits (1,024 stays one number), ( ) [ ] | / , ; : ! ' ,
// + - = < > and their Unicode forms (− · × ≤ ≥ ≠ ≈ → ∈ …), _x _{...} ^x ^{...},
// \cdot \times \le \leq \ge \geq \ne \neq \approx \to \in \ldots \dots \cdots
// \top \prime \infty, Greek letters (\alpha … \omega, \Gamma … \Omega),
// \sqrt{...} (√d_k, or √(…) round more than one symbol), \frac{a}{b} (written a/b), \text{...} and \operatorname{...}
// (upright), and \exp \log \max \min \sin \cos \softmax. Anything else is shown
// as written, so a slip is visible on the page.
//
// In the Markdown source, `$` opens a formula only when followed by a non-space
// and closes it only when preceded by one and not followed by a digit, so a
// price like $5 or "$ 5 and $ 6" is left alone.

/** A paragraph that is a displayed formula, $$…$$. Group 1 is its TeX. */
export const DISPLAY = /^\s*\$\$([\s\S]+?)\$\$\s*$/;

/** A formula in Markdown text, $…$ or $$…$$ (inside a paragraph both show in the line). Its TeX is group 1 or 2: see texOf. */
export const MATH = /\$\$(?=\S)([^$\n]*?\S)\$\$|\$(?=\S)([^$\n]*?\S)\$(?!\d)/g;
/** The TeX of a MATH match. */
export const texOf = (m) => m[1] ?? m[2];

const GREEK = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
};
const BINARY = { cdot: '·', times: '×', pm: '±' };
const RELATION = { le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', to: '→', rightarrow: '→', in: '∈', mapsto: '↦' };
const SYMBOL = { ldots: '…', dots: '…', cdots: '⋯', top: '⊤', prime: '′', infty: '∞' };
const FUNCTIONS = new Set(['exp', 'log', 'ln', 'max', 'min', 'sin', 'cos', 'softmax', 'argmax']);
const BINARY_CHARS = '+−·×±*';
const RELATION_CHARS = '=<>≤≥≠≈→∈↦';
// The spaces put round operators: thin for binary ones, a little wider for relations.
const THIN = ' ', MEDIUM = ' ';

/**
 * Parse TeX into nodes: {t: 'i' | 'n' | 'o' | 'r' | 'p' | 'x', v} for an italic
 * letter, a number, a binary operator, a relation, punctuation or upright text,
 * and {t: 'sub' | 'sup' | 'sqrt', kids} for the rest.
 */
function parse(tex) {
  let i = 0;
  const group = () => {
    // One argument: {…}, a command, or a single character.
    while (tex[i] === ' ') i++;
    if (tex[i] === '{') {
      i++;
      const kids = seq('}');
      i++;
      return kids;
    }
    if (tex[i] === '\\') return command();
    if (i >= tex.length) return [];
    return atom(tex[i++]);
  };
  const raw = () => {
    // A {…} argument as plain text (for \text and \operatorname).
    while (tex[i] === ' ') i++;
    if (tex[i] !== '{') return '';
    const end = tex.indexOf('}', i);
    const s = tex.slice(i + 1, end < 0 ? tex.length : end);
    i = end < 0 ? tex.length : end + 1;
    return s;
  };
  const command = () => {
    const m = /^\\([A-Za-z]+|.)/.exec(tex.slice(i));
    if (!m) { i++; return [{ t: 'p', v: '\\' }]; }
    i += m[0].length;
    const name = m[1];
    if (GREEK[name]) return [{ t: name[0] === name[0].toUpperCase() ? 'x' : 'i', v: GREEK[name] }];
    if (BINARY[name]) return [{ t: 'o', v: BINARY[name] }];
    if (RELATION[name]) return [{ t: 'r', v: RELATION[name] }];
    if (SYMBOL[name]) return [{ t: 'p', v: SYMBOL[name] }];
    if (FUNCTIONS.has(name)) return [{ t: 'x', v: name }];
    if (name === 'text' || name === 'mathrm' || name === 'operatorname') return [{ t: 'x', v: raw() }];
    if (name === 'sqrt') return [{ t: 'sqrt', kids: group() }];
    if (name === 'frac') { const a = group(), b = group(); return [...a, { t: 'p', v: '/' }, ...b]; }
    if (name === ',' || name === ';' || name === ' ') return [{ t: 'p', v: THIN }];
    return [{ t: 'x', v: m[0] }];
  };
  const atom = (c) => {
    if (/[A-Za-z]/.test(c) || /[α-ω]/.test(c)) return [{ t: 'i', v: c }];
    if (/[Α-Ω]/.test(c)) return [{ t: 'x', v: c }];
    if (c === '-') return [{ t: 'o', v: '−' }];
    if (c === "'" || c === '’') return [{ t: 'p', v: '′' }];
    if (BINARY_CHARS.includes(c)) return [{ t: 'o', v: c === '*' ? '∗' : c }];
    if (RELATION_CHARS.includes(c)) return [{ t: 'r', v: c }];
    return [{ t: 'p', v: c }];
  };
  const seq = (close) => {
    const out = [];
    while (i < tex.length && tex[i] !== close) {
      const c = tex[i];
      if (c === ' ') { i++; continue; }
      if (c === '_' || c === '^') {
        i++;
        out.push({ t: c === '_' ? 'sub' : 'sup', kids: group() });
        continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(tex[i + 1] ?? ''))) {
        // A number: digits, a decimal point, and commas between groups of three (1,024).
        const m = /^[0-9]*(?:,[0-9]{3}(?![0-9]))*(?:\.[0-9]+)?/.exec(tex.slice(i));
        out.push({ t: 'n', v: m[0] });
        i += m[0].length;
        continue;
      }
      if (c === '\\') { out.push(...command()); continue; }
      out.push(...atom(c));
      i++;
    }
    return out;
  };
  return seq(null);
}

/**
 * Nodes into a tree of {tag, cls?, kids} and strings, with the spacing put in:
 * round binary operators (unless they are a sign: first, or after an operator
 * or an opening bracket) and relations, and after commas and semicolons.
 */
function layout(nodes) {
  const out = [];
  nodes.forEach((n, k) => {
    const prev = nodes[k - 1];
    const unary = !prev || ['o', 'r'].includes(prev.t) || (prev.t === 'p' && /[([{,;]/.test(prev.v));
    switch (n.t) {
      case 'i': out.push({ tag: 'i', kids: [n.v] }); break;
      case 'n': case 'x': out.push(n.v); break;
      case 'o': out.push(unary ? n.v : THIN + n.v + THIN); break;
      case 'r': out.push(MEDIUM + n.v + MEDIUM); break;
      case 'p': out.push(/[,;]/.test(n.v) && k < nodes.length - 1 ? n.v + THIN : n.v); break;
      case 'sub': case 'sup': {
        // x_i^T: a subscript and a superscript on the same symbol stack, one over the other.
        const prevOut = out.at(-1), other = n.t === 'sub' ? 'sup' : 'sub';
        if (prev?.t === other && prevOut?.tag === other) {
          const both = { [other]: prevOut, [n.t]: { tag: n.t, kids: layout(n.kids) } };
          out[out.length - 1] = { tag: 'span', cls: 'math-ss', kids: [both.sup, both.sub] };
        } else out.push({ tag: n.t, kids: layout(n.kids) });
        break;
      }
      case 'sqrt': {
        // No bar over the root: the body font has no √, so each device draws a different one and a bar
        // can't be set to meet it. One symbol (with its sub/superscripts) reads plainly, √d_k; more gets
        // brackets, √(a + b).
        const single = n.kids.length > 0 && ['i', 'n', 'x'].includes(n.kids[0].t) && n.kids.slice(1).every((k) => k.t === 'sub' || k.t === 'sup');
        out.push('√', ...(single ? layout(n.kids) : ['(', ...layout(n.kids), ')']));
        break;
      }
    }
  });
  // Neighbouring strings and italic letters merge, so the markup stays small.
  const merged = [];
  for (const x of out) {
    const last = merged.at(-1);
    if (typeof x === 'string' && typeof last === 'string') merged[merged.length - 1] = last + x;
    else if (typeof x === 'object' && x.tag === 'i' && last?.tag === 'i') last.kids[0] += x.kids[0];
    else merged.push(x);
  }
  return merged;
}

/** A formula's parts, ready for any of the writers below. */
export const mathTree = (tex) => layout(parse(tex));

/** The formula's text as the page shows it (for comparing Markdown with the page). */
export function mathText(tex) {
  const text = (kids) => kids.map((k) => (typeof k === 'string' ? k : text(k.kids))).join('');
  return text(mathTree(tex));
}

/** Markdown text with each formula replaced by the text it shows. */
export const withMathText = (md) => md.replace(DISPLAY, (_, tex) => mathText(tex)).replace(MATH, (_, a, b) => mathText(a ?? b));

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The formula as HTML: <span class="math" data-tex="…">…</span>. */
export function mathHTML(tex) {
  const html = (kids) => kids.map((k) => (typeof k === 'string' ? escape(k) : `<${k.tag}${k.cls ? ` class="${k.cls}"` : ''}>${html(k.kids)}</${k.tag}>`)).join('');
  return `<span class="math" data-tex="${escape(tex)}">${html(mathTree(tex))}</span>`;
}

/** The formula as an mdast node rendered by its data (hName/hProperties), for the Markdown plugin. */
export function mathNode(tex) {
  const node = (k) => (typeof k === 'string'
    ? { type: 'text', value: k }
    : { type: 'mathPart', data: { hName: k.tag, hProperties: k.cls ? { className: [k.cls] } : {} }, children: k.kids.map(node) });
  return { type: 'inlineFormula', data: { hName: 'span', hProperties: { className: ['math'], dataTex: tex } }, children: mathTree(tex).map(node) };
}

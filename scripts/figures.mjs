// Renders the pen drawings in posts into src/figures/<post>/<figure>-reading.svg
// and -phone.svg, using the pen engine of the Inference Engineering Primer (the
// sibling repository ../inference-eng-primer, or $PRIMER_DIR), and bundles the
// posts' interactive figures into src/figures/<post>/<figure>.widget.js.
//
//   npm run figures            every post with figures
//   npm run figures <post>     one post
//   npm run figures <post> <figure> ...   only those figures of one post
//
// Each post with figures has src/figures/<post>/index.mjs, whose default export
// maps each figure name to a function that draws it. The drawings are made in
// this site's palette so they switch to dark mode with the rest of the page
// (see global.css). The SVGs are committed, so building the site never needs
// the primer. Rerun this after changing a drawing. Posts embed a figure with
// ::figure[name]. (src/figures/notes is no post: it has the note that stands by
// interactive figures, and says in `targets` which versions to draw.)
//
// Interactive figures. A figure can also be live: index.mjs then exports
// `widgets`, mapping its name to a mount module (path relative to index.mjs)
// that exports mount(pen, root, { phone, state }). It keeps its entry in the
// default export too: the static SVGs stay in the page for readers without
// JavaScript, feed readers and print. For each one this script writes
// <figure>.widget.js, a single ES module with the mount code, the primer's pen
// engine, its interactive runtime (createWidget, controls) and the site's
// colours, exporting mount(root, { phone, state }). Like the SVGs it is
// committed, so the site builds without the primer. The post page loads it only
// where the figure is used (src/lib/figures.ts, src/components/FigureWidgets.astro)
// and swaps the static drawing for it. The bundler is Rolldown, which comes with
// Vite (Astro's bundler), so nothing extra is installed.
//
// Preview pictures. index.mjs can export `preview`, a function that draws the
// picture shown with a link to the post: preview(pen) returns an SVG string,
// 600 × 315, and this script writes it to src/figures/<post>/preview.png at
// twice that, on the page's light background. The image library is Sharp,
// which comes with Astro.
import { writeFile, readFile, access, readdir, stat } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const PRIMER = resolve(ROOT, process.env.PRIMER_DIR ?? '../inference-eng-primer');
const FIGURES = resolve(PRIMER, 'site/src/figures');

try {
  await access(FIGURES);
} catch {
  console.error(`Can't find the primer's figures at ${FIGURES}. Set PRIMER_DIR to the inference-eng-primer checkout.`);
  process.exit(1);
}
const load = (p) => import(pathToFileURL(resolve(FIGURES, p)).href);
// The primer's interactive runtime (createWidget, controls), for the widgets.
const RUNTIME = resolve(PRIMER, 'design-experiments/diagrams/interactive/shared');

const kit = { ...(await load('pen/index.mjs')), wobble: (await load('pen/hand.mjs')).wobble };

// The site's Paper colours (global.css). Inline SVGs drawn in exactly these
// values follow the visitor's dark mode. The paper is left transparent so the
// figure background comes from the page.
const style = kit.withStyle(kit.penStyle, {
  colors: {
    paper: 'none',
    ink: '#1c1c1a',
    accent: '#353b9e',
    muted: '#76766f',
    rule: '#4b4b46',
    fillAccent: '#353b9e',
    fillNeutral: '#76766f',
  },
});

/**
 * The pen font's notice and licence, for the head of every bundle. A bundle
 * carries the lettering's glyph data (a modified copy of EMS Tech, after
 * Architects Daughter), so it distributes the font, and the SIL Open Font
 * License asks that each copy carry the copyright notice and the licence. Both
 * are read from the primer's fonts/OFL.txt, so they stay as the primer keeps
 * them; while that file still has the licence template's placeholder copyright
 * lines, this warns.
 */
async function fontNotice() {
  const file = resolve(FIGURES, 'pen/fonts/OFL.txt');
  let ofl;
  try { ofl = (await readFile(file, 'utf8')).trim(); } catch {
    console.error(`Can't read the pen font's licence at ${file}; a bundle must carry it.`);
    process.exit(1);
  }
  if (/<(dates|Copyright Holder)>/.test(ofl)) {
    console.warn(`Warning: ${relative(ROOT, file)} still has the OFL template's placeholder copyright lines; fill them in (in the primer) before publishing an interactive figure.`);
  }
  const lines = [
    'The pen lettering in this file is a modified copy of the EMS Tech single-stroke font by',
    'Sheldon B. Michaels (derived from Architects Daughter by Kimberly Geswein), included as',
    'glyph data. It is licensed under the SIL Open Font License, Version 1.1: its copyright',
    'notice and licence follow.',
    '',
    ...ofl.split('\n'),
  ];
  return lines.map((l) => (' * ' + l.replace(/\*\//g, '* /')).trimEnd()).join('\n');
}

/**
 * Bundle one interactive figure into `out`: its mount module with the pen
 * engine, the interactive runtime and the site's colours, as one ES module,
 * headed by the pen font's notice and licence (fontNotice).
 */
async function bundleWidget(file, out) {
  let rolldown;
  try { ({ rolldown } = await import('rolldown')); } catch {
    console.error("Can't load Rolldown, which comes with Vite: run npm install.");
    process.exit(1);
  }
  const ENTRY = '\0figure-widget';
  const path = (p) => JSON.stringify(p);
  // The kit as the static figures get it (`pen` in index.mjs), plus the runtime.
  const entry = [
    `import * as pen from ${path(resolve(FIGURES, 'pen/index.mjs'))};`,
    `import { wobble } from ${path(resolve(FIGURES, 'pen/hand.mjs'))};`,
    `import { createWidget } from ${path(resolve(RUNTIME, 'widget.mjs'))};`,
    `import * as controls from ${path(resolve(RUNTIME, 'controls.mjs'))};`,
    `import { mount as mountFigure } from ${path(file)};`,
    `const style = pen.withStyle(pen.penStyle, ${JSON.stringify({ colors: style.colors })});`,
    `const kit = { ...pen, wobble, createWidget, controls, style };`,
    `export function mount(root, options) { return mountFigure(kit, root, options); }`,
  ].join('\n');
  const bundle = await rolldown({
    input: ENTRY,
    platform: 'browser',
    logLevel: 'warn',
    plugins: [{ name: 'figure-widget-entry', resolveId: (id) => (id === ENTRY ? id : null), load: (id) => (id === ENTRY ? entry : null) }],
  });
  await bundle.write({
    file: out,
    format: 'esm',
    minify: true,
    postBanner: `/*\n * Generated by scripts/figures.mjs from ${relative(ROOT, file)}, with the Inference Engineering Primer's\n` +
      ' * pen engine and interactive runtime; rerun `npm run figures` instead of editing it.\n *\n' + (await fontNotice()) + '\n */',
  });
  await bundle.close();
}

const [only, ...names] = process.argv.slice(2);
const own = resolve(ROOT, 'src/figures');
let written = 0, bundled = 0;
for (const post of (await readdir(own, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  if (only && only !== post) continue;
  const index = resolve(own, post, 'index.mjs');
  try { await access(index); } catch { continue; }
  const mod = await import(pathToFileURL(index).href);
  const figures = await mod.default({ kit, load, style });
  for (const [name, draw] of Object.entries(figures)) {
    if (names.length && !names.includes(name)) continue;
    for (const target of mod.targets ?? ['reading', 'phone']) {
      const svg = draw(target, `${name}-${target}`);
      await writeFile(resolve(own, post, `${name}-${target}.svg`), svg + '\n', 'utf8');
      written++;
    }
  }
  console.log(`${post}: ${(names.length ? names : Object.keys(figures)).join(', ')}`);
  if (mod.preview && (!names.length || names.includes('preview'))) {
    const { default: sharp } = await import('sharp');
    const png = sharp(Buffer.from(mod.preview({ ...kit, style })), { density: 192 }).resize(1200, 630).flatten({ background: '#f6f6f3' }).png({ compressionLevel: 9 });
    const { size } = await png.toFile(resolve(own, post, 'preview.png'));
    console.log(`${post}: drew preview.png (${Math.round(size / 1024)} kB)`);
  }
  for (const [name, file] of Object.entries(mod.widgets ?? {})) {
    if (names.length && !names.includes(name)) continue;
    if (!figures[name]) console.warn(`${post}: the interactive figure ${name} has no static drawing in index.mjs, which readers without JavaScript, feed readers and print need.`);
    const out = resolve(own, post, `${name}.widget.js`);
    await bundleWidget(resolve(own, post, file), out);
    console.log(`${post}: bundled ${name}.widget.js (${Math.round((await stat(out)).size / 1024)} kB)`);
    bundled++;
  }
}
console.log(`wrote ${written} SVGs` + (bundled ? ` and ${bundled} interactive ${bundled === 1 ? 'figure' : 'figures'}` : '') + ' to src/figures/');

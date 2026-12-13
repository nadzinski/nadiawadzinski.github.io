// Renders the pen drawings in posts into src/figures/<post>/<figure>-reading.svg
// and -phone.svg, using the pen engine of the Inference Engineering Primer (the
// sibling repository ../inference-eng-primer, or $PRIMER_DIR).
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
// ::figure[name].
import { writeFile, access, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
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

const [only, ...names] = process.argv.slice(2);
const own = resolve(ROOT, 'src/figures');
let written = 0;
for (const post of (await readdir(own, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
  if (only && only !== post) continue;
  const index = resolve(own, post, 'index.mjs');
  try { await access(index); } catch { continue; }
  const figures = await (await import(pathToFileURL(index).href)).default({ kit, load, style });
  for (const [name, draw] of Object.entries(figures)) {
    if (names.length && !names.includes(name)) continue;
    for (const target of ['reading', 'phone']) {
      const svg = draw(target, `${name}-${target}`);
      await writeFile(resolve(own, post, `${name}-${target}.svg`), svg + '\n', 'utf8');
      written++;
    }
  }
  console.log(`${post}: ${(names.length ? names : Object.keys(figures)).join(', ')}`);
}
console.log(`wrote ${written} SVGs to src/figures/`);

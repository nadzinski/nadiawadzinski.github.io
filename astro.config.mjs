import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import editMode from './src/editor/integration.mjs';
import { satteri } from '@astrojs/markdown-satteri';
import { postExtras } from './src/lib/markdown-post.mjs';
import { cp, access, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Draft figures (figure-drafts/, reviewed at /figure-drafts/ under `npm run dev`)
// draw with the Inference Engineering Primer's pen engine and interactive
// runtime, imported straight from the sibling repository as ~primer/...
const PRIMER = fileURLToPath(new URL('../inference-eng-primer/', import.meta.url));
const primerVite = existsSync(PRIMER)
  ? { resolve: { alias: { '~primer': PRIMER.replace(/\/$/, '') } }, server: { fs: { allow: [fileURLToPath(new URL('./', import.meta.url)), PRIMER] } } }
  : {};

/**
 * annotated-llm/ lives at the repo root and is written by the annotated-llm
 * repository's publish workflow (rsync + push). Astro doesn't know about it, so
 * after every build we copy it into the output unchanged.
 */
function annotatedLlmPassthrough() {
  return {
    name: 'annotated-llm-passthrough',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const src = new URL('./annotated-llm/', import.meta.url);
        try {
          await access(src);
        } catch {
          logger.warn('annotated-llm/ not found; skipping copy');
          return;
        }
        await cp(fileURLToPath(src), fileURLToPath(new URL('./annotated-llm/', dir)), { recursive: true });
        logger.info('copied annotated-llm/ into the build');
      },
    },
  };
}

/**
 * src/lib/figures.ts imports every interactive figure's bundle
 * (src/figures/<post>/<name>.widget.js) and every preview picture
 * (src/figures/<post>/preview.png), and every drawing, by URL, so a build copies each one into
 * _astro/, including those of drafts it doesn't build. After the build, remove
 * the ones no page uses, so a build without drafts holds nothing of them.
 */
function unusedFigureFiles() {
  return {
    name: 'unused-figure-files',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        const files = (await readdir(join(out, '_astro')).catch(() => [])).filter((f) => /\.widget\.[\w-]+\.js$|^preview\.[\w-]+\.png$|-(reading|phone)\.[\w-]+\.svg$/.test(f));
        if (!files.length) return;
        const pages = (await readdir(out, { recursive: true })).filter((f) => f.endsWith('.html') && !f.startsWith('annotated-llm'));
        const used = new Set();
        for (const page of pages) for (const m of (await readFile(join(out, page), 'utf8')).matchAll(/\/_astro\/([^"'\s]+\.widget\.[\w-]+\.js|preview\.[\w-]+\.png|[\w-]+-(?:reading|phone)\.[\w-]+\.svg)/g)) used.add(m[1]);
        for (const f of files) {
          if (used.has(f)) continue;
          await rm(join(out, '_astro', f));
          logger.info(`removed _astro/${f}: no page in this build uses it`);
        }
      },
    },
  };
}

/**
 * Code fences can carry a caption and a filename:
 *   ```python title="tracing.py" caption="Setting up a tracer"
 * which renders as a numbered "Listing N." block.
 */
const listingCaptions = {
  name: 'listing-captions',
  root(root) {
    const raw = this.options.meta?.__raw ?? '';
    const attr = (k) => raw.match(new RegExp(`${k}="([^"]*)"`))?.[1];
    const title = attr('title');
    const caption = attr('caption');
    if (!title && !caption) return;
    const pre = root.children[0];
    const left = { type: 'element', tagName: 'span', properties: {}, children: [
      { type: 'element', tagName: 'b', properties: {}, children: [] },
      { type: 'text', value: caption ?? '' },
    ] };
    const right = { type: 'element', tagName: 'span', properties: { className: ['f'] }, children: [{ type: 'text', value: title ?? '' }] };
    root.children = [{
      type: 'element', tagName: 'div', properties: { className: ['listing'] },
      children: [{ type: 'element', tagName: 'p', properties: { className: ['cap'] }, children: [left, right] }, pre],
    }];
  },
};

export default defineConfig({
  site: 'https://nadiawadzinski.com',
  devToolbar: { enabled: false },
  vite: primerVite,
  integrations: [mdx(), unusedFigureFiles(), annotatedLlmPassthrough(), editMode()],
  markdown: {
    // Sätteri (Astro's default processor) plus the post syntax: ::figure[name],
    // [^margin: …] and [^footnote: …]. See src/lib/markdown-post.mjs.
    processor: satteri({ mdastPlugins: [postExtras] }),
    shikiConfig: {
      theme: 'css-variables',
      transformers: [listingCaptions],
    },
  },
});

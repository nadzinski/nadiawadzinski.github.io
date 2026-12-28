// Fills the ::figure[name] markers left by src/lib/markdown-post.mjs with the
// SVGs that scripts/figures.mjs writes to src/figures/<post>/. Vite tracks
// these files, so a redrawn figure shows on the next reload in `npm run dev`.
//
// The drawings are far bigger than the text (6 MB in a long post), and a page can
// be too big: Google reads only its first 2 MB. So only the first few are put
// into the page (IN_PAGE). For the others the page has an empty place of the
// right size, <div data-drawing="URL">, which FigureDrawings.astro fills.
//
// An interactive figure also has src/figures/<post>/<name>.widget.js, the
// bundle scripts/figures.mjs makes of it. Its static SVGs are inserted all the
// same, for readers without JavaScript, feed readers and print, wrapped in
// <div class="fig-art" data-widget="URL">; on the page,
// src/components/FigureWidgets.astro loads the bundle from that URL and swaps
// the SVGs for the live figure. Only the URL is imported here: the bundle is
// served as it is (copied into _astro/ with a hash in a build), and only pages
// that use the figure load it.

const files = import.meta.glob<string>('/src/figures/**/*.svg', { query: '?raw', import: 'default' });
const previews = import.meta.glob<string>('/src/figures/*/preview.png', { query: '?url', import: 'default', eager: true });
const urls = import.meta.glob<string>('/src/figures/*/*-{reading,phone}.svg', { query: '?url&no-inline', import: 'default', eager: true });
const widgets = import.meta.glob<string>('/src/figures/**/*.widget.js', { query: '?url', import: 'default', eager: true });

const MARKER = /<span data-figure-art="([a-z0-9-]+)"><\/span>/g;
const FIGURE = /::figure\[([a-z0-9-]+)\]/gi;

const widgetUrl = (post: string, name: string): string | undefined => widgets[`/src/figures/${post}/${name}.widget.js`];
const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

const placeholder = (post: string, name: string) =>
  `<div class="fig-missing"><b>Not drawn yet:</b> <code>${name}</code><br>` +
  `It will show here once src/figures/${post}/${name}-reading.svg exists.</div>`;

/** The picture shown with a link to the post, src/figures/<post>/preview.png (1200 × 630), if it has one. */
export function previewImage(post: string) {
  const src = previews[`/src/figures/${post}/preview.png`];
  return src ? { src, width: 1200, height: 630 } : undefined;
}

/** True if the post's Markdown uses an interactive figure (one with a bundle), so its page needs FigureWidgets. */
export function hasWidgets(post: string, markdown: string): boolean {
  return [...markdown.matchAll(FIGURE)].some((m) => widgetUrl(post, m[1].toLowerCase()));
}

/** How much of a post's drawings goes into the page itself, in characters: the first ones, which a reader reaches first. */
const IN_PAGE = 100_000;

/** A place for a drawing that comes later, as big as the drawing will be. */
function place(file: string, svg: string, cls: string): string {
  const [, w, h] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/) ?? [];
  const title = svg.match(/<title[^>]*>([^<]*)<\/title>/)?.[1] ?? '';
  const url = attr(urls[file]);
  return `<div class="${cls}" data-drawing="${url}"><div class="fig-wait" role="img" aria-label="${title.replace(/"/g, '&quot;')}" style="aspect-ratio:${w}/${h}"></div>` +
    `<noscript><img src="${url}" width="${w}" height="${h}" alt="${title.replace(/"/g, '&quot;')}"></noscript></div>`;
}

export async function insertFigures(html: string, post: string, draft: boolean): Promise<string> {
  const names = [...new Set([...html.matchAll(MARKER)].map((m) => m[1]))];
  if (!names.length) return html;
  const art = new Map<string, string>();
  let room = IN_PAGE;
  for (const name of names) {
    const file = `/src/figures/${post}/${name}-reading.svg`, phoneFile = `/src/figures/${post}/${name}-phone.svg`;
    const reading = files[file], phone = files[phoneFile];
    let drawn: string;
    if (!reading) {
      // Drafts (and anything in `npm run dev`) show a placeholder; a published
      // post fails the build rather than go live with a hole in it.
      if (!draft && !import.meta.env.DEV) {
        throw new Error(`Post "${post}" uses ::figure[${name}], but src/figures/${post}/${name}-reading.svg doesn't exist.`);
      }
      drawn = placeholder(post, name);
    } else {
      const svg = await reading(), small = phone && await phone();
      room = Math.max(0, room - svg.length - (small?.length ?? 0)); // once it's used up, the rest come later
      if (room) drawn = small ? `<div class="fig-reading">${svg}</div><div class="fig-phone">${small}</div>` : svg;
      else drawn = small ? place(file, svg, 'fig-reading') + place(phoneFile, small, 'fig-phone') : place(file, svg, 'fig-any');
    }
    const widget = widgetUrl(post, name);
    art.set(name, widget ? `<div class="fig-art" data-widget="${attr(widget)}">${drawn}</div>` : drawn);
  }
  return html.replace(MARKER, (_, name: string) => art.get(name)!);
}

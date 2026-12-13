// Fills the ::figure[name] markers left by src/lib/remark-post.mjs with the
// SVGs that scripts/figures.mjs writes to src/figures/<post>/. Vite tracks
// these files, so a redrawn figure shows on the next reload in `npm run dev`.

const files = import.meta.glob<string>('/src/figures/**/*.svg', { query: '?raw', import: 'default' });

const MARKER = /<span data-figure-art="([a-z0-9-]+)"><\/span>/g;

const placeholder = (post: string, name: string) =>
  `<div class="fig-missing"><b>Not drawn yet:</b> <code>${name}</code><br>` +
  `It will show here once src/figures/${post}/${name}-reading.svg exists.</div>`;

export async function insertFigures(html: string, post: string, draft: boolean): Promise<string> {
  const names = [...new Set([...html.matchAll(MARKER)].map((m) => m[1]))];
  if (!names.length) return html;
  const art = new Map<string, string>();
  for (const name of names) {
    const reading = files[`/src/figures/${post}/${name}-reading.svg`];
    const phone = files[`/src/figures/${post}/${name}-phone.svg`];
    if (!reading) {
      // Drafts (and anything in `npm run dev`) show a placeholder; a published
      // post fails the build rather than go live with a hole in it.
      if (!draft && !import.meta.env.DEV) {
        throw new Error(`Post "${post}" uses ::figure[${name}], but src/figures/${post}/${name}-reading.svg doesn't exist.`);
      }
      art.set(name, placeholder(post, name));
      continue;
    }
    const svg = await reading();
    art.set(name, phone ? `<div class="fig-reading">${svg}</div><div class="fig-phone">${await phone()}</div>` : svg);
  }
  return html.replace(MARKER, (_, name: string) => art.get(name)!);
}

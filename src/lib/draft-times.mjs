// When each figure in figure-drafts/ last changed, for the drafts page
// (src/pages/figure-drafts/), which opens the section with the newest drafts.
// Dev only: the page builds nothing in production.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../figure-drafts/', import.meta.url));

/** The newest modification time (ms) of any file in figure-drafts/<name>/, or 0. */
export function lastChanged(name) {
  const walk = (dir) => {
    let t = 0;
    try {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        t = Math.max(t, e.isDirectory() ? walk(p) : statSync(p).mtimeMs);
      }
    } catch { /* gone, or not readable */ }
    return t;
  };
  return walk(join(ROOT, name));
}

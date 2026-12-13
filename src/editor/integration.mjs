// Local edit mode. Only active under `astro dev`: it adds a tiny file API to
// the dev server and injects the editor script into pages. `astro build`
// never runs these hooks' dev branches, so nothing here reaches the live site.
import { readFile, writeFile, access, readdir, mkdir } from 'node:fs/promises';
import { resolve, sep, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cropTool } from './crop.mjs';
import { writePage, pageFor } from './write-page.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CONTENT = resolve(ROOT, 'src/content');
const WRITING = resolve(CONTENT, 'writing');
// Local-only editor settings (gitignored via .astro/).
const STATE = resolve(ROOT, '.astro/local-edit.json');

/** Resolve a repo-relative path, allowing only .md/.mdx files under src/content. */
function safePath(p) {
  if (typeof p !== 'string') return null;
  const abs = resolve(ROOT, p);
  if (!abs.startsWith(CONTENT + sep)) return null;
  if (!/\.mdx?$/.test(abs)) return null;
  return abs;
}

const slugify = (t) => t.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

function readBody(req) {
  return new Promise((ok, fail) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { data += c; if (data.length > 2_000_000) req.destroy(); });
    req.on('end', () => ok(data));
    req.on('error', fail);
  });
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json');
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

export default function editMode() {
  return {
    name: 'local-edit-mode',
    hooks: {
      'astro:config:setup': ({ command, injectScript }) => {
        if (command !== 'dev') return;
        injectScript('page', `import "/src/editor/client.ts";`);
      },
      'astro:server:setup': async ({ server, logger }) => {
        const crop = cropTool(ROOT, logger);
        // "Drafts in listings" switch: list drafts on the homepage for design review.
        try { globalThis.__leShowDrafts = JSON.parse(await readFile(STATE, 'utf8')).showDrafts === true; } catch { globalThis.__leShowDrafts = false; }
        server.middlewares.use('/__edit', async (req, res) => {
          try {
            // Same-origin only: the editor sends this header; other sites can't
            // without a CORS preflight, which this endpoint never approves.
            const url = new URL(req.url ?? '/', 'http://localhost');
            // The crop page shows the source photo with a plain <img>, which can't send the header.
            const photoGet = req.method === 'GET' && url.pathname === '/crop/source';
            if (!photoGet && req.headers['x-local-edit'] !== '1') return send(res, 403, 'forbidden');
            if (await crop.api(url, req, res)) return;

            if (url.pathname === '/file') {
              const abs = safePath(url.searchParams.get('path'));
              if (!abs) return send(res, 400, 'path must be a .md/.mdx file under src/content');
              if (req.method === 'GET') return send(res, 200, await readFile(abs, 'utf8'));
              if (req.method === 'PUT') {
                await writeFile(abs, await readBody(req), 'utf8');
                logger.info(`saved ${relative(ROOT, abs)}`);
                return send(res, 200, { ok: true });
              }
            }

            if (url.pathname === '/state' && req.method === 'GET') {
              return send(res, 200, { showDrafts: globalThis.__leShowDrafts === true });
            }

            if (url.pathname === '/show-drafts' && req.method === 'POST') {
              const { on } = JSON.parse(await readBody(req));
              globalThis.__leShowDrafts = on === true;
              await mkdir(resolve(ROOT, '.astro'), { recursive: true });
              await writeFile(STATE, JSON.stringify({ showDrafts: globalThis.__leShowDrafts }), 'utf8');
              logger.info(`drafts ${globalThis.__leShowDrafts ? 'shown' : 'hidden'} in the homepage listings`);
              return send(res, 200, { showDrafts: globalThis.__leShowDrafts });
            }

            if (url.pathname === '/drafts' && req.method === 'GET') {
              const files = (await readdir(WRITING, { recursive: true })).filter((f) => /\.mdx?$/.test(f));
              const drafts = [];
              for (const f of files) {
                const text = await readFile(resolve(WRITING, f), 'utf8');
                const fm = text.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
                if (!/^draft:\s*true\s*$/m.test(fm)) continue;
                const title = fm.match(/^title:\s*"?(.*?)"?\s*$/m)?.[1] ?? f;
                const date = fm.match(/^date:\s*(\S+)/m)?.[1] ?? '';
                drafts.push({ title, date, url: `/writing/${f.replace(/\.mdx?$/, '').split(sep).join('/')}/` });
              }
              drafts.sort((a, b) => b.date.localeCompare(a.date));
              return send(res, 200, drafts);
            }

            if (url.pathname === '/new' && req.method === 'POST') {
              const { title, topic } = JSON.parse(await readBody(req));
              const slug = slugify(title || '');
              if (!slug) return send(res, 400, 'title required');
              const abs = resolve(WRITING, `${slug}.md`);
              try { await access(abs); return send(res, 409, `src/content/writing/${slug}.md already exists`); } catch {}
              const date = new Date().toISOString().slice(0, 10);
              const safeTitle = String(title).replace(/"/g, '\\"');
              await writeFile(abs, `---\ntitle: "${safeTitle}"\ndate: ${date}\ntopics: [${topic}]\ndraft: true\n---\n\nFirst paragraph.\n\n## First section\n\n`, 'utf8');
              logger.info(`created src/content/writing/${slug}.md`);
              return send(res, 200, { url: `/writing/${slug}/`, path: `src/content/writing/${slug}.md` });
            }

            send(res, 404, 'not found');
          } catch (err) {
            send(res, 500, String(err?.message ?? err));
          }
        });
        server.middlewares.use('/__crop', (req, res) => crop.page(res));
        // Side-by-side writing view. Served from here, not as an Astro page, so
        // saving (which reloads dev-server pages) leaves the editor alone.
        server.middlewares.use('/__write', (req, res) => {
          const url = new URL(req.url ?? '/', 'http://localhost');
          const path = url.searchParams.get('path') ?? '';
          if (!safePath(path)) return send(res, 400, 'path must be a .md/.mdx file under src/content');
          const page = url.searchParams.get('url') ?? '';
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(writePage({ path, url: /^\/(?!\/)/.test(page) ? page : pageFor(path) }));
        });
        logger.info('edit mode on: hover a block and click Edit or Side by side; photo crop tool at /__crop');
      },
    },
  };
}

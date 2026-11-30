# nadiawadzinski.com

Static site built with [Astro](https://astro.build) and deployed to GitHub Pages by
`.github/workflows/deploy.yml` on every push to `main`.

## Writing a post

Add a Markdown file to `src/content/writing/`. The file name becomes the URL:
`src/content/writing/why-postgres.md` is published at `/writing/why-postgres/`.

```markdown
---
title: "Postgres remains my favorite database"
date: 2026-12-01
topics: [Databases]          # one or more; shown next to the post
description: "One sentence for RSS and link previews."   # optional
draft: true                  # optional; drafts never appear on the homepage or RSS
---

Opening paragraph (set slightly larger in posts).

## First section            <- ## headings make the post's contents line
```

Topics must be one of: AI Engineering, Observability, Distributed Systems,
Performance, Databases, Engineering Leadership, History of Science
(see `src/lib/topics.ts`). A typo fails the build instead of publishing a broken page.

Extras:

- **Code listing with a caption:** ` ```python title="tracing.py" caption="Setting up a tracer" `
  renders as "Listing 1." with the file name on the right. A plain ` ```python ` fence has no caption.
- **Figure:** wrap an image or inline SVG in `<figure>…<figcaption>…</figcaption></figure>`;
  it's numbered "Figure 1." automatically. SVGs drawn with the Paper colours
  (`#353b9e`, `#6f74c4`, `#b8bae0`, `#4b4b46`, `#76766f`, `#dcdad3`, `#eae9e3`, `#cbcac2`, `#1c1c1a`)
  switch to the dark palette automatically.
- **Images:** put them next to the post and use `![alt](./diagram.png)`; they're optimised at build time.
- **Interactive pieces:** name the file `.mdx` and import components.

## Editing in the browser (local only)

Run `npm run dev` and open http://localhost:4321. Hover any prose block (the tagline, About,
project blurbs, a standalone page, or a whole post) and click **Edit** to change
its Markdown in place. **Save** (⌘S) writes the file and the page reloads.
**Esc** cancels. **New post** in the bottom-right corner creates a draft in
`src/content/writing/`, and **Drafts** lists them. Homepage prose lives in `src/content/home/*.md`; project cards in `src/content/projects/*.md`
(title, link, screenshot and order at the top; the blurb below).

The Writing section and the RSS links only appear once at
least one post has `draft: false` (or no `draft` line). Until then the site has no
visible blog, locally or live. Draft pages still render under `npm run dev` so you
can edit them. For design review, **Sample posts: shown** in the edit panel lists
the drafts on the local homepage as if they were published (local only; it never
affects the real build).

This only exists under `npm run dev` (see `src/editor/`). Production builds
contain no editor code and no save endpoint.

## Commands

```sh
npm install
npm run dev              # live preview with drafts at http://localhost:4321
npm run build            # type-check + production build into dist/ (no drafts)
npm run preview:drafts   # production build including drafts, then serve it
```

## annotated-llm

`annotated-llm/` is written by the
[annotated-llm](https://github.com/nadzinski/annotated-llm) repository's publish
workflow. Don't edit it here. The build copies it into `dist/` unchanged.

## Old URLs

`/history_of_science.html` redirects to `/history-of-science/`.

Standalone pages (not in the section menu) live in `src/content/pages/*.md`;
`src/content/pages/foo.md` is published at `/foo/`.

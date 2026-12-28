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
draft: true                  # optional; drafts never appear on the site (see "Drafts" below)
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
- **Pen drawings:** `::figure[latency-chart]` on its own line inserts
  `src/figures/<post>/latency-chart-reading.svg` (and `-phone.svg` on narrow screens).
  Text after it on the same line becomes the caption. Until the SVG exists, drafts show a
  "Not drawn yet" box; a published post with a missing drawing fails the build.
  The first few drawings are in the page itself; the others have their place kept and are fetched in the
  background, before the reader gets there (`src/components/FigureDrawings.astro`), so that the page stays small.
  An interactive figure is written the same way (see "Interactive figures" below).
- **Link previews.** `description:` in the front matter is the line under the title in search results and
  shared links, and under the title on the homepage, unless the post has a longer `homeDescription:` for that.
  `src/figures/<post>/preview.png` (1200 × 630), if there is one, is the picture shown with them;
  say what it shows in `previewAlt:`. `npm run figures` draws it if the post's `index.mjs` exports `preview`.
- **Margin notes and footnotes** use the Inference Engineering Primer's syntax:
  `text.[^margin: An aside.]` puts the note to the right of its paragraph;
  `[^margin: …]` on its own line attaches to the paragraph above. Windows narrower than 1024px
  have no margin, so there a brace marks the passage and opens the note in a panel. Say which
  words the note is about, `[^margin "these words": An aside.]`, and they're underlined and the
  brace marks their sentence; the words can be in the note's paragraph or elsewhere in its section.
  If they're no longer there, the brace marks the whole paragraph and `npm run dev` prints a warning.
- **Contents.** A post with more than one `##` heading gets them from its headings: beside the text
  from 1300px, and below that from a button in the header and a bar that follows the reader. `[^footnote: …]` is
  numbered and listed at the end, as are ordinary `[^name]` footnotes. In the editors,
  ⌘⇧F adds a footnote at the cursor.

### Drawings from the primer

The pen drawings come from the book's drawing engine in the sibling repository
`../inference-eng-primer`. `npm run figures` redraws them in this site's colours
(so they follow dark mode) and writes the SVGs to `src/figures/`. The list of
figures for each post is in `src/figures/<post>/index.mjs`. The SVGs are committed, so the site
builds without the primer; rerun the command after changing a drawing there.

**Interactive figures.** A figure can also be live. Its post's `index.mjs` lists
it in `widgets`, naming a module that exports `mount(pen, root, { phone, state })`,
and keeps its static drawing too. `npm run figures` then also bundles it, with the
primer's pen engine and interactive runtime, into `src/figures/<post>/<name>.widget.js`
(one ES module, made with Rolldown, which comes with Vite). The bundle carries the
pen font's glyph data, so it opens with the font's copyright notice and SIL Open Font
License, read from the primer's `fonts/OFL.txt` (the script warns while that file still
has the licence template's placeholder lines). The bundle is committed like the SVGs. In the post, the static SVGs stay in the page for readers without
JavaScript, feed readers and print; `src/components/FigureWidgets.astro`, included
only on posts that use an interactive figure, loads that figure's bundle and puts
the live figure in their place, in the phone layout below the same breakpoint as
the phone SVG, mounting it again if the width crosses it. A build removes bundles
that no page uses (`astro.config.mjs`). How a draft becomes one: "Putting a figure
in a post" in `figure-drafts/README.md`.

## Editing in the browser (local only)

Run `npm run dev` and open http://localhost:4321. Hover any prose block (the tagline, About,
project blurbs, a standalone page, or a whole post) and click **Edit** to change
its Markdown in place. **Save** (⌘S) writes the file and the page reloads.
**Esc** cancels. **Side by side** opens the Markdown next to the live page
(at `/__write`), so the figures stay in view while you write: ⌘S saves and the
preview updates in place, the preview follows the cursor, and double-clicking a
paragraph in the preview finds it in the source. **Live edit** (posts only,
experimental) lets you type straight into the page as it looks; see below. **New post** in the bottom-right corner creates a draft in
`src/content/writing/`, and **Drafts** lists them. Homepage prose lives in `src/content/home/*.md`; project cards in `src/content/projects/*.md`
(title, link, screenshot and order at the top; the blurb below).

The Writing section and the RSS links only appear once at
least one post has `draft: false` (or no `draft` line). Until then the site has no
visible blog, locally or live. Draft pages still render under `npm run dev` so you
can edit them. For design review, **Drafts in listings: shown** in the edit panel lists
the drafts on the local homepage as if they were published (local only; it never
affects the real build).

### Live edit (experimental)

The post's body becomes editable in place: paragraphs, headings, simple lists and
quotes, plus the title, figure captions and margin notes written on their own
line. ⌘B, ⌘I, ⌘K (link) and ⌘E (code) format the selection, Enter starts a new
paragraph, and pasting brings in plain text. Footnotes: **Footnote** (or ⌘⇧F) adds
one at the cursor and takes you to it at the bottom of the post; Enter takes you
back. Click a footnote's number to edit its text, which you can also do directly
in the list at the bottom. Text goes into the Markdown as
typed, so `*stars*` and `[links](…)` typed by hand work too once saved.
Words in angle brackets that aren't an HTML tag, like `<add a number here>`, are
saved so that they show on the page.
Blocks that can't be turned back into Markdown without losing something (figures,
code, a paragraph with a note inside it) get a dashed outline; clicking one opens
its Markdown. ⌘S rewrites only the blocks you changed, leaving every other line
of the file exactly as it was. The page reloads, and live edit carries on with
the cursor where it was. **Done** leaves live edit. The code is in
`src/editor/live.ts`; `src/editor/blocks.ts` matches the page's blocks to the file.

Lists: `- ` or `1. ` typed at the start of a paragraph makes it a list (⌘Z gives
the typed text back). Enter starts the next item, and in an empty item leaves
the list. Backspace at the start of an item joins it to the one above; the first
becomes a paragraph. Items can be cut and pasted within a list or elsewhere, and
a pasted list stays one. A list you edit is saved with its own markers, numbered
in order and evenly spaced, without empty items; the items you didn't edit keep
their Markdown, and so do lists you didn't touch. A margin note written at the
end of an item shows as a `*` there, stays with its item and can be edited in the
margin. Nested lists, task lists and items of several paragraphs open as Markdown
when clicked.

Safeguards: a selection that runs from a paragraph into its margin note stops
at the end of the paragraph before typing, deleting or cutting, so the note
stays (a note goes with its × button, Backspace in the empty note, or a cut of
its whole paragraph). Before writing, Save asks if a margin note or footnote
would disappear any other way, and won't write a footnote on a line of its
own.

Backspace at the start of a heading with an empty paragraph above it (or Delete in
that paragraph) removes the empty paragraph and leaves the heading alone.

Backspace just after a figure, formula, code block or other block with a dashed
outline (or Delete just before one) selects it, and a second press deletes it;
any other key carries on from where the cursor was. A block that isn't matched to
its Markdown can't be deleted here, and live edit says so.

The dev server checks every save against the file before writing it
(`src/editor/check-save.ts`). From live edit, it refuses one that would lose or
run together blocks you haven't deleted from on the page. From Edit and Side by
side, where you see the Markdown itself (and from a tab left open since before
this check), it refuses one that would lose three or more headings, figures,
notes, formulas or code blocks, run more than three blocks into one, or lose half
the post. Nothing is written: the editor lists what would go and asks whether to
save anyway, and Cancel leaves both the file and your text as they were.

Every save through the dev server (Edit, Side by side and live edit)
first keeps the file as it was in `.astro/live-edit-backups/`, the last 20
versions per file (ignored by git, so drafts stay on this machine). **Undo last
save**, in the live edit bar and the dock, puts the version from before the
last save back; undo again to go back one more save.

### Figure drafts

http://localhost:4321/figure-drafts/ shows draft figures from `figure-drafts/`,
each version in a frame like the post's, beside the paragraphs it will sit
between. Drafts are drawn with the primer's pen engine and interactive runtime;
see `figure-drafts/README.md`.

This only exists under `npm run dev` (see `src/editor/`). Production builds
contain no editor code and no save endpoint.

## Drafts (kept in a private repository)

This repository is public. `draft: true` keeps a post off the built site, but a
committed draft could still be read here on GitHub. So drafts are never
committed to this repository: they're saved, with their history, to a private
one, `nadzinski/nadiawadzinski.github.io-drafts`.

Both repositories use this folder, so you write and edit drafts in place as
usual. The private one's git directory is `.git/drafts`, inside this
repository's `.git`, so it never shows up here or in the dev server. It tracks
only draft content:

- each post in `src/content/writing/` whose front matter has `draft: true`
- that post's figures, `src/figures/<post>/`
- `figure-drafts/`, the figure staging area

`scripts/drafts.sh` looks after it:

```sh
scripts/drafts.sh setup            # once per clone: connect to the private repo, or restore the drafts from it
scripts/drafts.sh status           # draft changes since the last save
scripts/drafts.sh save "message"   # commit them to the private repo and push (the message is optional)
scripts/drafts.sh log              # the drafts' history
```

Two things keep drafts out of this repository:

1. The script lists the draft paths in `.git/info/exclude`, a local ignore
   file that is never committed, so `git add -A` here skips them. It rewrites
   the list every time it runs: after starting a new post, run `status` or
   `save` once.
2. The hooks in `scripts/git-hooks/` (`setup` points `core.hooksPath` at them)
   refuse to commit draft content here, and refuse to push a commit that
   contains any, even one made with `--no-verify`.

On a new machine: clone this repository, `npm install`, then
`scripts/drafts.sh setup`, which brings back the saved drafts.

**Publishing a post:** set `draft: false` (or delete the line) and run
`scripts/drafts.sh status`, which takes the post and its figures off the
ignore list. Then commit them here and push to `main` as usual. The private
repository keeps their history as drafts.

## Commands

```sh
npm install
npm run dev              # live preview with drafts at http://localhost:4321
npm run build            # type-check + production build into dist/ (no drafts)
npm run preview:drafts   # production build including drafts, then serve it
npm run figures          # redraw the primer's pen figures into src/figures/
npm run icons            # make the other icons from public/favicon.svg
```

## annotated-llm

`annotated-llm/` is written by the
[annotated-llm](https://github.com/nadzinski/annotated-llm) repository's publish
workflow. Don't edit it here. The build copies it into `dist/` unchanged.

## Old URLs

`/history_of_science.html` redirects to `/history-of-science/`.

Standalone pages (not in the section menu) live in `src/content/pages/*.md`;
`src/content/pages/foo.md` is published at `/foo/`.

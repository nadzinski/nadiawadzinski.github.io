// What a save would lose, worked out from the file on disk and the Markdown
// about to replace it. The save endpoint (integration.mjs) runs this before
// every write, whichever editor or old tab the save comes from, and doesn't
// write a save it objects to unless the writer has said to save anyway.
//
// Live edit rebuilds the Markdown from the page, where the browser can delete
// or run together blocks the writer never touched, so it says which blocks
// were deleted from on purpose (`removed`), and any other block missing is an
// objection. In the Markdown editors the writer sees all that goes, so there
// it takes more: MANY headings, figures, notes and so on, paragraphs run
// together, or half the post.

import { sourceBlocks, scanNotes, plain, squash, firstWords } from './blocks';
import { DISPLAY } from '../lib/math.mjs';

type Kind = 'heading' | 'figure' | 'formula' | 'code block' | 'list' | 'paragraph' | 'margin note' | 'footnote';
const ORDER: Kind[] = ['heading', 'figure', 'formula', 'code block', 'margin note', 'footnote', 'list', 'paragraph'];
/** `k`: the index of its block in sourceBlocks(). `id`: the same for two that are the same. */
interface Item { kind: Kind; id: string; k: number; name: string; text: string; words: Set<string> }

const MANY = 3;
/** Text shorter than this can turn up inside another block by chance. */
const TELLING = 12;

/** The blocks of a file in order, and apart from them its notes, whether written inside a paragraph or on their own line. */
function itemsOf(file: string) {
  const blocks: Item[] = [], notes: Item[] = [];
  const item = (kind: Kind, k: number, id: string, name: string, shown: string): Item =>
    ({ kind, k, id: `${kind}:${id}`, name, text: squash(shown), words: new Set(shown.toLowerCase().match(/[a-z0-9]+/g)) });
  sourceBlocks(file).forEach((b, k) => {
    const md = file.slice(b.start, b.end);
    for (const n of scanNotes(md)) {
      notes.push(item(n.kind === 'margin' ? 'margin note' : 'footnote', k, squash(n.body) || n.body.trim(), `“${firstWords(n.body)}”`, plain(n.body)));
    }
    if (b.kind === 'margin' || b.kind === 'footnote') return;
    if (b.kind === 'figure') { blocks.push(item('figure', k, b.key, b.key, plain(md.replace(/^::figure\[[^\]]*\]/i, b.key)))); return; }
    const kind = b.kind === 'heading' || b.kind === 'list' ? b.kind : b.kind === 'code' ? 'code block' : DISPLAY.test(md) ? 'formula' : 'paragraph';
    const shown = kind === 'code block' ? md : plain(md);
    blocks.push(item(kind, k, md.trim(), shown.trim() ? `“${kind === 'formula' ? md.trim().slice(0, 40) : firstWords(shown.replace(/^[\\\s]+/, ''))}”` : 'an empty one', shown));
  });
  return { blocks, notes };
}

/** How much of the shorter of two texts is in the other, by words: 0 to 1. */
function alike(a: Item, b: Item) {
  const [few, many] = a.words.size < b.words.size ? [a, b] : [b, a];
  return few.words.size ? [...few.words].filter((w) => many.words.has(w)).length / few.words.size : 0;
}

/**
 * The items of `was` that `now` has no version of, edited or moved included,
 * and those of `now` that are new or edited.
 */
function compare(was: Item[], now: Item[], asked: (i: Item) => boolean) {
  // Unchanged: in the same place, or else moved. Of two the same, the one gone is the one deleted on purpose.
  const same = was.map(() => -1), taken = new Set<number>();
  /** Where was[i] would be in `now`: after this index and before that. */
  const place = (i: number) => [same.slice(0, i).findLast((j) => j >= 0) ?? -1, same.slice(i + 1).find((j) => j >= 0) ?? now.length];
  const times = (list: Item[], id: string) => list.filter((n) => n.id === id).length;
  const match = (i: number, ok: (j: number) => boolean) => {
    const j = now.findIndex((n, j) => n.id === was[i].id && !taken.has(j) && ok(j));
    if (j >= 0) { same[i] = j; taken.add(j); }
  };
  was.forEach((w, i) => { if (times(was, w.id) === 1 && times(now, w.id) === 1) match(i, () => true); });
  for (const inPlace of [true, false]) for (const late of [false, true]) {
    was.forEach((w, i) => { if (same[i] < 0 && asked(w) === late) match(i, (j) => { const [from, to] = place(i); return !inPlace || (j > from && j < to); }); });
  }
  const fresh = new Set(now.filter((_, j) => !taken.has(j)));
  const edited = [...fresh];
  let gone = was.map((_, i) => i).filter((i) => same[i] < 0);
  const pair = (i: number, ok: (n: Item) => boolean) => {
    const best = [...fresh].filter(ok).sort((a, b) => alike(was[i], b) - alike(was[i], a))[0];
    return !!best && fresh.delete(best);
  };
  // Edited: like it, wherever it is now. Rewritten: another of its kind in the same place, or anything in a paragraph's.
  gone = gone.filter((i) => !pair(i, (n) => n.kind === was[i].kind && alike(was[i], n) >= 0.5));
  gone = gone.filter((i) => {
    const [from, to] = place(i);
    return !pair(i, (n) => { const j = now.indexOf(n); return j > from && j < to && (n.kind === was[i].kind || was[i].kind === 'paragraph' || was[i].kind === 'list'); });
  });
  return { gone: gone.map((i) => was[i]), changed: was.filter((_, i) => same[i] < 0), edited };
}

const count = (n: number, kind: string) => `${n} ${kind}${n === 1 ? '' : 's'}`;
function list(items: Item[]) {
  const names = items.slice(0, 6).map((i) => i.name);
  return names.join(', ') + (items.length > names.length ? ` and ${items.length - names.length} more` : '');
}

/**
 * Why `next` shouldn't replace `disk` without asking: what would be lost, in
 * words for the writer. Or null if it's fine. `removed`: the blocks of `disk`
 * (by index) deleted from on purpose, from live edit; undefined from the
 * Markdown editors, and from tabs open since before this check.
 */
export function wouldLose(disk: string, next: string, removed?: Set<number>): string | null {
  if (disk === next) return null;
  const was = itemsOf(disk), now = itemsOf(next);
  const asked = (i: Item) => !!removed?.has(i.k);
  const blocks = compare(was.blocks, now.blocks, asked), notes = compare(was.notes, now.notes, asked);

  // Blocks run together: the text of several is now inside one.
  const inside = (w: Item, n: Item) => w.kind !== 'figure' && w.text.length >= TELLING && (n.text.includes(w.text.slice(0, 60)) || n.text.includes(w.text.slice(-60)));
  const joined = blocks.edited.map((into) => ({ into, from: blocks.changed.filter((w) => inside(w, into)) }));
  const merged = joined.filter(({ from }) => (removed ? from.length >= MANY && !from.every(asked) : from.length > MANY));
  // Two joined into one lose nothing, except a heading that is now only words in a paragraph; nor does a paragraph made a note.
  const survives = new Set([...merged.flatMap(({ from }) => from), ...blocks.changed.filter((w) => notes.edited.some((n) => inside(w, n))),
    ...joined.flatMap(({ into, from }) => from.filter((w) => w.kind !== 'heading' || into.kind === 'heading'))]);

  const lost = [...blocks.gone.filter((w) => !survives.has(w)), ...notes.gone].filter((w) => !asked(w));
  const structure = lost.filter((w) => w.kind !== 'paragraph' && w.kind !== 'list');
  const half = blocks.gone.length > MANY && blocks.gone.length >= was.blocks.length / 2;
  if (!merged.length && !(removed ? lost.length : structure.length >= MANY || half)) return null;

  const lines = merged.map(({ into, from }) => {
    const heads = from.filter((w) => w.kind === 'heading');
    return `${from.length} separate blocks would run together into one ${into.kind}, starting ${into.name}`
      + (heads.length ? `, with ${count(heads.length, 'heading')} among them: ${list(heads)}` : '');
  });
  for (const kind of ORDER) {
    const some = lost.filter((w) => w.kind === kind);
    if (some.length) lines.push(`${count(some.length, kind)} would go: ${list(some)}`);
  }
  return `Not saved: this would lose ${removed ? "parts of the post you haven't deleted" : 'a lot of what is in the file'}.\n${lines.map((l) => `\n• ${l}`).join('')}`;
}

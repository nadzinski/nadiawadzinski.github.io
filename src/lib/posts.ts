import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'writing'>;

// `npm run preview:drafts` lists drafts as if they were published.
const listDrafts = import.meta.env.PUBLIC_SHOW_DRAFTS === 'true';
// Draft pages exist under `npm run dev` (so you can edit them) and in draft previews.
const buildDrafts = import.meta.env.DEV || listDrafts;

const newestFirst = (a: Post, b: Post) => b.data.date.valueOf() - a.data.date.valueOf();

// Local design review: the edit panel's "Sample posts" switch (dev server only)
// sets this flag so listings include drafts. Production builds never see it.
const reviewDrafts = () => import.meta.env.DEV && (globalThis as { __leShowDrafts?: boolean }).__leShowDrafts === true;

/** Posts shown in listings (homepage, Latest post, RSS): published only. */
export async function getPosts(): Promise<Post[]> {
  const showAll = listDrafts || reviewDrafts();
  const all = await getCollection('writing', ({ data }) => showAll || !data.draft);
  return all.sort(newestFirst);
}

/** Posts that get a page: published, plus drafts locally. */
export async function getPostPages(): Promise<Post[]> {
  const all = await getCollection('writing', ({ data }) => buildDrafts || !data.draft);
  return all.sort(newestFirst);
}

/** True once at least one post is published; gates the Writing section and RSS links. */
export async function hasPosts(): Promise<boolean> {
  return (await getPosts()).length > 0;
}

export const postUrl = (p: Post) => `/writing/${p.id}/`;

export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

export function readingMinutes(body: string | undefined): number {
  const words = (body ?? '').replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 230));
}

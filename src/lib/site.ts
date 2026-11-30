import { getEntry } from 'astro:content';

/** The one-line tagline under the name (src/content/home/tagline.md), as plain text. */
export async function getTagline(): Promise<string> {
  const entry = await getEntry('home', 'tagline');
  return (entry?.body ?? '').replace(/[*_`#>\[\]]|\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
}

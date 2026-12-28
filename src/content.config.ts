import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { TOPIC_NAMES } from './lib/topics';

// One file per post in src/content/writing/. The file name becomes the URL:
// src/content/writing/virtues-of-tracing.md -> /writing/virtues-of-tracing/
const writing = defineCollection({
  loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/writing' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    topics: z.array(z.enum(TOPIC_NAMES)).min(1),
    description: z.string().optional(),
    // A longer description for the homepage's list; without one it shows `description`.
    homeDescription: z.string().optional(),
    // What the preview picture shows (src/figures/<post>/preview.png), for people who can't see it.
    previewAlt: z.string().optional(),
    popular: z.boolean().default(false),
    // Drafts are left out of the live site (they show in `npm run dev`).
    draft: z.boolean().default(false),
  }),
});

// Prose blocks on the homepage (About intro, expertise rows, closing paragraphs).
// src/content/home/about-intro.md -> getEntry('home', 'about-intro')
const home = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/home' }),
  schema: z.object({}).passthrough(),
});

// Standalone pages, not in the section menu. src/content/pages/foo.md -> /foo/
const pages = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/pages' }),
  schema: z.object({ title: z.string(), description: z.string().optional() }),
});

// Project cards on the homepage. Frontmatter: title, url, image (relative path), order.
// The body is the blurb under the title.
const projects = defineCollection({
  loader: glob({ pattern: '*.md', base: './src/content/projects' }),
  schema: ({ image }) => z.object({ title: z.string(), url: z.string(), image: image(), order: z.number().default(99) }),
});

export const collections = { writing, home, pages, projects };

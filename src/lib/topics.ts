// The allowed values for a post's `topics:` list. A typo fails the build.
export const TOPIC_NAMES = [
  'AI Engineering',
  'Observability',
  'Distributed Systems',
  'Performance',
  'Databases',
  'Engineering Leadership',
  'History of Science',
] as const;

export type Topic = (typeof TOPIC_NAMES)[number];

export const topicSlug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * Starting text for a new challenge's vocabulary, not a catalog: the server
 * stores whatever labels the owner saves and validates nothing against this
 * list. That is why it lives in the web app rather than in `lib/`.
 *
 * The 2026 list is the one the retired `domain/constants.ts` held as `TILES`,
 * minus the `t01`/`m01` ids — a stored tag's id is assigned by the database.
 */
export interface TagPreset {
  id: string;
  name: string;
  description: string;
  labels: string[];
}

const BOOK_BINGO_2026: string[] = [
  'unfinished reread',
  'part of a series',
  '1000+ pages',
  'under 100 pages',
  'graphic novel or cookbook',
  'biography or autobiography',
  'based on a true story',
  'nonfiction about nature',
  'nonfiction about a hobby',
  'nonfiction travelogue',
  'translated to english',
  'poetry by a person of color',
  'fiction with queer protagonist',
  'queer nonfiction',
  'author shares your ethnicity',
  'owned but unread',
  'anthropomorphic non-human protagonist',
  'banned book',
  'set within 24 hours',
  'political ideology',
  'dissident movements',
  'american history',
  'architectural history',
  'socially taboo',
  'genre classic or foundational text',
  'multiple povs',
  'well-behaved women rarely make history',
  'pre-partition india',
  'enemies to lovers',
  'about sports',
  'adapted to other medium',
  'protagonist over 50',
  'shakespeare play',
  'non-western-inspired fantasy',
  "children's book",
  'smut',
  'published in birth year',
  'contrasting read (dialectics)',
  'unreliable narrator',
  'breaks the 4th wall',
  'espionage or intelligence',
  'interactive or nonlinear format',
  'time travel',
  "from someone else's 2025 list",
  'recommended by librarian or bookstore',
  'spotted someone reading in the wild',
  'based solely on a recommendation',
  'from 2026 awards list',
  'inspiration of 2 favorite authors',
];

export const TAG_PRESETS: TagPreset[] = [
  {
    id: 'book-bingo-2026',
    name: 'Book Bingo 2026',
    description: `The ${BOOK_BINGO_2026.length} categories from the 2026 card.`,
    labels: BOOK_BINGO_2026,
  },
];

export function findPreset(id: string): TagPreset | undefined {
  return TAG_PRESETS.find((preset) => preset.id === id);
}

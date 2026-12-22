interface ExampleTile {
  name: string;
  bookCount: number;
}

export const EXAMPLE_CARD: ExampleTile[] = [
  { name: 'Fantasy', bookCount: 3 },
  { name: 'Mystery', bookCount: 2 },
  { name: 'Memoir', bookCount: 0 },
  { name: 'Over 500 pages', bookCount: 1 },
  { name: 'Debut novel', bookCount: 0 },
  { name: 'Sci-fi', bookCount: 0 },
  { name: 'Published this year', bookCount: 0 },
  { name: 'Romance', bookCount: 1 },
  { name: 'Short stories', bookCount: 0 },
  { name: 'Banned book', bookCount: 0 },
  { name: 'Translated', bookCount: 1 },
  { name: 'Book to film', bookCount: 0 },
  { name: 'Classic', bookCount: 2 },
  { name: 'Graphic novel', bookCount: 0 },
  { name: 'True crime', bookCount: 0 },
  { name: 'Historical fiction', bookCount: 0 },
  { name: 'Nonfiction', bookCount: 2 },
  { name: 'Set where you live', bookCount: 0 },
  { name: 'Poetry', bookCount: 0 },
  { name: 'Award winner', bookCount: 0 },
  { name: 'Picked by a friend', bookCount: 0 },
  { name: 'Young adult', bookCount: 0 },
  { name: 'Set in space', bookCount: 0 },
  { name: 'Under 200 pages', bookCount: 1 },
  { name: 'Part of a series', bookCount: 1 },
];

// What functions/src/scoring/scoreCalculator.ts gives for EXAMPLE_CARD.
export const EXAMPLE_SCORE = { total: '11.57', variety: '9', volume: '2.57' };

export const EXAMPLE_BOOKS = [
  {
    title: 'This Inevitable Ruin',
    author: 'Matt Dinniman',
    isFreebie: true,
    tiles: ['Fantasy', 'Over 500 pages', 'Part of a series'],
  },
  {
    title: 'Walden',
    author: 'Henry David Thoreau',
    isFreebie: false,
    tiles: ['Classic', 'Nonfiction'],
  },
];

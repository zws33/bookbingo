import { test, expect } from 'vitest';
import { deriveBookId, normalizeForKey } from './bookIdentity.js';

test('normalizeForKey folds case', () => {
  expect(normalizeForKey('The Hobbit')).toBe(normalizeForKey('the hobbit'));
});

test('normalizeForKey strips whitespace and punctuation', () => {
  expect(normalizeForKey('  the   hobbit! ')).toBe('thehobbit');
  expect(normalizeForKey('Catch-22')).toBe('catch22');
});

test('normalizeForKey folds diacritics (NFKD + strip marks)', () => {
  expect(normalizeForKey('Les Misérables')).toBe(
    normalizeForKey('Les Miserables'),
  );
  expect(normalizeForKey('Les Misérables')).toBe('lesmiserables');
});

test('normalizeForKey does NOT strip leading articles', () => {
  expect(normalizeForKey('The Hobbit')).not.toBe(normalizeForKey('Hobbit'));
});

test('catalog id is deterministic for the same Work key', () => {
  const a = deriveBookId({
    openLibraryKey: '/works/OL166894W',
    title: 'x',
    author: 'y',
  });
  const b = deriveBookId({
    openLibraryKey: '/works/OL166894W',
    title: 'x',
    author: 'y',
  });
  expect(a).toBe(b);
});

test('catalog id ignores title/author — only the Work key matters', () => {
  const a = deriveBookId({
    openLibraryKey: '/works/OL166894W',
    title: 'Crime and Punishment',
    author: 'Dostoevsky',
  });
  const b = deriveBookId({
    openLibraryKey: '/works/OL166894W',
    title: 'totally different',
    author: 'someone else',
  });
  expect(a).toBe(b);
});

test('different Work keys produce different ids', () => {
  const a = deriveBookId({
    openLibraryKey: '/works/OL1W',
    title: 't',
    author: 'a',
  });
  const b = deriveBookId({
    openLibraryKey: '/works/OL2W',
    title: 't',
    author: 'a',
  });
  expect(a).not.toBe(b);
});

test('blank/whitespace openLibraryKey falls back to the manual path', () => {
  const blank = deriveBookId({
    openLibraryKey: '   ',
    title: 'The Hobbit',
    author: 'Tolkien',
  });
  const manual = deriveBookId({ title: 'The Hobbit', author: 'Tolkien' });
  expect(blank).toBe(manual);
});

test('manual id is deterministic', () => {
  const a = deriveBookId({ title: 'The Hobbit', author: 'J.R.R. Tolkien' });
  const b = deriveBookId({ title: 'The Hobbit', author: 'J.R.R. Tolkien' });
  expect(a).toBe(b);
});

test('manual id dedups case/diacritic/punctuation variants', () => {
  const a = deriveBookId({ title: 'Les Misérables', author: 'Victor Hugo' });
  const b = deriveBookId({ title: 'les miserables', author: 'victor  hugo!' });
  expect(a).toBe(b);
});

test('manual id does NOT fold author initials (deliberate)', () => {
  const a = deriveBookId({
    title: 'A Wizard of Earthsea',
    author: 'U. K. Le Guin',
  });
  const b = deriveBookId({
    title: 'A Wizard of Earthsea',
    author: 'Ursula K. Le Guin',
  });
  expect(a).not.toBe(b);
});

test('manual id keeps the title/author boundary distinct', () => {
  const a = deriveBookId({ title: 'Go', author: 'Dog' });
  const b = deriveBookId({ title: 'God', author: 'og' });
  expect(a).not.toBe(b);
});

test('catalog and manual key spaces are domain-separated', () => {
  // A manual book whose normalized key equals an OL key string must still differ.
  const catalog = deriveBookId({
    openLibraryKey: 'worksOL1W',
    title: 't',
    author: 'a',
  });
  const manual = deriveBookId({ title: 'worksOL1W', author: '' });
  expect(catalog).not.toBe(manual);
});

test('derived id matches the shape books_id_check enforces', () => {
  for (const id of [
    deriveBookId({
      openLibraryKey: '/works/OL166894W',
      title: 't',
      author: 'a',
    }),
    deriveBookId({ title: 'The Hobbit', author: 'Tolkien' }),
  ]) {
    expect(id).toMatch(/^[0-9a-f]{32}$/);
  }
});

// Property tests above pass for any deterministic hash; these pin the algorithm.
test('derived ids match the frozen sha256 vectors', () => {
  expect(deriveBookId({ title: 'The Hobbit', author: 'Tolkien' })).toBe(
    'a8a9ff08193d058850281adfc711afe2',
  );
  expect(
    deriveBookId({
      openLibraryKey: '/works/OL166894W',
      title: 't',
      author: 'a',
    }),
  ).toBe('348aae56a792a525eac8cea8460e770e');
});

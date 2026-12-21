import { test, describe, expect } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { bookHandlers, ISBN, OPEN_LIBRARY } from './handler.js';
import type { Book, BookRepository, NewBook } from './store.js';
import { ProviderError, type BookProvider } from './types.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

const WORK_KEY = '/works/OL123W';

const unexpected = (name: string) => () =>
  Promise.reject(new Error(`unexpected ${name} call`));

function fakeBookRepo(overrides: Partial<BookRepository> = {}): BookRepository {
  return {
    getByIds: unexpected('getByIds'),
    findByExternalRef: unexpected('findByExternalRef'),
    createIfAbsent: unexpected('createIfAbsent'),
    ...overrides,
  };
}

function fakeProvider(overrides: Partial<BookProvider> = {}): BookProvider {
  return {
    search: unexpected('search'),
    getDetails: unexpected('getDetails'),
    ...overrides,
  } as BookProvider;
}

const DETAILS = {
  externalId: WORK_KEY,
  title: '  Piranesi  ',
  author: '  Susanna Clarke  ',
  thumbnailUrl: 'https://covers.example/1.jpg',
  pageCount: 272,
  publishedDate: '2020',
  categories: ['Fantasy'],
  language: 'eng',
  isbn: '9781635575637',
};

const handlers = (
  books: Partial<BookRepository> = {},
  provider: Partial<BookProvider> = {},
) => bookHandlers(fakeBookRepo(books), fakeProvider(provider));

function makeRequest(
  auth: typeof AUTH | undefined,
  data: unknown,
): CallableRequest<unknown> {
  return {
    auth,
    data,
    rawRequest: {} as unknown as CallableRequest<unknown>['rawRequest'],
    acceptsStreaming: false,
  } as CallableRequest<unknown>;
}

const wrote = (sink: { book?: NewBook; refs?: unknown }) => ({
  createIfAbsent: (book: NewBook, refs?: unknown) => {
    sink.book = book;
    sink.refs = refs;
    return Promise.resolve({ bookId: book.id, created: true });
  },
});

describe('bookHandlers.fetchDetails', () => {
  test('requires a signed-in caller', async () => {
    await expect(
      handlers().fetchDetails(makeRequest(undefined, { externalId: WORK_KEY })),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  for (const externalId of [
    '@evil.example/x?',
    '@169.254.169.254/x?',
    '/works/OL123W/../../admin',
    '/authors/OL1A',
    'OL123W',
    '',
  ]) {
    test(`rejects ${JSON.stringify(externalId)} as an external id`, async () => {
      await expect(
        handlers().fetchDetails(makeRequest(AUTH, { externalId })),
      ).rejects.toMatchObject({ code: 'invalid-argument' });
    });
  }

  test('returns the trimmed book with its cover and no metadata', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    const book = await handlers(wrote(sink), {
      getDetails: () => Promise.resolve(DETAILS),
    }).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY }));

    expect(book.title).toBe('Piranesi');
    expect(book.author).toBe('Susanna Clarke');
    expect(book.thumbnailUrl).toBe('https://covers.example/1.jpg');
    expect(book.id).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.keys(book).sort()).toEqual([
      'author',
      'id',
      'thumbnailUrl',
      'title',
    ]);
  });

  test('attributes a provider book to nobody', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    await handlers(wrote(sink), {
      getDetails: () => Promise.resolve(DETAILS),
    }).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY }));

    expect(sink.book?.createdBy).toBeNull();
  });

  test('writes the work key as an external ref', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    await handlers(wrote(sink), {
      getDetails: () => Promise.resolve(DETAILS),
    }).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY }));

    expect(sink.refs).toEqual([
      { source: OPEN_LIBRARY, externalId: WORK_KEY, details: {} },
    ]);
  });

  test('maps a 404 to not-found', async () => {
    await expect(
      handlers(
        {},
        {
          getDetails: () =>
            Promise.reject(
              new ProviderError('gone', { status: 404, url: 'https://x' }),
            ),
        },
      ).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY })),
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  for (const status of [500, 503, 429] as const) {
    test(`maps a ${status} to unavailable`, async () => {
      await expect(
        handlers(
          {},
          {
            getDetails: () =>
              Promise.reject(
                new ProviderError('down', { status, url: 'https://x' }),
              ),
          },
        ).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY })),
      ).rejects.toMatchObject({ code: 'unavailable' });
    });
  }

  test('withholds a write failure from the caller', async () => {
    await expect(
      handlers(
        { createIfAbsent: () => Promise.reject(new Error('unique violation')) },
        { getDetails: () => Promise.resolve(DETAILS) },
      ).fetchDetails(makeRequest(AUTH, { externalId: WORK_KEY })),
    ).rejects.toMatchObject({
      code: 'internal',
      message: 'Failed to create book.',
    });
  });
});

describe('bookHandlers.lookupByIsbn', () => {
  const ISBN13 = '9781635575637';
  const RESULT = {
    workKey: WORK_KEY,
    editionKey: '/books/OL1M',
    title: '  Piranesi  ',
    author: '  Susanna Clarke  ',
    thumbnailUrl: 'https://covers.example/1.jpg',
    publisher: 'Bloomsbury',
    publishDate: '2020',
    language: 'eng',
  };
  const request = (isbn: unknown) => makeRequest(AUTH, { isbn });

  test('requires a signed-in caller', async () => {
    await expect(
      handlers().lookupByIsbn(makeRequest(undefined, { isbn: ISBN13 })),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  for (const isbn of ['', 'abc', '9781635575638', 12345, undefined]) {
    test(`rejects ${JSON.stringify(isbn)} as an ISBN`, async () => {
      await expect(
        handlers().lookupByIsbn(request(isbn)),
      ).rejects.toMatchObject({
        code: 'invalid-argument',
        message: expect.stringContaining('That is not a valid ISBN.'),
      });
    });
  }

  test('returns a stored book without calling the provider', async () => {
    const stored: Book = {
      id: 'a'.repeat(32),
      title: 'Piranesi',
      author: 'Susanna Clarke',
      thumbnailUrl: null,
    };
    const looked: unknown[] = [];
    const book = await handlers({
      findByExternalRef: (source, externalId) => {
        looked.push([source, externalId]);
        return Promise.resolve(stored);
      },
    }).lookupByIsbn(request(ISBN13));

    expect(book).toBe(stored);
    expect(looked).toEqual([[ISBN, ISBN13]]);
  });

  test('writes the work and ISBN refs on a provider hit', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    const book = await handlers(
      { findByExternalRef: () => Promise.resolve(undefined), ...wrote(sink) },
      { lookupIsbn: () => Promise.resolve(RESULT) },
    ).lookupByIsbn(request(ISBN13));

    expect(book.title).toBe('Piranesi');
    expect(book.author).toBe('Susanna Clarke');
    expect(book.thumbnailUrl).toBe('https://covers.example/1.jpg');
    expect(sink.book?.createdBy).toBeNull();
    expect(sink.refs).toEqual([
      { source: OPEN_LIBRARY, externalId: WORK_KEY, details: {} },
      {
        source: ISBN,
        externalId: ISBN13,
        details: {
          editionKey: '/books/OL1M',
          publisher: 'Bloomsbury',
          publishDate: '2020',
          language: 'eng',
        },
      },
    ]);
  });

  test('looks up a hyphenated ISBN-10 as its ISBN-13', async () => {
    const looked: unknown[] = [];
    await expect(
      handlers(
        {
          findByExternalRef: (source, externalId) => {
            looked.push([source, externalId]);
            return Promise.resolve(undefined);
          },
        },
        { lookupIsbn: () => Promise.resolve(null) },
      ).lookupByIsbn(request(' 1-63557-563-X ')),
    ).rejects.toMatchObject({ code: 'not-found' });

    expect(looked).toEqual([[ISBN, ISBN13]]);
  });

  test('maps no provider match to not-found', async () => {
    await expect(
      handlers(
        { findByExternalRef: () => Promise.resolve(undefined) },
        { lookupIsbn: () => Promise.resolve(null) },
      ).lookupByIsbn(request(ISBN13)),
    ).rejects.toMatchObject({
      code: 'not-found',
      message: 'No book found for that ISBN.',
    });
  });

  test('maps a provider failure to unavailable', async () => {
    await expect(
      handlers(
        { findByExternalRef: () => Promise.resolve(undefined) },
        {
          lookupIsbn: () =>
            Promise.reject(
              new ProviderError('down', { status: 503, url: 'https://x' }),
            ),
        },
      ).lookupByIsbn(request(ISBN13)),
    ).rejects.toMatchObject({ code: 'unavailable' });
  });

  test('withholds a write failure from the caller', async () => {
    await expect(
      handlers(
        {
          findByExternalRef: () => Promise.resolve(undefined),
          createIfAbsent: () => Promise.reject(new Error('unique violation')),
        },
        { lookupIsbn: () => Promise.resolve(RESULT) },
      ).lookupByIsbn(request(ISBN13)),
    ).rejects.toMatchObject({
      code: 'internal',
      message: 'Failed to create book.',
    });
  });
});

describe('bookHandlers.createManual', () => {
  const MANUAL = {
    title: 'Piranesi',
    author: 'Susanna Clarke',
    thumbnailUrl: null,
  };

  test('requires a signed-in caller', async () => {
    await expect(
      handlers().createManual(makeRequest(undefined, MANUAL)),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  test('accepts no metadata fields', async () => {
    await expect(
      handlers().createManual(
        makeRequest(AUTH, { title: 'A', author: 'B', metadata: {} }),
      ),
    ).rejects.toThrow(/thumbnailUrl/);
  });

  test('attributes a manual book to its creator', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    const book = await handlers(wrote(sink)).createManual(
      makeRequest(AUTH, MANUAL),
    );

    expect(sink.book?.createdBy).toBe(AUTH.uid);
    expect(sink.refs).toBeUndefined();
    expect(book.title).toBe('Piranesi');
    expect(book.thumbnailUrl).toBeNull();
  });

  test('keeps a cover when one is given', async () => {
    const sink: { book?: NewBook; refs?: unknown } = {};
    const book = await handlers(wrote(sink)).createManual(
      makeRequest(AUTH, {
        ...MANUAL,
        thumbnailUrl: 'https://covers.example/2.jpg',
      }),
    );

    expect(book.thumbnailUrl).toBe('https://covers.example/2.jpg');
  });

  for (const field of ['title', 'author'] as const) {
    test(`rejects a punctuation-only ${field}`, async () => {
      await expect(
        handlers().createManual(
          makeRequest(AUTH, { ...MANUAL, [field]: '!!!' }),
        ),
      ).rejects.toMatchObject({
        code: 'invalid-argument',
        message: 'Title and author must contain at least one letter or digit.',
      });
    });
  }

  test('derives the same id for the same title and author', async () => {
    const first: { book?: NewBook; refs?: unknown } = {};
    const second: { book?: NewBook; refs?: unknown } = {};
    await handlers(wrote(first)).createManual(makeRequest(AUTH, MANUAL));
    await handlers(wrote(second)).createManual(
      makeRequest(AUTH, { ...MANUAL, title: '  Piranesi  ' }),
    );

    expect(first.book?.id).toBe(second.book?.id);
  });
});

import {
  test,
  describe,
  beforeAll,
  afterAll,
  beforeEach,
  expect,
} from 'vitest';
import { OpenLibraryProvider } from './open-library.js';
import { ProviderError } from '../types.js';

const SEARCH_PAYLOAD = {
  docs: [
    {
      key: '/works/OL1W',
      title: 'Dune',
      author_name: ['Frank Herbert'],
      first_publish_year: 1965,
      cover_i: 42,
    },
  ],
};

const WORK_PAYLOAD = {
  title: 'Dune',
  authors: [{ author: { key: '/authors/OL1A' } }],
  subjects: ['Science fiction'],
  covers: [42],
  first_publish_date: '1965',
};

function jsonResponse(payload: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => payload,
  } as unknown as Response;
}

/** Mirrors a real Response closely enough to exercise status-based classification. */
function errorResponse(statusText: string, status = 404): Response {
  return { ok: false, status, statusText } as unknown as Response;
}

/** Yields to the microtask/macrotask queue so concurrent work can start. */
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('OpenLibraryProvider', () => {
  const originalFetch = global.fetch;
  let requestedUrls: string[];
  let clock: number;

  beforeAll(() => {
    clock = 0;
  });

  beforeEach(() => {
    requestedUrls = [];
    clock = 0;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  type ProviderOptions = NonNullable<
    ConstructorParameters<typeof OpenLibraryProvider>[0]
  >;

  function makeProvider(overrides: Partial<ProviderOptions> = {}) {
    return new OpenLibraryProvider({ now: () => clock, ...overrides });
  }

  /** Records every request and answers search calls with SEARCH_PAYLOAD. */
  function installSearchFetch(
    response: () => Response = () => jsonResponse(SEARCH_PAYLOAD),
  ) {
    global.fetch = (async (input: string | URL) => {
      requestedUrls.push(String(input));
      return response();
    }) as typeof fetch;
  }

  describe('search caching', () => {
    test('serves repeat queries within the TTL from cache', async () => {
      installSearchFetch();
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      const first = await provider.search('dune');
      clock = 999;
      const second = await provider.search('dune');

      expect(requestedUrls.length).toBe(1);
      expect(first).toEqual(second);
      expect(first[0]?.title).toBe('Dune');
    });

    test('collapses concurrent identical queries onto one request', async () => {
      global.fetch = (async (input: string | URL) => {
        requestedUrls.push(String(input));
        await tick();
        return jsonResponse(SEARCH_PAYLOAD);
      }) as typeof fetch;
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      const results = await Promise.all([
        provider.search('dune'),
        provider.search('dune'),
        provider.search('dune'),
      ]);

      expect(requestedUrls.length).toBe(1);
      expect(results[0]).toEqual(results[2]);
    });

    test('refetches once the TTL has elapsed', async () => {
      installSearchFetch();
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      await provider.search('dune');
      clock = 1001;
      await provider.search('dune');

      expect(requestedUrls.length).toBe(2);
    });

    test('treats the TTL boundary as expired', async () => {
      installSearchFetch();
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      await provider.search('dune');
      clock = 1000;
      await provider.search('dune');

      expect(requestedUrls.length).toBe(2);
    });

    test('does not cache a failed request', async () => {
      let shouldFail = true;
      installSearchFetch(() =>
        shouldFail
          ? errorResponse('Server Error', 500)
          : jsonResponse(SEARCH_PAYLOAD),
      );
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      await expect(provider.search('dune')).rejects.toThrow(
        /OpenLibrary search failed/,
      );

      shouldFail = false;
      const retried = await provider.search('dune');

      expect(requestedUrls.length).toBe(2);
      expect(retried[0]?.title).toBe('Dune');
    });

    test('expires an empty result on the shortened TTL', async () => {
      installSearchFetch(() => jsonResponse({ docs: [] }));
      const provider = makeProvider({
        searchCacheTtlMs: 10_000,
        emptySearchCacheTtlMs: 100,
      });

      const first = await provider.search('nonesuch');
      expect(first).toEqual([]);

      clock = 99;
      await provider.search('nonesuch');
      expect(requestedUrls.length, 'still within the shortened TTL').toBe(1);

      clock = 100;
      await provider.search('nonesuch');
      expect(requestedUrls.length, 'shortened TTL has elapsed').toBe(2);
    });

    test('keeps the full TTL for a non-empty result', async () => {
      installSearchFetch();
      const provider = makeProvider({
        searchCacheTtlMs: 10_000,
        emptySearchCacheTtlMs: 100,
      });

      await provider.search('dune');
      // Well past the empty TTL, well inside the full one.
      clock = 5000;
      await provider.search('dune');

      expect(requestedUrls.length).toBe(1);
    });

    test('rejects every concurrent caller and caches nothing', async () => {
      let shouldFail = true;
      global.fetch = (async (input: string | URL) => {
        requestedUrls.push(String(input));
        await tick();
        return shouldFail
          ? errorResponse('Server Error', 500)
          : jsonResponse(SEARCH_PAYLOAD);
      }) as typeof fetch;
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      const settled = await Promise.allSettled([
        provider.search('dune'),
        provider.search('dune'),
        provider.search('dune'),
      ]);

      expect(
        settled.filter((s) => s.status === 'rejected').length,
        'the shared failure reaches every coalesced caller',
      ).toBe(3);
      expect(requestedUrls.length).toBe(1);

      // The failed entry must have been evicted, not left to occupy the TTL.
      shouldFail = false;
      const retried = await provider.search('dune');
      expect(requestedUrls.length).toBe(2);
      expect(retried[0]?.title).toBe('Dune');
    });

    test('keys distinct queries separately', async () => {
      installSearchFetch();
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      await provider.search('dune');
      await provider.search('neuromancer');

      expect(requestedUrls.length).toBe(2);
      expect(requestedUrls[0]).toContain('q=dune');
      expect(requestedUrls[1]).toContain('q=neuromancer');
    });

    test('shares one entry across case and whitespace variants', async () => {
      installSearchFetch();
      const provider = makeProvider({ searchCacheTtlMs: 1000 });

      await provider.search('Dune  Herbert');
      await provider.search('  dune herbert ');

      expect(requestedUrls.length).toBe(1);
    });

    test('evicts the oldest entry when over the size cap', async () => {
      installSearchFetch();
      const provider = makeProvider({
        searchCacheTtlMs: 1000,
        searchCacheMaxEntries: 2,
      });

      await provider.search('one');
      await provider.search('two');
      await provider.search('three'); // evicts 'one'
      await provider.search('two'); // still cached
      await provider.search('one'); // evicted, refetches

      expect(requestedUrls.length).toBe(4);
    });
  });

  describe('lookup fan-out', () => {
    test('issues the author and editions requests concurrently', async () => {
      let editionsStarted = false;
      let authorSawEditionsStarted = false;

      global.fetch = (async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);

        if (url.includes('/authors/')) {
          // Yield, giving a concurrent editions request the chance to start.
          await tick();
          authorSawEditionsStarted = editionsStarted;
          return jsonResponse({ name: 'Frank Herbert' });
        }
        if (url.includes('/editions.json')) {
          editionsStarted = true;
          return jsonResponse({ entries: [{ number_of_pages: 412 }] });
        }
        return jsonResponse(WORK_PAYLOAD);
      }) as typeof fetch;

      const result = await makeProvider().getDetails('/works/OL1W');

      expect(
        authorSawEditionsStarted,
        'editions request should start before the author request settles',
      ).toBe(true);
      expect(result.author).toBe('Frank Herbert');
      expect(result.pageCount).toBe(412);
    });

    test('still resolves when the author and editions lookups fail', async () => {
      global.fetch = (async (input: string | URL) => {
        const url = String(input);
        requestedUrls.push(url);
        if (url.endsWith('/works/OL1W.json')) {
          return jsonResponse(WORK_PAYLOAD);
        }
        return errorResponse('Not Found');
      }) as typeof fetch;

      const result = await makeProvider().getDetails('/works/OL1W');

      expect(result.author).toBe('');
      expect(result.pageCount).toBeNull();
      expect(result.thumbnailUrl?.includes('42')).toBe(true);
    });

    test('refuses a work key that would move the request host', async () => {
      installSearchFetch();
      await expect(
        makeProvider().getDetails('@evil.example/x?'),
      ).rejects.toThrow(/Not an Open Library work key/);
      expect(requestedUrls).toEqual([]);
    });

    test('throws when the work lookup fails', async () => {
      installSearchFetch(() => errorResponse('Not Found'));

      await expect(makeProvider().getDetails('/works/OL1W')).rejects.toThrow(
        /OpenLibrary work lookup failed/,
      );
    });

    test('surfaces the upstream status and url on the thrown ProviderError', async () => {
      installSearchFetch(() => errorResponse('Not Found', 404));

      await expect(makeProvider().getDetails('/works/OL1W')).rejects.toSatisfy(
        (error) => {
          expect(error).toBeInstanceOf(ProviderError);
          expect(error).toMatchObject({
            status: 404,
            url: 'https://openlibrary.org/works/OL1W.json',
          });
          return true;
        },
      );
    });

    test('reports a transport failure as a null status, preserving the cause', async () => {
      const transportError = new Error('fetch failed', {
        cause: Object.assign(new Error('connect ETIMEDOUT'), {
          code: 'UND_ERR_CONNECT_TIMEOUT',
        }),
      });
      global.fetch = (async () => {
        throw transportError;
      }) as typeof fetch;

      await expect(makeProvider().getDetails('/works/OL1W')).rejects.toSatisfy(
        (error) => {
          expect(error).toBeInstanceOf(ProviderError);
          expect(error).toMatchObject({ status: null, cause: transportError });
          return true;
        },
      );
    });

    test('throws a ProviderError when the work body is not JSON', async () => {
      global.fetch = (async () => {
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => {
            throw new SyntaxError('Unexpected token < in JSON');
          },
        } as unknown as Response;
      }) as typeof fetch;

      await expect(makeProvider().getDetails('/works/OL1W')).rejects.toSatisfy(
        (error) => {
          expect(error).toBeInstanceOf(ProviderError);
          expect(error).toMatchObject({
            status: 200,
            message: expect.stringMatching(/malformed JSON/),
          });
          return true;
        },
      );
    });
  });

  describe('lookupIsbn', () => {
    const ISBN = '9781635575637';
    const ISBN_PAYLOAD = {
      numFound: 1,
      docs: [
        {
          author_name: ['Susanna Clarke'],
          cover_i: 10226290,
          first_publish_year: 2020,
          key: '/works/OL20893680W',
          title: 'Piranesi',
          editions: {
            numFound: 2,
            docs: [
              {
                key: '/books/OL28439584M',
                title: 'Piranesi',
                cover_i: 15288451,
                language: ['eng'],
                publisher: ['Berryville, Bloomsbury Publishing'],
                publish_date: ['2020'],
                isbn: [ISBN, '163557563X'],
              },
            ],
          },
        },
      ],
    };

    function withEdition(edition: Record<string, unknown>, doc = {}) {
      const [base] = ISBN_PAYLOAD.docs;
      return {
        docs: [
          {
            ...base,
            ...doc,
            editions: { docs: [{ key: '/books/OL1M', ...edition }] },
          },
        ],
      };
    }

    test('requests the isbn query with limit 1 and the full field list', async () => {
      installSearchFetch(() => jsonResponse(ISBN_PAYLOAD));

      await makeProvider().lookupIsbn(ISBN);

      expect(requestedUrls.length).toBe(1);
      const url = new URL(requestedUrls[0] ?? '');
      expect(url.origin + url.pathname).toBe(
        'https://openlibrary.org/search.json',
      );
      expect(url.searchParams.get('q')).toBe(`isbn:${ISBN}`);
      expect(url.searchParams.get('limit')).toBe('1');
      expect(url.searchParams.get('fields')).toBe(
        'key,title,author_name,cover_i,first_publish_year,editions,editions.key,editions.title,editions.cover_i,editions.publisher,editions.publish_date,editions.language,editions.isbn',
      );
    });

    test('maps the work and its first edition', async () => {
      installSearchFetch(() => jsonResponse(ISBN_PAYLOAD));

      await expect(makeProvider().lookupIsbn(ISBN)).resolves.toEqual({
        workKey: '/works/OL20893680W',
        editionKey: '/books/OL28439584M',
        title: 'Piranesi',
        author: 'Susanna Clarke',
        thumbnailUrl: 'https://covers.openlibrary.org/b/id/15288451-M.jpg',
        publisher: 'Berryville, Bloomsbury Publishing',
        publishDate: '2020',
        language: 'eng',
      });
    });

    test('returns null when no doc matches', async () => {
      installSearchFetch(() => jsonResponse({ numFound: 0, docs: [] }));

      await expect(makeProvider().lookupIsbn(ISBN)).resolves.toBeNull();
    });

    test('maps absent edition data to nulls and an empty author', async () => {
      installSearchFetch(() =>
        jsonResponse({ docs: [{ key: '/works/OL1W', title: 'Dune' }] }),
      );

      await expect(makeProvider().lookupIsbn(ISBN)).resolves.toEqual({
        workKey: '/works/OL1W',
        editionKey: null,
        title: 'Dune',
        author: '',
        thumbnailUrl: null,
        publisher: null,
        publishDate: null,
        language: null,
      });
    });

    test('falls back to the work cover when the edition has none', async () => {
      installSearchFetch(() => jsonResponse(withEdition({})));

      const result = await makeProvider().lookupIsbn(ISBN);

      expect(result?.thumbnailUrl).toBe(
        'https://covers.openlibrary.org/b/id/10226290-M.jpg',
      );
    });

    test('has no thumbnail when neither edition nor work has a cover', async () => {
      installSearchFetch(() =>
        jsonResponse(withEdition({}, { cover_i: undefined })),
      );

      const result = await makeProvider().lookupIsbn(ISBN);

      expect(result?.thumbnailUrl).toBeNull();
    });

    test('refuses a doc key that is not a work key', async () => {
      installSearchFetch(() =>
        jsonResponse({ docs: [{ key: '@evil.example/x?', title: 'Dune' }] }),
      );

      await expect(makeProvider().lookupIsbn(ISBN)).rejects.toThrow(
        /Not an Open Library work key/,
      );
    });

    test('surfaces a non-OK status on the thrown ProviderError', async () => {
      installSearchFetch(() => errorResponse('Server Error', 500));

      await expect(makeProvider().lookupIsbn(ISBN)).rejects.toSatisfy(
        (error) => {
          expect(error).toBeInstanceOf(ProviderError);
          expect(error).toMatchObject({
            status: 500,
            message: expect.stringMatching(/OpenLibrary isbn lookup failed/),
          });
          return true;
        },
      );
    });

    test('does not cache', async () => {
      installSearchFetch(() => jsonResponse(ISBN_PAYLOAD));
      const provider = makeProvider();

      await provider.lookupIsbn(ISBN);
      await provider.lookupIsbn(ISBN);

      expect(requestedUrls.length).toBe(2);
    });
  });
});

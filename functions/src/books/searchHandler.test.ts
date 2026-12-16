import { test, describe, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert';
import { searchBookHandlers } from './searchHandler.js';
import { OpenLibraryProvider } from './providers/open-library.js';
import type { CallableRequest } from 'firebase-functions/v2/https';

type MockAuth =
  { uid: string; token: Record<string, unknown>; rawToken: string } | undefined;

const searchBooksHandler = searchBookHandlers(new OpenLibraryProvider());

const AUTH: MockAuth = { uid: 'user-1', token: {}, rawToken: 'test' };

function makeRequest(auth: MockAuth, data: unknown): CallableRequest<unknown> {
  return {
    auth,
    data,
    rawRequest: {} as unknown as CallableRequest<unknown>['rawRequest'],
    acceptsStreaming: false,
  } as CallableRequest<unknown>;
}

function respondWith(status: number, statusText: string) {
  global.fetch = (async () =>
    ({
      ok: false,
      status,
      statusText,
    }) as unknown as Response) as typeof fetch;
}

describe('searchBooksHandler', () => {
  const originalFetch = global.fetch;

  beforeAll(() => {
    global.fetch = (async (_: string | URL) => {
      return { ok: false, statusText: 'Not Found' } as unknown as Response;
    }) as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  test('throws unauthenticated when request has no auth', async () => {
    await assert.rejects(
      searchBooksHandler(makeRequest(undefined, { q: 'dune' })),
      { code: 'unauthenticated' },
    );
  });

  test('throws invalid-argument when q is missing', async () => {
    await assert.rejects(searchBooksHandler(makeRequest(AUTH, {})), {
      code: 'invalid-argument',
    });
  });

  test('throws invalid-argument for a whitespace-only query', async () => {
    await assert.rejects(searchBooksHandler(makeRequest(AUTH, { q: '  ' })), {
      code: 'invalid-argument',
    });
  });

  test('throws invalid-argument for a non-string query', async () => {
    await assert.rejects(searchBooksHandler(makeRequest(AUTH, { q: 42 })), {
      code: 'invalid-argument',
    });
  });

  // Classification is the difference between "stop" and "Open Library is down,
  // retry" — a distinction the caller acts on.
  describe('upstream failure classification', () => {
    function search() {
      return searchBooksHandler(makeRequest(AUTH, { q: 'dune' }));
    }

    test('maps an upstream 404 to not-found', async () => {
      respondWith(404, 'Not Found');
      await assert.rejects(search(), { code: 'not-found' });
    });

    test('maps an upstream 500 to unavailable', async () => {
      respondWith(500, 'Internal Server Error');
      await assert.rejects(search(), { code: 'unavailable' });
    });

    test('maps an upstream 429 to unavailable', async () => {
      respondWith(429, 'Too Many Requests');
      await assert.rejects(search(), { code: 'unavailable' });
    });

    test('maps a transport failure to unavailable', async () => {
      global.fetch = (async () => {
        throw new Error('fetch failed', { cause: new Error('ECONNRESET') });
      }) as typeof fetch;
      await assert.rejects(search(), { code: 'unavailable' });
    });

    test('does not forward the upstream error text to the caller', async () => {
      respondWith(500, 'Internal Server Error');
      await assert.rejects(search(), (error) => {
        assert.doesNotMatch((error as Error).message, /OpenLibrary/);
        return true;
      });
    });
  });
});

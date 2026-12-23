import { test, describe, expect } from 'vitest';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import z from 'zod/v4';
import {
  callable,
  parseRequest,
  requireAuth,
  toHttpsError,
} from './callable.js';
import { DomainError } from './common/errors.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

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

describe('requireAuth', () => {
  test('returns the verified auth, uid included', () => {
    expect(requireAuth(makeRequest(AUTH, {}), 'add a book').uid).toBe('user-1');
  });

  test('returns the token so callers can read profile claims', () => {
    const auth = { ...AUTH, token: { name: 'Ada', picture: null } };
    expect(requireAuth(makeRequest(auth, {}), 'add a book').token.name).toBe(
      'Ada',
    );
  });

  test('throws unauthenticated naming the action', () => {
    expect(() => requireAuth(makeRequest(undefined, {}), 'add a book')).toThrow(
      expect.objectContaining({
        code: 'unauthenticated',
        message: 'Must be signed in to add a book.',
      }),
    );
  });
});

describe('parseRequest', () => {
  const schema = z.object({ tiles: z.array(z.string()).max(3) });

  test('returns the parsed payload', () => {
    expect(parseRequest(schema, { tiles: ['t01'] })).toEqual({
      tiles: ['t01'],
    });
  });

  test('throws invalid-argument for a payload the schema rejects', () => {
    expect(() => parseRequest(schema, { tiles: 't01' })).toThrow(
      expect.objectContaining({ code: 'invalid-argument' }),
    );
  });

  test('reports the failing field so the client can correct it', () => {
    expect(() =>
      parseRequest(schema, { tiles: ['t01', 't02', 't03', 't04'] }),
    ).toThrow(/tiles/);
  });
});

describe('toHttpsError', () => {
  const FALLBACK = 'Could not load those readings.';

  test('maps invalid-input to invalid-argument, forwarding the message', () => {
    const mapped = toHttpsError(
      new DomainError('invalid-input', 'Unknown tile: t99.'),
      FALLBACK,
    );
    expect(mapped.code).toBe('invalid-argument');
    expect(mapped.message).toBe('Unknown tile: t99.');
  });

  test('maps rate-limited to resource-exhausted, forwarding the message', () => {
    const mapped = toHttpsError(
      new DomainError('rate-limited', 'Slow down.'),
      FALLBACK,
    );
    expect(mapped.code).toBe('resource-exhausted');
    expect(mapped.message).toBe('Slow down.');
  });

  test('maps not-found, forwarding the message', () => {
    const mapped = toHttpsError(
      new DomainError('not-found', 'That reading no longer exists.'),
      FALLBACK,
    );
    expect(mapped.code).toBe('not-found');
    expect(mapped.message).toBe('That reading no longer exists.');
  });

  test('maps conflict to failed-precondition, forwarding the message', () => {
    const mapped = toHttpsError(
      new DomainError('conflict', 'You already have a freebie reading.'),
      FALLBACK,
    );
    expect(mapped.code).toBe('failed-precondition');
    expect(mapped.message).toBe('You already have a freebie reading.');
  });

  test('maps forbidden to permission-denied, forwarding the message', () => {
    const mapped = toHttpsError(
      new DomainError('forbidden', 'Only an owner can complete a challenge.'),
      FALLBACK,
    );
    expect(mapped.code).toBe('permission-denied');
    expect(mapped.message).toBe('Only an owner can complete a challenge.');
  });

  test('maps corrupt to internal without leaking the message', () => {
    const mapped = toHttpsError(
      new DomainError('corrupt', 'No book document for: book-1, book-2'),
      FALLBACK,
    );
    expect(mapped.code).toBe('internal');
    expect(mapped.message).toBe(FALLBACK);
  });

  test('maps an unrecognized throw to internal without leaking the message', () => {
    const mapped = toHttpsError(
      new Error('ECONNRESET reading users'),
      FALLBACK,
    );
    expect(mapped.code).toBe('internal');
    expect(mapped.message).toBe(FALLBACK);
  });

  test('passes an existing HttpsError through unchanged', () => {
    const original = new HttpsError('unauthenticated', 'Must be signed in.');
    expect(toHttpsError(original, FALLBACK)).toBe(original);
  });
});

describe('callable', () => {
  const FALLBACK = 'Failed to save your reading.';

  test('returns the handler result', async () => {
    const wrapped = callable(() => ({ readingId: 'r1' }), FALLBACK);
    expect(await wrapped(makeRequest(AUTH, {}))).toEqual({
      readingId: 'r1',
    });
  });

  test('maps a DomainError thrown by the handler', async () => {
    const wrapped = callable(() => {
      throw new DomainError('conflict', 'You already have a freebie reading.');
    }, FALLBACK);
    await expect(wrapped(makeRequest(AUTH, {}))).rejects.toMatchObject({
      code: 'failed-precondition',
      message: 'You already have a freebie reading.',
    });
  });

  test('maps a rejected promise, not just a synchronous throw', async () => {
    const wrapped = callable(
      () => Promise.reject(new DomainError('not-found', 'No such reading.')),
      FALLBACK,
    );
    await expect(wrapped(makeRequest(AUTH, {}))).rejects.toMatchObject({
      code: 'not-found',
    });
  });

  test('leaves an HttpsError from requireAuth intact', async () => {
    const wrapped = callable(
      (request) => requireAuth(request, 'log a reading'),
      FALLBACK,
    );
    await expect(wrapped(makeRequest(undefined, {}))).rejects.toMatchObject({
      code: 'unauthenticated',
      message: 'Must be signed in to log a reading.',
    });
  });
});

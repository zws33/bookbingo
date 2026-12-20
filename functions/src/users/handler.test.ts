import { test, describe, expect } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { userHandlers } from './handler.js';
import type { UserProfileRepository } from './store.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

function fakeRepo(
  overrides: Partial<UserProfileRepository> = {},
): UserProfileRepository {
  const unexpected = (name: string) => () =>
    Promise.reject(new Error(`unexpected ${name} call`));
  return {
    list: unexpected('list'),
    get: unexpected('get'),
    upsert: unexpected('upsert'),
    ...overrides,
  };
}

const handlers = (overrides: Partial<UserProfileRepository> = {}) =>
  userHandlers(fakeRepo(overrides));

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

describe('userHandlers.list', () => {
  test('throws unauthenticated when request has no auth', async () => {
    await expect(
      handlers().list(makeRequest(undefined, {})),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});

describe('userHandlers.get', () => {
  test('throws unauthenticated when request has no auth', async () => {
    await expect(
      handlers().get(makeRequest(undefined, { userId: 'user-2' })),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  test('throws invalid-argument when userId is missing', async () => {
    await expect(handlers().get(makeRequest(AUTH, {}))).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  test('throws invalid-argument for a whitespace-only userId', async () => {
    await expect(
      handlers().get(makeRequest(AUTH, { userId: '   ' })),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('userHandlers.sync', () => {
  const authWith = (token: Record<string, unknown>) => ({
    ...AUTH,
    token,
  });

  test('writes name and photo taken from the verified token', async () => {
    const writes: unknown[] = [];
    const profile = await handlers({
      upsert: (written) => {
        writes.push(written);
        return Promise.resolve();
      },
    }).sync(
      makeRequest(authWith({ name: '  Ada  ', picture: 'https://p/a.png' }), {
        name: 'Attacker',
      }),
    );
    expect(profile).toEqual({
      id: 'user-1',
      name: 'Ada',
      photoURL: 'https://p/a.png',
    });
    expect(writes).toEqual([profile]);
  });

  test('falls back to User when the token carries no usable name', async () => {
    const profile = await handlers({
      upsert: () => Promise.resolve(),
    }).sync(makeRequest(authWith({ name: 42 }), {}));
    expect(profile.name).toBe('User');
    expect(profile.photoURL).toBeNull();
  });
});

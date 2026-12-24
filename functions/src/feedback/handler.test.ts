import { describe, expect, test } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { DomainError } from '../common/errors.js';
import type { UserProfileRepository } from '../users/store.js';
import { feedbackHandlers } from './handler.js';
import {
  DESCRIPTION_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  type FeedbackReport,
} from './schema.js';
import type { FeedbackRepository } from './store.js';

const AUTH = { uid: 'user-1', token: { name: 'Ada' }, rawToken: 'test' };

const REPORT = { type: 'bug', title: 'A title', description: 'It broke' };

const unexpected = (name: string) => () =>
  Promise.reject(new Error(`unexpected ${name} call`));

function handlers(
  feedback: Partial<FeedbackRepository> = {},
  users: Partial<UserProfileRepository> = {},
) {
  return feedbackHandlers(
    { save: unexpected('save'), ...feedback },
    {
      list: unexpected('list'),
      get: unexpected('get'),
      upsert: unexpected('upsert'),
      ...users,
    },
  );
}

function makeRequest(
  auth: typeof AUTH | undefined,
  data: unknown,
): CallableRequest<unknown> {
  return {
    auth,
    data,
    rawRequest: {} as unknown as CallableRequest<unknown>['rawRequest'],
    acceptsStreaming: false,
  } as unknown as CallableRequest<unknown>;
}

function recorder() {
  const calls: unknown[] = [];
  return {
    calls,
    submit: (data: unknown) =>
      handlers(
        {
          save: (userId: string, report: FeedbackReport) => {
            calls.push(['save', userId, report]);
            return Promise.resolve('feedback-1');
          },
        },
        {
          upsert: (profile) => {
            calls.push(['upsert', profile]);
            return Promise.resolve();
          },
        },
      ).submit(makeRequest(AUTH, data)),
  };
}

describe('feedbackHandlers.submit', () => {
  test('throws unauthenticated when request has no auth', async () => {
    await expect(
      handlers().submit(makeRequest(undefined, REPORT)),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  test.each([
    ['an unknown type', { ...REPORT, type: 'rant' }],
    ['a blank title', { ...REPORT, title: '   ' }],
    ['a blank description', { ...REPORT, description: '\0 ' }],
    ['a long title', { ...REPORT, title: 'a'.repeat(TITLE_MAX_LENGTH + 1) }],
    [
      'a long description',
      { ...REPORT, description: 'a'.repeat(DESCRIPTION_MAX_LENGTH + 1) },
    ],
  ])('rejects %s before writing', async (_name, data) => {
    await expect(
      handlers().submit(makeRequest(AUTH, data)),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  test('writes the profile before the report and returns the id', async () => {
    const { calls, submit } = recorder();

    expect(await submit(REPORT)).toStrictEqual({ id: 'feedback-1' });
    expect(calls).toStrictEqual([
      ['upsert', { id: 'user-1', name: 'Ada', photoURL: null }],
      ['save', 'user-1', REPORT],
    ]);
  });

  test('trims the text and strips NUL', async () => {
    const { calls, submit } = recorder();

    await submit({ type: 'feature', title: ' a\0b ', description: ' c\0 ' });

    expect(calls[1]).toStrictEqual([
      'save',
      'user-1',
      { type: 'feature', title: 'ab', description: 'c' },
    ]);
  });

  test('accepts text exactly at the limits', async () => {
    const { submit } = recorder();

    await expect(
      submit({
        type: 'bug',
        title: 'a'.repeat(TITLE_MAX_LENGTH),
        description: 'a'.repeat(DESCRIPTION_MAX_LENGTH),
      }),
    ).resolves.toStrictEqual({ id: 'feedback-1' });
  });

  test.each([
    ['a rate limit', new DomainError('rate-limited', 'Slow down.')],
    ['a database failure', new Error('connection reset')],
  ])('passes on %s from the store', async (_name, error) => {
    await expect(
      handlers(
        { save: () => Promise.reject(error) },
        { upsert: () => Promise.resolve() },
      ).submit(makeRequest(AUTH, REPORT)),
    ).rejects.toBe(error);
  });
});

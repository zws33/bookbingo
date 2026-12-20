import { test, describe, expect } from 'vitest';
import type { CallableRequest } from 'firebase-functions/v2/https';
import type { Book, BookRepository } from '../books/store.js';
import {
  CHALLENGE_GONE,
  type Challenge,
  type ChallengeRepository,
  type Membership,
} from '../challenges/store.js';
import type {
  ChallengeStatus,
  MemberRole,
  MembershipStatus,
} from '../challenges/schema.js';
import { DomainError } from '../common/errors.js';
import type { TagPlanner } from '../domain/tagPlan.js';
import type {
  Reading,
  ReadingPlanEntry,
  ReadingRepository,
} from '../readings/store.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { Tag, TagRepository } from '../tags/store.js';
import { optimizerHandlers } from './handler.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

const CHALLENGE_ID = 'challenge-1';

const BOOK_ID = 'a'.repeat(32);

const READING_GONE = 'That reading no longer exists.';

const READINGS_FROZEN = 'This challenge is not taking readings right now.';

const unexpected = (name: string) => () =>
  Promise.reject(new Error(`unexpected ${name} call`));

function fakeReadingRepo(
  overrides: Partial<ReadingRepository> = {},
): ReadingRepository {
  return {
    list: unexpected('list'),
    listByChallenge: unexpected('listByChallenge'),
    get: unexpected('get'),
    create: unexpected('create'),
    setCompletion: unexpected('setCompletion'),
    addEligibleTag: unexpected('addEligibleTag'),
    removeEligibleTag: unexpected('removeEligibleTag'),
    replaceEligibleTags: unexpected('replaceEligibleTags'),
    addScoringTag: unexpected('addScoringTag'),
    removeScoringTag: unexpected('removeScoringTag'),
    replaceScoringTags: unexpected('replaceScoringTags'),
    moveFreebie: unexpected('moveFreebie'),
    applyPlan: unexpected('applyPlan'),
    remove: unexpected('remove'),
    ...overrides,
  };
}

function fakeChallengeRepo(
  overrides: Partial<ChallengeRepository> = {},
): ChallengeRepository {
  return {
    get: unexpected('get'),
    create: unexpected('create'),
    update: unexpected('update'),
    setStatus: unexpected('setStatus'),
    remove: unexpected('remove'),
    getMembership: unexpected('getMembership'),
    listMembers: unexpected('listMembers'),
    listActiveMemberships: unexpected('listActiveMemberships'),
    getChallengesByUserId: unexpected('getChallengesByUserId'),
    upsertMembership: unexpected('upsertMembership'),
    listActiveOwners: unexpected('listActiveOwners'),
    leave: unexpected('leave'),
    setRole: unexpected('setRole'),
    findByJoinCode: unexpected('findByJoinCode'),
    getJoinCode: unexpected('getJoinCode'),
    rotateJoinCode: unexpected('rotateJoinCode'),
    ...overrides,
  };
}

const VOCABULARY: Tag[] = [
  { id: 'tag-1', label: 'One' },
  { id: 'tag-2', label: 'Two' },
  { id: 'tag-3', label: 'Three' },
];

function fakeTagRepo(tags: Tag[] = VOCABULARY): TagRepository {
  return {
    listByChallenge: () => Promise.resolve(tags),
    create: unexpected('create'),
    replaceAll: unexpected('replaceAll'),
    update: unexpected('update'),
    remove: unexpected('remove'),
  };
}

const configRepo: ScoringConfigRepository = {
  getEngine: () => Promise.resolve('SHIFTED_HARMONIC'),
  setEngine: () => Promise.reject(new Error('unexpected setEngine call')),
};

const BOOK: Book = {
  id: BOOK_ID,
  title: 'Piranesi',
  author: 'Susanna Clarke',
  thumbnailUrl: null,
};

const bookRepo: BookRepository = {
  getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])),
  findByExternalRef: unexpected('findByExternalRef'),
  createIfAbsent: unexpected('createIfAbsent'),
};

function makeMembership(
  role: MemberRole = 'member',
  status: MembershipStatus = 'active',
): Membership {
  return {
    userId: AUTH.uid,
    role,
    status,
    joinedAt: new Date('2026-01-02T00:00:00.000Z'),
  };
}

function makeChallenge(status: ChallengeStatus = 'active'): Challenge {
  return {
    id: CHALLENGE_ID,
    name: 'Winter',
    status,
    tagCap: 1,
    createdBy: AUTH.uid,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function makeReading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: 'reading-1',
    userId: AUTH.uid,
    bookId: BOOK_ID,
    eligibleTagIds: ['tag-1', 'tag-2'],
    scoringTagIds: [],
    isFreebie: false,
    readAt: new Date('2026-03-01T00:00:00.000Z'),
    createdAt: new Date('2026-03-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeRequest(
  auth: typeof AUTH | undefined,
  data: unknown = { challengeId: CHALLENGE_ID },
): CallableRequest<unknown> {
  return {
    auth,
    data,
    rawRequest: {} as unknown as CallableRequest<unknown>['rawRequest'],
    acceptsStreaming: false,
  } as CallableRequest<unknown>;
}

function handlers({
  readings = {},
  challenges = {},
  tags = VOCABULARY,
  planner,
}: {
  readings?: Partial<ReadingRepository>;
  challenges?: Partial<ChallengeRepository>;
  tags?: Tag[];
  planner?: TagPlanner;
} = {}) {
  return optimizerHandlers(
    fakeReadingRepo(readings),
    bookRepo,
    fakeChallengeRepo({
      get: () => Promise.resolve(makeChallenge()),
      getMembership: () => Promise.resolve(makeMembership()),
      ...challenges,
    }),
    fakeTagRepo(tags),
    configRepo,
    planner,
  );
}

const rejects = (kind: string, message: string) => (error: unknown) => {
  expect(error, `expected a DomainError, got ${String(error)}`).toBeInstanceOf(
    DomainError,
  );
  expect(error).toMatchObject({ kind, message });
  return true;
};

describe('optimizerHandlers.recommend', () => {
  test('returns the plan with its score beside the current one', async () => {
    const plan = await handlers({
      readings: {
        list: () =>
          Promise.resolve([
            makeReading({ scoringTagIds: ['tag-1'] }),
            makeReading({ id: 'reading-2', eligibleTagIds: ['tag-1'] }),
          ]),
      },
      planner: () =>
        new Map([
          ['reading-1', ['tag-2']],
          ['reading-2', ['tag-1']],
        ]),
    }).recommend(makeRequest(AUTH));

    expect(plan.entries).toEqual([
      { readingId: 'reading-1', scoringTagIds: ['tag-2'] },
      { readingId: 'reading-2', scoringTagIds: ['tag-1'] },
    ]);
    expect(plan.freebieReadingId).toBeNull();
    expect(plan.score.score, 'two covered tags beat one').toBeGreaterThan(
      plan.currentScore.score,
    );
  });

  test('passes the eligible sets to the planner in list order', async () => {
    const seen: [string, string[]][] = [];

    await handlers({
      readings: {
        list: () =>
          Promise.resolve([
            makeReading({ id: 'reading-2' }),
            makeReading({ id: 'reading-1', eligibleTagIds: [] }),
            makeReading({ id: 'reading-3', eligibleTagIds: ['tag-3'] }),
          ]),
      },
      planner: (candidates, tagsCount, tagCap) => {
        for (const [id, eligible] of candidates) seen.push([id, [...eligible]]);
        expect(tagsCount).toBe(VOCABULARY.length);
        expect(tagCap).toBe(1);
        return new Map();
      },
    }).recommend(makeRequest(AUTH));

    expect(
      seen,
      'a reading with no eligible tags has nothing to assign',
    ).toEqual([
      ['reading-2', ['tag-1', 'tag-2']],
      ['reading-3', ['tag-3']],
    ]);
  });

  test('names the reading the plan takes over the cap as the freebie', async () => {
    const plan = await handlers({
      readings: { list: () => Promise.resolve([makeReading()]) },
      planner: () => new Map([['reading-1', ['tag-1', 'tag-2']]]),
    }).recommend(makeRequest(AUTH));

    expect(plan.freebieReadingId).toBe('reading-1');
    expect(
      plan.score.totalBooks,
      'the freebie is one book however many tags it claims',
    ).toBe(1);
  });

  test('plans nothing for a challenge with no vocabulary', async () => {
    const plan = await handlers({
      readings: { list: () => Promise.resolve([makeReading()]) },
      tags: [],
      planner: () =>
        expect.unreachable('the planner rejects an empty vocabulary'),
    }).recommend(makeRequest(AUTH));

    expect(plan.entries).toEqual([]);
    expect(plan.freebieReadingId).toBeNull();
    expect(plan.score).toEqual(plan.currentScore);
  });

  test('plans nothing when no reading has an eligible tag', async () => {
    const plan = await handlers({
      readings: {
        list: () => Promise.resolve([makeReading({ eligibleTagIds: [] })]),
      },
      planner: () =>
        expect.unreachable('the planner rejects an empty candidate set'),
    }).recommend(makeRequest(AUTH));

    expect(plan.entries).toEqual([]);
  });

  test('reports a non-member as a missing challenge', async () => {
    await expect(
      handlers({
        challenges: { getMembership: () => Promise.resolve(undefined) },
      }).recommend(makeRequest(AUTH)),
    ).rejects.toSatisfy(rejects('not-found', CHALLENGE_GONE));
  });

  test('refuses an unauthenticated caller', async () => {
    await expect(handlers().recommend(makeRequest(undefined))).rejects.toThrow(
      /signed in/,
    );
  });
});

describe('optimizerHandlers.apply', () => {
  const PLAN = {
    challengeId: CHALLENGE_ID,
    entries: [{ readingId: 'reading-1', scoringTagIds: ['tag-2'] }],
    freebieReadingId: null,
  };

  test('writes the plan and returns the collection it produced', async () => {
    const written: ReadingPlanEntry[][] = [];
    let applied = false;

    const workspace = await handlers({
      readings: {
        list: () =>
          Promise.resolve([
            makeReading(
              applied ? { scoringTagIds: ['tag-2'] } : { scoringTagIds: [] },
            ),
          ]),
        applyPlan: (_challengeId, _userId, plan) => {
          written.push([...plan]);
          applied = true;
          return Promise.resolve();
        },
      },
    }).apply(makeRequest(AUTH, PLAN));

    expect(written).toEqual([PLAN.entries]);
    expect(workspace.readings[0]?.scoringTagIds).toEqual(['tag-2']);
    expect(workspace.readings[0]?.commitment).toBe('partial');
    expect(workspace.tagCap).toBe(1);
  });

  test('passes the freebie through to the store', async () => {
    const moved: (string | null | undefined)[] = [];

    await handlers({
      readings: {
        list: () => Promise.resolve([makeReading()]),
        applyPlan: (_challengeId, _userId, _plan, freebieReadingId) => {
          moved.push(freebieReadingId);
          return Promise.resolve();
        },
      },
    }).apply(makeRequest(AUTH, { ...PLAN, freebieReadingId: 'reading-1' }));

    expect(moved).toEqual(['reading-1']);
  });

  test('reports a reading the caller does not own as missing', async () => {
    await expect(
      handlers({
        readings: { list: () => Promise.resolve([makeReading()]) },
      }).apply(
        makeRequest(AUTH, {
          ...PLAN,
          entries: [{ readingId: 'reading-9', scoringTagIds: [] }],
        }),
      ),
    ).rejects.toSatisfy(rejects('not-found', READING_GONE));
  });

  test('reports a freebie the caller does not own as missing', async () => {
    await expect(
      handlers({
        readings: { list: () => Promise.resolve([makeReading()]) },
      }).apply(makeRequest(AUTH, { ...PLAN, freebieReadingId: 'reading-9' })),
    ).rejects.toSatisfy(rejects('not-found', READING_GONE));
  });

  test('refuses a plan naming one reading twice', async () => {
    await expect(
      handlers({
        readings: { list: () => Promise.resolve([makeReading()]) },
      }).apply(
        makeRequest(AUTH, {
          ...PLAN,
          entries: [
            { readingId: 'reading-1', scoringTagIds: ['tag-1'] },
            { readingId: 'reading-1', scoringTagIds: ['tag-2'] },
          ],
        }),
      ),
    ).rejects.toSatisfy(
      rejects('invalid-input', 'A plan cannot name the same reading twice.'),
    );
  });

  test('refuses an entry claiming the same tag twice', async () => {
    await expect(
      handlers({
        readings: { list: () => Promise.resolve([makeReading()]) },
      }).apply(
        makeRequest(AUTH, {
          ...PLAN,
          entries: [
            { readingId: 'reading-1', scoringTagIds: ['tag-1', 'tag-1'] },
          ],
        }),
      ),
    ).rejects.toSatisfy(
      rejects('invalid-input', 'A tag list cannot use the same tag twice.'),
    );
  });

  test('refuses a challenge that is not taking readings', async () => {
    await expect(
      handlers({
        challenges: { get: () => Promise.resolve(makeChallenge('complete')) },
      }).apply(makeRequest(AUTH, PLAN)),
    ).rejects.toSatisfy(rejects('conflict', READINGS_FROZEN));
  });

  test('refuses an unauthenticated caller', async () => {
    await expect(handlers().apply(makeRequest(undefined))).rejects.toThrow(
      /signed in/,
    );
  });
});

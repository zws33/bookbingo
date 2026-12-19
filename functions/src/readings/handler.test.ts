import { test, describe } from 'node:test';
import assert from 'node:assert';
import type { CallableRequest } from 'firebase-functions/v2/https';
import { MissingBookError } from '../books/errors.js';
import type { Book, BookRepository } from '../books/store.js';
import {
  CHALLENGE_GONE,
  type Challenge,
  type ChallengeMember,
  type ChallengeRepository,
  type Membership,
} from '../challenges/store.js';
import type {
  ChallengeStatus,
  MemberRole,
  MembershipStatus,
} from '../challenges/schema.js';
import { DomainError } from '../common/errors.js';
import type { Tag, TagRepository } from '../tags/store.js';
import type { Engine } from '../domain/scoringEngines.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import { readingHandlers } from './handler.js';
import type { Reading, ReadingRepository } from './store.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

const CHALLENGE_ID = 'challenge-1';

const READING_ID = 'reading-1';

const BOOK_ID = 'a'.repeat(32);

const AUTHOR = 'user-2';

const DENIED = 'You do not have permission to do that in this challenge.';

const READINGS_FROZEN = 'This challenge is not taking readings right now.';

const READING_GONE = 'That reading no longer exists.';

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

function fakeBookRepo(overrides: Partial<BookRepository> = {}): BookRepository {
  return {
    getByIds: unexpected('getByIds'),
    findByExternalRef: unexpected('findByExternalRef'),
    createIfAbsent: unexpected('createIfAbsent'),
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

/** Wide enough that the test tags are a small fraction of it, as in a real board. */
const VOCABULARY: Tag[] = Array.from({ length: 25 }, (_, i) => ({
  id: `tag-${i + 1}`,
  label: `tag ${i + 1}`,
}));

function fakeTagRepo(onList?: () => void): TagRepository {
  return {
    listByChallenge: () => {
      onList?.();
      return Promise.resolve(VOCABULARY);
    },
    create: unexpected('create'),
    replaceAll: unexpected('replaceAll'),
    update: unexpected('update'),
    remove: unexpected('remove'),
  };
}

/** Counts resolutions, so a per-member or per-request re-read fails loudly. */
function countingConfigRepo(engine: Engine = 'SHIFTED_HARMONIC') {
  const calls: string[] = [];
  const repo: ScoringConfigRepository = {
    getEngine: (challengeId) => {
      calls.push(challengeId);
      return Promise.resolve(engine);
    },
    setEngine: unexpected('setEngine'),
  };
  return { repo, calls };
}

const handlers = (
  readings: Partial<ReadingRepository> = {},
  challenges: Partial<ChallengeRepository> = {},
  books: Partial<BookRepository> = {},
  tags: TagRepository = fakeTagRepo(),
  scoringConfig: ScoringConfigRepository = countingConfigRepo().repo,
) =>
  readingHandlers(
    fakeReadingRepo(readings),
    fakeBookRepo(books),
    fakeChallengeRepo(challenges),
    tags,
    scoringConfig,
  );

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

function makeChallenge(
  status: ChallengeStatus = 'active',
  tagCap = 3,
): Challenge {
  return {
    id: CHALLENGE_ID,
    name: 'Summer Reading',
    status,
    tagCap,
    createdBy: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
  };
}

function makeMembership(
  role: MemberRole,
  status: MembershipStatus = 'active',
  userId = AUTH.uid,
): Membership {
  return {
    userId,
    role,
    status,
    joinedAt: new Date('2026-01-02T00:00:00.000Z'),
  };
}

function makeMember(
  role: MemberRole,
  status: MembershipStatus = 'active',
  userId = AUTH.uid,
): ChallengeMember {
  return {
    ...makeMembership(role, status, userId),
    name: `name-${userId}`,
    photoURL: null,
  };
}

// `readAt` is widened so a test can state the planned case as `undefined`,
// which `exactOptionalPropertyTypes` otherwise refuses.
function makeReading(
  overrides: Omit<Partial<Reading>, 'readAt'> & {
    readAt?: Date | undefined;
  } = {},
): Reading {
  const { readAt, ...rest } = overrides;
  // No destructuring default: it would fire on an explicit `undefined`, which
  // is exactly how a test states the planned case.
  const resolved =
    'readAt' in overrides ? readAt : new Date('2026-03-01T00:00:00.000Z');
  return {
    id: READING_ID,
    userId: AUTH.uid,
    bookId: BOOK_ID,
    eligibleTagIds: ['tag-1'],
    scoringTagIds: ['tag-1'],
    isFreebie: false,
    createdAt: new Date('2026-03-01T00:00:00.000Z'),
    ...(resolved === undefined ? {} : { readAt: resolved }),
    ...rest,
  };
}

const BOOK: Book = {
  id: BOOK_ID,
  title: 'Piranesi',
  author: 'Susanna Clarke',
  thumbnailUrl: null,
};

const membershipOf = (membership: Membership | undefined) => () =>
  Promise.resolve(membership);

const membershipsOf =
  (byUser: Record<string, Membership | undefined>) =>
  (_challengeId: string, userId: string) =>
    Promise.resolve(byUser[userId]);

/** An `active` member of an `active` challenge: writes are permitted. */
const asRole = (role: MemberRole, status: ChallengeStatus = 'active') => ({
  getMembership: membershipOf(makeMembership(role)),
  get: () => Promise.resolve(makeChallenge(status)),
});

async function rejectsWith(
  kind: string,
  message: string,
  run: () => Promise<unknown>,
): Promise<DomainError> {
  const error = await run().then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  assert.ok(
    error instanceof DomainError,
    `expected a DomainError, got ${String(error)}`,
  );
  assert.equal(error.kind, kind);
  assert.equal(error.message, message);
  return error;
}

const CREATE = {
  challengeId: CHALLENGE_ID,
  bookId: BOOK_ID,
  eligibleTagIds: ['t'],
  isFreebie: false,
};
const EDIT_TAGS = {
  challengeId: CHALLENGE_ID,
  readingId: READING_ID,
  tagIds: ['tag-1'],
};

/** Every tag edit answers with the reading, so the book join must resolve. */
const booksFor = (reading: Reading = makeReading()) => ({
  getByIds: () => Promise.resolve(new Map([[reading.bookId, BOOK]])),
});
const DELETE = { challengeId: CHALLENGE_ID, readingId: READING_ID };

const METHODS = [
  {
    name: 'list',
    action: 'load readings',
    data: { challengeId: CHALLENGE_ID, userId: AUTH.uid },
    call: (h: ReturnType<typeof handlers>, r: CallableRequest<unknown>) =>
      h.list(r),
  },
  {
    name: 'leaderboard',
    action: 'load the leaderboard',
    data: { challengeId: CHALLENGE_ID },
    call: (h: ReturnType<typeof handlers>, r: CallableRequest<unknown>) =>
      h.leaderboard(r),
  },
  {
    name: 'create',
    action: 'log a reading',
    data: CREATE,
    call: (h: ReturnType<typeof handlers>, r: CallableRequest<unknown>) =>
      h.create(r),
  },
  {
    name: 'replaceEligibleTags',
    action: 'change a reading',
    data: EDIT_TAGS,
    call: (h: ReturnType<typeof handlers>, r: CallableRequest<unknown>) =>
      h.replaceEligibleTags(r),
  },
  {
    name: 'remove',
    action: 'delete a reading',
    data: DELETE,
    call: (h: ReturnType<typeof handlers>, r: CallableRequest<unknown>) =>
      h.remove(r),
  },
] as const;

for (const { name, action, data, call } of METHODS) {
  describe(`readingHandlers.${name} access`, () => {
    test('requires a signed-in caller', async () => {
      await assert.rejects(
        call(handlers(), makeRequest(undefined, data)),
        new RegExp(`Must be signed in to ${action}\\.`),
      );
    });

    test('rejects a missing challenge id', async () => {
      await assert.rejects(
        call(handlers(), makeRequest(AUTH, { ...data, challengeId: '' })),
        /Too small: expected string to have >=1 characters/,
      );
    });

    test('tells a non-member the challenge does not exist', async () => {
      await rejectsWith('not-found', CHALLENGE_GONE, () =>
        call(
          handlers({}, { getMembership: membershipOf(undefined) }),
          makeRequest(AUTH, data),
        ),
      );
    });

    for (const status of ['left', 'removed'] as const) {
      test(`tells a ${status} member the same thing, in the same words`, async () => {
        await rejectsWith('not-found', CHALLENGE_GONE, () =>
          call(
            handlers(
              {},
              { getMembership: membershipOf(makeMembership('owner', status)) },
            ),
            makeRequest(AUTH, data),
          ),
        );
      });
    }
  });
}

describe('readingHandlers write lifecycle', () => {
  for (const { name, data, call } of [
    METHODS[2],
    METHODS[3],
    METHODS[4],
  ] as const) {
    for (const status of ['draft', 'complete'] as const) {
      test(`${name} refuses a ${status} challenge`, async () => {
        const error = await rejectsWith('conflict', READINGS_FROZEN, () =>
          call(handlers({}, asRole('member', status)), makeRequest(AUTH, data)),
        );
        assert.equal(error.details.status, status);
      });
    }
  }
});

describe('readingHandlers.list', () => {
  test('returns the readings with their nested book and score', async () => {
    const result = await handlers(
      { list: () => Promise.resolve([makeReading()]) },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    assert.equal(result.readings.length, 1);
    assert.deepEqual(result.readings[0]?.book, BOOK);
    assert.deepEqual(result.readings[0]?.scoringTagIds, ['tag-1']);
    assert.equal(result.readings[0]?.readAt, '2026-03-01T00:00:00.000Z');
    assert.equal(result.score.totalBooks, 1);
  });

  // The eligible set is the member's own working judgment. It belongs to the
  // workspace, which serves one member only.
  test('carries no eligible set, commitment or budget', async () => {
    const result = await handlers(
      { list: () => Promise.resolve([makeReading()]) },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    const reading = result.readings[0];
    assert.ok(reading);
    assert.ok(!('eligibleTagIds' in reading));
    assert.ok(!('commitment' in reading));
    assert.ok(!('tagBudget' in reading));
  });

  test('leaves out a reading that has claimed no tags', async () => {
    const result = await handlers(
      {
        list: () =>
          Promise.resolve([
            makeReading({ id: 'claimed', scoringTagIds: ['tag-1'] }),
            makeReading({
              id: 'weighing',
              eligibleTagIds: ['tag-1'],
              scoringTagIds: [],
            }),
          ]),
      },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    assert.deepEqual(
      result.readings.map((reading) => reading.id),
      ['claimed'],
    );
    assert.equal(result.score.totalBooks, 1);
  });

  test('scores from the scoring tags, so a tag counts as a tile', async () => {
    const result = await handlers(
      {
        list: () =>
          Promise.resolve([
            makeReading({
              eligibleTagIds: ['tag-1'],
              scoringTagIds: ['tag-1'],
            }),
            makeReading({
              id: 'r2',
              eligibleTagIds: ['tag-2'],
              scoringTagIds: ['tag-2'],
            }),
          ]),
      },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    assert.deepEqual(result.score.tileCounts, { 'tag-1': 1, 'tag-2': 1 });
  });

  test("hides a left member's readings from another member", async () => {
    await rejectsWith('not-found', CHALLENGE_GONE, () =>
      handlers(
        {},
        {
          getMembership: membershipsOf({
            [AUTH.uid]: makeMembership('member'),
            [AUTHOR]: makeMembership('member', 'left', AUTHOR),
          }),
        },
      ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTHOR })),
    );
  });

  test('does not re-check the membership when reading your own', async () => {
    const calls: string[] = [];
    await handlers(
      { list: () => Promise.resolve([]) },
      {
        getMembership: (_challengeId, userId) => {
          calls.push(userId);
          return Promise.resolve(makeMembership('member'));
        },
        get: () => Promise.resolve(makeChallenge()),
      },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    assert.deepEqual(calls, [AUTH.uid]);
  });

  test('logs the missing book ids and rethrows', async () => {
    await assert.rejects(
      handlers(
        { list: () => Promise.resolve([makeReading()]) },
        asRole('member'),
        { getByIds: () => Promise.resolve(new Map()) },
      ).list(
        makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }),
      ),
      (error: unknown) =>
        error instanceof MissingBookError && error.bookIds[0] === BOOK_ID,
    );
  });
});

describe('readingHandlers.leaderboard', () => {
  test('scores every active member, highest first', async () => {
    const rows = await handlers(
      {
        listByChallenge: () =>
          Promise.resolve(
            new Map([
              [
                AUTH.uid,
                [
                  makeReading({
                    eligibleTagIds: ['tag-1'],
                    scoringTagIds: ['tag-1'],
                  }),
                ],
              ],
              [
                AUTHOR,
                [
                  makeReading({
                    id: 'r2',
                    userId: AUTHOR,
                    eligibleTagIds: ['tag-1'],
                    scoringTagIds: ['tag-1'],
                  }),
                  makeReading({
                    id: 'r3',
                    userId: AUTHOR,
                    eligibleTagIds: ['tag-2'],
                    scoringTagIds: ['tag-2'],
                  }),
                ],
              ],
            ]),
          ),
      },
      {
        getMembership: membershipOf(makeMembership('member')),
        listMembers: () =>
          Promise.resolve([
            makeMember('owner'),
            makeMember('member', 'active', AUTHOR),
          ]),
      },
    ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

    assert.deepEqual(
      rows.map((row) => row.userId),
      [AUTHOR, AUTH.uid],
    );
    assert.deepEqual(
      rows.map((row) => row.bookCount),
      [2, 1],
    );
  });

  test('leaves a reading with nothing selected out of bookCount', async () => {
    const rows = await handlers(
      {
        listByChallenge: () =>
          Promise.resolve(
            new Map([
              [
                AUTH.uid,
                [
                  makeReading({
                    eligibleTagIds: ['tag-1'],
                    scoringTagIds: ['tag-1'],
                  }),
                  makeReading({
                    id: 'r2',
                    eligibleTagIds: ['tag-2'],
                    scoringTagIds: [],
                  }),
                ],
              ],
            ]),
          ),
      },
      {
        getMembership: membershipOf(makeMembership('member')),
        listMembers: () => Promise.resolve([makeMember('member')]),
      },
    ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

    assert.deepEqual(
      rows.map((row) => row.bookCount),
      [1],
    );
  });

  test('includes a member with no readings at zero', async () => {
    const rows = await handlers(
      { listByChallenge: () => Promise.resolve(new Map()) },
      {
        getMembership: membershipOf(makeMembership('member')),
        listMembers: () => Promise.resolve([makeMember('member')]),
      },
    ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

    assert.deepEqual(rows, [
      {
        userId: AUTH.uid,
        name: `name-${AUTH.uid}`,
        photoURL: null,
        score: 0,
        bookCount: 0,
      },
    ]);
  });

  test('reads the tag vocabulary once, not once per member', async () => {
    let calls = 0;
    await handlers(
      { listByChallenge: () => Promise.resolve(new Map()) },
      {
        getMembership: membershipOf(makeMembership('member')),
        listMembers: () =>
          Promise.resolve([
            makeMember('member'),
            makeMember('member', 'active', AUTHOR),
          ]),
      },
      {},
      fakeTagRepo(() => calls++),
    ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

    assert.equal(calls, 1);
  });

  test('resolves the engine once, not once per member', async () => {
    const config = countingConfigRepo();
    await handlers(
      { listByChallenge: () => Promise.resolve(new Map()) },
      {
        getMembership: membershipOf(makeMembership('member')),
        listMembers: () =>
          Promise.resolve([
            makeMember('member'),
            makeMember('member', 'active', AUTHOR),
          ]),
      },
      {},
      fakeTagRepo(),
      config.repo,
    ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

    assert.deepEqual(config.calls, [CHALLENGE_ID]);
  });

  for (const status of ['left', 'removed'] as const) {
    test(`leaves a ${status} member off the board`, async () => {
      const rows = await handlers(
        { listByChallenge: () => Promise.resolve(new Map()) },
        {
          getMembership: membershipOf(makeMembership('member')),
          listMembers: () =>
            Promise.resolve([
              makeMember('member'),
              makeMember('member', status, AUTHOR),
            ]),
        },
      ).leaderboard(makeRequest(AUTH, { challengeId: CHALLENGE_ID }));

      assert.deepEqual(
        rows.map((row) => row.userId),
        [AUTH.uid],
      );
    });
  }
});

describe('readingHandlers.create', () => {
  test('passes the challenge, caller and fields through', async () => {
    const calls: unknown[] = [];
    const result = await handlers(
      {
        create: (challengeId, userId, fields) => {
          calls.push([challengeId, userId, fields]);
          return Promise.resolve(READING_ID);
        },
      },
      asRole('member'),
    ).create(
      makeRequest(AUTH, { ...CREATE, eligibleTagIds: ['tag-1', 'tag-2'] }),
    );

    assert.deepEqual(result, { readingId: READING_ID });
    assert.deepEqual(calls, [
      [
        CHALLENGE_ID,
        AUTH.uid,
        {
          bookId: BOOK_ID,
          eligibleTagIds: ['tag-1', 'tag-2'],
          isFreebie: false,
        },
      ],
    ]);
  });

  // The cap bounds the scoring selection, which the `reading_tags_cap` trigger
  // enforces. Creation records eligibility and is not bounded by it.
  test('accepts more eligible tags than the cap', async () => {
    const result = await handlers(
      { create: () => Promise.resolve(READING_ID) },
      {
        getMembership: membershipOf(makeMembership('member')),
        get: () => Promise.resolve(makeChallenge('active', 1)),
      },
    ).create(
      makeRequest(AUTH, { ...CREATE, eligibleTagIds: ['tag-1', 'tag-2'] }),
    );

    assert.deepEqual(result, { readingId: READING_ID });
  });

  test('rejects a duplicate tag', async () => {
    await rejectsWith(
      'invalid-input',
      'A tag list cannot use the same tag twice.',
      () =>
        handlers({}, asRole('member')).create(
          makeRequest(AUTH, {
            ...CREATE,
            eligibleTagIds: ['tag-1', 'tag-1'],
          }),
        ),
    );
  });

  test('lets a freebie exceed the cap', async () => {
    const result = await handlers(
      { create: () => Promise.resolve(READING_ID) },
      asRole('member'),
    ).create(
      makeRequest(AUTH, {
        ...CREATE,
        eligibleTagIds: ['a', 'b', 'c', 'd'],
        isFreebie: true,
      }),
    );

    assert.deepEqual(result, { readingId: READING_ID });
  });

  test('forwards a second freebie as a conflict', async () => {
    const message = 'You already have a freebie reading.';
    await rejectsWith('conflict', message, () =>
      handlers(
        { create: () => Promise.reject(new DomainError('conflict', message)) },
        asRole('member'),
      ).create(makeRequest(AUTH, { ...CREATE, isFreebie: true })),
    );
  });
});

describe('readingHandlers tag-edit rank rules', () => {
  const editsOwn = (role: MemberRole) =>
    handlers(
      {
        get: () => Promise.resolve(makeReading()),
        replaceEligibleTags: () => Promise.resolve(makeReading()),
      },
      asRole(role),
      booksFor(),
    ).replaceEligibleTags(makeRequest(AUTH, EDIT_TAGS));

  for (const role of ['owner', 'admin', 'member'] as const) {
    test(`a ${role} edits their own reading`, async () => {
      await editsOwn(role);
    });
  }

  test('reports an unknown reading as missing', async () => {
    await rejectsWith('not-found', READING_GONE, () =>
      handlers(
        { get: () => Promise.resolve(undefined) },
        asRole('owner'),
        booksFor(),
      ).replaceEligibleTags(makeRequest(AUTH, EDIT_TAGS)),
    );
  });

  /**
   * Rule 18: strictly lower rank only. The diagonal is denied, which is what
   * stops an admin editing another admin.
   */
  const RANKS = ['owner', 'admin', 'member'] as const;
  const ALLOWED: Record<MemberRole, MemberRole[]> = {
    owner: ['admin', 'member'],
    admin: ['member'],
    member: [],
  };

  for (const actorRole of RANKS) {
    for (const authorRole of RANKS) {
      const permitted = ALLOWED[actorRole].includes(authorRole);
      test(`a ${actorRole} ${permitted ? 'edits' : 'cannot edit'} a ${authorRole}'s reading`, async () => {
        const run = () =>
          handlers(
            {
              get: () => Promise.resolve(makeReading({ userId: AUTHOR })),
              replaceEligibleTags: () =>
                Promise.resolve(makeReading({ userId: AUTHOR })),
            },
            {
              getMembership: membershipsOf({
                [AUTH.uid]: makeMembership(actorRole),
                [AUTHOR]: makeMembership(authorRole, 'active', AUTHOR),
              }),
              get: () => Promise.resolve(makeChallenge()),
            },
            booksFor(),
          ).replaceEligibleTags(makeRequest(AUTH, EDIT_TAGS));

        if (permitted) {
          await run();
        } else {
          const error = await rejectsWith('forbidden', DENIED, run);
          assert.equal(error.details.permission, 'reading.write.any');
        }
      });
    }
  }

  for (const status of ['left', 'removed'] as const) {
    test(`reports a ${status} author's reading as missing`, async () => {
      await rejectsWith('not-found', READING_GONE, () =>
        handlers(
          { get: () => Promise.resolve(makeReading({ userId: AUTHOR })) },
          {
            getMembership: membershipsOf({
              [AUTH.uid]: makeMembership('owner'),
              [AUTHOR]: makeMembership('member', status, AUTHOR),
            }),
            get: () => Promise.resolve(makeChallenge()),
          },
          booksFor(),
        ).replaceEligibleTags(makeRequest(AUTH, EDIT_TAGS)),
      );
    });
  }
});

describe('readingHandlers.remove', () => {
  test('deletes your own reading', async () => {
    const calls: unknown[] = [];
    await handlers(
      {
        get: () => Promise.resolve(makeReading()),
        remove: (challengeId, readingId) => {
          calls.push([challengeId, readingId]);
          return Promise.resolve();
        },
      },
      asRole('member'),
    ).remove(makeRequest(AUTH, DELETE));

    assert.deepEqual(calls, [[CHALLENGE_ID, READING_ID]]);
  });

  test("a member cannot delete another member's reading", async () => {
    await rejectsWith('forbidden', DENIED, () =>
      handlers(
        { get: () => Promise.resolve(makeReading({ userId: AUTHOR })) },
        {
          getMembership: membershipsOf({
            [AUTH.uid]: makeMembership('member'),
            [AUTHOR]: makeMembership('member', 'active', AUTHOR),
          }),
          get: () => Promise.resolve(makeChallenge()),
        },
      ).remove(makeRequest(AUTH, DELETE)),
    );
  });

  test('does not validate tags', async () => {
    await handlers(
      {
        get: () =>
          Promise.resolve(
            makeReading({ eligibleTagIds: ['x', 'x'], scoringTagIds: ['x'] }),
          ),
        remove: () => Promise.resolve(),
      },
      asRole('member'),
    ).remove(makeRequest(AUTH, DELETE));
  });
});

describe('reading completion', () => {
  const planned = () => makeReading({ readAt: undefined, scoringTagIds: [] });

  test('a planned book refuses a scoring tag', async () => {
    await assert.rejects(
      handlers(
        { get: () => Promise.resolve(planned()) },
        asRole('member'),
      ).addScoringTag(
        makeRequest(AUTH, {
          challengeId: CHALLENGE_ID,
          readingId: READING_ID,
          tagId: 'tag-1',
        }),
      ),
      (error: DomainError) => {
        assert.equal(error.kind, 'conflict');
        assert.match(error.message, /mark this book as read/i);
        return true;
      },
    );
  });

  test('a planned book takes an empty selection, which clears a claim', async () => {
    let wrote = false;
    const result = await handlers(
      {
        get: () => Promise.resolve(planned()),
        replaceScoringTags: () => {
          wrote = true;
          return Promise.resolve(planned());
        },
      },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).replaceScoringTags(
      makeRequest(AUTH, {
        challengeId: CHALLENGE_ID,
        readingId: READING_ID,
        tagIds: [],
      }),
    );

    assert.ok(wrote);
    assert.deepEqual(result.scoringTagIds, []);
  });

  test('marking a book read lets it claim a tile', async () => {
    const result = await handlers(
      {
        get: () => Promise.resolve(planned()),
        setCompletion: (_c, _r, completed) => {
          assert.equal(completed, true);
          return Promise.resolve(makeReading({ scoringTagIds: [] }));
        },
      },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).setCompletion(
      makeRequest(AUTH, {
        challengeId: CHALLENGE_ID,
        readingId: READING_ID,
        completed: true,
      }),
    );

    assert.equal(result.readAt, '2026-03-01T00:00:00.000Z');
  });

  // Nothing a member chose is dropped for them.
  test('a book that still counts refuses to go back to planned', async () => {
    await assert.rejects(
      handlers(
        {
          get: () => Promise.resolve(makeReading({ scoringTagIds: ['tag-1'] })),
        },
        asRole('member'),
      ).setCompletion(
        makeRequest(AUTH, {
          challengeId: CHALLENGE_ID,
          readingId: READING_ID,
          completed: false,
        }),
      ),
      (error: DomainError) => {
        assert.equal(error.kind, 'conflict');
        assert.match(error.message, /clear its counting tiles/i);
        return true;
      },
    );
  });

  test('a planned book scores nothing even when tags survive on it', async () => {
    const result = await handlers(
      {
        list: () =>
          Promise.resolve([
            makeReading({ readAt: undefined, scoringTagIds: ['tag-1'] }),
          ]),
      },
      asRole('member'),
      { getByIds: () => Promise.resolve(new Map([[BOOK_ID, BOOK]])) },
    ).list(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: AUTH.uid }));

    assert.equal(result.score.totalBooks, 0);
    assert.equal(result.score.score, 0);
  });
});

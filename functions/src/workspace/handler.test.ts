import { test, describe } from 'node:test';
import assert from 'node:assert';
import type { CallableRequest } from 'firebase-functions/v2/https';
import type { Book, BookRepository } from '../books/store.js';
import {
  CHALLENGE_GONE,
  type Challenge,
  type ChallengeRepository,
  type Membership,
} from '../challenges/store.js';
import type { MemberRole, MembershipStatus } from '../challenges/schema.js';
import { DomainError } from '../common/errors.js';
import type { Reading, ReadingRepository } from '../readings/store.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { Tag, TagRepository } from '../tags/store.js';
import { workspaceHandlers } from './handler.js';

const AUTH = { uid: 'user-1', token: {}, rawToken: 'test' };

const CHALLENGE_ID = 'challenge-1';

const BOOK_ID = 'a'.repeat(32);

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

const tagRepo: TagRepository = {
  listByChallenge: () => Promise.resolve(VOCABULARY),
  create: unexpected('create'),
  replaceAll: unexpected('replaceAll'),
  update: unexpected('update'),
  remove: unexpected('remove'),
};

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

const CHALLENGE: Challenge = {
  id: CHALLENGE_ID,
  name: 'Winter',
  status: 'active',
  tagCap: 2,
  createdBy: AUTH.uid,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function makeReading(overrides: Partial<Reading> = {}): Reading {
  return {
    id: 'reading-1',
    userId: AUTH.uid,
    bookId: BOOK_ID,
    eligibleTagIds: ['tag-1', 'tag-2'],
    scoringTagIds: ['tag-1'],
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

const handlers = (
  readings: Partial<ReadingRepository>,
  challenges: Partial<ChallengeRepository> = {},
) =>
  workspaceHandlers(
    fakeReadingRepo(readings),
    bookRepo,
    fakeChallengeRepo({
      get: () => Promise.resolve(CHALLENGE),
      getMembership: () => Promise.resolve(makeMembership()),
      ...challenges,
    }),
    tagRepo,
    configRepo,
  );

describe('workspaceHandlers.get', () => {
  test('returns both tag sets, the cap, the vocabulary and the score', async () => {
    const workspace = await handlers({
      list: () => Promise.resolve([makeReading()]),
    }).get(makeRequest(AUTH));

    assert.equal(workspace.challengeId, CHALLENGE_ID);
    assert.equal(workspace.tagCap, 2);
    assert.deepEqual(workspace.tags, [
      { id: 'tag-1', name: 'One' },
      { id: 'tag-2', name: 'Two' },
      { id: 'tag-3', name: 'Three' },
    ]);
    assert.equal(workspace.freebieReadingId, null);
    assert.deepEqual(workspace.readings[0]?.eligibleTagIds, ['tag-1', 'tag-2']);
    assert.deepEqual(workspace.readings[0]?.scoringTagIds, ['tag-1']);
    assert.equal(workspace.readings[0]?.commitment, 'partial');
    assert.equal(workspace.readings[0]?.tagBudget, 2);
    assert.equal(workspace.readings[0]?.book.title, 'Piranesi');
    assert.ok(workspace.score.score > 0);
  });

  // The client parses the response and requires `name`, so shipping a `tags`
  // row's `label` fails every load of the page rather than one field on it.
  test('names a vocabulary row `name`, never the stored `label`', async () => {
    const workspace = await handlers({
      list: () => Promise.resolve([makeReading()]),
    }).get(makeRequest(AUTH));

    for (const tag of workspace.tags) {
      assert.equal(typeof tag.name, 'string');
      assert.ok(!('label' in tag));
    }
  });

  test('reads the caller own collection and takes no user id', async () => {
    const asked: string[] = [];

    await handlers({
      list: (_challengeId, userId) => {
        asked.push(userId);
        return Promise.resolve([]);
      },
    }).get(makeRequest(AUTH, { challengeId: CHALLENGE_ID, userId: 'user-2' }));

    assert.deepEqual(asked, [AUTH.uid]);
  });

  test('names the freebie reading', async () => {
    const workspace = await handlers({
      list: () =>
        Promise.resolve([
          makeReading({ id: 'reading-2', isFreebie: true, scoringTagIds: [] }),
        ]),
    }).get(makeRequest(AUTH));

    assert.equal(workspace.freebieReadingId, 'reading-2');
    assert.equal(workspace.readings[0]?.commitment, 'candidate');
  });

  test('scores a candidate as nothing', async () => {
    const workspace = await handlers({
      list: () => Promise.resolve([makeReading({ scoringTagIds: [] })]),
    }).get(makeRequest(AUTH));

    assert.equal(workspace.score.score, 0);
    assert.equal(workspace.score.totalBooks, 0);
  });

  test('reports a non-member as a missing challenge', async () => {
    await assert.rejects(
      handlers({}, { getMembership: () => Promise.resolve(undefined) }).get(
        makeRequest(AUTH),
      ),
      (error: unknown) => {
        assert.ok(error instanceof DomainError);
        assert.equal(error.kind, 'not-found');
        assert.equal(error.message, CHALLENGE_GONE);
        return true;
      },
    );
  });

  test('refuses an unauthenticated caller', async () => {
    await assert.rejects(handlers({}).get(makeRequest(undefined)), /signed in/);
  });
});

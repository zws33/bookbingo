import { test, describe, beforeAll, beforeEach, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import pg from 'pg';
import { DomainError } from '../common/errors.js';
import {
  connectTestDatabase,
  requireTestDatabaseUrl,
  type TestDatabase,
} from '../testing/db.js';
import {
  seedBook,
  seedChallenge,
  seedMembership,
  seedTag,
  seedUser,
} from '../testing/factories.js';
import { readingRepository } from './store.js';

const ABSENT_ID = '00000000-0000-0000-0000-000000000000';

const rejectsWith = (kind: string) => (error: unknown) => {
  assert.ok(
    error instanceof DomainError,
    `expected a DomainError, got ${String(error)}`,
  );
  assert.equal(error.kind, kind);
  return true;
};

describe('readingRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => readingRepository(testDb.db);

  async function challenge() {
    const pool = testDb.db;
    const userId = await seedUser(pool, { name: 'Ada' });
    const challengeId = await seedChallenge(pool, { createdBy: userId });
    await seedMembership(pool, { challengeId, userId, role: 'owner' });
    const bookId = await seedBook(pool);
    return { pool, userId, challengeId, bookId };
  }

  describe('create', () => {
    test('stores the reading with its tags', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const first = await seedTag(pool, { challengeId, label: 'Debut' });
      const second = await seedTag(pool, { challengeId, label: 'Translated' });

      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [first, second],
        isFreebie: false,
      });

      const [reading] = await repository().list(challengeId, userId);
      assert.equal(reading?.id, readingId);
      assert.equal(reading?.userId, userId);
      assert.equal(reading?.bookId, bookId);
      assert.deepEqual(reading?.eligibleTagIds.sort(), [first, second].sort());
      assert.deepEqual(
        reading?.scoringTagIds,
        [],
        'creation records eligibility only; nothing is selected yet',
      );
      assert.equal(reading?.isFreebie, false);
      assert.equal(
        reading?.readAt,
        undefined,
        'a new book is planned; marking it read is a separate act',
      );
      assert.ok(reading?.createdAt instanceof Date);
      assert.equal(reading?.updatedAt, undefined);
    });

    test('refuses a second reading for the same book', async () => {
      const { userId, challengeId, bookId } = await challenge();
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await assert.rejects(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
        rejectsWith('conflict'),
      );
    });

    test('allows the same book for another member of the challenge', async () => {
      const { pool, challengeId, bookId, userId } = await challenge();
      const other = await seedUser(pool, { name: 'Grace' });
      await seedMembership(pool, { challengeId, userId: other });
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await repository().create(challengeId, other, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      assert.equal((await repository().list(challengeId, other)).length, 1);
    });

    test('stores a freebie with no tags', async () => {
      const { userId, challengeId, bookId } = await challenge();

      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });

      const [reading] = await repository().list(challengeId, userId);
      assert.deepEqual(reading?.eligibleTagIds, []);
      assert.equal(reading?.isFreebie, true);
    });

    test('refuses a second freebie for the same member', async () => {
      const { userId, challengeId, bookId } = await challenge();
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });
      const other = await seedBook(testDb.db);

      await assert.rejects(
        repository().create(challengeId, userId, {
          bookId: other,
          eligibleTagIds: [],
          isFreebie: true,
        }),
        rejectsWith('conflict'),
      );
    });

    test('allows a freebie in each of two challenges', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: second, userId });

      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });
      await repository().create(second, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });

      assert.equal((await repository().list(second, userId)).length, 1);
    });

    test('refuses a book that is not in the catalog', async () => {
      const { userId, challengeId } = await challenge();

      await assert.rejects(
        repository().create(challengeId, userId, {
          bookId: 'f'.repeat(32),
          eligibleTagIds: [],
          isFreebie: false,
        }),
        rejectsWith('not-found'),
      );
    });

    test('refuses a reading for someone who was never a member', async () => {
      const { pool, challengeId, bookId } = await challenge();
      const stranger = await seedUser(pool);

      await assert.rejects(
        repository().create(challengeId, stranger, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
        rejectsWith('not-found'),
      );
    });

    test('refuses a tag from another challenge’s vocabulary', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const other = await seedChallenge(pool, { createdBy: userId });
      const theirTag = await seedTag(pool, { challengeId: other });

      await assert.rejects(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [theirTag],
          isFreebie: false,
        }),
        rejectsWith('invalid-input'),
      );

      assert.deepEqual(await repository().list(challengeId, userId), []);
    });

    test('names the challenge, not a reading, for a malformed challenge id', async () => {
      const { bookId, userId } = await challenge();

      await assert.rejects(
        repository().create('not-a-uuid', userId, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
        {
          kind: 'not-found',
          message: 'You are not a member of that challenge.',
        },
      );
    });

    test('writes no reading when a tag is rejected', async () => {
      const { userId, challengeId, bookId } = await challenge();

      await assert.rejects(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [ABSENT_ID],
          isFreebie: false,
        }),
        rejectsWith('invalid-input'),
      );

      assert.equal(
        (await testDb.db.query('select 1 from readings')).rowCount,
        0,
      );
    });
  });

  describe('list', () => {
    test('returns one member’s readings, most recently read first', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const older = await seedBook(pool);
      await pool.query(
        `insert into readings (challenge_id, user_id, book_id, read_at)
         values ($1, $2, $3, now() - interval '2 days')`,
        [challengeId, userId, older],
      );
      await pool.query(
        `insert into readings (challenge_id, user_id, book_id, read_at)
         values ($1, $2, $3, now())`,
        [challengeId, userId, bookId],
      );

      assert.deepEqual(
        (await repository().list(challengeId, userId)).map((r) => r.bookId),
        [bookId, older],
      );
    });

    // `read_at desc nulls last`: what the member has read leads the list and
    // what they have only planned trails it.
    test('puts planned readings after the ones that have been read', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const read = await seedBook(pool);
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });
      await pool.query(
        `insert into readings (challenge_id, user_id, book_id, read_at)
         values ($1, $2, $3, now() - interval '2 days')`,
        [challengeId, userId, read],
      );

      assert.deepEqual(
        (await repository().list(challengeId, userId)).map((r) => r.bookId),
        [read, bookId],
      );
    });

    test('marks a reading read and returns it to planned', async () => {
      const { userId, challengeId, bookId } = await challenge();
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const read = await repository().setCompletion(
        challengeId,
        readingId,
        true,
      );
      assert.ok(read.readAt instanceof Date);

      const planned = await repository().setCompletion(
        challengeId,
        readingId,
        false,
      );
      assert.equal(planned.readAt, undefined);
    });

    test('excludes another member’s readings', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const other = await seedUser(pool);
      await seedMembership(pool, { challengeId, userId: other });
      await repository().create(challengeId, other, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      assert.deepEqual(await repository().list(challengeId, userId), []);
    });

    test('excludes the same member’s readings in another challenge', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: second, userId });
      await repository().create(second, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      assert.deepEqual(await repository().list(challengeId, userId), []);
    });

    test('is empty for a malformed challenge id', async () => {
      assert.deepEqual(await repository().list('not-a-uuid', 'nobody'), []);
    });
  });

  describe('listByChallenge', () => {
    test('groups readings by member', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedUser(pool);
      await seedMembership(pool, { challengeId, userId: second });
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });
      await repository().create(challengeId, second, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const byUser = await repository().listByChallenge(challengeId);

      assert.deepEqual([...byUser.keys()].sort(), [userId, second].sort());
      assert.equal(byUser.get(userId)?.length, 1);
    });

    test('omits the readings of a member who left', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const departed = await seedUser(pool);
      await seedMembership(pool, {
        challengeId,
        userId: departed,
        status: 'left',
      });
      await repository().create(challengeId, departed, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const byUser = await repository().listByChallenge(challengeId);

      assert.deepEqual([...byUser.keys()], [userId]);
    });

    test('omits the readings of a removed member', async () => {
      const { pool, challengeId, bookId } = await challenge();
      const removed = await seedUser(pool);
      await seedMembership(pool, {
        challengeId,
        userId: removed,
        status: 'removed',
      });
      await repository().create(challengeId, removed, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      assert.equal((await repository().listByChallenge(challengeId)).size, 0);
    });

    test('carries the tags of each reading', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      const byUser = await repository().listByChallenge(challengeId);

      assert.deepEqual(byUser.get(userId)?.[0]?.eligibleTagIds, [tagId]);
    });
  });

  describe('get', () => {
    test('returns the reading and its author, for the guard to authorize', async () => {
      const { userId, challengeId, bookId } = await challenge();
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const reading = await repository().get(challengeId, readingId);

      assert.equal(reading?.id, readingId);
      assert.equal(reading?.userId, userId);
    });

    test('returns undefined for a reading in another challenge', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: second, userId });
      const readingId = await repository().create(second, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      assert.equal(await repository().get(challengeId, readingId), undefined);
    });

    test('returns undefined for an id no reading has', async () => {
      const { challengeId } = await challenge();
      assert.equal(await repository().get(challengeId, ABSENT_ID), undefined);
    });
  });

  describe('addEligibleTag', () => {
    test('adds a tag without selecting it for scoring', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const reading = await repository().addEligibleTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.eligibleTagIds, [tagId]);
      assert.deepEqual(reading.scoringTagIds, []);
      assert.ok(reading.updatedAt instanceof Date);
    });

    test('is idempotent', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      const reading = await repository().addEligibleTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.eligibleTagIds, [tagId]);
    });

    test('keeps a selection when the tag is already scoring', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tagId);

      const reading = await repository().addEligibleTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.scoringTagIds, [tagId]);
    });

    test('refuses a tag from another challenge', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const other = await seedChallenge(pool, { createdBy: userId });
      const theirTag = await seedTag(pool, { challengeId: other });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await assert.rejects(
        repository().addEligibleTag(challengeId, readingId, theirTag),
        rejectsWith('invalid-input'),
      );
    });

    test('refuses to reach a reading in another challenge', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: second, userId });
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(second, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await assert.rejects(
        repository().addEligibleTag(challengeId, readingId, tagId),
        rejectsWith('not-found'),
      );
    });

    test('rejects a reading that is gone', async () => {
      const { pool, challengeId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });

      await assert.rejects(
        repository().addEligibleTag(challengeId, ABSENT_ID, tagId),
        rejectsWith('not-found'),
      );
    });
  });

  describe('removeEligibleTag', () => {
    test('takes the scoring selection with it', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tagId);

      const reading = await repository().removeEligibleTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.eligibleTagIds, []);
      assert.deepEqual(reading.scoringTagIds, []);
    });

    test('is silent about a tag the reading never had', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const reading = await repository().removeEligibleTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.eligibleTagIds, []);
    });
  });

  describe('replaceEligibleTags', () => {
    test('keeps the selection on a tag that survives the replacement', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const kept = await seedTag(pool, { challengeId, label: 'Kept' });
      const dropped = await seedTag(pool, { challengeId, label: 'Dropped' });
      const added = await seedTag(pool, { challengeId, label: 'Added' });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [kept, dropped],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, kept);
      await repository().addScoringTag(challengeId, readingId, dropped);

      const reading = await repository().replaceEligibleTags(
        challengeId,
        readingId,
        [kept, added],
      );

      assert.deepEqual(reading.eligibleTagIds.sort(), [added, kept].sort());
      assert.deepEqual(
        reading.scoringTagIds,
        [kept],
        'the survivor keeps its flag; the departing tag takes its own',
      );
    });

    test('clears every tag when given none', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      const reading = await repository().replaceEligibleTags(
        challengeId,
        readingId,
        [],
      );

      assert.deepEqual(reading.eligibleTagIds, []);
    });

    test('leaves the tags alone when one of them is rejected', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      await assert.rejects(
        repository().replaceEligibleTags(challengeId, readingId, [ABSENT_ID]),
        rejectsWith('invalid-input'),
      );

      assert.deepEqual(
        (await repository().get(challengeId, readingId))?.eligibleTagIds,
        [tagId],
      );
    });
  });

  describe('addScoringTag', () => {
    test('selects a tag the reading already holds', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      const reading = await repository().addScoringTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.scoringTagIds, [tagId]);
      assert.deepEqual(reading.eligibleTagIds, [tagId]);
    });

    test('refuses a tag that is not on the reading', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await assert.rejects(
        repository().addScoringTag(challengeId, readingId, tagId),
        rejectsWith('invalid-input'),
      );
    });

    test('is idempotent on a tag already selected', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tagId);

      const reading = await repository().addScoringTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.scoringTagIds, [tagId]);
    });

    test('refuses a selection past the challenge tag cap', async () => {
      const { pool, userId } = await challenge();
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap: 2,
      });
      await seedMembership(pool, { challengeId, userId });
      const bookId = await seedBook(pool);
      const tags = [
        await seedTag(pool, { challengeId, label: 'One' }),
        await seedTag(pool, { challengeId, label: 'Two' }),
        await seedTag(pool, { challengeId, label: 'Three' }),
      ];
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: tags,
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tags[0]!);
      await repository().addScoringTag(challengeId, readingId, tags[1]!);

      await assert.rejects(
        repository().addScoringTag(challengeId, readingId, tags[2]!),
        rejectsWith('conflict'),
      );
    });

    test('exempts a freebie from the cap', async () => {
      const { pool, userId } = await challenge();
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap: 1,
      });
      await seedMembership(pool, { challengeId, userId });
      const bookId = await seedBook(pool);
      const tags = [
        await seedTag(pool, { challengeId, label: 'One' }),
        await seedTag(pool, { challengeId, label: 'Two' }),
      ];
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: tags,
        isFreebie: true,
      });

      await repository().addScoringTag(challengeId, readingId, tags[0]!);
      const reading = await repository().addScoringTag(
        challengeId,
        readingId,
        tags[1]!,
      );

      assert.equal(reading.scoringTagIds.length, 2);
    });

    /**
     * Without `for update` on the reading both transactions read the same
     * count and both commit, leaving the reading over cap.
     */
    test('serializes two concurrent selections at the cap', async () => {
      const { pool, userId } = await challenge();
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap: 2,
      });
      await seedMembership(pool, { challengeId, userId });
      const bookId = await seedBook(pool);
      const tags = [
        await seedTag(pool, { challengeId, label: 'One' }),
        await seedTag(pool, { challengeId, label: 'Two' }),
        await seedTag(pool, { challengeId, label: 'Three' }),
      ];
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: tags,
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tags[0]!);

      const select = (client: pg.Client, tagId: string) =>
        client.query(
          `update reading_tags set is_scoring = true
            where reading_id = $1 and tag_id = $2`,
          [readingId, tagId],
        );

      const url = requireTestDatabaseUrl();
      const a = new pg.Client({ connectionString: url, ssl: false });
      const b = new pg.Client({ connectionString: url, ssl: false });
      await a.connect();
      await b.connect();
      try {
        await a.query('begin');
        await b.query('begin');
        await select(a, tags[1]!);

        // Blocks on the row lock a holds until a commits, then recounts.
        const blocked = select(b, tags[2]!);
        await a.query('commit');

        await assert.rejects(blocked, { code: '23514' });
        await b.query('rollback');
      } finally {
        await a.end();
        await b.end();
      }

      const reading = await repository().get(challengeId, readingId);
      assert.equal(reading?.scoringTagIds.length, 2);
    });
  });

  describe('removeScoringTag', () => {
    test('deselects without dropping eligibility', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, tagId);

      const reading = await repository().removeScoringTag(
        challengeId,
        readingId,
        tagId,
      );

      assert.deepEqual(reading.scoringTagIds, []);
      assert.deepEqual(reading.eligibleTagIds, [tagId]);
    });
  });

  describe('replaceScoringTags', () => {
    test('sets the selection to exactly the tags given', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const first = await seedTag(pool, { challengeId, label: 'One' });
      const second = await seedTag(pool, { challengeId, label: 'Two' });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [first, second],
        isFreebie: false,
      });
      await repository().addScoringTag(challengeId, readingId, first);

      const reading = await repository().replaceScoringTags(
        challengeId,
        readingId,
        [second],
      );

      assert.deepEqual(reading.scoringTagIds, [second]);
      assert.deepEqual(reading.eligibleTagIds.sort(), [first, second].sort());
    });

    test('refuses a tag that is not eligible on the reading', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const held = await seedTag(pool, { challengeId, label: 'Held' });
      const absent = await seedTag(pool, { challengeId, label: 'Absent' });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [held],
        isFreebie: false,
      });

      await assert.rejects(
        repository().replaceScoringTags(challengeId, readingId, [absent]),
        rejectsWith('invalid-input'),
      );
    });
  });

  describe('moveFreebie', () => {
    test('moves the flag between two readings in one call', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const other = await seedBook(pool);
      const from = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });
      const to = await repository().create(challengeId, userId, {
        bookId: other,
        eligibleTagIds: [],
        isFreebie: false,
      });

      const reading = await repository().moveFreebie(challengeId, userId, to);

      assert.equal(reading?.id, to);
      assert.equal(reading?.isFreebie, true);
      assert.equal(
        (await repository().get(challengeId, from))?.isFreebie,
        false,
      );
    });

    test('clears the freebie when given no reading', async () => {
      const { userId, challengeId, bookId } = await challenge();
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });

      assert.equal(
        await repository().moveFreebie(challengeId, userId, null),
        undefined,
      );
      assert.equal(
        (await repository().get(challengeId, readingId))?.isFreebie,
        false,
      );
    });

    test('refuses to clear a freebie whose selection exceeds the cap', async () => {
      const { pool, userId } = await challenge();
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap: 1,
      });
      await seedMembership(pool, { challengeId, userId });
      const bookId = await seedBook(pool);
      const tags = [
        await seedTag(pool, { challengeId, label: 'One' }),
        await seedTag(pool, { challengeId, label: 'Two' }),
      ];
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: tags,
        isFreebie: true,
      });
      await repository().replaceScoringTags(challengeId, readingId, tags);

      await assert.rejects(
        repository().moveFreebie(challengeId, userId, null),
        rejectsWith('conflict'),
      );
    });
  });

  describe('applyPlan', () => {
    /** Two readings over a vocabulary wide enough that both can score. */
    async function collection(tagCap = 1) {
      const pool = testDb.db;
      const userId = await seedUser(pool, { name: 'Ada' });
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap,
      });
      await seedMembership(pool, { challengeId, userId, role: 'owner' });
      const tags = [
        await seedTag(pool, { challengeId, label: 'One' }),
        await seedTag(pool, { challengeId, label: 'Two' }),
      ];
      const first = await repository().create(challengeId, userId, {
        bookId: await seedBook(pool),
        eligibleTagIds: tags,
        isFreebie: false,
      });
      const second = await repository().create(challengeId, userId, {
        bookId: await seedBook(pool),
        eligibleTagIds: tags,
        isFreebie: false,
      });
      return { pool, userId, challengeId, tags, first, second };
    }

    test('writes a selection per reading and moves the freebie', async () => {
      const { userId, challengeId, tags, first, second } = await collection();
      const [one, two] = tags as [string, string];

      await repository().applyPlan(
        challengeId,
        userId,
        [
          { readingId: first, scoringTagIds: [one, two] },
          { readingId: second, scoringTagIds: [two] },
        ],
        first,
      );

      const plan = await repository().get(challengeId, first);
      assert.equal(plan?.isFreebie, true);
      assert.deepEqual(plan?.scoringTagIds.sort(), [one, two].sort());
      assert.deepEqual(
        (await repository().get(challengeId, second))?.scoringTagIds,
        [two],
      );
    });

    // The book losing the freebie is over the cap until the plan brings it
    // down, and the book gaining it goes over once it has the flag. Clearing
    // the flag first trips `readings_freebie_cap` before either write lands.
    test('swaps the freebie between two books that are both over the cap', async () => {
      const { userId, challengeId, tags, first, second } = await collection();
      const [one, two] = tags as [string, string];
      await repository().applyPlan(
        challengeId,
        userId,
        [{ readingId: first, scoringTagIds: [one, two] }],
        first,
      );

      await repository().applyPlan(
        challengeId,
        userId,
        [
          { readingId: first, scoringTagIds: [one] },
          { readingId: second, scoringTagIds: [one, two] },
        ],
        second,
      );

      const loser = await repository().get(challengeId, first);
      const winner = await repository().get(challengeId, second);
      assert.equal(loser?.isFreebie, false);
      assert.deepEqual(loser?.scoringTagIds, [one]);
      assert.equal(winner?.isFreebie, true);
      assert.deepEqual(winner?.scoringTagIds.sort(), [one, two].sort());
    });

    test('keeps a freebie that stays put and is still over the cap', async () => {
      const { userId, challengeId, tags, first, second } = await collection();
      const [one, two] = tags as [string, string];
      await repository().applyPlan(
        challengeId,
        userId,
        [{ readingId: first, scoringTagIds: [one, two] }],
        first,
      );

      await repository().applyPlan(
        challengeId,
        userId,
        [
          { readingId: first, scoringTagIds: [one, two] },
          { readingId: second, scoringTagIds: [one] },
        ],
        first,
      );

      const held = await repository().get(challengeId, first);
      assert.equal(held?.isFreebie, true);
      assert.deepEqual(held?.scoringTagIds.sort(), [one, two].sort());
    });

    test('clears a selection the plan leaves out of a reading it names', async () => {
      const { userId, challengeId, tags, first } = await collection();
      const [one] = tags as [string, string];
      await repository().replaceScoringTags(challengeId, first, [one]);

      await repository().applyPlan(
        challengeId,
        userId,
        [{ readingId: first, scoringTagIds: [] }],
        null,
      );

      assert.deepEqual(
        (await repository().get(challengeId, first))?.scoringTagIds,
        [],
      );
    });

    test('clears the previous freebie when the plan names none', async () => {
      const { userId, challengeId, first } = await collection();
      await repository().moveFreebie(challengeId, userId, first);

      await repository().applyPlan(challengeId, userId, [], null);

      assert.equal(
        (await repository().get(challengeId, first))?.isFreebie,
        false,
      );
    });

    test('rolls the whole plan back when one reading exceeds the cap', async () => {
      const { userId, challengeId, tags, first, second } = await collection();
      const [one, two] = tags as [string, string];

      await assert.rejects(
        repository().applyPlan(
          challengeId,
          userId,
          [
            { readingId: first, scoringTagIds: [one] },
            { readingId: second, scoringTagIds: [one, two] },
          ],
          null,
        ),
        rejectsWith('conflict'),
      );

      assert.deepEqual(
        (await repository().get(challengeId, first))?.scoringTagIds,
        [],
        'the entry that would have succeeded is undone with the one that failed',
      );
    });

    test('exempts the reading it names as the freebie from the cap', async () => {
      const { userId, challengeId, tags, first } = await collection();

      await repository().applyPlan(
        challengeId,
        userId,
        [{ readingId: first, scoringTagIds: tags }],
        first,
      );

      assert.deepEqual(
        (await repository().get(challengeId, first))?.scoringTagIds.sort(),
        [...tags].sort(),
      );
    });

    test('rejects a tag the reading does not hold', async () => {
      const { pool, userId, challengeId, first } = await collection();
      const unheld = await seedTag(pool, { challengeId, label: 'Three' });
      const { rows } = await pool.query<{ held: number }>(
        'select count(*)::int as held from reading_tags where reading_id = $1',
        [first],
      );

      await assert.rejects(
        repository().applyPlan(
          challengeId,
          userId,
          [{ readingId: first, scoringTagIds: [unheld] }],
          null,
        ),
        rejectsWith('invalid-input'),
      );

      const after = await pool.query<{ held: number }>(
        'select count(*)::int as held from reading_tags where reading_id = $1',
        [first],
      );
      assert.equal(after.rows[0]?.held, rows[0]?.held);
    });

    test('reports a reading from another challenge as missing', async () => {
      const { userId, challengeId } = await collection();
      const other = await seedChallenge(testDb.db, { createdBy: userId });
      await seedMembership(testDb.db, { challengeId: other, userId });
      const stranger = await repository().create(other, userId, {
        bookId: await seedBook(testDb.db),
        eligibleTagIds: [],
        isFreebie: false,
      });

      await assert.rejects(
        repository().applyPlan(
          challengeId,
          userId,
          [{ readingId: stranger, scoringTagIds: [] }],
          null,
        ),
        rejectsWith('not-found'),
      );
    });
  });

  describe('remove', () => {
    test('deletes the reading and its tag rows', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      await repository().remove(challengeId, readingId);

      assert.deepEqual(await repository().list(challengeId, userId), []);
      assert.equal(
        (await pool.query('select 1 from reading_tags')).rowCount,
        0,
      );
      assert.equal((await pool.query('select 1 from tags')).rowCount, 1);
    });

    test('refuses to reach a reading in another challenge, tags intact', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: second, userId });
      const tagId = await seedTag(pool, { challengeId: second });
      const readingId = await repository().create(second, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      await assert.rejects(
        repository().remove(challengeId, readingId),
        rejectsWith('not-found'),
      );

      // The tag rows matter: `remove` deletes them before it learns the reading
      // is out of scope, so only the rollback keeps them.
      assert.deepEqual(
        (await repository().get(second, readingId))?.eligibleTagIds,
        [tagId],
      );
    });

    test('rejects a reading that is already gone', async () => {
      const { challengeId } = await challenge();
      await assert.rejects(
        repository().remove(challengeId, ABSENT_ID),
        rejectsWith('not-found'),
      );
    });
  });
});

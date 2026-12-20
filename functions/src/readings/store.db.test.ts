import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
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
  expect(error, `expected a DomainError, got ${String(error)}`).toBeInstanceOf(
    DomainError,
  );
  expect(error).toMatchObject({ kind });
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
      expect(reading?.id).toBe(readingId);
      expect(reading?.userId).toBe(userId);
      expect(reading?.bookId).toBe(bookId);
      expect(reading?.eligibleTagIds.sort()).toStrictEqual(
        [first, second].sort(),
      );
      expect(
        reading?.scoringTagIds,
        'creation records eligibility only; nothing is selected yet',
      ).toStrictEqual([]);
      expect(reading?.isFreebie).toBe(false);
      expect(
        reading?.readAt,
        'a new book is planned; marking it read is a separate act',
      ).toBeUndefined();
      expect(reading?.createdAt).toBeInstanceOf(Date);
      expect(reading?.updatedAt).toBeUndefined();
    });

    test('refuses a second reading for the same book', async () => {
      const { userId, challengeId, bookId } = await challenge();
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await expect(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
      ).rejects.toSatisfy(rejectsWith('conflict'));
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

      expect((await repository().list(challengeId, other)).length).toBe(1);
    });

    test('stores a freebie with no tags', async () => {
      const { userId, challengeId, bookId } = await challenge();

      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });

      const [reading] = await repository().list(challengeId, userId);
      expect(reading?.eligibleTagIds).toStrictEqual([]);
      expect(reading?.isFreebie).toBe(true);
    });

    test('refuses a second freebie for the same member', async () => {
      const { userId, challengeId, bookId } = await challenge();
      await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: true,
      });
      const other = await seedBook(testDb.db);

      await expect(
        repository().create(challengeId, userId, {
          bookId: other,
          eligibleTagIds: [],
          isFreebie: true,
        }),
      ).rejects.toSatisfy(rejectsWith('conflict'));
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

      expect((await repository().list(second, userId)).length).toBe(1);
    });

    test('refuses a book that is not in the catalog', async () => {
      const { userId, challengeId } = await challenge();

      await expect(
        repository().create(challengeId, userId, {
          bookId: 'f'.repeat(32),
          eligibleTagIds: [],
          isFreebie: false,
        }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('refuses a reading for someone who was never a member', async () => {
      const { pool, challengeId, bookId } = await challenge();
      const stranger = await seedUser(pool);

      await expect(
        repository().create(challengeId, stranger, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('refuses a tag from another challenge’s vocabulary', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const other = await seedChallenge(pool, { createdBy: userId });
      const theirTag = await seedTag(pool, { challengeId: other });

      await expect(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [theirTag],
          isFreebie: false,
        }),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));

      expect(await repository().list(challengeId, userId)).toStrictEqual([]);
    });

    test('names the challenge, not a reading, for a malformed challenge id', async () => {
      const { bookId, userId } = await challenge();

      await expect(
        repository().create('not-a-uuid', userId, {
          bookId,
          eligibleTagIds: [],
          isFreebie: false,
        }),
      ).rejects.toMatchObject({
        kind: 'not-found',
        message: 'You are not a member of that challenge.',
      });
    });

    test('writes no reading when a tag is rejected', async () => {
      const { userId, challengeId, bookId } = await challenge();

      await expect(
        repository().create(challengeId, userId, {
          bookId,
          eligibleTagIds: [ABSENT_ID],
          isFreebie: false,
        }),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));

      expect((await testDb.db.query('select 1 from readings')).rowCount).toBe(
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

      expect(
        (await repository().list(challengeId, userId)).map((r) => r.bookId),
      ).toStrictEqual([bookId, older]);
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

      expect(
        (await repository().list(challengeId, userId)).map((r) => r.bookId),
      ).toStrictEqual([read, bookId]);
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
      expect(read.readAt).toBeInstanceOf(Date);

      const planned = await repository().setCompletion(
        challengeId,
        readingId,
        false,
      );
      expect(planned.readAt).toBeUndefined();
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

      expect(await repository().list(challengeId, userId)).toStrictEqual([]);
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

      expect(await repository().list(challengeId, userId)).toStrictEqual([]);
    });

    test('is empty for a malformed challenge id', async () => {
      expect(await repository().list('not-a-uuid', 'nobody')).toStrictEqual([]);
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

      expect([...byUser.keys()].sort()).toStrictEqual([userId, second].sort());
      expect(byUser.get(userId)?.length).toBe(1);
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

      expect([...byUser.keys()]).toStrictEqual([userId]);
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

      expect((await repository().listByChallenge(challengeId)).size).toBe(0);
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

      expect(byUser.get(userId)?.[0]?.eligibleTagIds).toStrictEqual([tagId]);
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

      expect(reading?.id).toBe(readingId);
      expect(reading?.userId).toBe(userId);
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

      expect(await repository().get(challengeId, readingId)).toBeUndefined();
    });

    test('returns undefined for an id no reading has', async () => {
      const { challengeId } = await challenge();
      expect(await repository().get(challengeId, ABSENT_ID)).toBeUndefined();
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

      expect(reading.eligibleTagIds).toStrictEqual([tagId]);
      expect(reading.scoringTagIds).toStrictEqual([]);
      expect(reading.updatedAt).toBeInstanceOf(Date);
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

      expect(reading.eligibleTagIds).toStrictEqual([tagId]);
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

      expect(reading.scoringTagIds).toStrictEqual([tagId]);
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

      await expect(
        repository().addEligibleTag(challengeId, readingId, theirTag),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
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

      await expect(
        repository().addEligibleTag(challengeId, readingId, tagId),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('rejects a reading that is gone', async () => {
      const { pool, challengeId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });

      await expect(
        repository().addEligibleTag(challengeId, ABSENT_ID, tagId),
      ).rejects.toSatisfy(rejectsWith('not-found'));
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

      expect(reading.eligibleTagIds).toStrictEqual([]);
      expect(reading.scoringTagIds).toStrictEqual([]);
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

      expect(reading.eligibleTagIds).toStrictEqual([]);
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

      expect(reading.eligibleTagIds.sort()).toStrictEqual([added, kept].sort());
      expect(
        reading.scoringTagIds,
        'the survivor keeps its flag; the departing tag takes its own',
      ).toStrictEqual([kept]);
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

      expect(reading.eligibleTagIds).toStrictEqual([]);
    });

    test('leaves the tags alone when one of them is rejected', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [tagId],
        isFreebie: false,
      });

      await expect(
        repository().replaceEligibleTags(challengeId, readingId, [ABSENT_ID]),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));

      expect(
        (await repository().get(challengeId, readingId))?.eligibleTagIds,
      ).toStrictEqual([tagId]);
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

      expect(reading.scoringTagIds).toStrictEqual([tagId]);
      expect(reading.eligibleTagIds).toStrictEqual([tagId]);
    });

    test('refuses a tag that is not on the reading', async () => {
      const { pool, userId, challengeId, bookId } = await challenge();
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await repository().create(challengeId, userId, {
        bookId,
        eligibleTagIds: [],
        isFreebie: false,
      });

      await expect(
        repository().addScoringTag(challengeId, readingId, tagId),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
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

      expect(reading.scoringTagIds).toStrictEqual([tagId]);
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

      await expect(
        repository().addScoringTag(challengeId, readingId, tags[2]!),
      ).rejects.toSatisfy(rejectsWith('conflict'));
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

      expect(reading.scoringTagIds.length).toBe(2);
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

        await expect(blocked).rejects.toMatchObject({ code: '23514' });
        await b.query('rollback');
      } finally {
        await a.end();
        await b.end();
      }

      const reading = await repository().get(challengeId, readingId);
      expect(reading?.scoringTagIds.length).toBe(2);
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

      expect(reading.scoringTagIds).toStrictEqual([]);
      expect(reading.eligibleTagIds).toStrictEqual([tagId]);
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

      expect(reading.scoringTagIds).toStrictEqual([second]);
      expect(reading.eligibleTagIds.sort()).toStrictEqual(
        [first, second].sort(),
      );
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

      await expect(
        repository().replaceScoringTags(challengeId, readingId, [absent]),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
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

      expect(reading?.id).toBe(to);
      expect(reading?.isFreebie).toBe(true);
      expect((await repository().get(challengeId, from))?.isFreebie).toBe(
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

      expect(
        await repository().moveFreebie(challengeId, userId, null),
      ).toBeUndefined();
      expect((await repository().get(challengeId, readingId))?.isFreebie).toBe(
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

      await expect(
        repository().moveFreebie(challengeId, userId, null),
      ).rejects.toSatisfy(rejectsWith('conflict'));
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
      expect(plan?.isFreebie).toBe(true);
      expect(plan?.scoringTagIds.sort()).toStrictEqual([one, two].sort());
      expect(
        (await repository().get(challengeId, second))?.scoringTagIds,
      ).toStrictEqual([two]);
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
      expect(loser?.isFreebie).toBe(false);
      expect(loser?.scoringTagIds).toStrictEqual([one]);
      expect(winner?.isFreebie).toBe(true);
      expect(winner?.scoringTagIds.sort()).toStrictEqual([one, two].sort());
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
      expect(held?.isFreebie).toBe(true);
      expect(held?.scoringTagIds.sort()).toStrictEqual([one, two].sort());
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

      expect(
        (await repository().get(challengeId, first))?.scoringTagIds,
      ).toStrictEqual([]);
    });

    test('clears the previous freebie when the plan names none', async () => {
      const { userId, challengeId, first } = await collection();
      await repository().moveFreebie(challengeId, userId, first);

      await repository().applyPlan(challengeId, userId, [], null);

      expect((await repository().get(challengeId, first))?.isFreebie).toBe(
        false,
      );
    });

    test('rolls the whole plan back when one reading exceeds the cap', async () => {
      const { userId, challengeId, tags, first, second } = await collection();
      const [one, two] = tags as [string, string];

      await expect(
        repository().applyPlan(
          challengeId,
          userId,
          [
            { readingId: first, scoringTagIds: [one] },
            { readingId: second, scoringTagIds: [one, two] },
          ],
          null,
        ),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect(
        (await repository().get(challengeId, first))?.scoringTagIds,
        'the entry that would have succeeded is undone with the one that failed',
      ).toStrictEqual([]);
    });

    test('exempts the reading it names as the freebie from the cap', async () => {
      const { userId, challengeId, tags, first } = await collection();

      await repository().applyPlan(
        challengeId,
        userId,
        [{ readingId: first, scoringTagIds: tags }],
        first,
      );

      expect(
        (await repository().get(challengeId, first))?.scoringTagIds.sort(),
      ).toStrictEqual([...tags].sort());
    });

    test('rejects a tag the reading does not hold', async () => {
      const { pool, userId, challengeId, first } = await collection();
      const unheld = await seedTag(pool, { challengeId, label: 'Three' });
      const { rows } = await pool.query<{ held: number }>(
        'select count(*)::int as held from reading_tags where reading_id = $1',
        [first],
      );

      await expect(
        repository().applyPlan(
          challengeId,
          userId,
          [{ readingId: first, scoringTagIds: [unheld] }],
          null,
        ),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));

      const after = await pool.query<{ held: number }>(
        'select count(*)::int as held from reading_tags where reading_id = $1',
        [first],
      );
      expect(after.rows[0]?.held).toBe(rows[0]?.held);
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

      await expect(
        repository().applyPlan(
          challengeId,
          userId,
          [{ readingId: stranger, scoringTagIds: [] }],
          null,
        ),
      ).rejects.toSatisfy(rejectsWith('not-found'));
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

      expect(await repository().list(challengeId, userId)).toStrictEqual([]);
      expect((await pool.query('select 1 from reading_tags')).rowCount).toBe(0);
      expect((await pool.query('select 1 from tags')).rowCount).toBe(1);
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

      await expect(
        repository().remove(challengeId, readingId),
      ).rejects.toSatisfy(rejectsWith('not-found'));

      // The tag rows matter: `remove` deletes them before it learns the reading
      // is out of scope, so only the rollback keeps them.
      expect(
        (await repository().get(second, readingId))?.eligibleTagIds,
      ).toStrictEqual([tagId]);
    });

    test('rejects a reading that is already gone', async () => {
      const { challengeId } = await challenge();
      await expect(
        repository().remove(challengeId, ABSENT_ID),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });
});

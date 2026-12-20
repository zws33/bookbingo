import { test, describe, beforeAll, beforeEach, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import {
  seedBook,
  seedChallenge,
  seedMembership,
  seedReading,
  seedReadingTag,
  seedTag,
  seedTbrEntry,
  seedTbrEntryTag,
  seedUser,
} from '../testing/factories.js';
import type { Db } from './transaction.js';

const migrationPath = (name: string) =>
  fileURLToPath(new URL(`../../../db/migrations/${name}`, import.meta.url));

const MIGRATION = migrationPath(
  '20261216180153_backfill_tbr_into_readings.sql',
);

/** The same merge, repeated to collect whatever the cut's write window wrote. */
const REPEAT = migrationPath(
  '20261216194648_merge_stragglers_and_one_per_book.sql',
);

/**
 * The migration itself, not a copy: the claim under test is that this SQL is
 * re-runnable, and a copy here would drift from the file that ships.
 * `test:db` has already applied it against empty tables, so running it again
 * over seeded rows is the second run its contract allows.
 */
async function backfill(db: Db): Promise<void> {
  const file = await readFile(MIGRATION, 'utf8');
  const up = file.slice(
    file.indexOf('-- migrate:up') + '-- migrate:up'.length,
    file.indexOf('-- migrate:down'),
  );
  await db.query(up);
}

/**
 * The `insert` and `update` statements of a migration's `up` section, comments
 * and whitespace normalized away, so two files can be compared for the same
 * writes.
 */
function writeStatements(migration: string): string[] {
  return migration
    .slice(
      migration.indexOf('-- migrate:up'),
      migration.indexOf('-- migrate:down'),
    )
    .replace(/^\s*--.*$/gm, '')
    .split(';')
    .map((statement) => statement.trim().replace(/\s+/g, ' '))
    .filter((statement) => /^(insert|update)\b/i.test(statement));
}

interface Fixture {
  challengeId: string;
  userId: string;
  tagId: string;
  otherTagId: string;
}

describe('backfill_tbr_into_readings', () => {
  let testDb: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
    db = testDb.db;
  });
  afterAll(() => testDb.close());
  beforeEach(() => testDb.reset());

  async function seedChallengeWithMember(): Promise<Fixture> {
    const userId = await seedUser(db);
    const challengeId = await seedChallenge(db, {
      createdBy: userId,
      tagCap: 2,
    });
    await seedMembership(db, { challengeId, userId, role: 'owner' });
    return {
      challengeId,
      userId,
      tagId: await seedTag(db, { challengeId }),
      otherTagId: await seedTag(db, { challengeId }),
    };
  }

  async function readings(challengeId: string) {
    const { rows } = await db.query<{
      id: string;
      book_id: string;
      notes: string | null;
      read_at: Date | null;
      tag_ids: string[];
      scoring_tag_ids: string[];
    }>(
      `select r.id, r.book_id, r.notes, r.read_at,
              coalesce(array_agg(t.tag_id::text order by t.tag_id)
                       filter (where t.tag_id is not null), '{}') as tag_ids,
              coalesce(array_agg(t.tag_id::text order by t.tag_id)
                       filter (where t.is_scoring), '{}') as scoring_tag_ids
         from readings r
         left join reading_tags t on t.reading_id = r.id
        where r.challenge_id = $1
        group by r.id
        order by r.book_id`,
      [challengeId],
    );
    return rows;
  }

  test('is repeated by the migration that adds the constraint', async () => {
    const [first, repeat] = await Promise.all([
      readFile(MIGRATION, 'utf8'),
      readFile(REPEAT, 'utf8'),
    ]);
    const merges = writeStatements(first);

    assert.equal(merges.length, 3, 'the backfill is three statements');
    assert.deepEqual(
      merges.filter(
        (statement) => !writeStatements(repeat).includes(statement),
      ),
      [],
      'the repeat drifted from the backfill it is meant to re-run',
    );
  });

  test('moves an entry to a reading, keeping its id and tags unselected', async () => {
    const { challengeId, userId, tagId } = await seedChallengeWithMember();
    const bookId = await seedBook(db);
    const entryId = await seedTbrEntry(db, {
      challengeId,
      userId,
      bookId,
      notes: 'later',
    });
    await seedTbrEntryTag(db, { tbrEntryId: entryId, tagId, challengeId });

    await backfill(db);

    assert.deepEqual(await readings(challengeId), [
      {
        id: entryId,
        book_id: bookId,
        notes: 'later',
        read_at: null,
        tag_ids: [tagId],
        scoring_tag_ids: [],
      },
    ]);
  });

  test('changes nothing on a second run', async () => {
    const { challengeId, userId, tagId } = await seedChallengeWithMember();
    const bookId = await seedBook(db);
    const entryId = await seedTbrEntry(db, {
      challengeId,
      userId,
      bookId,
      notes: 'later',
    });
    await seedTbrEntryTag(db, { tbrEntryId: entryId, tagId, challengeId });

    await backfill(db);
    const first = await readings(challengeId);
    await backfill(db);

    assert.deepEqual(await readings(challengeId), first);
  });

  test('leaves an existing reading for the same book in place', async () => {
    const { challengeId, userId, tagId, otherTagId } =
      await seedChallengeWithMember();
    const bookId = await seedBook(db);
    const readingId = await seedReading(db, { challengeId, userId, bookId });
    await seedReadingTag(db, {
      readingId,
      tagId,
      challengeId,
      isScoring: true,
    });
    const entryId = await seedTbrEntry(db, {
      challengeId,
      userId,
      bookId,
      notes: 'wanted it',
    });
    await seedTbrEntryTag(db, {
      tbrEntryId: entryId,
      tagId: otherTagId,
      challengeId,
    });

    await backfill(db);

    const rows = await readings(challengeId);
    assert.equal(rows.length, 1);
    const row = rows[0];
    assert.equal(row?.id, readingId);
    assert.notEqual(row?.read_at, null);
    // The entry's notes land on the reading, and its tag joins the eligible
    // set without becoming a selection.
    assert.equal(row?.notes, 'wanted it');
    assert.deepEqual(row?.tag_ids, [tagId, otherTagId].sort());
    assert.deepEqual(row?.scoring_tag_ids, [tagId]);
  });

  test('keeps the reading notes when both carry them', async () => {
    const { challengeId, userId } = await seedChallengeWithMember();
    const bookId = await seedBook(db);
    const readingId = await seedReading(db, { challengeId, userId, bookId });
    await db.query('update readings set notes = $2 where id = $1', [
      readingId,
      'mine',
    ]);
    await seedTbrEntry(db, { challengeId, userId, bookId, notes: 'theirs' });

    await backfill(db);

    assert.equal((await readings(challengeId))[0]?.notes, 'mine');
  });

  test('does not merge another member entry for the same book', async () => {
    const { challengeId, userId } = await seedChallengeWithMember();
    const otherId = await seedUser(db);
    await seedMembership(db, { challengeId, userId: otherId });
    const bookId = await seedBook(db);
    await seedReading(db, { challengeId, userId, bookId });
    const entryId = await seedTbrEntry(db, {
      challengeId,
      userId: otherId,
      bookId,
    });

    await backfill(db);

    const { rows } = await db.query<{ user_id: string; id: string }>(
      'select id, user_id from readings where challenge_id = $1 order by user_id',
      [challengeId],
    );
    assert.equal(rows.length, 2);
    assert.equal(rows.find((row) => row.user_id === otherId)?.id, entryId);
  });
});

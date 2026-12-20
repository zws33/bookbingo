import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
import { DomainError } from '../common/errors.js';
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
import { tagRepository } from './store.js';

const ABSENT_ID = '00000000-0000-0000-0000-000000000000';

const rejectsWith = (kind: string) => (error: unknown) => {
  expect(error, `expected a DomainError, got ${String(error)}`).toBeInstanceOf(
    DomainError,
  );
  expect(error).toMatchObject({ kind });
  return true;
};

describe('tagRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => tagRepository(testDb.db);

  /** A challenge with one active member, which readings and TBR entries require. */
  async function challengeWithMember() {
    const pool = testDb.db;
    const userId = await seedUser(pool);
    const challengeId = await seedChallenge(pool, { createdBy: userId });
    await seedMembership(pool, { challengeId, userId, role: 'owner' });
    return { pool, userId, challengeId };
  }

  describe('listByChallenge', () => {
    test('returns the challenge vocabulary ordered by label', async () => {
      const { pool, challengeId } = await challengeWithMember();
      await seedTag(pool, { challengeId, label: 'Translated' });
      await seedTag(pool, { challengeId, label: 'Debut' });

      expect(
        (await repository().listByChallenge(challengeId)).map(
          (tag) => tag.label,
        ),
      ).toStrictEqual(['Debut', 'Translated']);
    });

    test('excludes another challenge’s vocabulary', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const other = await seedChallenge(pool, { createdBy: userId });
      await seedTag(pool, { challengeId, label: 'Mine' });
      await seedTag(pool, { challengeId: other, label: 'Theirs' });

      expect(
        (await repository().listByChallenge(challengeId)).map(
          (tag) => tag.label,
        ),
      ).toStrictEqual(['Mine']);
    });

    test('is empty for a challenge with no tags', async () => {
      const { challengeId } = await challengeWithMember();
      expect(await repository().listByChallenge(challengeId)).toStrictEqual([]);
    });

    test('is empty for a malformed challenge id', async () => {
      expect(await repository().listByChallenge('not-a-uuid')).toStrictEqual(
        [],
      );
    });
  });

  describe('create', () => {
    test('returns the new id and the tag is readable', async () => {
      const { challengeId } = await challengeWithMember();

      const tagId = await repository().create(challengeId, 'Debut');

      expect(await repository().listByChallenge(challengeId)).toStrictEqual([
        { id: tagId, label: 'Debut' },
      ]);
    });

    test('rejects a label that differs only in case', async () => {
      const { challengeId } = await challengeWithMember();
      await repository().create(challengeId, 'Mystery');

      await expect(
        repository().create(challengeId, 'mystery'),
      ).rejects.toSatisfy(rejectsWith('conflict'));
    });

    test('allows the same label in a different challenge', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const other = await seedChallenge(pool, { createdBy: userId });
      await repository().create(challengeId, 'Mystery');

      await repository().create(other, 'Mystery');

      expect((await repository().listByChallenge(other)).length).toBe(1);
    });

    test('rejects a blank label', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(repository().create(challengeId, '   ')).rejects.toSatisfy(
        rejectsWith('invalid-input'),
      );
    });

    test('rejects a label past the column limit', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(
        repository().create(challengeId, 'x'.repeat(101)),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
    });

    test('rejects a challenge that does not exist', async () => {
      await expect(repository().create(ABSENT_ID, 'Debut')).rejects.toSatisfy(
        rejectsWith('not-found'),
      );
    });
  });

  describe('replaceAll', () => {
    test('replaces the vocabulary and returns it ordered by label', async () => {
      const { pool, challengeId } = await challengeWithMember();
      await seedTag(pool, { challengeId, label: 'Gone' });

      const tags = await repository().replaceAll(challengeId, [
        'Translated',
        'Debut',
      ]);

      expect(tags.map((tag) => tag.label)).toStrictEqual([
        'Debut',
        'Translated',
      ]);
      expect(await repository().listByChallenge(challengeId)).toStrictEqual(
        tags,
      );
    });

    test('issues a new id for a label that survives the replace', async () => {
      const { pool, challengeId } = await challengeWithMember();
      const before = await seedTag(pool, { challengeId, label: 'Debut' });

      const [kept] = await repository().replaceAll(challengeId, [
        'Debut',
        'Mystery',
      ]);

      expect(kept?.label).toBe('Debut');
      expect(kept?.id).not.toBe(before);
    });

    test('leaves another challenge’s vocabulary alone', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const other = await seedChallenge(pool, { createdBy: userId });
      await seedTag(pool, { challengeId: other, label: 'Theirs' });

      await repository().replaceAll(challengeId, ['Mine', 'Also mine']);

      expect(
        (await repository().listByChallenge(other)).map((tag) => tag.label),
      ).toStrictEqual(['Theirs']);
    });

    test('rejects two labels differing only in case', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(
        repository().replaceAll(challengeId, ['Mystery', 'mystery']),
      ).rejects.toSatisfy(rejectsWith('conflict'));
    });

    test('rejects a blank label', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(
        repository().replaceAll(challengeId, ['Debut', '   ']),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
    });

    test('rejects a challenge that does not exist', async () => {
      await expect(
        repository().replaceAll(ABSENT_ID, ['Debut', 'Mystery']),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('reports a malformed challenge id as not found', async () => {
      await expect(
        repository().replaceAll('not-a-uuid', ['Debut', 'Mystery']),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('leaves the old vocabulary in place when the insert fails', async () => {
      const { pool, challengeId } = await challengeWithMember();
      await seedTag(pool, { challengeId, label: 'Survivor' });

      await expect(
        repository().replaceAll(challengeId, ['Debut', 'debut']),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect(
        (await repository().listByChallenge(challengeId)).map(
          (tag) => tag.label,
        ),
      ).toStrictEqual(['Survivor']);
    });

    test('refuses to replace a tag a reading still references', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId });
      const bookId = await seedBook(pool);
      const readingId = await seedReading(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedReadingTag(pool, { readingId, tagId, challengeId });

      await expect(
        repository().replaceAll(challengeId, ['Debut', 'Mystery']),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect((await repository().listByChallenge(challengeId)).length).toBe(1);
    });

    test('refuses to replace a tag a reading list entry still plans', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId });
      const bookId = await seedBook(pool);
      const tbrEntryId = await seedTbrEntry(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedTbrEntryTag(pool, { tbrEntryId, tagId, challengeId });

      await expect(
        repository().replaceAll(challengeId, ['Debut', 'Mystery']),
      ).rejects.toSatisfy(rejectsWith('conflict'));
    });
  });

  describe('update', () => {
    test('renames the tag', async () => {
      const { pool, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId, label: 'Debut' });

      await repository().update(challengeId, tagId, 'First novel');

      expect(await repository().listByChallenge(challengeId)).toStrictEqual([
        { id: tagId, label: 'First novel' },
      ]);
    });

    test('rejects a rename onto another label in the same challenge', async () => {
      const { pool, challengeId } = await challengeWithMember();
      await seedTag(pool, { challengeId, label: 'Mystery' });
      const tagId = await seedTag(pool, { challengeId, label: 'Debut' });

      await expect(
        repository().update(challengeId, tagId, 'MYSTERY'),
      ).rejects.toSatisfy(rejectsWith('conflict'));
    });

    test('refuses to reach a tag belonging to another challenge', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const other = await seedChallenge(pool, { createdBy: userId });
      const theirTag = await seedTag(pool, {
        challengeId: other,
        label: 'Theirs',
      });

      await expect(
        repository().update(challengeId, theirTag, 'Mine'),
      ).rejects.toSatisfy(rejectsWith('not-found'));

      expect((await repository().listByChallenge(other))[0]?.label).toBe(
        'Theirs',
      );
    });

    test('reports a malformed id as not found rather than failing', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: userId });
      const tagId = await seedTag(pool, { challengeId, label: 'Fantasy' });

      await expect(
        repository().update(challengeId, 'not-a-uuid', 'X'),
      ).rejects.toMatchObject({ kind: 'not-found' });
      await expect(
        repository().update('not-a-uuid', tagId, 'X'),
      ).rejects.toMatchObject({ kind: 'not-found' });
    });

    test('rejects a tag that does not exist', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(
        repository().update(challengeId, ABSENT_ID, 'Debut'),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });

  describe('remove', () => {
    test('deletes a tag nothing has used', async () => {
      const { pool, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId });

      await repository().remove(challengeId, tagId);

      expect(await repository().listByChallenge(challengeId)).toStrictEqual([]);
    });

    test('refuses a tag with reading history, and says why', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId });
      const bookId = await seedBook(pool);
      const readingId = await seedReading(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedReadingTag(pool, { readingId, tagId, challengeId });

      await expect(repository().remove(challengeId, tagId)).rejects.toSatisfy(
        (error: unknown) => {
          expect(error).toBeInstanceOf(DomainError);
          expect(error).toMatchObject({
            kind: 'conflict',
            message: expect.stringMatching(/logged against it|history/i),
          });
          return true;
        },
      );

      expect((await repository().listByChallenge(challengeId)).length).toBe(1);
    });

    test('refuses a tag a reading list entry still plans', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const tagId = await seedTag(pool, { challengeId });
      const bookId = await seedBook(pool);
      const tbrEntryId = await seedTbrEntry(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedTbrEntryTag(pool, { tbrEntryId, tagId, challengeId });

      await expect(repository().remove(challengeId, tagId)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
    });

    test('refuses to reach a tag belonging to another challenge', async () => {
      const { pool, userId, challengeId } = await challengeWithMember();
      const other = await seedChallenge(pool, { createdBy: userId });
      const theirTag = await seedTag(pool, { challengeId: other });

      await expect(
        repository().remove(challengeId, theirTag),
      ).rejects.toSatisfy(rejectsWith('not-found'));

      expect((await repository().listByChallenge(other)).length).toBe(1);
    });

    test('reports a malformed id as not found rather than failing', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: userId });
      const tagId = await seedTag(pool, { challengeId, label: 'Fantasy' });

      await expect(
        repository().remove(challengeId, 'not-a-uuid'),
      ).rejects.toMatchObject({ kind: 'not-found' });
      await expect(
        repository().remove('not-a-uuid', tagId),
      ).rejects.toMatchObject({ kind: 'not-found' });
    });

    test('rejects a tag that does not exist', async () => {
      const { challengeId } = await challengeWithMember();
      await expect(
        repository().remove(challengeId, ABSENT_ID),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });
});

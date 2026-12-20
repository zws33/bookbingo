import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
import { DomainError } from '../common/errors.js';
import { inTransaction } from '../db/transaction.js';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import {
  seedBook,
  seedChallenge,
  seedMembership,
  seedReading,
  seedReadingTag,
  seedTag,
  seedTbrEntry,
  seedUser,
} from '../testing/factories.js';
import { JOIN_CODE_PATTERN } from './joinCode.js';
import { challengeRepository } from './store.js';

const ABSENT_ID = '00000000-0000-0000-0000-000000000000';

const rejectsWith = (kind: string) => (error: unknown) => {
  expect(error, `expected a DomainError, got ${String(error)}`).toBeInstanceOf(
    DomainError,
  );
  expect(error).toMatchObject({ kind });
  return true;
};

describe('challengeRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => challengeRepository(testDb.db);

  describe('create', () => {
    test('inserts a draft challenge, its sole owner, and a join code', async () => {
      const userId = await seedUser(testDb.db);

      const { challengeId, joinCode } = await repository().create(userId, {
        name: 'Summer 2026',
        tagCap: 4,
      });

      const challenge = await repository().get(challengeId);
      expect({
        name: challenge.name,
        status: challenge.status,
        tagCap: challenge.tagCap,
        createdBy: challenge.createdBy,
      }).toStrictEqual({
        name: 'Summer 2026',
        status: 'draft',
        tagCap: 4,
        createdBy: userId,
      });
      expect(challenge.createdAt).toBeInstanceOf(Date);
      expect(
        JOIN_CODE_PATTERN.test(joinCode),
        `${joinCode} is not a join code`,
      ).toBeTruthy();

      expect(
        await repository().getMembership(challengeId, userId),
      ).toStrictEqual({
        userId,
        role: 'owner',
        status: 'active',
        joinedAt: (await repository().getMembership(challengeId, userId))
          ?.joinedAt,
      });
      expect(
        (await repository().getMembership(challengeId, userId))?.role,
      ).toBe('owner');
    });

    test('rejects a creator who does not exist', async () => {
      await expect(
        repository().create('nobody', { name: 'Summer', tagCap: 3 }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('rejects a blank name', async () => {
      const userId = await seedUser(testDb.db);
      await expect(
        repository().create(userId, { name: '   ', tagCap: 3 }),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
    });

    test('rejects a tag cap of zero', async () => {
      const userId = await seedUser(testDb.db);
      await expect(
        repository().create(userId, { name: 'Summer', tagCap: 0 }),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
    });

    test('writes nothing when the challenge insert fails', async () => {
      await expect(
        repository().create('nobody', { name: 'Summer', tagCap: 3 }),
      ).rejects.toSatisfy(rejectsWith('not-found'));

      const { rowCount } = await testDb.db.query('select 1 from join_codes');
      expect(rowCount).toBe(0);
    });

    test('tries another code when the generated one is taken', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const taken = challengeRepository(pool, () => 'ABCDEFGH');
      await taken.create(userId, { name: 'First', tagCap: 3 });

      const codes = ['ABCDEFGH', 'JKMNPQRS'];
      const retrying = challengeRepository(
        pool,
        () => codes.shift() ?? 'ZZZZZZZZ',
      );
      const { joinCode } = await retrying.create(userId, {
        name: 'Second',
        tagCap: 3,
      });

      expect(joinCode).toBe('JKMNPQRS');
    });

    test('gives up after repeated collisions rather than looping', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const colliding = challengeRepository(pool, () => 'ABCDEFGH');
      await colliding.create(userId, { name: 'First', tagCap: 3 });

      await expect(
        colliding.create(userId, { name: 'Second', tagCap: 3 }),
      ).rejects.toSatisfy(rejectsWith('conflict'));
    });
  });

  describe('get', () => {
    test('rejects an id no challenge has', async () => {
      await expect(repository().get(ABSENT_ID)).rejects.toSatisfy(
        rejectsWith('not-found'),
      );
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await expect(repository().get('not-a-uuid')).rejects.toSatisfy(
        rejectsWith('not-found'),
      );
    });

    test('does not expose stored columns missing from the entity', async () => {
      const userId = await seedUser(testDb.db);
      const challengeId = await seedChallenge(testDb.db, { createdBy: userId });

      expect(
        Object.keys(await repository().get(challengeId)).sort(),
      ).toStrictEqual([
        'createdAt',
        'createdBy',
        'id',
        'name',
        'status',
        'tagCap',
      ]);
    });
  });

  describe('update', () => {
    test('renames without touching the cap', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        name: 'Old',
        tagCap: 4,
      });

      await repository().update(challengeId, { name: 'New' });

      const challenge = await repository().get(challengeId);
      expect(challenge.name).toBe('New');
      expect(challenge.tagCap).toBe(4);
    });

    test('changes the cap without touching the name', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        name: 'Old',
        tagCap: 4,
      });

      await repository().update(challengeId, { tagCap: 2 });

      const challenge = await repository().get(challengeId);
      expect(challenge.name).toBe('Old');
      expect(challenge.tagCap).toBe(2);
    });

    test('stamps updated_at', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: userId });

      await repository().update(challengeId, { name: 'New' });

      const { rows } = await pool.query<{ updated_at: Date | null }>(
        'select updated_at from challenges where id = $1',
        [challengeId],
      );
      expect(rows[0]?.updated_at).toBeInstanceOf(Date);
    });

    test('rejects an update to a challenge that is gone', async () => {
      await expect(
        repository().update(ABSENT_ID, { name: 'New' }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('rejects a name longer than the column allows', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: userId });

      await expect(
        repository().update(challengeId, { name: 'x'.repeat(101) }),
      ).rejects.toSatisfy(rejectsWith('invalid-input'));
    });
  });

  describe('setStatus', () => {
    test('moves the challenge forward and returns the status it left', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        tagCap: 1,
      });
      await seedTag(pool, { challengeId, label: 'One' });
      await seedTag(pool, { challengeId, label: 'Two' });

      expect(await repository().setStatus(challengeId, 'active')).toBe('draft');

      expect((await repository().get(challengeId)).status).toBe('active');
    });

    test('rejects a status the challenge already holds', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        status: 'active',
      });

      await expect(
        repository().setStatus(challengeId, 'active'),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect((await repository().get(challengeId)).status).toBe('active');
    });

    test('rejects a step that skips a status', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: userId });

      await expect(
        repository().setStatus(challengeId, 'complete'),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect((await repository().get(challengeId)).status).toBe('draft');
    });

    test('rejects a move back down the lifecycle', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const challengeId = await seedChallenge(pool, {
        createdBy: userId,
        status: 'complete',
      });

      await expect(
        repository().setStatus(challengeId, 'active'),
      ).rejects.toSatisfy(rejectsWith('conflict'));

      expect((await repository().get(challengeId)).status).toBe('complete');
    });

    test('rejects a challenge that is gone', async () => {
      await expect(
        repository().setStatus(ABSENT_ID, 'active'),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    describe('the activation guard', () => {
      async function draft(tagCap = 1) {
        const pool = testDb.db;
        const userId = await seedUser(pool);
        const challengeId = await seedChallenge(pool, {
          createdBy: userId,
          tagCap,
        });
        return { pool, challengeId };
      }

      for (const tagCount of [0, 1]) {
        test(`refuses activation with ${tagCount} tags`, async () => {
          const { pool, challengeId } = await draft();
          for (let i = 0; i < tagCount; i += 1) {
            await seedTag(pool, { challengeId, label: `Tag ${i}` });
          }

          await expect(
            repository().setStatus(challengeId, 'active'),
          ).rejects.toSatisfy(rejectsWith('conflict'));

          expect((await repository().get(challengeId)).status).toBe('draft');
        });
      }

      test('refuses activation when the cap exceeds the vocabulary', async () => {
        const { pool, challengeId } = await draft(3);
        await seedTag(pool, { challengeId, label: 'One' });
        await seedTag(pool, { challengeId, label: 'Two' });

        await expect(
          repository().setStatus(challengeId, 'active'),
        ).rejects.toSatisfy(rejectsWith('conflict'));

        expect((await repository().get(challengeId)).status).toBe('draft');
      });

      test('activates when the cap equals the vocabulary', async () => {
        const { pool, challengeId } = await draft(2);
        await seedTag(pool, { challengeId, label: 'One' });
        await seedTag(pool, { challengeId, label: 'Two' });

        expect(await repository().setStatus(challengeId, 'active')).toBe(
          'draft',
        );
      });

      test('does not count tags on the way to complete', async () => {
        const pool = testDb.db;
        const userId = await seedUser(pool);
        const challengeId = await seedChallenge(pool, {
          createdBy: userId,
          status: 'active',
        });

        expect(await repository().setStatus(challengeId, 'complete')).toBe(
          'active',
        );
      });
    });
  });

  describe('remove', () => {
    test('deletes the tags, memberships and join code by name', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });
      await seedTag(pool, { challengeId });

      await repository().remove(challengeId);

      for (const table of ['tags', 'memberships', 'join_codes']) {
        const { rowCount } = await pool.query(`select 1 from ${table}`);
        expect(rowCount, `${table} should have been deleted`).toBe(0);
      }
    });

    test('leaves the global users and books alone', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      await seedBook(pool, { createdBy: userId });
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });

      await repository().remove(challengeId);

      expect((await pool.query('select 1 from users')).rowCount).toBe(1);
      expect((await pool.query('select 1 from books')).rowCount).toBe(1);
    });

    test('refuses a challenge holding an untagged reading', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const bookId = await seedBook(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });
      await seedReading(pool, { challengeId, userId, bookId });

      await expect(repository().remove(challengeId)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
      expect((await pool.query('select 1 from challenges')).rowCount).toBe(1);
      expect((await pool.query('select 1 from readings')).rowCount).toBe(1);
    });

    test('refuses a challenge holding a tagged reading', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const bookId = await seedBook(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await seedReading(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedReadingTag(pool, { readingId, tagId, challengeId });

      await expect(repository().remove(challengeId)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
      expect((await pool.query('select 1 from reading_tags')).rowCount).toBe(1);
    });

    test('refuses a challenge holding only a reading list entry', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const bookId = await seedBook(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });
      await seedTbrEntry(pool, { challengeId, userId, bookId });

      await expect(repository().remove(challengeId)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
      expect((await pool.query('select 1 from tbr_entries')).rowCount).toBe(1);
    });

    // Nothing in the subtree cascades, so a delete that skips the ordered
    // cleanup is refused on a child it leaves behind — even for a challenge
    // holding no history at all. Which child reports it is not ordered.
    test('refuses a raw delete that bypasses the ordered cleanup', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });

      await expect(
        pool.query('delete from challenges where id = $1', [challengeId]),
      ).rejects.toSatisfy((error: unknown) => {
        const { code, constraint } = error as {
          code?: string;
          constraint?: string;
        };
        expect(code).toBe('23001');
        expect(
          [
            'memberships_challenge_id_fkey',
            'tags_challenge_id_fkey',
            'join_codes_challenge_id_fkey',
          ].includes(constraint ?? ''),
          `unexpected constraint: ${constraint}`,
        ).toBeTruthy();
        return true;
      });
    });

    // A reading's tag rows no longer vanish with it either.
    test('refuses a raw reading delete while its tag rows remain', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const bookId = await seedBook(pool);
      const { challengeId } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });
      const tagId = await seedTag(pool, { challengeId });
      const readingId = await seedReading(pool, {
        challengeId,
        userId,
        bookId,
      });
      await seedReadingTag(pool, { readingId, tagId, challengeId });

      await expect(
        pool.query('delete from readings where id = $1', [readingId]),
      ).rejects.toMatchObject({
        code: '23001',
        constraint: 'reading_tags_reading_id_challenge_id_fkey',
      });
    });

    test('rejects a challenge that is already gone', async () => {
      await expect(repository().remove(ABSENT_ID)).rejects.toSatisfy(
        rejectsWith('not-found'),
      );
    });
  });

  describe('getMembership', () => {
    test('returns a non-active membership too, for the guard to reject', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const left = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, {
        challengeId,
        userId: left,
        status: 'left',
        role: 'member',
      });

      const membership = await repository().getMembership(challengeId, left);

      expect(membership?.status).toBe('left');
      expect(membership?.joinedAt).toBeInstanceOf(Date);
    });

    test('returns undefined when there is no row', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });

      expect(
        await repository().getMembership(challengeId, 'nobody'),
      ).toBeUndefined();
    });

    test('reports a malformed challenge id as no membership', async () => {
      expect(
        await repository().getMembership('not-a-uuid', 'nobody'),
      ).toBeUndefined();
    });
  });

  describe('listMembers', () => {
    test('returns every membership, including those who left', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool, { name: 'Ada' });
      const member = await seedUser(pool, { name: 'Bela' });
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: member,
        status: 'removed',
      });

      const members = await repository().listMembers(challengeId);

      expect(members.map((m) => [m.userId, m.role, m.status])).toStrictEqual([
        [owner, 'owner', 'active'],
        [member, 'member', 'removed'],
      ]);
    });

    test('carries each member profile, so the client joins nothing', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool, {
        name: 'Ada',
        photoURL: 'https://example.test/ada.png',
      });
      const member = await seedUser(pool, { name: 'Bela' });
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, { challengeId, userId: member });

      const members = await repository().listMembers(challengeId);

      expect(members.map((m) => [m.name, m.photoURL])).toStrictEqual([
        ['Ada', 'https://example.test/ada.png'],
        ['Bela', null],
      ]);
    });

    test('excludes members of other challenges', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const mine = await seedChallenge(pool, { createdBy: owner });
      const theirs = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId: mine, userId: owner });
      await seedMembership(pool, { challengeId: theirs, userId: owner });

      expect((await repository().listMembers(mine)).length).toBe(1);
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await expect(
        repository().listMembers('not-a-uuid'),
      ).rejects.toMatchObject({ kind: 'not-found' });
    });
  });

  describe('listActiveMemberships', () => {
    test('keys one user’s active memberships by challenge', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const first = await seedChallenge(pool, { createdBy: userId });
      const second = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, {
        challengeId: first,
        userId,
        role: 'owner',
      });
      await seedMembership(pool, { challengeId: second, userId });

      const byChallenge = await repository().listActiveMemberships(userId);

      expect([...byChallenge.keys()].sort()).toStrictEqual(
        [first, second].sort(),
      );
      expect(byChallenge.get(first)?.role).toBe('owner');
    });

    test('omits memberships that are not active', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const left = await seedChallenge(pool, { createdBy: userId });
      const removed = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: left, userId, status: 'left' });
      await seedMembership(pool, {
        challengeId: removed,
        userId,
        status: 'removed',
      });

      expect((await repository().listActiveMemberships(userId)).size).toBe(0);
    });

    test('omits other people’s memberships', async () => {
      const pool = testDb.db;
      const mine = await seedUser(pool);
      const theirs = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: mine });
      await seedMembership(pool, { challengeId, userId: theirs });

      expect((await repository().listActiveMemberships(mine)).size).toBe(0);
    });
  });

  describe('getChallengesByUserId', () => {
    test('pairs each active membership with its challenge', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const owned = await seedChallenge(pool, {
        createdBy: userId,
        name: 'Owned',
        status: 'active',
      });
      const joined = await seedChallenge(pool, {
        createdBy: userId,
        name: 'Joined',
      });
      await seedMembership(pool, { challengeId: owned, userId, role: 'owner' });
      await seedMembership(pool, { challengeId: joined, userId });

      const rows = await repository().getChallengesByUserId(userId);

      expect(
        rows
          .map((row) => ({
            id: row.challenge.id,
            name: row.challenge.name,
            status: row.challenge.status,
            role: row.membership.role,
            memberStatus: row.membership.status,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      ).toStrictEqual([
        {
          id: joined,
          name: 'Joined',
          status: 'draft',
          role: 'member',
          memberStatus: 'active',
        },
        {
          id: owned,
          name: 'Owned',
          status: 'active',
          role: 'owner',
          memberStatus: 'active',
        },
      ]);
      expect(rows[0]?.challenge.createdAt).toBeInstanceOf(Date);
      expect(rows[0]?.membership.joinedAt).toBeInstanceOf(Date);
    });

    test('omits memberships that are not active', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const left = await seedChallenge(pool, { createdBy: userId });
      const removed = await seedChallenge(pool, { createdBy: userId });
      await seedMembership(pool, { challengeId: left, userId, status: 'left' });
      await seedMembership(pool, {
        challengeId: removed,
        userId,
        status: 'removed',
      });

      expect(await repository().getChallengesByUserId(userId)).toStrictEqual(
        [],
      );
    });

    test('omits other people\u2019s memberships', async () => {
      const pool = testDb.db;
      const mine = await seedUser(pool);
      const theirs = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: mine });
      await seedMembership(pool, { challengeId, userId: theirs });

      expect(await repository().getChallengesByUserId(mine)).toStrictEqual([]);
    });
  });

  describe('upsertMembership', () => {
    test('inserts a membership that does not exist', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const joiner = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });

      await repository().upsertMembership(challengeId, joiner, {
        role: 'member',
        status: 'active',
      });

      expect(
        (await repository().getMembership(challengeId, joiner))?.status,
      ).toBe('active');
    });

    test('changes the role and status of an existing membership', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: member });

      await repository().upsertMembership(challengeId, member, {
        role: 'admin',
        status: 'active',
      });

      const membership = await repository().getMembership(challengeId, member);
      expect(membership?.role).toBe('admin');

      const { rows } = await pool.query<{ updated_at: Date | null }>(
        'select updated_at from memberships where challenge_id = $1 and user_id = $2',
        [challengeId, member],
      );
      expect(rows[0]?.updated_at).toBeInstanceOf(Date);
    });

    test('keeps the original joined_at when a member rejoins', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, {
        challengeId,
        userId: member,
        status: 'left',
      });
      const joinedAt = (await repository().getMembership(challengeId, member))
        ?.joinedAt;

      await repository().upsertMembership(challengeId, member, {
        role: 'member',
        status: 'active',
      });

      expect(
        (await repository().getMembership(challengeId, member))?.joinedAt,
      ).toStrictEqual(joinedAt);
    });

    test('rejects a user who does not exist', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });

      await expect(
        repository().upsertMembership(challengeId, 'nobody', {
          role: 'member',
          status: 'active',
        }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('rejects a challenge that does not exist', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);

      await expect(
        repository().upsertMembership(ABSENT_ID, userId, {
          role: 'member',
          status: 'active',
        }),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });

  describe('listActiveOwners', () => {
    test('returns only the active owners', async () => {
      const pool = testDb.db;
      const first = await seedUser(pool);
      const second = await seedUser(pool);
      const third = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: first });
      await seedMembership(pool, { challengeId, userId: first, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: second,
        role: 'owner',
        status: 'left',
      });
      await seedMembership(pool, { challengeId, userId: third, role: 'admin' });

      const owners = await inTransaction(testDb.db, (client) =>
        challengeRepository(client).listActiveOwners(challengeId),
      );

      expect(owners).toStrictEqual([first]);
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await expect(
        inTransaction(testDb.db, (client) =>
          challengeRepository(client).listActiveOwners('not-a-uuid'),
        ),
      ).rejects.toMatchObject({ kind: 'not-found' });
    });
  });

  describe('leave', () => {
    test('sets the membership to left and keeps the row', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, { challengeId, userId: member });

      await repository().leave(challengeId, member);

      const membership = await repository().getMembership(challengeId, member);
      expect(membership?.status).toBe('left');
      expect(membership?.role).toBe('member');
    });

    test('lets an owner leave while another owner remains', async () => {
      const pool = testDb.db;
      const first = await seedUser(pool);
      const second = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: first });
      await seedMembership(pool, { challengeId, userId: first, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: second,
        role: 'owner',
      });

      await repository().leave(challengeId, first);

      expect(
        await inTransaction(testDb.db, (client) =>
          challengeRepository(client).listActiveOwners(challengeId),
        ),
      ).toStrictEqual([second]);
    });

    test('refuses the last active owner', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, { challengeId, userId: member });

      await expect(repository().leave(challengeId, owner)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
      expect(
        (await repository().getMembership(challengeId, owner))?.status,
      ).toBe('active');
    });

    test('counts only active owners against the last-owner rule', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const departed = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: departed,
        role: 'owner',
        status: 'left',
      });

      await expect(repository().leave(challengeId, owner)).rejects.toSatisfy(
        rejectsWith('conflict'),
      );
    });

    test('reports a membership that is already gone as not found', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: member,
        status: 'left',
      });

      await expect(repository().leave(challengeId, member)).rejects.toSatisfy(
        rejectsWith('not-found'),
      );
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await expect(
        repository().leave('not-a-uuid', 'nobody'),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });

  describe('setRole', () => {
    test('changes the role of an active membership', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, { challengeId, userId: member });

      await repository().setRole(challengeId, member, 'admin');

      expect(
        (await repository().getMembership(challengeId, member))?.role,
      ).toBe('admin');
    });

    test('refuses the last owner stepping down', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });

      await expect(
        repository().setRole(challengeId, owner, 'admin'),
      ).rejects.toSatisfy(rejectsWith('conflict'));
      expect((await repository().getMembership(challengeId, owner))?.role).toBe(
        'owner',
      );
    });

    test('lets an owner step down while another owner remains', async () => {
      const pool = testDb.db;
      const first = await seedUser(pool);
      const second = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: first });
      await seedMembership(pool, { challengeId, userId: first, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: second,
        role: 'owner',
      });

      await repository().setRole(challengeId, first, 'member');

      expect((await repository().getMembership(challengeId, first))?.role).toBe(
        'member',
      );
    });

    test('allows the last owner a write that keeps them owner', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });

      await repository().setRole(challengeId, owner, 'owner');

      expect((await repository().getMembership(challengeId, owner))?.role).toBe(
        'owner',
      );
    });

    test('reports a membership that is not active as not found', async () => {
      const pool = testDb.db;
      const owner = await seedUser(pool);
      const member = await seedUser(pool);
      const challengeId = await seedChallenge(pool, { createdBy: owner });
      await seedMembership(pool, { challengeId, userId: owner, role: 'owner' });
      await seedMembership(pool, {
        challengeId,
        userId: member,
        status: 'removed',
      });

      await expect(
        repository().setRole(challengeId, member, 'admin'),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await expect(
        repository().setRole('not-a-uuid', 'nobody', 'admin'),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });

  describe('join codes', () => {
    test('findByJoinCode resolves the challenge the code belongs to', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const { challengeId, joinCode } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });

      expect(await repository().findByJoinCode(joinCode)).toStrictEqual({
        challengeId,
      });
    });

    test('findByJoinCode returns undefined for a code nobody holds', async () => {
      expect(await repository().findByJoinCode('ABCDEFGH')).toBeUndefined();
    });

    test('getJoinCode returns the live code', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const { challengeId, joinCode } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });

      expect(await repository().getJoinCode(challengeId)).toBe(joinCode);
    });

    test('rotate replaces the code, leaving exactly one live row', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);
      const { challengeId, joinCode } = await repository().create(userId, {
        name: 'Summer',
        tagCap: 3,
      });

      const rotated = await repository().rotateJoinCode(challengeId, userId);

      expect(rotated).not.toBe(joinCode);
      expect(await repository().findByJoinCode(joinCode)).toBeUndefined();
      expect(await repository().findByJoinCode(rotated)).toStrictEqual({
        challengeId,
      });
      const { rowCount } = await pool.query(
        'select 1 from join_codes where challenge_id = $1',
        [challengeId],
      );
      expect(rowCount).toBe(1);
    });

    test('rotate rejects a challenge that is gone', async () => {
      const pool = testDb.db;
      const userId = await seedUser(pool);

      await expect(
        repository().rotateJoinCode(ABSENT_ID, userId),
      ).rejects.toSatisfy(rejectsWith('not-found'));
    });
  });
});

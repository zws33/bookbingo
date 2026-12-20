import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import { seedBook, seedUser } from '../testing/factories.js';
import { userProfileRepository } from './store.js';

describe('userProfileRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => userProfileRepository(testDb.db);

  describe('get', () => {
    test('returns null for an id with no row', async () => {
      expect(await repository().get('nobody')).toBeNull();
    });

    test('maps a row to its API shape', async () => {
      await testDb.db.query(
        'insert into users (id, name, photo_url) values ($1, $2, $3)',
        ['user-a', 'Ada', 'https://example.com/ada.png'],
      );

      expect(await repository().get('user-a')).toStrictEqual({
        id: 'user-a',
        name: 'Ada',
        photoURL: 'https://example.com/ada.png',
      });
    });

    test('reports a missing photo as null rather than absent', async () => {
      await seedUser(testDb.db, { id: 'user-a', name: 'Ada' });

      const profile = await repository().get('user-a');

      expect(profile).toStrictEqual({
        id: 'user-a',
        name: 'Ada',
        photoURL: null,
      });
      expect(profile && 'photoURL' in profile).toBeTruthy();
    });

    test('does not expose stored columns missing from the API type', async () => {
      await seedUser(testDb.db, { id: 'user-a' });

      const profile = await repository().get('user-a');

      expect(Object.keys(profile ?? {}).sort()).toStrictEqual([
        'id',
        'name',
        'photoURL',
      ]);
    });
  });

  describe('list', () => {
    test('returns an empty array when there are no users', async () => {
      expect(await repository().list()).toStrictEqual([]);
    });

    test('returns every user ordered by name', async () => {
      const pool = testDb.db;
      await seedUser(pool, { id: 'user-c', name: 'Cleo' });
      await seedUser(pool, { id: 'user-a', name: 'Ada' });
      await seedUser(pool, { id: 'user-b', name: 'Bela' });

      expect(
        (await repository().list()).map((profile) => profile.name),
      ).toStrictEqual(['Ada', 'Bela', 'Cleo']);
    });
  });

  describe('upsert', () => {
    test('inserts a profile that does not exist yet', async () => {
      await repository().upsert({
        id: 'user-a',
        name: 'Ada',
        photoURL: 'https://example.com/ada.png',
      });

      expect(await repository().get('user-a')).toStrictEqual({
        id: 'user-a',
        name: 'Ada',
        photoURL: 'https://example.com/ada.png',
      });
    });

    test('overwrites the name and photo of an existing profile', async () => {
      await seedUser(testDb.db, { id: 'user-a', name: 'Ada' });

      await repository().upsert({
        id: 'user-a',
        name: 'Ada Lovelace',
        photoURL: 'https://example.com/ada.png',
      });

      expect(await repository().get('user-a')).toStrictEqual({
        id: 'user-a',
        name: 'Ada Lovelace',
        photoURL: 'https://example.com/ada.png',
      });
    });

    test('clears a stored photo when the profile no longer has one', async () => {
      await testDb.db.query(
        'insert into users (id, name, photo_url) values ($1, $2, $3)',
        ['user-a', 'Ada', 'https://example.com/ada.png'],
      );

      await repository().upsert({ id: 'user-a', name: 'Ada', photoURL: null });

      expect((await repository().get('user-a'))?.photoURL).toBeNull();
    });

    test('stamps updated_at and leaves created_at alone', async () => {
      const pool = testDb.db;
      await seedUser(pool, { id: 'user-a', name: 'Ada' });
      const before = await pool.query<{
        created_at: Date;
        updated_at: Date | null;
      }>('select created_at, updated_at from users where id = $1', ['user-a']);
      expect(before.rows[0]?.updated_at).toBeNull();

      await repository().upsert({ id: 'user-a', name: 'Ada', photoURL: null });

      const after = await pool.query<{
        created_at: Date;
        updated_at: Date | null;
      }>('select created_at, updated_at from users where id = $1', ['user-a']);
      expect(after.rows[0]?.created_at).toStrictEqual(
        before.rows[0]?.created_at,
      );
      expect(after.rows[0]?.updated_at).toBeInstanceOf(Date);
    });
  });

  // No repository method deletes a user — 0001_users.sql says no row ever is.
  // Asserted here because the restrict is what makes that a schema guarantee
  // rather than a convention the next repository could break.
  describe('schema', () => {
    test('refuses to delete a user that anything references', async () => {
      const userId = await seedUser(testDb.db, { id: 'user-a' });
      await seedBook(testDb.db, { createdBy: userId });

      // 23001 (restrict_violation), not the 23503 a foreign key usually
      // reports — the distinction `pgErrors` has to map.
      await expect(
        testDb.db.query('delete from users where id = $1', [userId]),
      ).rejects.toMatchObject({
        code: '23001',
        constraint: 'books_created_by_fkey',
      });

      expect(await repository().get(userId)).toBeTruthy();
    });
  });
});

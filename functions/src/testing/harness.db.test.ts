import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
import { DomainError } from '../common/errors.js';
import { toDomainError } from '../common/pgErrors.js';
import { inTransaction } from '../db/transaction.js';
import {
  connectTestDatabase,
  requireTestDatabaseUrl,
  type TestDatabase,
} from './db.js';
import { seedBook, seedChallenge, seedTag, seedUser } from './factories.js';

const LOCAL = 'postgres://postgres:postgres@localhost:5422';

describe('requireTestDatabaseUrl', () => {
  test('returns a url naming a database for testing', () => {
    const url = `${LOCAL}/bookbingo_test`;
    expect(requireTestDatabaseUrl(url)).toBe(url);
  });

  test('refuses a database that is not named for testing', () => {
    expect(() =>
      requireTestDatabaseUrl('postgres://user@db.example.com:5432/bookbingo'),
    ).toThrow(/_test/);
  });

  test('refuses a connection string that is not a url', () => {
    expect(() =>
      requireTestDatabaseUrl('host=localhost dbname=bookbingo_test'),
    ).toThrow(/postgres:\/\/ URL/);
  });

  test('names TEST_DATABASE_URL, not DATABASE_URL, when it is unset', () => {
    const configured = process.env.TEST_DATABASE_URL;
    delete process.env.TEST_DATABASE_URL;
    try {
      expect(() => requireTestDatabaseUrl()).toThrow(/TEST_DATABASE_URL/);
    } finally {
      process.env.TEST_DATABASE_URL = configured;
    }
  });
});

describe('the database harness', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  test('the schema is applied', async () => {
    const { rows } = await testDb.db.query<{ count: string }>(
      'select count(*)::text as count from schema_migrations',
    );
    expect(Number(rows[0]?.count), 'run pnpm run test:db').toBeGreaterThan(0);
  });

  test('hands back the same handle for the whole process', async () => {
    expect(await connectTestDatabase()).toBe(testDb);
  });

  test('reset empties the tables but keeps the migration history', async () => {
    await seedUser(testDb.db);

    await testDb.reset();

    const users = await testDb.db.query('select 1 from users');
    expect(users.rowCount).toBe(0);
    const applied = await testDb.db.query('select 1 from schema_migrations');
    expect(applied.rowCount ?? 0).toBeGreaterThan(0);
  });

  test('reset clears a table a foreign key points at', async () => {
    const userId = await seedUser(testDb.db);
    const challengeId = await seedChallenge(testDb.db, { createdBy: userId });
    await seedTag(testDb.db, { challengeId });

    await testDb.reset();

    const tags = await testDb.db.query('select 1 from tags');
    expect(tags.rowCount).toBe(0);
  });

  test('inTransaction commits what the callback wrote', async () => {
    const userId = await inTransaction(testDb.db, (client) => seedUser(client));

    const { rowCount } = await testDb.db.query(
      'select 1 from users where id = $1',
      [userId],
    );
    expect(rowCount).toBe(1);
  });

  test('inTransaction rolls back every write when the callback throws', async () => {
    await expect(
      inTransaction(testDb.db, async (client) => {
        await seedUser(client, { id: 'rolled-back' });
        throw new Error('callback failed');
      }),
    ).rejects.toThrow(/callback failed/);

    const { rowCount } = await testDb.db.query('select 1 from users');
    expect(rowCount).toBe(0);
  });

  test('inTransaction returns the connection to the pool after a failure', async () => {
    await expect(
      inTransaction(testDb.db, () => Promise.reject(new Error('first'))),
    ).rejects.toThrow(/first/);
    await expect(
      inTransaction(testDb.db, () => Promise.reject(new Error('second'))),
    ).rejects.toThrow(/second/);

    expect(
      await inTransaction(testDb.db, () => Promise.resolve('reusable')),
    ).toBe('reusable');
  });

  test('inTransaction joins a transaction already open', async () => {
    await expect(
      inTransaction(testDb.db, async (client) => {
        await inTransaction(client, (inner) =>
          seedUser(inner, { id: 'inner' }),
        );
        throw new Error('outer rolled back');
      }),
    ).rejects.toThrow(/outer rolled back/);

    const { rowCount } = await testDb.db.query('select 1 from users');
    expect(rowCount, 'the inner write must not have committed on its own').toBe(
      0,
    );
  });
});

describe('toDomainError against real violations', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  test('maps a unique violation by its constraint name', async () => {
    const userId = await seedUser(testDb.db);
    const challengeId = await seedChallenge(testDb.db, { createdBy: userId });
    await seedTag(testDb.db, { challengeId, label: 'Mystery' });

    const mapped = await seedTag(testDb.db, {
      challengeId,
      label: 'mystery',
    }).then(
      () => undefined,
      (error: unknown) =>
        toDomainError(error, {
          constraints: {
            tags_challenge_label_idx: ['conflict', 'That tag already exists.'],
          },
        }),
    );

    expect(
      mapped,
      'expected the duplicate label to be rejected',
    ).toBeInstanceOf(DomainError);
    expect(mapped).toMatchObject({
      kind: 'conflict',
      message: 'That tag already exists.',
    });
  });

  test('maps a non-uuid id to not-found instead of a 500', async () => {
    const mapped = await testDb.db
      .query('select 1 from challenges where id = $1', ['not-a-uuid'])
      .then(
        () => undefined,
        (error: unknown) =>
          toDomainError(error, {
            malformedId: 'That challenge no longer exists.',
          }),
      );

    expect(mapped, 'expected a malformed uuid to be rejected').toBeInstanceOf(
      DomainError,
    );
    expect(mapped).toMatchObject({ kind: 'not-found' });
  });

  test('maps a foreign key violation by its constraint name', async () => {
    const mapped = await seedBook(testDb.db, { createdBy: 'nobody' }).then(
      () => undefined,
      (error: unknown) =>
        toDomainError(error, {
          constraints: {
            books_created_by_fkey: ['not-found', 'That user no longer exists.'],
          },
        }),
    );

    expect(mapped, 'expected the missing user to be rejected').toBeInstanceOf(
      DomainError,
    );
    expect(mapped).toMatchObject({ kind: 'not-found' });
  });
});

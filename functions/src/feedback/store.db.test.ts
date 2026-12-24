import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vitest';
import type { Db } from '../db/transaction.js';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import { seedUser } from '../testing/factories.js';
import {
  feedbackRepository,
  MAX_REPORTS_PER_DAY,
  MAX_REPORTS_PER_HOUR,
} from './store.js';

const REPORT = {
  type: 'bug',
  title: 'A title',
  description: 'It broke',
} as const;

describe('feedbackRepository', () => {
  let testDb: TestDatabase;
  let db: Db;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
    db = testDb.db;
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const save = (userId: string) => feedbackRepository(db).save(userId, REPORT);

  async function seedFeedback(userId: string, count: number, age: string) {
    await db.query(
      `insert into feedback (user_id, type, title, description, created_at)
       select $1, 'bug', 'Old', 'Old', now() - $3::interval
         from generate_series(1, $2::int)`,
      [userId, count, age],
    );
  }

  async function countFor(userId: string) {
    const { rows } = await db.query<{ count: number }>(
      'select count(*)::int as count from feedback where user_id = $1',
      [userId],
    );
    return rows[0]?.count;
  }

  test('stores the report under the caller', async () => {
    const userId = await seedUser(db);

    const id = await save(userId);

    const { rows } = await db.query(
      'select id, user_id, type, title, description from feedback',
    );
    expect(rows).toStrictEqual([{ id, user_id: userId, ...REPORT }]);
  });

  test('refuses a report past the hourly limit', async () => {
    const userId = await seedUser(db);
    await seedFeedback(userId, MAX_REPORTS_PER_HOUR, '30 minutes');

    await expect(save(userId)).rejects.toMatchObject({ kind: 'rate-limited' });
    expect(await countFor(userId)).toBe(MAX_REPORTS_PER_HOUR);
  });

  test('refuses a report past the daily limit', async () => {
    const userId = await seedUser(db);
    await seedFeedback(userId, MAX_REPORTS_PER_DAY, '3 hours');

    await expect(save(userId)).rejects.toMatchObject({ kind: 'rate-limited' });
  });

  test('forgets reports older than a day', async () => {
    const userId = await seedUser(db);
    await seedFeedback(userId, MAX_REPORTS_PER_DAY, '25 hours');

    await expect(save(userId)).resolves.toEqual(expect.any(String));
  });

  test('limits each user separately', async () => {
    const busy = await seedUser(db);
    const quiet = await seedUser(db);
    await seedFeedback(busy, MAX_REPORTS_PER_HOUR, '1 minute');

    await expect(save(quiet)).resolves.toEqual(expect.any(String));
  });

  test('parallel saves cannot pass the limit together', async () => {
    const userId = await seedUser(db);
    await seedFeedback(userId, MAX_REPORTS_PER_HOUR - 1, '1 minute');

    const results = await Promise.allSettled([
      save(userId),
      save(userId),
      save(userId),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(await countFor(userId)).toBe(MAX_REPORTS_PER_HOUR);
  });

  test('reports a missing user as not-found', async () => {
    await expect(save('nobody')).rejects.toMatchObject({ kind: 'not-found' });
  });

  test('blocks deleting a user who has sent feedback', async () => {
    const userId = await seedUser(db);
    await save(userId);

    await expect(
      db.query('delete from users where id = $1', [userId]),
    ).rejects.toMatchObject({ constraint: 'feedback_user_id_fkey' });
  });
});

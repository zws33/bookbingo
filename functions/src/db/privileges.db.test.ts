import { test, describe, beforeAll, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';

const APP_ROLE = 'bookbingo_app';
const WRITES = ['select', 'insert', 'update', 'delete'];

// The suite connects as the owner, so nothing else exercises what the runtime
// role can reach. A table created by a role other than the one the app_role
// migration named in `alter default privileges` is unreadable to the app and
// fails nowhere else until a request hits it.
describe('bookbingo_app privileges', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  afterAll(() => testDb.close());

  test('reads and writes every table a migration created', async () => {
    const { rows } = await testDb.db.query<{ table: string; missing: string }>(
      `select tablename as table,
              string_agg(privilege, ', ' order by privilege) as missing
         from pg_tables, unnest($1::text[]) as privilege
        where schemaname = 'public'
          and tablename <> 'schema_migrations'
          and not has_table_privilege(
                $2, format('%I.%I', schemaname, tablename), privilege)
        group by tablename
        order by tablename`,
      [WRITES, APP_ROLE],
    );

    assert.deepEqual(rows, []);
  });

  test('never truncates', async () => {
    const { rows } = await testDb.db.query<{ table: string }>(
      `select tablename as table
         from pg_tables
        where schemaname = 'public'
          and has_table_privilege(
                $1, format('%I.%I', schemaname, tablename), 'truncate')`,
      [APP_ROLE],
    );

    assert.deepEqual(rows, []);
  });

  test('cannot reach dbmate bookkeeping', async () => {
    const { rows } = await testDb.db.query<{ reachable: boolean }>(
      `select has_table_privilege($1, 'public.schema_migrations', 'select')
                as reachable`,
      [APP_ROLE],
    );

    assert.equal(rows[0]?.reachable, false);
  });

  test('creates nothing', async () => {
    const { rows } = await testDb.db.query<{ create: boolean; usage: boolean }>(
      `select has_schema_privilege($1, 'public', 'create') as create,
              has_schema_privilege($1, 'public', 'usage') as usage`,
      [APP_ROLE],
    );

    assert.deepEqual(rows[0], { create: false, usage: true });
  });
});

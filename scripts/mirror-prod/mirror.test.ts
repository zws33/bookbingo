import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertLocal, MAINTENANCE_URL, MIRROR_URL } from './mirror.js';

test('the mirror targets are loopback', () => {
  assert.doesNotThrow(() => assertLocal(MAINTENANCE_URL));
  assert.doesNotThrow(() => assertLocal(MIRROR_URL));
});

test('the mirror database is not named _test, so the test harness refuses it', () => {
  const database = new URL(MIRROR_URL).pathname.replace(/^\//, '');
  assert.equal(database.endsWith('_test'), false);
});

test('the mirror is not the port the test database uses', () => {
  assert.notEqual(new URL(MIRROR_URL).port, '5433');
});

test('assertLocal refuses a remote host', () => {
  assert.throws(
    () => assertLocal('postgres://u:p@ep-x.neon.tech/bookbingo'),
    /Refusing to drop a database on ep-x\.neon\.tech/,
  );
});

test('assertLocal refuses a value that is not a postgres URL', () => {
  assert.throws(() => assertLocal('bookbingo'), /is not a URL/);
});

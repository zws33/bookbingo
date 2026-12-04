import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  describeTarget,
  isLoopback,
  parsePostgresUrl,
  sslFor,
} from './postgres.js';

const LOCAL = 'postgres://postgres:postgres@localhost:5433/bookbingo_test';
const REMOTE = 'postgresql://u:p@ep-x.neon.tech/neondb?sslmode=require';

test('parsePostgresUrl', async (t) => {
  await t.test('accepts both postgres schemes', () => {
    assert.equal(parsePostgresUrl(LOCAL, 'test').protocol, 'postgres:');
    assert.equal(parsePostgresUrl(REMOTE, 'test').protocol, 'postgresql:');
  });

  await t.test('rejects a non-URL value', () => {
    assert.throws(
      () => parsePostgresUrl('bookbingo_test', '--database-url'),
      /from --database-url is not a URL/,
    );
  });

  await t.test('rejects a non-postgres scheme', () => {
    assert.throws(
      () => parsePostgresUrl('https://example.com/db', '--database-url'),
      /from --database-url is https:\/\/, not postgres/,
    );
  });

  await t.test('names the source it was given', () => {
    assert.throws(
      () => parsePostgresUrl('not-a-url', 'TEST_DATABASE_URL'),
      /from TEST_DATABASE_URL is not a URL/,
    );
  });
});

test('isLoopback covers both spellings and nothing else', () => {
  assert.equal(isLoopback('localhost'), true);
  assert.equal(isLoopback('127.0.0.1'), true);
  assert.equal(isLoopback('ep-x.neon.tech'), false);
  assert.equal(isLoopback('localhost.evil.test'), false);
});

test('sslFor is off for loopback and verified elsewhere', () => {
  assert.equal(sslFor(LOCAL), false);
  assert.deepEqual(sslFor(REMOTE), { rejectUnauthorized: true });
});

test('describeTarget omits the password', () => {
  assert.equal(describeTarget(REMOTE), 'ep-x.neon.tech/neondb as u');
  assert.equal(
    describeTarget(LOCAL),
    'localhost:5433/bookbingo_test as postgres',
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countIgnoredErrors } from './docker.js';

test('countIgnoredErrors reads the count pg_restore reports', () => {
  assert.equal(
    countIgnoredErrors(
      'pg_restore: error: could not execute query: ERROR:  extension "neon" is not available\n' +
        'pg_restore: warning: errors ignored on restore: 3\n',
    ),
    3,
  );
});

test('countIgnoredErrors is zero when pg_restore reported no count', () => {
  assert.equal(countIgnoredErrors(''), 0);
  assert.equal(
    countIgnoredErrors('pg_restore: error: connection to server failed\n'),
    0,
  );
});

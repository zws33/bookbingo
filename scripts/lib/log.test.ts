import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeError, elapsed } from './log.js';

test('elapsed reports milliseconds under a second', (context) => {
  context.mock.method(Date, 'now', () => 1250);

  assert.equal(elapsed(1000), '250ms');
});

test('elapsed reports seconds above one', (context) => {
  context.mock.method(Date, 'now', () => 2500);

  assert.equal(elapsed(1000), '1.5s');
});

test('describeError carries the SQLSTATE and the fields pg puts on the error', () => {
  const error = Object.assign(new Error('duplicate key value'), {
    code: '23505',
    detail: 'Key (id)=(1) already exists.',
    constraint: 'users_pkey',
  });

  assert.equal(
    describeError(error),
    'duplicate key value [SQLSTATE 23505]\n  detail: Key (id)=(1) already exists.',
  );
});

test('describeError leaves a plain error alone', () => {
  assert.equal(
    describeError(new Error('no route to host')),
    'no route to host',
  );
});

test('describeError stringifies a thrown non-error', () => {
  assert.equal(describeError('boom'), 'boom');
});

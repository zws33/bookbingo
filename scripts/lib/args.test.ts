import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagValue, hasFlag, optionalFlagValue } from './args.js';

test('flagValue', async (t) => {
  await t.test('reads --name value', () => {
    assert.equal(flagValue(['--database-url', 'x'], '--database-url'), 'x');
  });

  await t.test('reads --name=value', () => {
    assert.equal(flagValue(['--database-url=x'], '--database-url'), 'x');
  });

  await t.test('is undefined when the flag is absent', () => {
    assert.equal(flagValue(['--dry-run'], '--database-url'), undefined);
  });

  await t.test('reads past the other flags a script takes', () => {
    assert.equal(
      flagValue(
        ['--project', 'bookbingo-prod', '--database-url', 'x', '--dry-run'],
        '--database-url',
      ),
      'x',
    );
  });

  await t.test('does not mistake another flag value for its own', () => {
    assert.equal(
      flagValue(['--project', 'bookbingo-prod'], '--database-url'),
      undefined,
    );
  });

  await t.test('rejects a flag with no value', () => {
    assert.throws(
      () => flagValue(['--database-url'], '--database-url'),
      /was given no value/,
    );
    assert.throws(
      () => flagValue(['--database-url', '--dry-run'], '--database-url'),
      /was given no value/,
    );
    assert.throws(
      () => flagValue(['--database-url='], '--database-url'),
      /was given no value/,
    );
  });
});

test('hasFlag', async (t) => {
  await t.test('finds a bare flag', () => {
    assert.equal(hasFlag(['--dry-run'], '--dry-run'), true);
  });

  await t.test('finds a flag given a value', () => {
    assert.equal(hasFlag(['--reuse=last.dump'], '--reuse'), true);
  });

  await t.test('is false when absent', () => {
    assert.equal(hasFlag(['--dry-run'], '--reuse'), false);
  });

  await t.test('does not match a longer flag that starts the same', () => {
    assert.equal(hasFlag(['--reuse-all'], '--reuse'), false);
  });
});

test('optionalFlagValue', async (t) => {
  await t.test('is present with no value for a bare flag', () => {
    assert.deepEqual(optionalFlagValue(['--reuse'], '--reuse'), {
      present: true,
      value: undefined,
    });
  });

  await t.test('carries an inline value', () => {
    assert.deepEqual(optionalFlagValue(['--reuse=last.dump'], '--reuse'), {
      present: true,
      value: 'last.dump',
    });
  });

  await t.test('leaves a following argument alone', () => {
    assert.deepEqual(optionalFlagValue(['--reuse', '--dry-run'], '--reuse'), {
      present: true,
      value: undefined,
    });
  });

  await t.test('is absent when the flag is not given', () => {
    assert.deepEqual(optionalFlagValue(['--dry-run'], '--reuse'), {
      present: false,
      value: undefined,
    });
  });

  await t.test('rejects an inline form with no value', () => {
    assert.throws(
      () => optionalFlagValue(['--reuse='], '--reuse'),
      /was given no value/,
    );
  });
});

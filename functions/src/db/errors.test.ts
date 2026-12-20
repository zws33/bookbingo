import { test, describe, expect } from 'vitest';
import { classifyDbFailure } from './errors.js';
import { DomainError } from '../common/errors.js';
import { toDomainError } from '../common/pgErrors.js';

const FIELDS = { repository: 'challenges', operation: 'create' };

const RULES = {
  constraints: {
    memberships_challenge_id_fkey: ['not-found', 'That challenge is gone.'],
  } as const,
  malformedId: 'That challenge is gone.',
};

function pgError(code: string, constraint?: string): Error {
  return Object.assign(new Error('violates constraint'), {
    code,
    ...(constraint !== undefined && { constraint }),
  });
}

const classify = (error: unknown) =>
  classifyDbFailure(error, toDomainError(error, RULES), FIELDS);

describe('classifyDbFailure', () => {
  test('a claimed violation is a rejection, carrying the sqlstate and constraint', () => {
    const { level, fields } = classify(
      pgError('23503', 'memberships_challenge_id_fkey'),
    );

    expect(level).toBe('rejected');
    expect(fields).toEqual({
      ...FIELDS,
      sqlstate: '23503',
      constraint: 'memberships_challenge_id_fkey',
      kind: 'not-found',
    });
  });

  test('a malformed id is a rejection even though no constraint names it', () => {
    const { level, fields } = classify(pgError('22P02'));

    expect(level).toBe('rejected');
    expect(fields.sqlstate).toBe('22P02');
    expect(fields.constraint).toBeUndefined();
    expect(fields.kind).toBe('not-found');
  });

  test('a violation no rule claims is a failure, not a rejection', () => {
    const { level, fields } = classify(pgError('23505', 'tags_label_key'));

    expect(level).toBe('failed');
    expect(fields).toEqual({
      ...FIELDS,
      sqlstate: '23505',
      constraint: 'tags_label_key',
    });
  });

  test('an infrastructure error is a failure', () => {
    const { level, fields } = classify(pgError('ECONNREFUSED'));

    expect(level).toBe('failed');
    expect(fields.sqlstate).toBe('ECONNREFUSED');
  });

  test("the repository's own DomainError is silent — nothing broke", () => {
    const own = new DomainError('not-found', 'That challenge is gone.');

    const { level, fields } = classifyDbFailure(own, own, FIELDS);

    expect(level).toBe('silent');
    expect(fields).toEqual(FIELDS);
  });

  test('a throw that is not an Error at all is silent here', () => {
    const { level } = classifyDbFailure('boom', 'boom', FIELDS);

    expect(level).toBe('silent');
  });

  test('an Error with no code is silent — it did not come from pg', () => {
    const plain = new Error('insert into tags returned no id');

    const { level } = classifyDbFailure(plain, plain, FIELDS);

    expect(level).toBe('silent');
  });
});

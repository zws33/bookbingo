import { test, describe, expect } from 'vitest';
import { describeError } from './observability.js';

describe('describeError', () => {
  test('flattens name and message', () => {
    const fields = describeError(new TypeError('boom'));

    expect(fields.errorName).toBe('TypeError');
    expect(fields.errorMessage).toBe('boom');
    expect(typeof fields.stack).toBe('string');
  });

  test('lifts an Error cause, including its diagnostic code', () => {
    // The shape undici throws: a useless outer message wrapping the real reason.
    const error = new Error('fetch failed', {
      cause: Object.assign(new Error('connect ETIMEDOUT 1.2.3.4:443'), {
        code: 'UND_ERR_CONNECT_TIMEOUT',
      }),
    });

    const fields = describeError(error);

    expect(fields.errorMessage).toBe('fetch failed');
    expect(fields.causeName).toBe('Error');
    expect(fields.causeMessage).toBe('connect ETIMEDOUT 1.2.3.4:443');
    expect(fields.causeCode).toBe('UND_ERR_CONNECT_TIMEOUT');
  });

  test('stringifies a non-Error cause', () => {
    const fields = describeError(new Error('outer', { cause: 'plain string' }));

    expect(fields.causeMessage).toBe('plain string');
    expect(fields.causeName).toBeUndefined();
  });

  test('handles a thrown non-Error', () => {
    const fields = describeError('just a string');

    expect(fields.errorName).toBe('NonError');
    expect(fields.errorMessage).toBe('just a string');
  });
});

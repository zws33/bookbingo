import type { FunctionsError } from 'firebase/functions';

/**
 * The callable's error code, e.g. `functions/unavailable`, which pairs a
 * client failure with the function's log for the same request. Its own module
 * so callers don't pull in `callable.ts`, which initialises Firebase on import.
 */
export function errorCode(error: unknown): string {
  const code = (error as Partial<FunctionsError> | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

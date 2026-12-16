import type { FunctionsError } from 'firebase/functions';

/**
 * The callable's error code, e.g. `functions/unavailable`. This is the field
 * that pairs a client-side failure with the event the function logged for the
 * same request, so log it on every failure.
 *
 * Its own module because `callable.ts` initialises Firebase on import, which a
 * component reading a code has no reason to do.
 */
export function errorCode(error: unknown): string {
  const code = (error as Partial<FunctionsError> | null)?.code;
  return typeof code === 'string' ? code : 'unknown';
}

import { errorCode } from './errorCode';

const DISMISSED = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
]);

/** Null when the visitor closed the popup themselves. */
export function signInErrorMessage(error: unknown): string | null {
  const code = errorCode(error);
  if (DISMISSED.has(code)) return null;
  if (code === 'auth/popup-blocked') {
    return 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Could not reach Google. Check your connection and try again.';
  }
  return 'Sign-in failed. Please try again.';
}

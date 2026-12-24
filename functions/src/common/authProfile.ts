import type { UserProfile } from '@bookbingo/lib-types';
import type { CallableRequest } from 'firebase-functions/v2/https';

export type AuthData = NonNullable<CallableRequest<unknown>['auth']>;

export function claimedName({ token }: AuthData): string {
  const name: unknown = token.name;
  return typeof name === 'string' ? name.trim() : '';
}

/**
 * Name and photo come from the verified token rather than the request body, so
 * a caller cannot write someone else's name onto their own profile or post an
 * arbitrary image URL.
 */
export function profileFromAuth(auth: AuthData): UserProfile {
  return {
    id: auth.uid,
    name: claimedName(auth) || 'User',
    photoURL: auth.token.picture ?? null,
  };
}

import type { CallableRequest } from 'firebase-functions/v2/https';
import { parseRequest, requireAuth } from '../callable.js';
import { claimedName, profileFromAuth } from '../common/authProfile.js';
import { logEvent, reportWriteFailure } from '../observability.js';
import type { UserProfileRepository } from './store.js';
import { GetUserProfileRequestSchema } from './schema.js';
import type { UserProfile } from '@bookbingo/lib-types';

export function userHandlers(usersRepo: UserProfileRepository) {
  return {
    async list(request: CallableRequest<unknown>): Promise<UserProfile[]> {
      requireAuth(request, 'load users');
      return usersRepo.list();
    },

    /**
     * One profile, or null.
     *
     * A missing document is not an error: the leaderboard links to any user id
     * that appears in the readings, including one whose profile was never
     * written.
     */
    async get(request: CallableRequest<unknown>): Promise<UserProfile | null> {
      requireAuth(request, 'load a profile');
      const { userId } = parseRequest(
        GetUserProfileRequestSchema,
        request.data,
      );
      return usersRepo.get(userId);
    },

    async sync(request: CallableRequest<unknown>): Promise<UserProfile> {
      const auth = requireAuth(request, 'save your profile');
      const { uid } = auth;
      const profile = profileFromAuth(auth);

      try {
        await usersRepo.upsert(profile);
      } catch (error) {
        reportWriteFailure(error, 'user.sync', { uid });
      }

      logEvent('user.sync', {
        uid,
        outcome: 'ok',
        hasName: claimedName(auth) !== '',
        hasPhoto: profile.photoURL !== null,
      });
      return profile;
    },
  };
}

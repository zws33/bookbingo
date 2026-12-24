import type { CallableRequest } from 'firebase-functions/v2/https';
import { parseRequest, requireAuth } from '../callable.js';
import { profileFromAuth } from '../common/authProfile.js';
import { logEvent, reportWriteFailure } from '../observability.js';
import type { UserProfileRepository } from '../users/store.js';
import { SubmitFeedbackRequestSchema } from './schema.js';
import type { FeedbackRepository } from './store.js';

export function feedbackHandlers(
  feedbackRepo: FeedbackRepository,
  usersRepo: UserProfileRepository,
) {
  return {
    async submit(request: CallableRequest<unknown>): Promise<{ id: string }> {
      const auth = requireAuth(request, 'submit feedback');
      const report = parseRequest(SubmitFeedbackRequestSchema, request.data);
      const fields = { uid: auth.uid, type: report.type };

      let id: string;
      try {
        // Profile sync runs in the background after sign-in, so the row the
        // foreign key needs may not exist yet.
        await usersRepo.upsert(profileFromAuth(auth));
        id = await feedbackRepo.save(auth.uid, report);
      } catch (error) {
        reportWriteFailure(error, 'feedback.save', fields);
      }

      logEvent('feedback.save', { ...fields, outcome: 'ok', feedbackId: id });
      return { id };
    },
  };
}

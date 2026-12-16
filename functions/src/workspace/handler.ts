import type { CallableRequest } from 'firebase-functions/v2/https';
import { MissingBookError } from '../books/errors.js';
import { attachBooks } from '../books/join.js';
import type { BookRepository } from '../books/store.js';
import { parseRequest, requireAuth } from '../callable.js';
import { denied, requireActiveMembership } from '../challenges/access.js';
import { hasPermission } from '../challenges/permissions.js';
import type { ChallengeRepository } from '../challenges/store.js';
import { logFailure } from '../observability.js';
import type { ReadingRepository } from '../readings/store.js';
import { toScoringInputs } from '../scoring/present.js';
import { scoreCalculator } from '../scoring/scoreCalculator.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { TagRepository } from '../tags/store.js';
import { toWorkspaceDTO, type WorkspaceDTO } from './present.js';
import { GetWorkspaceRequestSchema } from './schema.js';

export function workspaceHandlers(
  readingsRepo: ReadingRepository,
  booksRepo: BookRepository,
  challengesRepo: ChallengeRepository,
  tagsRepo: TagRepository,
  scoringConfigRepo: ScoringConfigRepository,
) {
  return {
    /**
     * The caller's own readings, eligible sets, selections and freebie, with
     * the vocabulary and the score they produce.
     *
     * No `userId` parameter: the eligible set and the unselected tags are the
     * member's working notes, and nothing publishes them. `readings.list`
     * remains the view of someone else's collection, which carries selections
     * only.
     */
    async get(request: CallableRequest<unknown>): Promise<WorkspaceDTO> {
      const { uid } = requireAuth(request, 'load your workspace');
      const { challengeId } = parseRequest(
        GetWorkspaceRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(
        challengesRepo,
        challengeId,
        uid,
      );
      if (!hasPermission(membership.role, 'challenge.read')) {
        throw denied(membership, 'challenge.read');
      }

      const [readings, tags, engine, challenge] = await Promise.all([
        readingsRepo.list(challengeId, uid),
        tagsRepo.listByChallenge(challengeId),
        scoringConfigRepo.getEngine(challengeId),
        challengesRepo.get(challengeId),
      ]);

      try {
        return toWorkspaceDTO({
          challengeId,
          tagCap: challenge.tagCap,
          tags,
          readings: await attachBooks(booksRepo, readings),
          score: scoreCalculator(
            engine,
            tags.length,
          )(toScoringInputs(readings)),
        });
      } catch (error) {
        if (error instanceof MissingBookError) {
          logFailure('workspace.get', error, {
            challengeId,
            uid,
            outcome: 'error',
            bookIds: error.bookIds,
          });
        }
        throw error;
      }
    },
  };
}

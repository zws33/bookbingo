import type { CallableRequest } from 'firebase-functions/v2/https';
import { MissingBookError } from '../books/errors.js';
import { attachBooks } from '../books/join.js';
import type { BookRepository } from '../books/store.js';
import { parseRequest, requireAuth } from '../callable.js';
import {
  denied,
  requireActiveMembership,
  requireWritableChallenge,
} from '../challenges/access.js';
import { hasPermission } from '../challenges/permissions.js';
import type { ChallengeRepository } from '../challenges/store.js';
import { DomainError } from '../common/errors.js';
import { optimizeTagPlanExactly } from '../domain/optimizerFlow.js';
import type { TagPlanner } from '../domain/tagPlan.js';
import { logEvent, logFailure, reportWriteFailure } from '../observability.js';
import { isCompleted } from '../readings/present.js';
import type { Reading, ReadingRepository } from '../readings/store.js';
import { validateDistinctTags } from '../readings/validate.js';
import { toScoringInputs } from '../scoring/present.js';
import { scoreCalculator } from '../scoring/scoreCalculator.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { TagRepository } from '../tags/store.js';
import { toWorkspaceDTO, type WorkspaceDTO } from '../workspace/present.js';
import {
  readPlan,
  toPlanScoringInputs,
  type TagPlanDTO,
  type TagPlanEntryDTO,
} from './present.js';
import {
  ApplyTagPlanRequestSchema,
  RecommendTagPlanRequestSchema,
} from './schema.js';

const READING_GONE = 'That reading no longer exists.';

/**
 * Both planners read the order of the `candidates` map, so it is built from
 * `list`, whose order is fixed by the query. A reading with no eligible tags
 * has nothing to assign and is left out — including it would only widen the
 * plan with empty entries.
 *
 * A planned book is left out too: it cannot hold a scoring tag, so proposing
 * one would be a plan the member could not apply.
 */
function toCandidates(
  readings: readonly Reading[],
): Map<string, ReadonlySet<string>> {
  return new Map(
    readings
      .filter(
        (reading) => isCompleted(reading) && reading.eligibleTagIds.length > 0,
      )
      .map((reading) => [reading.id, new Set(reading.eligibleTagIds)]),
  );
}

export function optimizerHandlers(
  readingsRepo: ReadingRepository,
  booksRepo: BookRepository,
  challengesRepo: ChallengeRepository,
  tagsRepo: TagRepository,
  scoringConfigRepo: ScoringConfigRepository,
  planTags: TagPlanner = optimizeTagPlanExactly,
) {
  /**
   * The plan covers the caller's own collection only (reading-model intent:
   * the workspace is private), so an id from someone else's reads as missing
   * rather than as a permission failure.
   */
  function requireOwnReadings(
    entries: readonly TagPlanEntryDTO[],
    freebieReadingId: string | null,
    own: readonly Reading[],
  ): void {
    const byId = new Map(own.map((reading) => [reading.id, reading]));
    const ownIds = new Set(own.map((reading) => reading.id));
    const seen = new Set<string>();
    for (const { readingId, scoringTagIds } of entries) {
      if (seen.has(readingId)) {
        throw new DomainError(
          'invalid-input',
          'A plan cannot name the same reading twice.',
        );
      }
      seen.add(readingId);
      const reading = byId.get(readingId);
      if (!reading) {
        throw new DomainError('not-found', READING_GONE);
      }
      // `toCandidates` never proposes a planned book, so this catches a plan
      // the caller assembled rather than one we returned.
      if (scoringTagIds.length > 0 && !isCompleted(reading)) {
        throw new DomainError(
          'conflict',
          'A book you have not read yet cannot count toward your score.',
        );
      }
      validateDistinctTags(scoringTagIds);
    }
    if (freebieReadingId !== null && !ownIds.has(freebieReadingId)) {
      throw new DomainError('not-found', READING_GONE);
    }
  }

  return {
    /**
     * The best distribution of scoring tags across the caller's collection,
     * written nowhere. The member keeps it, edits it or discards it; applying
     * it is a separate call.
     */
    async recommend(request: CallableRequest<unknown>): Promise<TagPlanDTO> {
      const { uid } = requireAuth(request, 'plan your tags');
      const { challengeId } = parseRequest(
        RecommendTagPlanRequestSchema,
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

      const calculateScore = scoreCalculator(engine, tags.length);
      const currentScore = calculateScore(toScoringInputs(readings));

      const candidates = toCandidates(readings);
      // A draft challenge can have no vocabulary and a new member no eligible
      // tags; the planner's bounds reject both as corrupt input, so neither
      // reaches it.
      if (tags.length === 0 || candidates.size === 0) {
        logEvent('optimizer.recommend', {
          uid,
          outcome: 'ok',
          challengeId,
          readingCount: 0,
          score: currentScore.score,
        });
        return {
          entries: [],
          freebieReadingId: null,
          score: currentScore,
          currentScore,
        };
      }

      const { entries, freebieReadingId } = readPlan(
        planTags(candidates, tags.length, challenge.tagCap),
        challenge.tagCap,
      );
      const score = calculateScore(
        toPlanScoringInputs(entries, freebieReadingId),
      );

      logEvent('optimizer.recommend', {
        uid,
        outcome: 'ok',
        challengeId,
        readingCount: entries.length,
        score: score.score,
        currentScore: currentScore.score,
      });

      return { entries, freebieReadingId, score, currentScore };
    },

    /**
     * Writes a plan across the collection in one transaction, freebie first.
     * Partial application is what makes it one call rather than a loop of tag
     * edits: a plan half-written is over the cap on some readings and under it
     * on others, which is not a state the member asked for.
     */
    async apply(request: CallableRequest<unknown>): Promise<WorkspaceDTO> {
      const { uid } = requireAuth(request, 'apply a tag plan');
      const { challengeId, entries, freebieReadingId } = parseRequest(
        ApplyTagPlanRequestSchema,
        request.data,
      );

      const { challenge } = await requireWritableChallenge(
        challengesRepo,
        challengeId,
        uid,
      );
      const [readings, tags, engine] = await Promise.all([
        readingsRepo.list(challengeId, uid),
        tagsRepo.listByChallenge(challengeId),
        scoringConfigRepo.getEngine(challengeId),
      ]);
      requireOwnReadings(entries, freebieReadingId, readings);

      try {
        await readingsRepo.applyPlan(
          challengeId,
          uid,
          entries,
          freebieReadingId,
        );
      } catch (error) {
        reportWriteFailure(error, 'optimizer.apply', {
          uid,
          challengeId,
          readingCount: entries.length,
          freebieReadingId,
        });
      }

      logEvent('optimizer.apply', {
        uid,
        outcome: 'ok',
        challengeId,
        readingCount: entries.length,
        freebieReadingId,
      });

      // Re-read rather than projected from the request: the plan is applied
      // per reading, and `commitment` and the score follow from what the write
      // produced.
      const applied = await readingsRepo.list(challengeId, uid);
      try {
        return toWorkspaceDTO({
          challengeId,
          tagCap: challenge.tagCap,
          tags,
          readings: await attachBooks(booksRepo, applied),
          score: scoreCalculator(engine, tags.length)(toScoringInputs(applied)),
        });
      } catch (error) {
        if (error instanceof MissingBookError) {
          logFailure('optimizer.apply', error, {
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

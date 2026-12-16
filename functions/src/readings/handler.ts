import type { CallableRequest } from 'firebase-functions/v2/https';
import type { ZodType } from 'zod/v4';
import { parseRequest, requireAuth } from '../callable.js';
import { MissingBookError } from '../books/errors.js';
import { attachBooks } from '../books/join.js';
import type { BookRepository } from '../books/store.js';
import { denied, requireActiveMembership } from '../challenges/access.js';
import {
  canEditOthersReading,
  hasPermission,
  statusAllows,
} from '../challenges/permissions.js';
import type {
  Challenge,
  ChallengeRepository,
  Membership,
} from '../challenges/store.js';
import { DomainError } from '../common/errors.js';
import { logEvent, logFailure, reportWriteFailure } from '../observability.js';
import { toReadingDTO, type ReadingDTO } from './present.js';
import type { Reading, ReadingRepository } from './store.js';
import {
  CreateChallengeReadingRequestSchema,
  DeleteChallengeReadingRequestSchema,
  GetLeaderboardRequestSchema,
  ListChallengeReadingsRequestSchema,
  MoveFreebieRequestSchema,
  ReadingTagRequestSchema,
  ReplaceReadingTagsRequestSchema,
} from './schema.js';
import { toScoringInputs, type ScoreDTO } from '../scoring/present.js';
import { scoreCalculator } from '../scoring/scoreCalculator.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { TagRepository } from '../tags/store.js';
import { validateDistinctTags } from './validate.js';

const READINGS_FROZEN = 'This challenge is not taking readings right now.';

const READING_GONE = 'That reading no longer exists.';

export interface LeaderboardRow {
  userId: string;
  name: string;
  photoURL: string | null;
  score: number;
  /** Scoring readings only, so it agrees with `score.totalBooks` on `list`. */
  bookCount: number;
}

export function readingHandlers(
  readingsRepo: ReadingRepository,
  booksRepo: BookRepository,
  challengesRepo: ChallengeRepository,
  tagsRepo: TagRepository,
  scoringConfigRepo: ScoringConfigRepository,
) {
  /**
   * Returns the challenge rather than only gating on it: every write needs
   * `tagCap` to validate against, and reading it separately would double the
   * query.
   */
  async function requireWritableChallenge(
    challengeId: string,
    uid: string,
  ): Promise<{ membership: Membership; challenge: Challenge }> {
    const membership = await requireActiveMembership(
      challengesRepo,
      challengeId,
      uid,
    );
    if (!hasPermission(membership.role, 'reading.write.own')) {
      throw denied(membership, 'reading.write.own');
    }

    const challenge = await challengesRepo.get(challengeId);
    if (!statusAllows(challenge.status, 'readingWrite')) {
      throw new DomainError('conflict', READINGS_FROZEN, {
        status: challenge.status,
      });
    }

    return { membership, challenge };
  }

  /**
   * Editing someone else's reading needs `reading.write.any` *and* a strictly
   * higher rank than the author (rule 18), so the author's membership is read
   * to compare against. An author who is no longer active has no rank to
   * outrank, and their reading is reported missing rather than edited.
   */
  async function requireEditableReading(
    challengeId: string,
    readingId: string,
    actor: Membership,
  ): Promise<Reading> {
    const reading = await readingsRepo.get(challengeId, readingId);
    if (!reading) throw new DomainError('not-found', READING_GONE);
    if (reading.userId === actor.userId) return reading;

    const author = await challengesRepo.getMembership(
      challengeId,
      reading.userId,
    );
    if (author?.status !== 'active') {
      throw new DomainError('not-found', READING_GONE);
    }
    if (!canEditOthersReading(actor.role, author.role)) {
      throw denied(actor, 'reading.write.any');
    }

    return reading;
  }

  /**
   * The guards and the log for every per-reading tag write. `operation` is a
   * field rather than the event name so one query covers every tag edit; the
   * repository logs its own `db.*` under the same trace.
   */
  async function editTags<T extends { challengeId: string; readingId: string }>(
    request: CallableRequest<unknown>,
    operation: string,
    schema: ZodType<T>,
    write: (data: T, challenge: Challenge) => Promise<Reading>,
  ): Promise<ReadingDTO> {
    const { uid } = requireAuth(request, 'change a reading');
    const data = parseRequest(schema, request.data);

    const { membership, challenge } = await requireWritableChallenge(
      data.challengeId,
      uid,
    );
    const existing = await requireEditableReading(
      data.challengeId,
      data.readingId,
      membership,
    );

    let reading: Reading;
    try {
      reading = await write(data, challenge);
    } catch (error) {
      reportWriteFailure(error, 'reading.tags', {
        uid,
        operation,
        challengeId: data.challengeId,
        readingId: data.readingId,
        authorId: existing.userId,
      });
    }

    logEvent('reading.tags', {
      uid,
      operation,
      outcome: 'ok',
      challengeId: data.challengeId,
      readingId: data.readingId,
      authorId: existing.userId,
      eligibleCount: reading.eligibleTagIds.length,
      scoringCount: reading.scoringTagIds.length,
    });

    const [joined] = await attachBooks(booksRepo, [reading]);
    if (!joined) throw new MissingBookError([reading.bookId]);
    return toReadingDTO(joined, challenge.tagCap);
  }

  return {
    /**
     * One member's readings, newest first, with their score.
     *
     * The target's membership is checked as well as the caller's: a `left`
     * member's readings stay out of sight until they rejoin (rule 25), and
     * they are not in the roster to navigate to meanwhile.
     */
    async list(
      request: CallableRequest<unknown>,
    ): Promise<{ readings: ReadingDTO[]; score: ScoreDTO }> {
      const { uid } = requireAuth(request, 'load readings');
      const { challengeId, userId } = parseRequest(
        ListChallengeReadingsRequestSchema,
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
      if (userId !== uid) {
        await requireActiveMembership(challengesRepo, challengeId, userId);
      }
      const [readings, tags, engine, challenge] = await Promise.all([
        readingsRepo.list(challengeId, userId),
        tagsRepo.listByChallenge(challengeId),
        scoringConfigRepo.getEngine(challengeId),
        challengesRepo.get(challengeId),
      ]);
      const calculateScore = scoreCalculator(engine, tags.length);

      try {
        const joined = await attachBooks(booksRepo, readings);
        return {
          readings: joined.map((reading) =>
            toReadingDTO(reading, challenge.tagCap),
          ),
          score: calculateScore(toScoringInputs(readings)),
        };
      } catch (error) {
        if (error instanceof MissingBookError) {
          logFailure('reading.list', error, {
            challengeId,
            userId,
            outcome: 'error',
            bookIds: error.bookIds,
          });
        }
        throw error;
      }
    },

    /**
     * Scores every active member, highest first. A member with no readings
     * still appears, with a zero score (rule 15).
     */
    async leaderboard(
      request: CallableRequest<unknown>,
    ): Promise<LeaderboardRow[]> {
      const { uid } = requireAuth(request, 'load the leaderboard');
      const { challengeId } = parseRequest(
        GetLeaderboardRequestSchema,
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
      // Resolved once, outside the loop: a member's rank is never computed
      // under a different engine from their neighbour's.
      const [members, byUser, tags, engine] = await Promise.all([
        challengesRepo.listMembers(challengeId),
        readingsRepo.listByChallenge(challengeId),
        tagsRepo.listByChallenge(challengeId),
        scoringConfigRepo.getEngine(challengeId),
      ]);
      const calculateScore = scoreCalculator(engine, tags.length);

      return members
        .filter((member) => member.status === 'active')
        .map((member) => {
          const readings = byUser.get(member.userId) ?? [];
          const breakdown = calculateScore(toScoringInputs(readings));
          return {
            userId: member.userId,
            name: member.name,
            photoURL: member.photoURL,
            score: breakdown.score,
            bookCount: breakdown.totalBooks,
          };
        })
        .sort((a, b) => b.score - a.score);
    },

    async create(
      request: CallableRequest<unknown>,
    ): Promise<{ readingId: string }> {
      const { uid } = requireAuth(request, 'log a reading');
      const { challengeId, bookId, eligibleTagIds, isFreebie } = parseRequest(
        CreateChallengeReadingRequestSchema,
        request.data,
      );

      await requireWritableChallenge(challengeId, uid);
      validateDistinctTags(eligibleTagIds);

      let readingId: string;
      try {
        readingId = await readingsRepo.create(challengeId, uid, {
          bookId,
          eligibleTagIds,
          isFreebie,
        });
      } catch (error) {
        reportWriteFailure(error, 'reading.create', {
          uid,
          challengeId,
          bookId,
          tagCount: eligibleTagIds.length,
        });
      }

      logEvent('reading.create', {
        uid,
        outcome: 'ok',
        challengeId,
        readingId,
        bookId,
        tagCount: eligibleTagIds.length,
        isFreebie,
      });
      return { readingId };
    },

    addEligibleTag(request: CallableRequest<unknown>): Promise<ReadingDTO> {
      return editTags(
        request,
        'addEligibleTag',
        ReadingTagRequestSchema,
        ({ challengeId, readingId, tagId }) =>
          readingsRepo.addEligibleTag(challengeId, readingId, tagId),
      );
    },

    removeEligibleTag(request: CallableRequest<unknown>): Promise<ReadingDTO> {
      return editTags(
        request,
        'removeEligibleTag',
        ReadingTagRequestSchema,
        ({ challengeId, readingId, tagId }) =>
          readingsRepo.removeEligibleTag(challengeId, readingId, tagId),
      );
    },

    replaceEligibleTags(
      request: CallableRequest<unknown>,
    ): Promise<ReadingDTO> {
      return editTags(
        request,
        'replaceEligibleTags',
        ReplaceReadingTagsRequestSchema,
        ({ challengeId, readingId, tagIds }) => {
          validateDistinctTags(tagIds);
          return readingsRepo.replaceEligibleTags(
            challengeId,
            readingId,
            tagIds,
          );
        },
      );
    },

    addScoringTag(request: CallableRequest<unknown>): Promise<ReadingDTO> {
      return editTags(
        request,
        'addScoringTag',
        ReadingTagRequestSchema,
        ({ challengeId, readingId, tagId }) =>
          readingsRepo.addScoringTag(challengeId, readingId, tagId),
      );
    },

    removeScoringTag(request: CallableRequest<unknown>): Promise<ReadingDTO> {
      return editTags(
        request,
        'removeScoringTag',
        ReadingTagRequestSchema,
        ({ challengeId, readingId, tagId }) =>
          readingsRepo.removeScoringTag(challengeId, readingId, tagId),
      );
    },

    replaceScoringTags(request: CallableRequest<unknown>): Promise<ReadingDTO> {
      return editTags(
        request,
        'replaceScoringTags',
        ReplaceReadingTagsRequestSchema,
        ({ challengeId, readingId, tagIds }) => {
          validateDistinctTags(tagIds);
          return readingsRepo.replaceScoringTags(
            challengeId,
            readingId,
            tagIds,
          );
        },
      );
    },

    /**
     * Member-scoped, so it takes no reading to guard when clearing. Moving it
     * onto a reading still goes through `requireEditableReading`.
     */
    async moveFreebie(
      request: CallableRequest<unknown>,
    ): Promise<ReadingDTO | null> {
      const { uid } = requireAuth(request, 'move your freebie');
      const { challengeId, readingId } = parseRequest(
        MoveFreebieRequestSchema,
        request.data,
      );

      const { membership, challenge } = await requireWritableChallenge(
        challengeId,
        uid,
      );
      if (readingId !== null) {
        await requireEditableReading(challengeId, readingId, membership);
      }

      let reading: Reading | undefined;
      try {
        reading = await readingsRepo.moveFreebie(challengeId, uid, readingId);
      } catch (error) {
        reportWriteFailure(error, 'reading.freebie', {
          uid,
          challengeId,
          readingId,
        });
      }

      logEvent('reading.freebie', {
        uid,
        outcome: 'ok',
        challengeId,
        readingId,
      });

      if (!reading) return null;
      const [joined] = await attachBooks(booksRepo, [reading]);
      if (!joined) throw new MissingBookError([reading.bookId]);
      return toReadingDTO(joined, challenge.tagCap);
    },

    async remove(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'delete a reading');
      const { challengeId, readingId } = parseRequest(
        DeleteChallengeReadingRequestSchema,
        request.data,
      );

      const { membership } = await requireWritableChallenge(challengeId, uid);
      const reading = await requireEditableReading(
        challengeId,
        readingId,
        membership,
      );

      try {
        await readingsRepo.remove(challengeId, readingId);
      } catch (error) {
        reportWriteFailure(error, 'reading.delete', {
          uid,
          challengeId,
          readingId,
        });
      }

      logEvent('reading.delete', {
        uid,
        outcome: 'ok',
        challengeId,
        readingId,
        authorId: reading.userId,
      });
    },
  };
}

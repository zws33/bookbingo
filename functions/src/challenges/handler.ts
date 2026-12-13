import type { CallableRequest } from 'firebase-functions/v2/https';
import { parseRequest, requireAuth } from '../callable.js';
import { DomainError } from '../common/errors.js';
import { MIN_TAGS_PER_CHALLENGE } from '../common/limits.js';
import type { Engine } from '../domain/scoringEngines.js';
import { logEvent, logWarning, reportWriteFailure } from '../observability.js';
import type { ScoringConfigRepository } from '../scoring/store.js';
import type { TagRepository } from '../tags/store.js';
import {
  denied,
  requireActiveMembership as requireActiveMembershipOf,
  requireStatusAllows as requireStatusAllowsOf,
} from './access.js';
import {
  canActivate,
  canRemove,
  canSelfDemote,
  canSetRole,
  canTransition,
  hasPermission,
  statusAllows,
} from './permissions.js';
import type { ChallengeRepository } from './store.js';
import {
  toChallengeDTO,
  toChallengeMembershipDTO,
  toMemberDTO,
  type ChallengeDTO,
  type ChallengeMembershipDTO,
  type MemberDTO,
} from './present.js';
import {
  CreateChallengeRequestSchema,
  DeleteChallengeRequestSchema,
  GetChallengeRequestSchema,
  JoinChallengeRequestSchema,
  LeaveChallengeRequestSchema,
  RemoveMemberRequestSchema,
  RotateJoinCodeRequestSchema,
  SetChallengeStatusRequestSchema,
  SetMemberRoleRequestSchema,
  SetScoringEngineRequestSchema,
  UpdateChallengeConfigRequestSchema,
  type ChallengeStatus,
} from './schema.js';

const RENAME_LOCKED = 'A complete challenge cannot be renamed.';

const CAP_LOCKED =
  'The tag cap cannot change once the challenge has started, because scores already depend on it.';

const CODE_UNKNOWN = 'That join code does not match a challenge.';

const JOIN_CLOSED = 'That challenge is complete and is not taking new members.';

const REJOIN_DENIED = 'You cannot rejoin a challenge you were removed from.';

const MEMBERSHIP_FROZEN = 'A complete challenge cannot be left.';

const MEMBERS_FROZEN =
  'Membership in a complete challenge can no longer change.';

const MEMBER_GONE = 'That member is not in this challenge.';

const NO_JOIN_CODE = 'Challenge has no join_codes row.';

const TRANSITION_DENIED =
  'A challenge moves from draft to active to complete, one step at a time.';

const ENGINE_LOCKED =
  'The scoring engine cannot change once the challenge has started, because scores already depend on it.';

/**
 * Says which half of `canActivate` failed, because the fix differs: one adds
 * tags, the other lowers the cap.
 */
function activationBlocked(tagCount: number, tagCap: number): string {
  if (tagCount < MIN_TAGS_PER_CHALLENGE) {
    return `A challenge needs at least ${MIN_TAGS_PER_CHALLENGE} tags before it can start. This one has ${tagCount}.`;
  }
  return `Tags per book is ${tagCap}, but the vocabulary holds only ${tagCount} tags. Lower the cap or add tags.`;
}

export interface ChallengeDetailDTO {
  challenge: ChallengeDTO;
  members: MemberDTO[];
  /**
   * Always present. A challenge is created with its code in one transaction
   * and loses it only when it is deleted, so an absent one is corrupt state,
   * not a case the response models. Every active member reads it; rotating it
   * is what `joinCode.manage` gates.
   */
  joinCode: string;
  /**
   * Resolved, never absent: a challenge with no configuration row is scored
   * with the default engine, so the client is told what it is scored with
   * rather than left to apply the same fallback.
   *
   * On the detail response alone, not on `ChallengeDTO` — putting it there
   * would force a join into `getChallengesByUserId`.
   */
  scoringEngine: Engine;
}

export function challengeHandlers(
  challengesRepo: ChallengeRepository,
  tagsRepo: TagRepository,
  scoringConfigRepo: ScoringConfigRepository,
) {
  // Bound to this factory's repository so the method bodies read as they did
  // when these were private. Every permission check below reads the role
  // `requireActiveMembership` returns.
  const requireActiveMembership = (challengeId: string, uid: string) =>
    requireActiveMembershipOf(challengesRepo, challengeId, uid);

  const requireStatusAllows = (
    challengeId: string,
    action: 'join' | 'memberManage' | 'configEdit',
    message: string,
  ) => requireStatusAllowsOf(challengesRepo, challengeId, action, message);

  return {
    /**
     * No permission check: the challenge does not exist yet, and the creator
     * becomes its sole owner in the same transaction (rule 38).
     *
     * The engine is written after, not in that transaction, and a failure
     * there does not fail the create: the absent row resolves to
     * `DEFAULT_ENGINE`, so what the owner is left with is a legal `draft`
     * challenge they can correct. Failing would leave them retrying into a
     * duplicate, and the alternative — the challenges store writing a table
     * the scoring module owns — is worse.
     */
    async create(
      request: CallableRequest<unknown>,
    ): Promise<{ challengeId: string; joinCode: string }> {
      const { uid } = requireAuth(request, 'create a challenge');
      const { name, tagCap, scoringEngine } = parseRequest(
        CreateChallengeRequestSchema,
        request.data,
      );

      let created: { challengeId: string; joinCode: string };
      try {
        created = await challengesRepo.create(uid, { name, tagCap });
      } catch (error) {
        reportWriteFailure(error, 'challenge.create', { uid });
      }

      if (scoringEngine !== undefined) {
        try {
          await scoringConfigRepo.setEngine(created.challengeId, scoringEngine);
        } catch (error) {
          logWarning('challenge.create.engine', error, {
            uid,
            challengeId: created.challengeId,
            engine: scoringEngine,
          });
        }
      }

      logEvent('challenge.create', {
        uid,
        outcome: 'ok',
        challengeId: created.challengeId,
        // `null` rather than the resolved default: the row was not written,
        // and the warning above is what says a requested one failed.
        engine: scoringEngine ?? null,
      });
      return created;
    },

    /** Membership is the authorization: the query returns the active ones. */
    async getMyChallenges(
      request: CallableRequest<unknown>,
    ): Promise<{ challenges: ChallengeMembershipDTO[] }> {
      const { uid } = requireAuth(request, 'load your challenges');
      const mine = await challengesRepo.getChallengesByUserId(uid);
      return { challenges: mine.map(toChallengeMembershipDTO) };
    },

    /**
     * The roster is the `active` members only. A `left` or `removed` row is
     * kept for their readings (rule 24) and is not part of the membership
     * anyone else can see.
     */
    async get(request: CallableRequest<unknown>): Promise<ChallengeDetailDTO> {
      const { uid } = requireAuth(request, 'load a challenge');
      const { challengeId } = parseRequest(
        GetChallengeRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'challenge.read')) {
        throw denied(membership, 'challenge.read');
      }

      const [challenge, members, joinCode, scoringEngine] = await Promise.all([
        challengesRepo.get(challengeId),
        challengesRepo.listMembers(challengeId),
        challengesRepo.getJoinCode(challengeId),
        scoringConfigRepo.getEngine(challengeId),
      ]);

      if (!joinCode) {
        throw new DomainError('corrupt', NO_JOIN_CODE, { challengeId });
      }

      return {
        challenge: toChallengeDTO(challenge),
        joinCode,
        scoringEngine,
        members: members
          .filter((member) => member.status === 'active')
          .map(toMemberDTO),
      };
    },

    /**
     * Gated on `configEdit`, like `tagCap`: scores depend on the engine, so it
     * locks at `active` for the same reason the cap does.
     */
    async setScoringEngine(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'change the scoring engine');
      const { challengeId, engine } = parseRequest(
        SetScoringEngineRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'config.edit')) {
        throw denied(membership, 'config.edit');
      }

      await requireStatusAllows(challengeId, 'configEdit', ENGINE_LOCKED);

      try {
        await scoringConfigRepo.setEngine(challengeId, engine);
      } catch (error) {
        reportWriteFailure(error, 'challenge.setScoringEngine', {
          uid,
          challengeId,
          engine,
        });
      }

      logEvent('challenge.setScoringEngine', {
        uid,
        outcome: 'ok',
        challengeId,
        engine,
      });
    },

    /**
     * `name` and `tagCap` are checked against the lifecycle separately: an
     * `active` challenge takes a rename but not a cap change, so one payload
     * can be half-allowed and the rejection has to say which half.
     *
     * The status is read outside the update, so a transition landing in between
     * can let a rename through a challenge that just completed. The window is
     * one statement and the result is a renamed finished challenge, which is
     * why this is not a transaction.
     */
    async updateConfig(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'change a challenge');
      const { challengeId, name, tagCap } = parseRequest(
        UpdateChallengeConfigRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'config.edit')) {
        throw denied(membership, 'config.edit');
      }

      const { status } = await challengesRepo.get(challengeId);
      if (name !== undefined && !statusAllows(status, 'rename')) {
        throw new DomainError('conflict', RENAME_LOCKED, { status });
      }
      if (tagCap !== undefined && !statusAllows(status, 'configEdit')) {
        throw new DomainError('conflict', CAP_LOCKED, { status });
      }

      try {
        await challengesRepo.update(challengeId, { name, tagCap });
      } catch (error) {
        reportWriteFailure(error, 'challenge.updateConfig', {
          uid,
          challengeId,
        });
      }

      logEvent('challenge.updateConfig', {
        uid,
        outcome: 'ok',
        challengeId,
        renamed: name !== undefined,
        capChanged: tagCap !== undefined,
      });
    },

    /**
     * Rule 31. The code is the authorization, so no permission is checked.
     *
     * The `active` case returns before the upsert, which rewrites role and
     * status and would demote an owner who re-enters their own code.
     */
    async join(
      request: CallableRequest<unknown>,
    ): Promise<{ challengeId: string; alreadyMember: boolean }> {
      const { uid } = requireAuth(request, 'join a challenge');
      const { code } = parseRequest(JoinChallengeRequestSchema, request.data);

      const found = await challengesRepo.findByJoinCode(code);
      if (!found) throw new DomainError('not-found', CODE_UNKNOWN);
      const { challengeId } = found;

      await requireStatusAllows(challengeId, 'join', JOIN_CLOSED);

      const membership = await challengesRepo.getMembership(challengeId, uid);
      if (membership?.status === 'removed') {
        throw new DomainError('forbidden', REJOIN_DENIED);
      }
      if (membership?.status === 'active') {
        logEvent('challenge.join', {
          uid,
          outcome: 'ok',
          challengeId,
          alreadyMember: true,
        });
        return { challengeId, alreadyMember: true };
      }

      try {
        await challengesRepo.upsertMembership(challengeId, uid, {
          role: 'member',
          status: 'active',
        });
      } catch (error) {
        reportWriteFailure(error, 'challenge.join', { uid, challengeId });
      }

      logEvent('challenge.join', {
        uid,
        outcome: 'ok',
        challengeId,
        alreadyMember: false,
        rejoined: membership !== undefined,
      });
      return { challengeId, alreadyMember: false };
    },

    /** The last owner is refused by the repository, inside its write (rule 21). */
    async leave(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'leave a challenge');
      const { challengeId } = parseRequest(
        LeaveChallengeRequestSchema,
        request.data,
      );

      await requireActiveMembership(challengeId, uid);
      await requireStatusAllows(challengeId, 'memberManage', MEMBERSHIP_FROZEN);

      try {
        await challengesRepo.leave(challengeId, uid);
      } catch (error) {
        reportWriteFailure(error, 'challenge.leave', { uid, challengeId });
      }

      logEvent('challenge.leave', { uid, outcome: 'ok', challengeId });
    },

    /**
     * Removal reaches a strictly lower rank only, so it can neither take the
     * last owner nor reach the caller — leaving is `leave`.
     */
    async removeMember(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'remove a member');
      const { challengeId, userId } = parseRequest(
        RemoveMemberRequestSchema,
        request.data,
      );

      const actor = await requireActiveMembership(challengeId, uid);
      await requireStatusAllows(challengeId, 'memberManage', MEMBERS_FROZEN);

      const target = await challengesRepo.getMembership(challengeId, userId);
      if (target?.status !== 'active') {
        throw new DomainError('not-found', MEMBER_GONE);
      }
      if (!canRemove(actor.role, target.role)) {
        throw denied(actor, 'member.remove');
      }

      try {
        await challengesRepo.upsertMembership(challengeId, userId, {
          role: target.role,
          status: 'removed',
        });
      } catch (error) {
        reportWriteFailure(error, 'challenge.removeMember', {
          uid,
          challengeId,
          targetId: userId,
        });
      }

      logEvent('challenge.removeMember', {
        uid,
        outcome: 'ok',
        challengeId,
        targetId: userId,
        targetRole: target.role,
      });
    },

    /**
     * Two rank rules, by target: stepping down is the only change anyone may
     * make to their own role (rule 20), and changing someone else's needs both
     * outranking them and being allowed to grant what they become.
     */
    async setMemberRole(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'change a role');
      const { challengeId, userId, role } = parseRequest(
        SetMemberRoleRequestSchema,
        request.data,
      );

      const actor = await requireActiveMembership(challengeId, uid);
      await requireStatusAllows(challengeId, 'memberManage', MEMBERS_FROZEN);

      const isSelf = userId === uid;
      const target = isSelf
        ? actor
        : await challengesRepo.getMembership(challengeId, userId);
      if (target?.status !== 'active') {
        throw new DomainError('not-found', MEMBER_GONE);
      }

      const allowed = isSelf
        ? canSelfDemote(target.role, role)
        : canSetRole(actor.role, target.role, role);
      if (!allowed) throw denied(actor, 'member.setRole');

      try {
        await challengesRepo.setRole(challengeId, userId, role);
      } catch (error) {
        reportWriteFailure(error, 'challenge.setMemberRole', {
          uid,
          challengeId,
          targetId: userId,
          role,
        });
      }

      logEvent('challenge.setMemberRole', {
        uid,
        outcome: 'ok',
        challengeId,
        targetId: userId,
        role,
      });
    },

    /** Owners only, one step along `draft` → `active` → `complete` (rule 33). */
    async setStatus(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'change a challenge status');
      const { challengeId, status } = parseRequest(
        SetChallengeStatusRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'status.change')) {
        throw denied(membership, 'status.change');
      }

      // A precheck, not the guard: `setStatus` re-applies both `canTransition`
      // and `canActivate` under a row lock. This read exists so a caller
      // working from a stale view is told what it asked for rather than that
      // it lost a race.
      const { status: current, tagCap } = await challengesRepo.get(challengeId);
      if (!canTransition(current, status)) {
        throw new DomainError('conflict', TRANSITION_DENIED, {
          from: current,
          to: status,
        });
      }

      if (status === 'active') {
        const tagCount = (await tagsRepo.listByChallenge(challengeId)).length;
        if (!canActivate(tagCount, tagCap)) {
          throw new DomainError(
            'conflict',
            activationBlocked(tagCount, tagCap),
            {
              tagCount,
              tagCap,
            },
          );
        }
      }

      let from: ChallengeStatus;
      try {
        from = await challengesRepo.setStatus(challengeId, status);
      } catch (error) {
        reportWriteFailure(error, 'challenge.setStatus', { uid, challengeId });
      }

      logEvent('challenge.setStatus', {
        uid,
        outcome: 'ok',
        challengeId,
        from,
        to: status,
      });
    },

    /**
     * No lifecycle gate: deletion survives `complete` (rule 36). The
     * repository refuses one whose readings or TBR entries still exist.
     */
    async remove(request: CallableRequest<unknown>): Promise<void> {
      const { uid } = requireAuth(request, 'delete a challenge');
      const { challengeId } = parseRequest(
        DeleteChallengeRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'challenge.delete')) {
        throw denied(membership, 'challenge.delete');
      }

      try {
        await challengesRepo.remove(challengeId);
      } catch (error) {
        reportWriteFailure(error, 'challenge.remove', { uid, challengeId });
      }

      logEvent('challenge.remove', { uid, outcome: 'ok', challengeId });
    },

    /** Gated on `join`: a code for a challenge nobody can join is not worth rotating. */
    async rotateJoinCode(
      request: CallableRequest<unknown>,
    ): Promise<{ joinCode: string }> {
      const { uid } = requireAuth(request, 'replace a join code');
      const { challengeId } = parseRequest(
        RotateJoinCodeRequestSchema,
        request.data,
      );

      const membership = await requireActiveMembership(challengeId, uid);
      if (!hasPermission(membership.role, 'joinCode.manage')) {
        throw denied(membership, 'joinCode.manage');
      }

      await requireStatusAllows(challengeId, 'join', JOIN_CLOSED);

      let joinCode: string;
      try {
        joinCode = await challengesRepo.rotateJoinCode(challengeId, uid);
      } catch (error) {
        reportWriteFailure(error, 'challenge.rotateJoinCode', {
          uid,
          challengeId,
        });
      }

      logEvent('challenge.rotateJoinCode', { uid, outcome: 'ok', challengeId });
      return { joinCode };
    },
  };
}

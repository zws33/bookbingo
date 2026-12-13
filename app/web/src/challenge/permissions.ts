import { MIN_TAGS } from './challengeValidation';
import type { ChallengeStatus, MemberRole } from '../types/challenges';

/**
 * A mirror of `functions/src/challenges/permissions.ts`, carrying only what
 * decides whether a control is rendered. The server re-checks every one of
 * these; a client that gets it wrong shows a button that fails, not a
 * privilege. Fold the two together into a shared package when the callables
 * are wired — until then this file is the one that can drift.
 */
const RANK: Record<MemberRole, number> = {
  member: 1,
  admin: 2,
  owner: 3,
};

export function atLeast(role: MemberRole, minimum: MemberRole): boolean {
  return RANK[role] >= RANK[minimum];
}

export function outranks(role: MemberRole, target: MemberRole): boolean {
  return RANK[role] > RANK[target];
}

export const CHALLENGE_ACTIONS = [
  'join',
  'readingWrite',
  'configEdit',
  'rename',
  'memberManage',
  'delete',
] as const;

export type ChallengeAction = (typeof CHALLENGE_ACTIONS)[number];

const STATUS_ALLOWS: Record<
  ChallengeStatus,
  Record<ChallengeAction, boolean>
> = {
  draft: {
    join: true,
    readingWrite: false,
    configEdit: true,
    rename: true,
    memberManage: true,
    delete: true,
  },
  active: {
    join: true,
    readingWrite: true,
    configEdit: false,
    rename: true,
    memberManage: true,
    delete: true,
  },
  complete: {
    join: false,
    readingWrite: false,
    configEdit: false,
    rename: false,
    memberManage: false,
    delete: true,
  },
};

export function statusAllows(
  status: ChallengeStatus,
  action: ChallengeAction,
): boolean {
  return STATUS_ALLOWS[status][action];
}

/** Both gates at once: the role may, and the lifecycle permits. */
export function canEditConfig(
  role: MemberRole,
  status: ChallengeStatus,
): boolean {
  return atLeast(role, 'admin') && statusAllows(status, 'configEdit');
}

export function canRename(role: MemberRole, status: ChallengeStatus): boolean {
  return atLeast(role, 'admin') && statusAllows(status, 'rename');
}

export function canManageMembers(
  role: MemberRole,
  status: ChallengeStatus,
): boolean {
  return atLeast(role, 'admin') && statusAllows(status, 'memberManage');
}

export function canChangeStatus(role: MemberRole): boolean {
  return atLeast(role, 'owner');
}

/** A linear chain, so a complete challenge has no next step and no way back. */
const NEXT_STATUS: Record<ChallengeStatus, ChallengeStatus | undefined> = {
  draft: 'active',
  active: 'complete',
  complete: undefined,
};

export function nextStatus(
  status: ChallengeStatus,
): ChallengeStatus | undefined {
  return NEXT_STATUS[status];
}

/**
 * Mirrors `canActivate` in `functions/src/challenges/permissions.ts`. The
 * server re-counts the vocabulary under a row lock, so this only decides
 * whether the Activate button is offered and what the reason says.
 */
export function canActivate(tagCount: number, tagCap: number): boolean {
  return tagCount >= MIN_TAGS && tagCap <= tagCount;
}

/** Why `canActivate` said no, or undefined when it said yes. */
export function activationBlocker(
  tagCount: number,
  tagCap: number,
): string | undefined {
  if (tagCount < MIN_TAGS) {
    return `Add at least ${MIN_TAGS} tags first — this challenge has ${tagCount}.`;
  }
  if (tagCap > tagCount) {
    return `Tags per book is ${tagCap}, but the vocabulary holds only ${tagCount} tags.`;
  }
  return undefined;
}

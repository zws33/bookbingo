import { test, describe, expect } from 'vitest';
import {
  PERMISSIONS,
  canActivate,
  hasPermission,
  canEditOthersReading,
  canGrant,
  canRemove,
  canSelfDemote,
  canSetRole,
  canTransition,
  statusAllows,
  CHALLENGE_ACTIONS,
  type ChallengeAction,
  outranks,
  rankOf,
  type Permission,
} from './permissions.js';
import {
  CHALLENGE_STATUSES,
  MEMBER_ROLES,
  type ChallengeStatus,
  type MemberRole,
} from './schema.js';

const owner = 'owner' as const;
const admin = 'admin' as const;
const member = 'member' as const;

/** Transcribed from the spec, not from `MINIMUM_ROLE`: deriving it would assert nothing. */
const GRANTED: Record<Permission, MemberRole[]> = {
  'challenge.read': ['owner', 'admin', 'member'],
  'reading.write.own': ['owner', 'admin', 'member'],
  'reading.write.any': ['owner', 'admin'],
  'member.remove': ['owner', 'admin'],
  'member.setRole': ['owner', 'admin'],
  'joinCode.manage': ['owner', 'admin'],
  'tag.write': ['owner', 'admin'],
  'tag.delete': ['owner', 'admin'],
  'config.edit': ['owner', 'admin'],
  'status.change': ['owner'],
  'challenge.delete': ['owner'],
};

describe('can', () => {
  for (const permission of PERMISSIONS) {
    for (const role of MEMBER_ROLES) {
      const expected = GRANTED[permission].includes(role);
      test(`${role} ${expected ? 'holds' : 'does not hold'} ${permission}`, () => {
        expect(hasPermission(role, permission)).toBe(expected);
      });
    }
  }
});

/** Tag deletion sits with the rest of tag management; `reading_tags` stops a destructive one. */
describe('tag.delete', () => {
  test('an admin may create, update and delete a tag', () => {
    expect(hasPermission(admin, 'tag.write')).toBeTruthy();
    expect(hasPermission(admin, 'tag.delete')).toBeTruthy();
  });

  test('a member may not', () => {
    expect(hasPermission(member, 'tag.write')).toBe(false);
    expect(hasPermission(member, 'tag.delete')).toBe(false);
  });
});

describe('rankOf', () => {
  test('orders owner above admin above member', () => {
    expect(rankOf(owner)).toBeGreaterThan(rankOf(admin));
    expect(rankOf(admin)).toBeGreaterThan(rankOf(member));
  });
});

describe('outranks', () => {
  test('is strict, so an owner does not outrank another owner', () => {
    expect(outranks(owner, 'owner')).toBe(false);
  });

  test('an owner outranks an admin and a member', () => {
    expect(outranks(owner, 'admin')).toBeTruthy();
    expect(outranks(owner, 'member')).toBeTruthy();
  });

  test('an admin outranks only a member', () => {
    expect(outranks(admin, 'owner')).toBe(false);
    expect(outranks(admin, 'admin')).toBe(false);
    expect(outranks(admin, 'member')).toBeTruthy();
  });

  test('a member outranks nobody', () => {
    for (const role of MEMBER_ROLES) {
      expect(outranks(member, role)).toBe(false);
    }
  });
});

describe('canGrant', () => {
  test('an owner may grant owner, its own role', () => {
    expect(canGrant(owner, 'owner')).toBeTruthy();
  });

  test('an admin may grant admin but not owner', () => {
    expect(canGrant(admin, 'admin')).toBeTruthy();
    expect(canGrant(admin, 'owner')).toBe(false);
  });

  test('a member may grant nothing', () => {
    for (const role of MEMBER_ROLES) {
      expect(canGrant(member, role)).toBe(false);
    }
  });
});

describe('canSetRole', () => {
  test('an owner promotes a member to owner', () => {
    expect(canSetRole(owner, 'member', 'owner')).toBeTruthy();
  });

  test('an owner cannot demote another owner', () => {
    expect(canSetRole(owner, 'owner', 'member')).toBe(false);
  });

  test('an admin promotes a member to admin', () => {
    expect(canSetRole(admin, 'member', 'admin')).toBeTruthy();
  });

  test('an admin cannot promote a member to owner', () => {
    expect(canSetRole(admin, 'member', 'owner')).toBe(false);
  });

  test('an admin cannot change another admin', () => {
    expect(canSetRole(admin, 'admin', 'member')).toBe(false);
  });

  test('a member cannot change anyone', () => {
    expect(canSetRole(member, 'member', 'admin')).toBe(false);
  });
});

describe('canSelfDemote', () => {
  test('an owner may step down to admin or member', () => {
    expect(canSelfDemote('owner', 'admin')).toBeTruthy();
    expect(canSelfDemote('owner', 'member')).toBeTruthy();
  });

  test('promotion is not self-service', () => {
    expect(canSelfDemote('member', 'owner')).toBe(false);
    expect(canSelfDemote('admin', 'owner')).toBe(false);
  });

  test('a no-op is not a demotion', () => {
    expect(canSelfDemote('owner', 'owner')).toBe(false);
  });
});

describe('canRemove', () => {
  test('an admin removes a member but not another admin', () => {
    expect(canRemove(admin, 'member')).toBeTruthy();
    expect(canRemove(admin, 'admin')).toBe(false);
  });

  test('an owner cannot remove another owner', () => {
    expect(canRemove(owner, 'owner')).toBe(false);
  });

  test('a member removes nobody', () => {
    expect(canRemove(member, 'member')).toBe(false);
  });
});

describe('canEditOthersReading', () => {
  test('an admin cannot edit an owner’s reading', () => {
    expect(canEditOthersReading(admin, 'owner')).toBe(false);
  });

  test('an admin edits a member’s reading', () => {
    expect(canEditOthersReading(admin, 'member')).toBeTruthy();
  });

  test('a member edits nobody else’s reading', () => {
    expect(canEditOthersReading(member, 'member')).toBe(false);
  });
});

/** Transcribed from the spec, not from `STATUS_ALLOWS`, for the same reason. */
const ALLOWED: Record<ChallengeStatus, ChallengeAction[]> = {
  draft: ['join', 'configEdit', 'rename', 'memberManage'],
  active: ['join', 'readingWrite', 'rename', 'memberManage'],
  complete: [],
};

describe('statusAllows', () => {
  for (const status of CHALLENGE_STATUSES) {
    for (const action of CHALLENGE_ACTIONS) {
      const expected = ALLOWED[status].includes(action);
      test(`${status} ${expected ? 'permits' : 'rejects'} ${action}`, () => {
        expect(statusAllows(status, action)).toBe(expected);
      });
    }
  }

  test('a draft takes no readings, so the board is set before play', () => {
    expect(statusAllows('draft', 'readingWrite')).toBe(false);
  });

  test('going active locks the config but not the name', () => {
    expect(statusAllows('active', 'configEdit')).toBe(false);
    expect(statusAllows('active', 'rename')).toBeTruthy();
  });
});

describe('canTransition', () => {
  test('follows the chain forward one step at a time', () => {
    expect(canTransition('draft', 'active')).toBeTruthy();
    expect(canTransition('active', 'complete')).toBeTruthy();
  });

  test('cannot skip active', () => {
    expect(canTransition('draft', 'complete')).toBe(false);
  });

  test('cannot move backward', () => {
    expect(canTransition('active', 'draft')).toBe(false);
    expect(canTransition('complete', 'active')).toBe(false);
  });

  test('complete is terminal', () => {
    for (const status of CHALLENGE_STATUSES) {
      expect(canTransition('complete', status)).toBe(false);
    }
  });

  test('a status does not transition to itself', () => {
    for (const status of CHALLENGE_STATUSES) {
      expect(canTransition(status, status)).toBe(false);
    }
  });
});

describe('canActivate', () => {
  test('refuses a vocabulary below the scoring floor', () => {
    expect(canActivate(0, 1)).toBe(false);
    expect(canActivate(1, 1)).toBe(false);
  });

  test('admits the smallest playable challenge', () => {
    expect(canActivate(2, 1)).toBeTruthy();
    expect(canActivate(2, 2)).toBeTruthy();
  });

  test('refuses a cap no reading could reach', () => {
    expect(canActivate(2, 3)).toBe(false);
    expect(canActivate(49, 50)).toBe(false);
  });

  test('admits a cap at or below the vocabulary', () => {
    expect(canActivate(49, 3)).toBeTruthy();
    expect(canActivate(49, 49)).toBeTruthy();
  });
});

import { test, describe, expect } from 'vitest';
import {
  CHALLENGE_STATUSES,
  CreateChallengeRequestSchema,
  DeleteChallengeRequestSchema,
  GetChallengeRequestSchema,
  JoinChallengeRequestSchema,
  LeaveChallengeRequestSchema,
  MEMBER_ROLES,
  RemoveMemberRequestSchema,
  RotateJoinCodeRequestSchema,
  SetChallengeStatusRequestSchema,
  SetMemberRoleRequestSchema,
  UpdateChallengeConfigRequestSchema,
} from './schema.js';
import { generateJoinCode } from './joinCode.js';

describe('CreateChallengeRequestSchema', () => {
  const request = { name: 'Summer 2026', tagCap: 3 };

  test('trims the name', () => {
    const parsed = CreateChallengeRequestSchema.parse({
      ...request,
      name: '  Summer 2026  ',
    });
    expect(parsed.name).toBe('Summer 2026');
  });

  test('rejects a name that is only whitespace', () => {
    expect(() =>
      CreateChallengeRequestSchema.parse({ ...request, name: '   ' }),
    ).toThrow();
  });

  test('rejects a name over 100 characters', () => {
    expect(() =>
      CreateChallengeRequestSchema.parse({ ...request, name: 'x'.repeat(101) }),
    ).toThrow();
  });

  test('rejects a fractional cap', () => {
    expect(() =>
      CreateChallengeRequestSchema.parse({ ...request, tagCap: 2.5 }),
    ).toThrow();
  });

  test('rejects a cap of zero, which would allow no tags at all', () => {
    expect(() =>
      CreateChallengeRequestSchema.parse({ ...request, tagCap: 0 }),
    ).toThrow();
  });
});

describe('challenge reference schemas', () => {
  const REF_SCHEMAS = {
    GetChallengeRequestSchema,
    LeaveChallengeRequestSchema,
    DeleteChallengeRequestSchema,
    RotateJoinCodeRequestSchema,
  };

  for (const [name, schema] of Object.entries(REF_SCHEMAS)) {
    test(`${name} takes a challengeId`, () => {
      expect(schema.parse({ challengeId: 'c1' })).toEqual({
        challengeId: 'c1',
      });
    });

    test(`${name} rejects an empty challengeId`, () => {
      expect(() => schema.parse({ challengeId: '' })).toThrow();
    });

    test(`${name} rejects a missing challengeId`, () => {
      expect(() => schema.parse({})).toThrow();
    });
  }
});

describe('RemoveMemberRequestSchema', () => {
  test('takes the challenge and the member', () => {
    expect(
      RemoveMemberRequestSchema.parse({ challengeId: 'c1', userId: 'u1' }),
    ).toEqual({ challengeId: 'c1', userId: 'u1' });
  });

  test('rejects an empty userId', () => {
    expect(() =>
      RemoveMemberRequestSchema.parse({ challengeId: 'c1', userId: '' }),
    ).toThrow();
  });
});

describe('SetMemberRoleRequestSchema', () => {
  const request = { challengeId: 'c1', userId: 'u1', role: 'admin' };

  test('accepts every assignable role', () => {
    for (const role of MEMBER_ROLES) {
      expect(SetMemberRoleRequestSchema.parse({ ...request, role }).role).toBe(
        role,
      );
    }
  });

  test('rejects a role outside the ladder', () => {
    expect(() =>
      SetMemberRoleRequestSchema.parse({ ...request, role: 'superadmin' }),
    ).toThrow();
  });

  test('rejects a missing role', () => {
    expect(() =>
      SetMemberRoleRequestSchema.parse({ challengeId: 'c1', userId: 'u1' }),
    ).toThrow();
  });
});

describe('SetChallengeStatusRequestSchema', () => {
  test('parses every status, leaving the transition to canTransition', () => {
    for (const status of CHALLENGE_STATUSES) {
      expect(
        SetChallengeStatusRequestSchema.parse({ challengeId: 'c1', status })
          .status,
      ).toBe(status);
    }
  });

  test('rejects a status outside the lifecycle', () => {
    expect(() =>
      SetChallengeStatusRequestSchema.parse({
        challengeId: 'c1',
        status: 'archived',
      }),
    ).toThrow();
  });
});

describe('UpdateChallengeConfigRequestSchema', () => {
  test('accepts a rename alone', () => {
    expect(
      UpdateChallengeConfigRequestSchema.parse({
        challengeId: 'c1',
        name: 'Autumn 2026',
      }),
    ).toEqual({ challengeId: 'c1', name: 'Autumn 2026' });
  });

  test('accepts a cap change alone', () => {
    expect(
      UpdateChallengeConfigRequestSchema.parse({
        challengeId: 'c1',
        tagCap: 4,
      }),
    ).toEqual({ challengeId: 'c1', tagCap: 4 });
  });

  test('accepts both together', () => {
    const parsed = UpdateChallengeConfigRequestSchema.parse({
      challengeId: 'c1',
      name: 'Autumn 2026',
      tagCap: 4,
    });
    expect(parsed).toEqual({
      challengeId: 'c1',
      name: 'Autumn 2026',
      tagCap: 4,
    });
  });

  test('rejects a payload that changes nothing', () => {
    expect(() =>
      UpdateChallengeConfigRequestSchema.parse({ challengeId: 'c1' }),
    ).toThrow();
  });

  test('applies the same name and cap rules as creation', () => {
    expect(() =>
      UpdateChallengeConfigRequestSchema.parse({
        challengeId: 'c1',
        name: '   ',
      }),
    ).toThrow();
    expect(() =>
      UpdateChallengeConfigRequestSchema.parse({
        challengeId: 'c1',
        tagCap: -1,
      }),
    ).toThrow();
  });
});

describe('JoinChallengeRequestSchema', () => {
  const parse = (code: string) =>
    JoinChallengeRequestSchema.parse({ code }).code;

  test('passes a generated code through unchanged', () => {
    const code = generateJoinCode();
    expect(parse(code)).toBe(code);
  });

  test('normalizes case, separators and look-alike characters', () => {
    expect(parse(' abc-de234 ')).toBe('ABCDE234');
    expect(parse('oil23456')).toBe('01123456');
  });

  test('rejects a code of the wrong length', () => {
    expect(() => parse('ABCDE')).toThrow();
    expect(() => parse('ABCDE23')).toThrow();
    expect(() => parse('')).toThrow();
  });

  test('rejects a character outside the alphabet', () => {
    expect(() => parse('ABCDEFG$')).toThrow();
  });

  test('rejects U, which the alphabet omits and normalization does not fold', () => {
    expect(() => parse('ABCDEFU2')).toThrow();
  });
});

import { describe, it, expect } from 'vitest';
import {
  challengeHref,
  mobileOverflow,
  navGroups,
  pageTitle,
} from './navItems';

const labels = (role: Parameters<typeof navGroups>[0]) =>
  navGroups(role).map((group) => [
    group.label,
    group.items.map((item) => item.label),
  ]);

describe('navGroups', () => {
  it('gives a member the Me and Club groups', () => {
    expect(labels('member')).toEqual([
      ['Me', ['My Books', 'Reading List']],
      ['Club', ['Bingo Board', 'Leaderboard', 'Library', 'Members']],
    ]);
  });

  for (const role of ['admin', 'owner'] as const) {
    it(`adds the Admin group for an ${role}`, () => {
      expect(labels(role).at(-1)).toEqual(['Admin', ['Settings']]);
    });
  }
});

describe('challengeHref', () => {
  const [me, club] = navGroups('member');

  it('sends My Books to the challenge index', () => {
    expect(challengeHref('ch-1', me!.items[0]!)).toBe('/c/ch-1');
  });

  it('appends the page path for the rest', () => {
    expect(challengeHref('ch-1', club!.items[1]!)).toBe('/c/ch-1/leaderboard');
  });
});

describe('pageTitle', () => {
  it.each([
    ['/c/ch-1', 'My Books'],
    ['/c/ch-1/', 'My Books'],
    ['/c/ch-1/leaderboard', 'Leaderboard'],
    ['/c/ch-1/settings', 'Settings'],
    ['/c/ch-1/users/u-2', 'Reader'],
    ['/challenges', 'Your challenges'],
    ['/challenges/join', 'Join a challenge'],
  ])('names %s as %s', (path, title) => {
    expect(pageTitle(path)).toBe(title);
  });

  it('has no title for an unknown path', () => {
    expect(pageTitle('/nowhere')).toBeUndefined();
    expect(pageTitle('/c/ch-1/nowhere')).toBeUndefined();
  });
});

describe('mobileOverflow', () => {
  it('keeps what the bottom bar has no room for', () => {
    expect(mobileOverflow('member').map((item) => item.label)).toEqual([
      'Reading List',
      'Members',
    ]);
    expect(mobileOverflow('admin').map((item) => item.label)).toEqual([
      'Reading List',
      'Members',
      'Settings',
    ]);
  });
});

import type { ComponentType } from 'react';
import { atLeast } from '../challenge/permissions';
import type { MemberRole } from '../types/challenges';
import {
  BookIcon,
  GridIcon,
  LibraryIcon,
  ListIcon,
  SettingsIcon,
  TrophyIcon,
  UsersIcon,
} from '../components/ui/icons.js';

export interface NavItem {
  /** Relative to `/c/:challengeId`; empty is the challenge's index. */
  path: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** The bottom bar has room for four short words, not the sidebar labels. */
  mobileLabel?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const MY_BOOKS: NavItem = {
  path: '',
  label: 'My Books',
  icon: BookIcon,
  mobileLabel: 'Books',
};
const READING_LIST: NavItem = {
  path: 'reading-list',
  label: 'Reading List',
  icon: ListIcon,
};
const BOARD: NavItem = {
  path: 'board',
  label: 'Bingo Board',
  icon: GridIcon,
  mobileLabel: 'Bingo',
};
const LEADERBOARD: NavItem = {
  path: 'leaderboard',
  label: 'Leaderboard',
  icon: TrophyIcon,
  mobileLabel: 'Leaderboard',
};
const LIBRARY: NavItem = {
  path: 'library',
  label: 'Library',
  icon: LibraryIcon,
  mobileLabel: 'Club',
};
const MEMBERS: NavItem = { path: 'members', label: 'Members', icon: UsersIcon };
const SETTINGS: NavItem = {
  path: 'settings',
  label: 'Settings',
  icon: SettingsIcon,
};

/**
 * Settings is admin-only even when the lifecycle has locked every field on
 * it: a complete challenge still shows its cap and roster rules.
 */
export function navGroups(role: MemberRole): NavGroup[] {
  const groups: NavGroup[] = [
    { label: 'Me', items: [MY_BOOKS, READING_LIST] },
    { label: 'Club', items: [BOARD, LEADERBOARD, LIBRARY, MEMBERS] },
  ];
  if (atLeast(role, 'admin')) {
    groups.push({ label: 'Admin', items: [SETTINGS] });
  }
  return groups;
}

export const MOBILE_PRIMARY: NavItem[] = [
  MY_BOOKS,
  BOARD,
  LEADERBOARD,
  LIBRARY,
];

export function mobileOverflow(role: MemberRole): NavItem[] {
  const primary = new Set(MOBILE_PRIMARY);
  return navGroups(role)
    .flatMap((group) => group.items)
    .filter((item) => !primary.has(item));
}

export function challengeHref(challengeId: string, item: NavItem): string {
  return item.path === ''
    ? `/c/${challengeId}`
    : `/c/${challengeId}/${item.path}`;
}

const TITLES: Record<string, string> = {
  '/challenges': 'Your challenges',
  '/challenges/new': 'New challenge',
  '/challenges/join': 'Join a challenge',
  '/catalog': 'Catalog',
};

/** The breadcrumb's last crumb, from the path alone. */
export function pageTitle(pathname: string): string | undefined {
  const fixed = TITLES[pathname.replace(/\/$/, '')];
  if (fixed) {
    return fixed;
  }
  const match = /^\/c\/[^/]+\/?([^/]*)/.exec(pathname);
  if (!match) {
    return undefined;
  }
  const segment = match[1] ?? '';
  if (segment === 'users') {
    return 'Reader';
  }
  const all = [
    MY_BOOKS,
    READING_LIST,
    BOARD,
    LEADERBOARD,
    LIBRARY,
    MEMBERS,
    SETTINGS,
  ];
  return all.find((item) => item.path === segment)?.label;
}

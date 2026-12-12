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
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

const MY_BOOKS: NavItem = {
  path: '',
  label: 'My Books',
  icon: BookIcon,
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
};
const LEADERBOARD: NavItem = {
  path: 'leaderboard',
  label: 'Leaderboard',
  icon: TrophyIcon,
};
const LIBRARY: NavItem = {
  path: 'library',
  label: 'Library',
  icon: LibraryIcon,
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

export function challengeHref(challengeId: string, item: NavItem): string {
  return item.path === ''
    ? `/c/${challengeId}`
    : `/c/${challengeId}/${item.path}`;
}

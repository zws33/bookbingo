import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import { expectNoAxeViolations } from '../testing/axe';
import type { MemberRole } from '../types/challenges';
import { Sidebar } from './Sidebar';

function renderSidebar({
  role = 'member' as MemberRole,
  route = '/c/ch-1',
  collapsed = false,
} = {}) {
  const summary = makeSummary({ id: 'ch-1' }, { role });
  const onToggleCollapsed = vi.fn();
  renderInChallenge(
    <Sidebar collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} />,
    { route, challenges: [summary], active: summary },
  );
  return { user: userEvent.setup(), onToggleCollapsed };
}

const mainNav = () => screen.getByRole('navigation', { name: 'Main' });

describe('Sidebar', () => {
  it('groups the pages under Me and Club', () => {
    renderSidebar();

    expect(
      screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
    ).toEqual(['Me', 'Club']);
    expect(
      within(mainNav())
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'My Books',
      'Reading List',
      'Bingo Board',
      'Leaderboard',
      'Library',
      'Members',
    ]);
  });

  it('links each page under the active challenge', () => {
    renderSidebar();

    expect(screen.getByRole('link', { name: 'My Books' })).toHaveAttribute(
      'href',
      '/c/ch-1',
    );
    expect(screen.getByRole('link', { name: 'Leaderboard' })).toHaveAttribute(
      'href',
      '/c/ch-1/leaderboard',
    );
  });

  it('keeps the admin group out of a member’s sidebar', () => {
    renderSidebar({ role: 'member' });

    expect(screen.queryByRole('heading', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Settings' })).toBeNull();
  });

  for (const role of ['admin', 'owner'] as const) {
    it(`offers settings under Admin to an ${role}`, () => {
      renderSidebar({ role });

      expect(screen.getByRole('heading', { name: 'Admin' })).toBeVisible();
      expect(screen.getByRole('link', { name: 'Settings' })).toHaveAttribute(
        'href',
        '/c/ch-1/settings',
      );
    });
  }

  it('marks only the current page', () => {
    renderSidebar({ route: '/c/ch-1/leaderboard' });

    expect(screen.getByRole('link', { name: 'Leaderboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'My Books' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('keeps each link’s name when collapsed to icons', () => {
    renderSidebar({ collapsed: true });

    expect(screen.getByRole('link', { name: 'Bingo Board' })).toBeVisible();
  });

  it('reports the collapse toggle’s state and calls back on press', async () => {
    const { user, onToggleCollapsed } = renderSidebar({ collapsed: true });

    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    await user.click(toggle);

    expect(onToggleCollapsed).toHaveBeenCalledTimes(1);
  });

  it('puts the challenge switcher at the top', () => {
    renderSidebar();

    expect(
      screen.getByRole('button', { name: 'Challenge: 2026 Book Bingo' }),
    ).toBeVisible();
  });

  it('has no axe violations', async () => {
    renderSidebar({ role: 'owner' });

    await expectNoAxeViolations();
  });
});

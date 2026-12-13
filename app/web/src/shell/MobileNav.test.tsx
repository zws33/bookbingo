import { describe, it, expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import { expectNoAxeViolations } from '../testing/axe';
import type { MemberRole } from '../types/challenges';
import { MobileNav } from './MobileNav';

function renderNav({ role = 'member' as MemberRole, route = '/c/ch-1' } = {}) {
  const summary = makeSummary({ id: 'ch-1' }, { role });
  renderInChallenge(<MobileNav />, {
    route,
    challenges: [summary],
    active: summary,
  });
  return { user: userEvent.setup() };
}

async function openMore(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'More' }));
  return screen.findByRole('menu');
}

describe('MobileNav', () => {
  it('shows four destinations and More', () => {
    renderNav();

    const nav = screen.getByRole('navigation', { name: 'Main menu' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Books', 'Bingo', 'Leaderboard', 'Library']);
    expect(within(nav).getByRole('button', { name: 'More' })).toBeVisible();
  });

  it('sends Library to the library page', () => {
    renderNav();

    expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute(
      'href',
      '/c/ch-1/library',
    );
  });

  it('marks the current destination', () => {
    renderNav({ route: '/c/ch-1/board' });

    expect(screen.getByRole('link', { name: 'Bingo' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('puts the remaining pages under More, without settings for a member', async () => {
    const { user } = renderNav({ role: 'member' });

    const menu = await openMore(user);

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Reading List', 'Members', 'All challenges']);
  });

  it('adds settings under More for an admin', async () => {
    const { user } = renderNav({ role: 'admin' });

    const menu = await openMore(user);

    expect(
      within(menu).getByRole('menuitem', { name: 'Settings' }),
    ).toHaveAttribute('href', '/c/ch-1/settings');
  });

  it('renders nothing outside a challenge', () => {
    renderInChallenge(<MobileNav />, { route: '/challenges' });

    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('has no axe violations', async () => {
    renderNav();

    await expectNoAxeViolations();
  });
});

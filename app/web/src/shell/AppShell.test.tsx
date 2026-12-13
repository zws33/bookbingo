import { describe, it, expect, vi, afterEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import { expectNoAxeViolations } from '../testing/axe';
import type { AuthUser } from '../lib/auth';
import type { ChallengeStatus } from '../types/challenges';
import { AppShell, SkipLink } from './AppShell';
import { readSidebarCollapsed } from './sidebarState';

const USER: AuthUser = {
  uid: 'u-1',
  displayName: 'Ada Lovelace',
  photoURL: null,
};

function renderShell({
  route = '/c/ch-1/leaderboard',
  status = 'active' as ChallengeStatus,
} = {}) {
  const summary = makeSummary({ id: 'ch-1', status });
  const onFeedback = vi.fn();
  const onSignOut = vi.fn();
  renderInChallenge(
    <>
      <SkipLink />
      <AppShell user={USER} onFeedback={onFeedback} onSignOut={onSignOut}>
        <h1>Page body</h1>
      </AppShell>
    </>,
    { route, challenges: [summary], active: summary },
  );
  return { user: userEvent.setup(), onFeedback, onSignOut };
}

describe('AppShell', () => {
  afterEach(() => window.localStorage.clear());

  it('renders the page inside the main landmark', () => {
    renderShell();

    expect(
      within(screen.getByRole('main')).getByRole('heading', {
        name: 'Page body',
      }),
    ).toBeVisible();
  });

  it('offers a skip link to the main content', async () => {
    const { user } = renderShell();

    await user.tab();

    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute('href', '#main');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main');
  });

  it('shows the challenge and page in the breadcrumb', () => {
    renderShell();

    const crumbs = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(crumbs).getByText('2026 Book Bingo')).toBeVisible();
    expect(within(crumbs).getByText('Leaderboard')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('opens the command palette from the search button', async () => {
    const { user } = renderShell();

    await user.click(screen.getByRole('button', { name: /Search/ }));

    expect(await screen.findByRole('dialog', { name: 'Go to' })).toBeVisible();
  });

  for (const [name, keys] of [
    ['Ctrl+K', '{Control>}k{/Control}'],
    ['Cmd+K', '{Meta>}k{/Meta}'],
  ] as const) {
    it(`opens the command palette with ${name}`, async () => {
      const { user } = renderShell();

      await user.keyboard(keys);

      expect(
        await screen.findByRole('dialog', { name: 'Go to' }),
      ).toBeVisible();
    });
  }

  it('remembers the collapsed sidebar', async () => {
    const { user } = renderShell();

    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));

    expect(
      screen.getByRole('button', { name: 'Collapse sidebar' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(readSidebarCollapsed()).toBe(true);
  });

  it('links Log Book to My Books with the add dialog open', () => {
    renderShell();

    expect(screen.getByRole('link', { name: 'Log Book' })).toHaveAttribute(
      'href',
      '/c/ch-1?log=1',
    );
  });

  it('hides Log Book when the challenge takes no readings', () => {
    renderShell({ status: 'complete' });

    expect(screen.queryByRole('link', { name: 'Log Book' })).toBeNull();
  });

  it('keeps feedback and sign out in the account menu', async () => {
    const { user, onFeedback, onSignOut } = renderShell();

    await user.click(
      screen.getByRole('button', { name: 'Account: Ada Lovelace' }),
    );
    await user.click(
      await screen.findByRole('menuitem', { name: 'Send Feedback' }),
    );
    await user.click(
      screen.getByRole('button', { name: 'Account: Ada Lovelace' }),
    );
    await user.click(await screen.findByRole('menuitem', { name: 'Sign Out' }));

    expect(onFeedback).toHaveBeenCalledTimes(1);
    expect(onSignOut).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Sign Out' })).toBeNull();
  });

  it('has no axe violations', async () => {
    renderShell();

    await expectNoAxeViolations();
  });
});

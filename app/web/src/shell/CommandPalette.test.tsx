import { describe, it, expect, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { renderInChallenge } from '../testing/challenge-utils';
import { makeSummary } from '../testing/challengeFixtures';
import { expectNoAxeViolations } from '../testing/axe';
import type { MemberRole } from '../types/challenges';
import { CommandPalette } from './CommandPalette';

const MAIN = makeSummary({ id: 'ch-main', name: '2026 Book Bingo' });
const AUTUMN = makeSummary({ id: 'ch-autumn', name: 'Short Story Autumn' });

function Location() {
  return <output aria-label="location">{useLocation().pathname}</output>;
}

function renderPalette({ role = 'member' as MemberRole } = {}) {
  const active = { ...MAIN, membership: { ...MAIN.membership, role } };
  const onClose = vi.fn();
  renderInChallenge(
    <Routes>
      <Route
        path="*"
        element={
          <>
            <CommandPalette isOpen onClose={onClose} />
            <Location />
          </>
        }
      />
    </Routes>,
    { route: '/c/ch-main', challenges: [active, AUTUMN], active },
  );
  return { user: userEvent.setup(), onClose };
}

const input = () =>
  screen.getByRole('combobox', { name: 'Go to a page or challenge' });
const options = () =>
  screen.getAllByRole('option').map((option) => option.textContent);
// The open dialog marks everything outside it `aria-hidden`, which also
// clears the accessible name in jsdom, and `onClose` is a spy so it stays open.
const location = () => screen.getByRole('status', { hidden: true });

describe('CommandPalette', () => {
  it('lists pages, challenges and the challenge actions', () => {
    renderPalette();

    expect(input()).toHaveFocus();
    expect(options()).toEqual([
      'My Books',
      'Bingo Board',
      'Leaderboard',
      'Library',
      'Members',
      '2026 Book Bingo',
      'Short Story Autumn',
      'All challenges',
      'Create a challenge',
      'Join with a code',
    ]);
  });

  it('includes settings for an admin', () => {
    renderPalette({ role: 'admin' });

    expect(screen.getByRole('option', { name: 'Settings' })).toBeVisible();
  });

  it('filters as you type', async () => {
    const { user } = renderPalette();

    await user.type(input(), 'lea');

    expect(options()).toEqual(['Leaderboard']);
  });

  it('says so when nothing matches', async () => {
    const { user } = renderPalette();

    await user.type(input(), 'zzz');

    expect(screen.queryAllByRole('option')).toEqual([]);
    expect(screen.getByText('Nothing matches “zzz”.')).toBeVisible();
  });

  it('moves the highlight with the arrow keys and goes there on Enter', async () => {
    const { user, onClose } = renderPalette();

    await user.type(input(), 'b');
    // "My Books", "Bingo Board", "Leaderboard", "2026 Book Bingo"…
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Bingo Board' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(input()).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: 'Bingo Board' }).id,
    );

    await user.keyboard('{Enter}');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(location()).toHaveTextContent('/c/ch-main/board');
  });

  it('wraps from the first option up to the last', async () => {
    const { user } = renderPalette();

    await user.keyboard('{ArrowUp}');

    expect(
      screen.getByRole('option', { name: 'Join with a code' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('switches challenge on click', async () => {
    const { user } = renderPalette();

    const group = screen.getByRole('group', { name: 'Switch challenge' });
    await user.click(
      within(group).getByRole('option', { name: 'Short Story Autumn' }),
    );

    expect(location()).toHaveTextContent('/c/ch-autumn');
  });

  it('has no axe violations', async () => {
    renderPalette();

    await expectNoAxeViolations();
  });
});

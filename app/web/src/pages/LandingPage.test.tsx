import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '../testing/test-utils';
import { expectNoAxeViolations } from '../testing/axe';
import { LandingPage } from './LandingPage';

function renderLanding({
  signIn = vi.fn<() => Promise<unknown>>().mockResolvedValue(undefined),
} = {}) {
  render(<LandingPage signIn={signIn} />);
  return { user: userEvent.setup(), signIn };
}

const rejectWith = (code: string) =>
  vi
    .fn<() => Promise<unknown>>()
    .mockRejectedValue(Object.assign(new Error(code), { code }));

const headerSignIn = () => screen.getByRole('button', { name: 'Sign in' });

describe('LandingPage', () => {
  it('starts sign-in from every sign-in button', async () => {
    const { user, signIn } = renderLanding();
    const buttons = screen.getAllByRole('button', { name: /^Sign in/ });

    for (const button of buttons) await user.click(button);

    expect(buttons).toHaveLength(3);
    expect(signIn).toHaveBeenCalledTimes(3);
  });

  it('tells the visitor when sign-in fails', async () => {
    const { user } = renderLanding({
      signIn: rejectWith('auth/internal-error'),
    });

    await user.click(headerSignIn());

    expect(
      await screen.findByText('Sign-in failed. Please try again.'),
    ).toBeInTheDocument();
  });

  it('explains how to recover from a blocked popup', async () => {
    const { user } = renderLanding({
      signIn: rejectWith('auth/popup-blocked'),
    });

    await user.click(headerSignIn());

    expect(await screen.findByText(/Allow pop-ups/)).toBeInTheDocument();
  });

  it('stays quiet when the visitor closes the popup', async () => {
    const { user, signIn } = renderLanding({
      signIn: rejectWith('auth/popup-closed-by-user'),
    });

    await user.click(headerSignIn());

    expect(signIn).toHaveBeenCalledOnce();
    expect(screen.queryByText(/try again/)).not.toBeInTheDocument();
  });

  it('describes the example card to assistive technology', () => {
    renderLanding();

    expect(
      screen.getByRole('img', { name: /9 of 25 categories claimed: Fantasy/ }),
    ).toBeInTheDocument();
  });

  it('has no axe violations', async () => {
    renderLanding();

    await expectNoAxeViolations();
  });
});

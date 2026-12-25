import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor } from './testing/test-utils';
import { makeSummary } from './testing/challengeFixtures';

vi.mock('./lib/firebase', () => ({ isEmulator: false, functions: {} }));
vi.mock('./lib/auth', () => ({
  subscribeToAuthState: vi.fn(),
  signInWithGoogle: vi.fn(),
  signOutUser: vi.fn(),
}));
vi.mock('./lib/callable', () => ({
  createCallable: () => () => new Promise(() => {}),
}));
vi.mock('./data/userProfile', () => ({
  syncMyProfile: () => Promise.resolve(),
}));
vi.mock('./data/challenges', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./data/challenges')>()),
  getMyChallenges: vi.fn(),
}));

import { signOutUser, subscribeToAuthState, type AuthUser } from './lib/auth';
import { getMyChallenges } from './data/challenges';
import App from './App';

const USER: AuthUser = { uid: 'user-1', displayName: 'Ada', photoURL: null };

function renderApp({
  route,
  user,
  signOutFails = false,
}: {
  route: string;
  user: AuthUser | null;
  signOutFails?: boolean;
}) {
  window.history.replaceState(null, '', route);
  let notify: (next: AuthUser | null) => void = () => {};
  vi.mocked(subscribeToAuthState).mockImplementation((onData) => {
    notify = onData;
    onData(user);
    return () => {};
  });
  vi.mocked(signOutUser).mockImplementation(async () => {
    if (signOutFails) throw new Error('offline');
    notify(null);
  });
  vi.mocked(getMyChallenges).mockResolvedValue({
    challenges: [makeSummary({ id: 'ch-1' })],
  });
  render(<App />);
  return { user: userEvent.setup() };
}

async function signOut(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Account: Ada' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Sign Out' }));
}

const landingHeading = () =>
  screen.findByRole('heading', { level: 1, name: /Turn your reading list/ });

describe('App sign-out', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('clears the challenge from the URL', async () => {
    const { user } = renderApp({ route: '/c/ch-1/board', user: USER });

    await signOut(user);

    await landingHeading();
    await waitFor(() => expect(window.location.pathname).toBe('/'));
  });

  it('stays on the page when sign-out fails', async () => {
    const { user } = renderApp({
      route: '/c/ch-1/board',
      user: USER,
      signOutFails: true,
    });

    await signOut(user);

    expect(signOutUser).toHaveBeenCalledOnce();
    expect(window.location.pathname).toBe('/c/ch-1/board');
  });

  it('keeps a shared challenge link for a signed-out visitor', async () => {
    renderApp({ route: '/c/ch-1/board', user: null });

    await landingHeading();

    expect(window.location.pathname).toBe('/c/ch-1/board');
  });
});

describe('App routing', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('shows the not-found page inside the app shell for an unknown path', async () => {
    renderApp({ route: '/nope', user: USER });

    expect(
      await screen.findByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Account: Ada' }),
    ).toBeInTheDocument();
  });

  it('shows the not-found page inside a valid challenge', async () => {
    renderApp({ route: '/c/ch-1/nope', user: USER });

    expect(
      await screen.findByRole('heading', { name: 'Page not found' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Challenge not found' }),
    ).not.toBeInTheDocument();
  });

  it('still says the challenge was not found for an unknown challenge', async () => {
    renderApp({ route: '/c/missing', user: USER });

    expect(
      await screen.findByRole('heading', { name: 'Challenge not found' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Page not found' }),
    ).not.toBeInTheDocument();
  });

  it('keeps the landing page for a signed-out unknown path', async () => {
    renderApp({ route: '/nope', user: null });

    await landingHeading();

    expect(
      screen.queryByRole('heading', { name: 'Page not found' }),
    ).not.toBeInTheDocument();
  });

  it('navigates from the not-found page to the challenge list', async () => {
    const { user } = renderApp({ route: '/nope', user: USER });

    await user.click(
      await screen.findByRole('link', { name: 'Your challenges' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Your challenges' }),
    ).toBeInTheDocument();
  });
});

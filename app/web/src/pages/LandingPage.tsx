import type { ReactNode } from 'react';
import { log } from '@bookbingo/lib-util';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { Button } from '../components/ui/Button';
import {
  BookOpenIcon,
  GridIcon,
  LibraryIcon,
  SparklesIcon,
  TrophyIcon,
} from '../components/ui/icons';
import { cn } from '../lib/cn';
import { signInErrorMessage } from '../lib/signInErrorMessage';
import { useToast } from '../lib/ToastContext';
import { EXAMPLE_BOOKS, EXAMPLE_CARD, EXAMPLE_SCORE } from './landingContent';

const SECTION_LINKS = [
  { href: '#how-it-works', label: 'How it works' },
  { href: '#scoring', label: 'Scoring' },
  { href: '#features', label: 'Features' },
];

const STEPS = [
  {
    Icon: BookOpenIcon,
    title: 'Log your reads',
    body: "Track books you've finished and queue up your reading list in a private workspace.",
  },
  {
    Icon: GridIcon,
    title: 'Tag bingo tiles',
    body: 'Note every category a book could count for, then pick the few that score. One freebie book has no limit.',
  },
  {
    Icon: TrophyIcon,
    title: 'Compete with your club',
    body: 'Cover more categories for variety, double up for volume, and climb the leaderboard.',
  },
];

const FEATURES = [
  {
    Icon: SparklesIcon,
    title: 'Smart tile optimizer',
    body: 'Ask for the highest-scoring way to spread categories across your books, then apply it or keep your own.',
  },
  {
    Icon: LibraryIcon,
    title: 'Shared club library',
    body: 'Browse what your clubmates have read, and which categories they counted each book for.',
  },
  {
    Icon: TrophyIcon,
    title: 'Club leaderboard',
    body: 'See everyone ranked by score, and open any reader to see their books.',
  },
];

const CONTAINER = 'mx-auto w-full max-w-[1200px] px-4 lg:px-8';
const CARD =
  'rounded-lg border border-outline-variant bg-surface-container-lowest p-6';
const SECTION_HEADING = 'font-display text-headline-lg text-balance';
const LEAD = 'text-body-lg text-on-surface-variant';

function Band({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section
      id={id}
      className="scroll-mt-8 border-y border-outline-variant bg-surface-container-low"
    >
      <div className={cn(CONTAINER, 'py-16')}>{children}</div>
    </section>
  );
}

function ExampleCard() {
  const claimed = EXAMPLE_CARD.filter((tile) => tile.bookCount > 0);
  const label = `Example bingo card with ${claimed.length} of ${EXAMPLE_CARD.length} categories claimed: ${claimed.map((tile) => tile.name).join(', ')}.`;
  return (
    <div
      role="img"
      aria-label={label}
      className="grid grid-cols-5 gap-1 rounded-lg bg-surface-container p-1"
    >
      {EXAMPLE_CARD.map(({ name, bookCount }) => (
        <div
          key={name}
          className={cn(
            'relative flex aspect-square items-center justify-center rounded-sm border p-0.5 text-center text-[11px] font-medium leading-[13px] sm:p-2 sm:text-[14px] sm:leading-[18px]',
            bookCount > 0
              ? 'border-primary bg-primary text-on-primary'
              : 'border-outline-variant bg-surface-container-lowest text-on-surface-variant',
          )}
        >
          <span>{name}</span>
          {bookCount > 0 && (
            <span className="absolute right-1 top-0.5 font-semibold sm:right-2 sm:top-1">
              {bookCount}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function ScoreStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex-1 rounded-lg border border-outline-variant bg-surface-container-low px-3.5 py-3">
      <dt className="text-label-caps uppercase text-on-surface-variant">
        {label}
      </dt>
      <dd className="mt-1 text-headline-md font-bold tabular-nums">{value}</dd>
    </div>
  );
}

function ExampleScore() {
  return (
    <div className={cn(CARD, 'flex flex-col gap-5')}>
      <div>
        <p className="mb-1 text-label-caps uppercase text-primary">
          Score for the example card
        </p>
        <p className="font-display text-headline-md">
          Bingo Score:{' '}
          <span className="font-sans font-bold text-primary">
            {EXAMPLE_SCORE.total}
          </span>
        </p>
      </div>
      <dl className="flex gap-3">
        <ScoreStat label="Variety" value={EXAMPLE_SCORE.variety} />
        <ScoreStat label="Volume" value={EXAMPLE_SCORE.volume} />
      </dl>
      {EXAMPLE_BOOKS.map(({ title, author, isFreebie, tiles }) => (
        <div key={title} className="border-t border-outline-variant pt-5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-display text-headline-sm">{title}</h3>
            {isFreebie && (
              <span className="mt-1 shrink-0 rounded-sm bg-primary px-2 py-1 text-label-caps uppercase text-on-primary">
                Freebie
              </span>
            )}
          </div>
          <p className="mt-1 text-body-sm text-on-surface-variant">{author}</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {tiles.map((tile) => (
              <li
                key={tile}
                className="rounded-sm border border-outline-variant bg-surface-container-low px-2 py-1 text-label-caps uppercase text-on-surface-variant"
              >
                {tile}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

interface LandingPageProps {
  signIn: () => Promise<unknown>;
  children?: ReactNode;
}

export function LandingPage({ signIn, children }: LandingPageProps) {
  const { showError } = useToast();

  const handleSignIn = async () => {
    try {
      await signIn();
    } catch (error) {
      log.error('Sign in error:', error);
      const message = signInErrorMessage(error);
      if (message) showError(message);
    }
  };

  return (
    <div className="text-on-surface">
      <header className="border-b border-outline-variant">
        <div
          className={cn(
            CONTAINER,
            'flex min-h-19 items-center justify-between gap-3',
          )}
        >
          <p className="font-display text-headline-md text-primary lg:text-[28px] lg:leading-9">
            BookBingo
          </p>
          <nav aria-label="Page sections" className="hidden gap-10 lg:flex">
            {SECTION_LINKS.map(({ href, label }) => (
              <a
                key={href}
                href={href}
                className="py-3 text-body-sm text-on-surface-variant hover:text-primary"
              >
                {label}
              </a>
            ))}
          </nav>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 font-semibold"
            onClick={handleSignIn}
          >
            Sign in
          </Button>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="focus:outline-none">
        <section
          className={cn(
            CONTAINER,
            'grid items-center gap-8 pb-18 pt-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,560px)] lg:gap-16',
          )}
        >
          <div className="flex flex-col items-start gap-5">
            <p className="rounded-sm border border-outline-variant bg-surface-container-low px-2.5 py-1 text-label-caps uppercase text-primary">
              For book clubs &amp; avid readers
            </p>
            <h1 className="font-display text-[34px] font-bold leading-[42px] tracking-[-0.02em] text-balance lg:text-display-lg lg:leading-14">
              Turn your reading list into a strategic game.
            </h1>
            <p className={LEAD}>
              Log the books you finish, tag them with bingo categories, and
              compete with your club on both category variety and reading
              volume.
            </p>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <GoogleSignInButton onClick={handleSignIn} />
              <a
                href="#how-it-works"
                className="inline-flex min-h-11 items-center justify-center font-medium text-primary hover:text-on-primary-container"
              >
                See how it works
              </a>
            </div>
            {children}
          </div>
          <ExampleCard />
        </section>

        <Band id="how-it-works">
          <h2 className={SECTION_HEADING}>How BookBingo works</h2>
          <ol className="mt-8 grid gap-4 lg:grid-cols-3 lg:gap-6">
            {STEPS.map(({ Icon, title, body }, index) => (
              <li key={title} className={cn(CARD, 'flex flex-col gap-3')}>
                <div className="flex items-center justify-between text-primary">
                  <span className="text-label-caps uppercase">
                    Step {index + 1}
                  </span>
                  <Icon />
                </div>
                <h3 className="font-display text-headline-md">{title}</h3>
                <p className="text-on-surface-variant">{body}</p>
              </li>
            ))}
          </ol>
        </Band>

        <section
          id="scoring"
          className={cn(
            CONTAINER,
            'grid scroll-mt-8 items-center gap-8 py-18 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16',
          )}
        >
          <div className="flex flex-col gap-4">
            <h2 className={SECTION_HEADING}>Variety first, then volume</h2>
            <p className={LEAD}>
              The first book in a category earns a full point. More books in the
              same category still count, but each one adds a little less.
            </p>
            <p className={LEAD}>
              So a new category always beats a repeat, and every book you finish
              and tag can still raise your score.
            </p>
          </div>
          <ExampleScore />
        </section>

        <Band id="features">
          <h2 className={SECTION_HEADING}>Built for strategic reading</h2>
          <ul className="mt-8 grid gap-4 lg:grid-cols-3 lg:gap-6">
            {FEATURES.map(({ Icon, title, body }) => (
              <li key={title} className={cn(CARD, 'flex flex-col gap-3')}>
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary-container text-on-primary-container">
                  <Icon />
                </span>
                <h3 className="font-display text-headline-sm">{title}</h3>
                <p className="text-on-surface-variant">{body}</p>
              </li>
            ))}
          </ul>
        </Band>

        <section
          className={cn(
            CONTAINER,
            'flex flex-col items-center gap-6 py-18 text-center',
          )}
        >
          <h2 className={SECTION_HEADING}>
            Ready to start your next reading challenge?
          </h2>
          <p className={cn(LEAD, 'max-w-[560px] text-balance')}>
            Start one for your club, or sign in and enter the join code a friend
            sent you.
          </p>
          <GoogleSignInButton onClick={handleSignIn} />
        </section>
      </main>

      <footer className="border-t border-outline-variant">
        <div
          className={cn(
            CONTAINER,
            'flex flex-wrap items-center justify-between gap-3 py-6 text-body-sm text-on-surface-variant',
          )}
        >
          <span className="font-display text-headline-sm text-primary">
            BookBingo
          </span>
          <a
            href="https://github.com/zws33/bookbingo"
            className="py-2.5 text-primary underline hover:text-on-primary-container"
          >
            Source on GitHub
          </a>
          <span>© 2026 BookBingo</span>
        </div>
      </footer>
    </div>
  );
}

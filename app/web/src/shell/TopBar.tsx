import { Link, useLocation } from 'react-router-dom';
import { useChallenges } from '../challenge/ChallengeContext';
import { statusAllows } from '../challenge/permissions';
import { AccountMenu } from '../components/AccountMenu';
import { ChallengeSwitcher } from '../components/ChallengeSwitcher';
import { buttonClasses } from '../components/ui/Button.js';
import { PlusIcon, SearchIcon } from '../components/ui/icons.js';
import type { AuthUser } from '../lib/auth';
import { cn } from '../lib/cn.js';
import { pageTitle } from './navItems';
import { shortcutLabel } from './shortcut';

interface TopBarProps {
  user: AuthUser;
  onOpenPalette: () => void;
  onFeedback: () => void;
  onSignOut: () => void;
  className?: string;
}

export function TopBar({
  user,
  onOpenPalette,
  onFeedback,
  onSignOut,
  className,
}: TopBarProps) {
  const { active } = useChallenges();
  const { pathname } = useLocation();
  const title = pageTitle(pathname);
  const canLog =
    active !== undefined &&
    statusAllows(active.challenge.status, 'readingWrite');

  return (
    <header
      className={cn(
        'flex h-16 items-center gap-3 border-b border-outline-variant bg-surface-container-lowest px-4 md:px-8',
        className,
      )}
    >
      {/* Below md there is no sidebar, so the switcher lives here. */}
      <ChallengeSwitcher className="min-w-0 -ml-2 md:hidden" />

      <nav aria-label="Breadcrumb" className="hidden min-w-0 flex-1 md:block">
        <ol className="flex items-center gap-2 text-body-sm">
          {active && (
            <li className="truncate text-on-surface-variant">
              {active.challenge.name}
            </li>
          )}
          {active && title && (
            <li aria-hidden="true" className="text-outline">
              /
            </li>
          )}
          {title && (
            <li
              aria-current="page"
              className="truncate font-semibold text-on-surface"
            >
              {title}
            </li>
          )}
        </ol>
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={onOpenPalette}
          aria-keyshortcuts="Control+K Meta+K"
          className={cn(
            'flex items-center gap-2 rounded-lg p-2 text-body-sm text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
            'md:w-44 lg:w-56 md:border md:border-outline-variant md:bg-surface md:px-3',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          )}
        >
          <SearchIcon />
          <span className="sr-only md:not-sr-only">Search</span>
          <kbd className="ml-auto hidden rounded-sm border border-outline-variant px-1.5 font-sans text-xs md:inline">
            {shortcutLabel()}
          </kbd>
        </button>

        {canLog && (
          <Link
            to={`/c/${active.challenge.id}?log=1`}
            className={buttonClasses(
              'primary',
              'hidden py-2 text-body-sm font-medium md:inline-flex focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
            )}
          >
            <PlusIcon className="h-4 w-4" />
            Log Book
          </Link>
        )}

        <AccountMenu
          user={user}
          onFeedback={onFeedback}
          onSignOut={onSignOut}
        />
      </div>
    </header>
  );
}

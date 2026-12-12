import { Link, useLocation } from 'react-router-dom';
import { useChallenges } from '../challenge/ChallengeContext';
import { statusAllows } from '../challenge/permissions';
import { AccountMenu } from '../components/AccountMenu';
import { ChallengeSwitcher } from '../components/ChallengeSwitcher';
import { buttonClasses } from '../components/ui/Button.js';
import { PlusIcon } from '../components/ui/icons.js';
import type { AuthUser } from '../lib/auth';
import { cn } from '../lib/cn.js';
import { pageTitle } from './navItems';
import { PaletteButton } from './PaletteButton';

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
        <PaletteButton onClick={onOpenPalette} />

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

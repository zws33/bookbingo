import { Link, NavLink } from 'react-router-dom';
import { useChallenges } from '../challenge/ChallengeContext';
import { ChallengeSwitcher } from '../components/ChallengeSwitcher';
import { SidebarIcon } from '../components/ui/icons.js';
import { cn } from '../lib/cn.js';
import { challengeHref, navGroups } from './navItems';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  className?: string;
}

/**
 * Icon-only between `md` and `lg` whatever the stored preference, and at `lg`
 * when collapsed. Labels go `sr-only` rather than unmounting, so each link
 * keeps its accessible name in the icon-only form.
 */
export function Sidebar({
  collapsed,
  onToggleCollapsed,
  className,
}: SidebarProps) {
  const { active } = useChallenges();
  const hideLabel = cn('md:max-lg:sr-only', collapsed && 'lg:sr-only');

  return (
    <aside
      className={cn(
        'flex flex-col gap-6 border-r border-outline-variant bg-surface-container-low px-3 py-5',
        'md:w-[4.5rem]',
        collapsed ? 'lg:w-[4.5rem]' : 'lg:w-64',
        className,
      )}
    >
      <Link
        to="/"
        className="rounded-lg px-2 font-display text-headline-sm font-bold text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <span
          aria-hidden="true"
          className={cn('lg:hidden', collapsed && 'lg:inline')}
        >
          B
        </span>
        <span className={cn('max-lg:sr-only', collapsed && 'lg:sr-only')}>
          BookBingo
        </span>
      </Link>

      <ChallengeSwitcher
        className="w-full justify-center px-1.5 lg:justify-start"
        labelClassName={hideLabel}
      />

      {active && (
        <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto">
          {navGroups(active.membership.role).map((group) => (
            <div key={group.label}>
              <h2
                className={cn(
                  'px-3 pb-1 text-label-caps uppercase text-on-surface-variant',
                  hideLabel,
                )}
              >
                {group.label}
              </h2>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.label}>
                    <NavLink
                      to={challengeHref(active.challenge.id, item)}
                      end={item.path === ''}
                      title={item.label}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 rounded-lg px-3 py-2 text-body-sm font-medium transition-colors',
                          'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          'md:max-lg:justify-center',
                          collapsed && 'lg:justify-center',
                          isActive
                            ? 'bg-primary-container text-on-primary-container'
                            : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
                        )
                      }
                    >
                      <item.icon />
                      <span className={hideLabel}>{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      )}

      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-pressed={collapsed}
        title={collapsed ? 'Expand sidebar' : undefined}
        className={cn(
          'mt-auto hidden items-center gap-3 rounded-lg px-3 py-2 text-body-sm text-on-surface-variant hover:bg-surface-container hover:text-on-surface lg:flex',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          collapsed && 'justify-center',
        )}
      >
        <SidebarIcon />
        <span className={cn(collapsed && 'sr-only')}>Collapse sidebar</span>
      </button>
    </aside>
  );
}

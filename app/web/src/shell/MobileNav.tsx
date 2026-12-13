import { Link, NavLink } from 'react-router-dom';
import { useChallenges } from '../challenge/ChallengeContext';
import { DropdownMenu } from '../components/ui/DropdownMenu.js';
import { MoreIcon } from '../components/ui/icons.js';
import { cn } from '../lib/cn.js';
import { challengeHref, MOBILE_PRIMARY, mobileOverflow } from './navItems';

const itemClass =
  'flex flex-1 flex-col items-center gap-0.5 px-1 pb-2 pt-2.5 text-body-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary';

export function MobileNav({ className }: { className?: string }) {
  const { active } = useChallenges();
  if (!active) {
    return null;
  }

  const id = active.challenge.id;
  const overflow = mobileOverflow(active.membership.role);

  return (
    <nav
      aria-label="Main menu"
      className={cn(
        'border-t border-outline-variant bg-surface-container-lowest pb-[env(safe-area-inset-bottom)]',
        className,
      )}
    >
      <ul className="flex">
        {MOBILE_PRIMARY.map((item) => (
          <li key={item.label} className="flex flex-1">
            <NavLink
              to={challengeHref(id, item)}
              end={item.path === ''}
              className={({ isActive }) =>
                cn(
                  itemClass,
                  isActive
                    ? 'text-primary'
                    : 'text-on-surface-variant hover:text-on-surface',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={cn(
                      'rounded-full px-4 py-0.5',
                      isActive && 'bg-primary-container',
                    )}
                  >
                    <item.icon />
                  </span>
                  {item.mobileLabel ?? item.label}
                </>
              )}
            </NavLink>
          </li>
        ))}
        <li className="flex flex-1">
          <DropdownMenu.Root>
            <DropdownMenu.Trigger
              className={cn(
                itemClass,
                'rounded-none text-on-surface-variant hover:bg-transparent hover:text-on-surface data-[state=open]:bg-transparent',
              )}
            >
              <span className="rounded-full px-4 py-0.5">
                <MoreIcon />
              </span>
              More
            </DropdownMenu.Trigger>
            <DropdownMenu.Content side="top" align="end" className="min-w-48">
              {overflow.map((item) => (
                <DropdownMenu.Item key={item.label} asChild>
                  <Link to={challengeHref(id, item)}>
                    <item.icon className="text-on-surface-variant" />
                    {item.label}
                  </Link>
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Separator />
              <DropdownMenu.Item asChild>
                <Link to="/challenges">All challenges</Link>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Root>
        </li>
      </ul>
    </nav>
  );
}

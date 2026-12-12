import { Link } from 'react-router-dom';
import type { AuthUser } from '../lib/auth';
import { Avatar } from './ui/Avatar.js';
import { DropdownMenu } from './ui/DropdownMenu.js';
import { cn } from '../lib/cn.js';

interface AccountMenuProps {
  user: AuthUser;
  onFeedback: () => void;
  onSignOut: () => void;
  className?: string;
}

/** Rare actions live here so the top bar keeps its space for navigation. */
export function AccountMenu({
  user,
  onFeedback,
  onSignOut,
  className,
}: AccountMenuProps) {
  const name = user.displayName ?? 'Account';

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className={cn('rounded-full p-0.5', className)}
        aria-label={`Account: ${name}`}
      >
        <Avatar name={name} photoURL={user.photoURL ?? undefined} />
      </DropdownMenu.Trigger>

      {/*
        Feedback opens a dialog. Without this, the menu's focus restore lands on
        the trigger after the dialog has mounted and takes focus out of it.
      */}
      <DropdownMenu.Content
        align="end"
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        {user.displayName && (
          <DropdownMenu.Label>{user.displayName}</DropdownMenu.Label>
        )}
        {import.meta.env.DEV && (
          <DropdownMenu.Item asChild>
            <Link to="/catalog">Catalog</Link>
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Item onSelect={onFeedback}>
          Send Feedback
        </DropdownMenu.Item>
        <DropdownMenu.Separator />
        <DropdownMenu.Item onSelect={onSignOut}>Sign Out</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

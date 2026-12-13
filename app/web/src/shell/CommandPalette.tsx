import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { Dialog as RadixDialog, VisuallyHidden } from 'radix-ui';
import { useNavigate } from 'react-router-dom';
import { useChallenges } from '../challenge/ChallengeContext';
import { SearchIcon } from '../components/ui/icons.js';
import { cn } from '../lib/cn.js';
import { challengeHref, navGroups } from './navItems';

interface Command {
  id: string;
  group: string;
  label: string;
  href: string;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
}

function useCommands(): Command[] {
  const { challenges, active } = useChallenges();

  return useMemo(() => {
    const pages: Command[] = active
      ? navGroups(active.membership.role).flatMap((group) =>
          group.items.map((item) => ({
            id: `page:${item.label}`,
            group: 'Pages',
            label: item.label,
            href: challengeHref(active.challenge.id, item),
          })),
        )
      : [];
    const clubs: Command[] = challenges.map(({ challenge }) => ({
      id: `club:${challenge.id}`,
      group: 'Switch challenge',
      label: challenge.name,
      href: `/c/${challenge.id}`,
    }));
    const more: Command[] = [
      { label: 'All challenges', href: '/challenges' },
      { label: 'Create a challenge', href: '/challenges/new' },
      { label: 'Join with a code', href: '/challenges/join' },
    ].map((entry) => ({ ...entry, id: `more:${entry.href}`, group: 'More' }));

    return [...pages, ...clubs, ...more];
  }, [challenges, active]);
}

/**
 * A combobox over a listbox, so focus stays in the input and the arrow keys
 * move `aria-activedescendant` rather than focus.
 */
export function CommandPalette({ isOpen, onClose }: CommandPaletteProps) {
  return (
    <RadixDialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-lg bg-surface-container-lowest shadow-xl focus:outline-none"
        >
          <VisuallyHidden.Root asChild>
            <RadixDialog.Title>Go to</RadixDialog.Title>
          </VisuallyHidden.Root>
          {/* Remounted per open, so the query and highlight start fresh. */}
          {isOpen && <PaletteBody onClose={onClose} />}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const commands = useCommands();
  const navigate = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);

  const needle = query.trim().toLowerCase();
  const matches = commands.filter((command) =>
    command.label.toLowerCase().includes(needle),
  );
  const current = Math.min(highlight, Math.max(matches.length - 1, 0));
  const optionId = (index: number) => `${listId}-${index}`;

  const run = (command: Command) => {
    onClose();
    navigate(command.href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (matches.length === 0) {
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlight((current + 1) % matches.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlight((current - 1 + matches.length) % matches.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = matches[current];
      if (command) {
        run(command);
      }
    }
  };

  const groups = [...new Set(matches.map((command) => command.group))];

  return (
    <>
      <div className="flex items-center gap-3 border-b border-outline-variant px-4">
        <SearchIcon className="text-on-surface-variant" />
        <input
          autoFocus
          role="combobox"
          aria-label="Go to a page or challenge"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            matches.length > 0 ? optionId(current) : undefined
          }
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Go to…"
          className="h-14 flex-1 bg-transparent text-body-md text-on-surface placeholder:text-on-surface-variant focus:outline-none"
        />
      </div>
      <div
        id={listId}
        role="listbox"
        aria-label="Results"
        className="max-h-80 overflow-y-auto p-2"
      >
        {matches.length === 0 && (
          <p className="px-3 py-6 text-center text-body-sm text-on-surface-variant">
            Nothing matches “{query}”.
          </p>
        )}
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group}>
            <div
              aria-hidden="true"
              className="px-3 pb-1 pt-2 text-label-caps uppercase text-on-surface-variant"
            >
              {group}
            </div>
            {matches.map((command, index) =>
              command.group === group ? (
                <div
                  key={command.id}
                  id={optionId(index)}
                  role="option"
                  aria-selected={index === current}
                  onClick={() => run(command)}
                  onMouseMove={() => setHighlight(index)}
                  className={cn(
                    'cursor-pointer rounded-md px-3 py-2 text-body-sm text-on-surface',
                    index === current &&
                      'bg-primary-container text-on-primary-container',
                  )}
                >
                  {command.label}
                </div>
              ) : null,
            )}
          </div>
        ))}
      </div>
    </>
  );
}

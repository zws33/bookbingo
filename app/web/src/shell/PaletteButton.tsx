import { SearchIcon } from '../components/ui/icons.js';
import { cn } from '../lib/cn.js';
import { shortcutLabel } from './shortcut';

export function PaletteButton({
  onClick,
  className,
}: {
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-keyshortcuts="Control+K Meta+K"
      className={cn(
        'flex items-center gap-2 rounded-lg p-2 text-body-sm text-on-surface-variant hover:bg-surface-container hover:text-on-surface',
        'md:w-44 md:border md:border-outline-variant md:bg-surface md:px-3 lg:w-56',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        className,
      )}
    >
      <SearchIcon />
      <span className="sr-only md:not-sr-only">Search</span>
      <kbd className="ml-auto hidden rounded-sm border border-outline-variant px-1.5 font-sans text-body-xs md:inline">
        {shortcutLabel()}
      </kbd>
    </button>
  );
}

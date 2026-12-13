import { cn } from '../../lib/cn.js';

interface AvatarProps {
  name: string;
  photoURL?: string | undefined;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeClasses = {
  sm: 'w-6 h-6 text-body-xs',
  md: 'w-8 h-8 text-body-sm',
  lg: 'w-10 h-10 text-body-xs tracking-wide',
};

// Only the large size has room for two letters.
function initials(name: string, size: 'sm' | 'md' | 'lg'): string {
  const words = name.trim().split(/\s+/);
  const first = words.at(0)?.charAt(0) ?? '';
  const last = words.length > 1 ? (words.at(-1)?.charAt(0) ?? '') : '';
  return (size === 'lg' ? first + last : first).toUpperCase();
}

export function Avatar({
  name,
  photoURL,
  size = 'md',
  className,
}: AvatarProps) {
  const base = cn('rounded-full shrink-0', sizeClasses[size]);

  if (photoURL) {
    return (
      <img
        src={photoURL}
        alt={name}
        className={cn(base, 'object-cover', className)}
      />
    );
  }

  return (
    <span
      className={cn(
        base,
        'bg-surface-container-highest text-on-surface-variant flex items-center justify-center font-medium select-none',
        className,
      )}
      aria-label={name}
    >
      {initials(name, size)}
    </span>
  );
}

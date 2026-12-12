import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AuthUser } from '../lib/auth';
import { cn } from '../lib/cn.js';
import { CommandPalette } from './CommandPalette';
import { MobileNav } from './MobileNav';
import { Sidebar } from './Sidebar';
import { readSidebarCollapsed, writeSidebarCollapsed } from './sidebarState';
import { isPaletteShortcut } from './shortcut';
import { TopBar } from './TopBar';

interface AppShellProps {
  user: AuthUser;
  onFeedback: () => void;
  onSignOut: () => void;
  /** The staging banner is fixed over the top 2rem. */
  offsetTop?: boolean;
  children: ReactNode;
}

export function AppShell({
  user,
  onFeedback,
  onSignOut,
  offsetTop = false,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(readSidebarCollapsed);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((previous) => {
      writeSidebarCollapsed(!previous);
      return !previous;
    });
  }, []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const openPalette = useCallback(() => setPaletteOpen(true), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isPaletteShortcut(event)) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="md:flex">
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={toggleCollapsed}
        className={cn(
          'sticky hidden shrink-0 md:flex',
          offsetTop ? 'top-8 h-[calc(100vh-2rem)]' : 'top-0 h-screen',
        )}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          user={user}
          onOpenPalette={openPalette}
          onFeedback={onFeedback}
          onSignOut={onSignOut}
        />
        <main
          id="main"
          tabIndex={-1}
          className="flex-1 px-4 pb-24 pt-6 focus:outline-none md:px-8 md:pb-10"
        >
          <div className="mx-auto max-w-5xl">{children}</div>
        </main>
      </div>
      <MobileNav className="fixed inset-x-0 bottom-0 z-30 md:hidden" />
      <CommandPalette isOpen={paletteOpen} onClose={closePalette} />
    </div>
  );
}

export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-on-primary focus:outline-none focus:ring-2 focus:ring-primary focus:ring-offset-2"
    >
      Skip to content
    </a>
  );
}

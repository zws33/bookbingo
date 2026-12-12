const KEY = 'bookbingo.sidebarCollapsed';

/** Storage throws in Safari's private mode; the sidebar then starts open. */
export function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(KEY, String(collapsed));
  } catch {
    // Ignored: the preference just does not survive a reload.
  }
}

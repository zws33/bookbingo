function isApple(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.userAgent);
}

export function shortcutLabel(): string {
  return isApple() ? '⌘K' : 'Ctrl K';
}

export function isPaletteShortcut(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === 'k'
  );
}

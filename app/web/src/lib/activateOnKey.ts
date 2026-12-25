import type { KeyboardEvent } from 'react';

export function activateOnKey(activate: (() => void) | undefined) {
  return (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    activate?.();
  };
}

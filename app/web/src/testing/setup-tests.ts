import '@testing-library/jest-dom';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
});

// jsdom has no matchMedia. Matching every query stands in for a wide screen.
window.matchMedia = vi.fn(
  (query: string) => ({ matches: true, media: query }) as MediaQueryList,
);

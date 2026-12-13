import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * jsdom has no layout or paint, so `color-contrast` cannot be judged here and
 * reports false results; contrast is checked against the tokens instead.
 */
export async function expectNoAxeViolations(
  container: Element = document.body,
): Promise<void> {
  const { violations } = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  const summary = violations.map(
    (violation) =>
      `${violation.id}: ${violation.help} (${violation.nodes
        .map((node) => node.target.join(' '))
        .join(', ')})`,
  );
  expect(summary).toEqual([]);
}

import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '../../testing/test-utils';
import { TileBadge } from './index.js';

// Imported from the barrel, and with no tile-catalog stub, on purpose: the
// badge resolved tag names through a callable until it took `name` as a prop,
// which put `lib/firebase` in the import graph of anything using the barrel.
describe('TileBadge', () => {
  it('renders the name it is given', () => {
    render(<TileBadge name="Translated" />);
    expect(screen.getByText('Translated')).toBeInTheDocument();
  });

  it('titles the badge so a truncated name stays readable', () => {
    render(<TileBadge name="Award winner" />);
    expect(screen.getByText('Award winner')).toHaveAttribute(
      'title',
      'Award winner',
    );
  });

  it('switches colour with the variant', () => {
    const { rerender } = render(<TileBadge name="Series" />);
    expect(screen.getByText('Series').className).toContain('text-primary');

    rerender(<TileBadge name="Series" variant="secondary" />);
    expect(screen.getByText('Series').className).toContain(
      'text-on-surface-variant',
    );
  });
});

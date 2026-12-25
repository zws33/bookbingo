import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '../testing/test-utils';
import { BookSummary } from './BookSummary';

const BOOK = {
  title: 'Dune',
  author: 'Frank Herbert',
  thumbnailUrl: 'https://covers.example/dune.jpg',
};

const cover = () => screen.queryByRole('presentation');

describe('BookSummary', () => {
  it('shows the detail beside the author', () => {
    render(<BookSummary {...BOOK} detail="1965" />);

    expect(screen.getByText('Frank Herbert · 1965')).toBeVisible();
  });

  it('shows the author alone without a detail', () => {
    render(<BookSummary {...BOOK} />);

    expect(screen.getByText('Frank Herbert')).toBeVisible();
  });

  it('replaces a cover that fails to load, then tries the next book', () => {
    const { rerender } = render(<BookSummary {...BOOK} />);

    fireEvent.error(cover()!);
    expect(cover()).toBeNull();

    rerender(
      <BookSummary {...BOOK} thumbnailUrl="https://covers.example/emma.jpg" />,
    );
    expect(cover()).toHaveAttribute('src', 'https://covers.example/emma.jpg');
  });
});

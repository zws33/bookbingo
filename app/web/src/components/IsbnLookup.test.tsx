import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../testing/test-utils';
import { IsbnLookup } from './IsbnLookup';
import type { Book } from '../types/schemas';

vi.mock('../lib/bookSearch', () => ({ lookupBookByIsbn: vi.fn() }));

import { lookupBookByIsbn } from '../lib/bookSearch';

const lookupMock = vi.mocked(lookupBookByIsbn);

const dune: Book = {
  id: 'book-1',
  title: 'Dune',
  author: 'Frank Herbert',
  thumbnailUrl: null,
};

function renderLookup() {
  const onBookSelected = vi.fn();
  const onManualEntry = vi.fn();
  const user = userEvent.setup();
  render(
    <IsbnLookup
      onBookSelected={onBookSelected}
      onManualEntry={onManualEntry}
    />,
  );
  return { user, onBookSelected, onManualEntry };
}

const isbnInput = () => screen.getByPlaceholderText(/isbn/i);

beforeEach(() => {
  lookupMock.mockReset();
});

describe('IsbnLookup', () => {
  it('looks up a valid ISBN and calls back with the book on Add', async () => {
    lookupMock.mockResolvedValue(dune);
    const { user, onBookSelected } = renderLookup();

    await user.type(isbnInput(), '978-0-441-17271-9');

    expect(await screen.findByText('Dune')).toBeInTheDocument();
    expect(screen.getByText('Frank Herbert')).toBeInTheDocument();
    expect(lookupMock).toHaveBeenCalledWith('9780441172719');

    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(onBookSelected).toHaveBeenCalledWith(dune);
  });

  it('fires no lookup for an invalid ISBN and shows a hint', async () => {
    const { user } = renderLookup();

    await user.type(isbnInput(), '9780441172710');

    expect(lookupMock).not.toHaveBeenCalled();
    expect(screen.getByText(/not a valid isbn/i)).toBeInTheDocument();
  });

  it('renders the empty message on not-found', async () => {
    lookupMock.mockRejectedValue({ code: 'functions/not-found' });
    const { user } = renderLookup();

    await user.type(isbnInput(), '9780441172719');

    await waitFor(() =>
      expect(
        screen.getByText('No book found for that ISBN'),
      ).toBeInTheDocument(),
    );
  });

  it('offers manual entry', async () => {
    const { user, onManualEntry } = renderLookup();

    await user.click(
      screen.getByRole('button', { name: 'Enter manually instead' }),
    );

    expect(onManualEntry).toHaveBeenCalled();
  });
});

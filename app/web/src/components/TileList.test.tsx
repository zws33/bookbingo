import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../testing/test-utils';
import { TILE, TILE_CATALOG } from '../testing/fixtures';
import { TileList } from './TileList';

function renderTileList() {
  const onSelect = vi.fn();
  const user = userEvent.setup();
  render(
    <TileList
      tiles={TILE_CATALOG}
      claimCounts={
        new Map([
          [TILE.reread.id, 1],
          [TILE.series.id, 2],
        ])
      }
      onSelect={onSelect}
    />,
  );
  return { user, onSelect };
}

const rows = () =>
  screen.getAllByRole('listitem').map((row) => row.textContent);

const LONG = '1000+ pages';
const SHORT = 'under 100 pages';
const SERIES = 'part of a series2 books';
const REREAD = 'unfinished reread1 book';

describe('TileList', () => {
  it('lists every tile alphabetically, with counts on claimed tiles only', () => {
    renderTileList();

    expect(rows()).toEqual([LONG, SERIES, SHORT, REREAD]);
  });

  it('sorts covered tiles first, alphabetically within each group', async () => {
    const { user } = renderTileList();

    await user.click(screen.getByRole('radio', { name: 'Covered first' }));

    expect(rows()).toEqual([SERIES, REREAD, LONG, SHORT]);
  });

  it('sorts uncovered tiles first, alphabetically within each group', async () => {
    const { user } = renderTileList();

    await user.click(screen.getByRole('radio', { name: 'Uncovered first' }));

    expect(rows()).toEqual([LONG, SHORT, SERIES, REREAD]);
  });

  it('searches by name, ignoring case and surrounding spaces', async () => {
    const { user } = renderTileList();

    await user.type(screen.getByRole('textbox'), ' PAGES ');

    expect(rows()).toEqual([LONG, SHORT]);
  });

  it('says so when no tile matches', async () => {
    const { user } = renderTileList();

    await user.type(screen.getByRole('textbox'), 'zzz');

    expect(screen.getByRole('status')).toHaveTextContent(
      'No tiles match your search.',
    );
  });

  it('selects the tile that is tapped', async () => {
    const { user, onSelect } = renderTileList();

    await user.click(screen.getByRole('button', { name: SHORT }));

    expect(onSelect).toHaveBeenCalledWith(TILE.short.id);
  });
});

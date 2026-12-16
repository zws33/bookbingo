import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../testing/test-utils';
import { TileSelector } from './TileSelector';

// useTileCatalog is the one seam this file stubs; everything else is props in,
// onChange out. See CONVENTIONS.md; BookForm.test.tsx is the reference example.
vi.mock('../hooks/useTileCatalog', async () => ({
  useTileCatalog: (await import('../testing/fixtures')).tileCatalogStub,
}));

import {
  MAX_TILES_PER_BOOK,
  TILE,
  TILE_CATALOG as CATALOG,
} from '../testing/fixtures';

type TileSelectorProps = Parameters<typeof TileSelector>[0];

const tileButton = (name: string) => screen.getByRole('button', { name });

// Uncontrolled: selectedTiles stays fixed, onChange is a spy. Use this to assert
// the exact payload crossing the component boundary and static render state.
function renderTileSelector(overrides: Partial<TileSelectorProps> = {}) {
  const onChange = vi.fn();
  const props: TileSelectorProps = {
    label: 'Could count for',
    selectedTiles: [],
    onChange,
    ...overrides,
  };
  const user = userEvent.setup();
  render(<TileSelector {...props} />);
  return { user, onChange };
}

// Controlled: a real parent that owns selectedTiles, mirroring how BookForm uses
// TileSelector. Use this to assert the UI *updates* after interaction.
function renderControlledTileSelector(
  overrides: { initialSelected?: string[]; cap?: number } = {},
) {
  const { initialSelected = [], cap = MAX_TILES_PER_BOOK } = overrides;
  function Harness() {
    const [selected, setSelected] = useState(initialSelected);
    return (
      <TileSelector
        label="Counting"
        selectedTiles={selected}
        onChange={setSelected}
        cap={cap}
      />
    );
  }
  const user = userEvent.setup();
  render(<Harness />);
  return { user };
}

describe('TileSelector', () => {
  describe('rendering and selection state', () => {
    it('renders every assignable tile as a toggle button', () => {
      renderTileSelector();

      expect(screen.getAllByRole('button')).toHaveLength(CATALOG.length);
      expect(tileButton(TILE.reread.name)).toBeInTheDocument();
      expect(tileButton(TILE.series.name)).toBeInTheDocument();
    });

    it('marks pre-selected tiles as pressed and others as not pressed', () => {
      renderTileSelector({ selectedTiles: [TILE.series.id] });

      expect(
        screen.getByRole('button', { name: TILE.series.name, pressed: true }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: TILE.reread.name, pressed: false }),
      ).toBeInTheDocument();
    });
  });

  describe('toggling', () => {
    it('adds a tile to the selection when an unselected tile is clicked', async () => {
      const { user, onChange } = renderTileSelector({ selectedTiles: [] });

      await user.click(tileButton(TILE.series.name));

      expect(onChange).toHaveBeenCalledWith([TILE.series.id]);
    });

    it('removes a tile from the selection when a selected tile is clicked', async () => {
      const { user, onChange } = renderTileSelector({
        selectedTiles: [TILE.series.id],
      });

      await user.click(tileButton(TILE.series.name));

      expect(onChange).toHaveBeenCalledWith([]);
    });

    it('appends to the existing selection without dropping prior tiles', async () => {
      const { user, onChange } = renderTileSelector({
        selectedTiles: [TILE.reread.id],
      });

      await user.click(tileButton(TILE.series.name));

      expect(onChange).toHaveBeenCalledWith([TILE.reread.id, TILE.series.id]);
    });
  });

  describe('search', () => {
    it('filters the tile buttons to those whose name matches the term', async () => {
      const { user } = renderTileSelector();

      await user.type(screen.getByRole('textbox'), 'reread');

      expect(tileButton(TILE.reread.name)).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: TILE.series.name }),
      ).not.toBeInTheDocument();
    });
  });

  describe('the cap', () => {
    const atLimit = {
      cap: MAX_TILES_PER_BOOK,
      selectedTiles: [TILE.reread.id, TILE.series.id, TILE.long.id],
    };

    it('shows the count and the reason it gives for refusing more', () => {
      renderTileSelector({
        ...atLimit,
        countLabel: `3 of ${MAX_TILES_PER_BOOK} counting`,
        capReason: 'Deselect one first.',
      });

      expect(
        screen.getByText(`3 of ${MAX_TILES_PER_BOOK} counting`),
      ).toBeInTheDocument();
      expect(screen.getByText('Deselect one first.')).toBeInTheDocument();
    });

    it('disables an unselected tile once the cap is reached', () => {
      renderTileSelector(atLimit);

      expect(tileButton(TILE.short.name)).toBeDisabled();
    });

    it('keeps already-selected tiles enabled at the cap so they can be deselected', () => {
      renderTileSelector(atLimit);

      expect(tileButton(TILE.reread.name)).toBeEnabled();
    });
  });

  // The eligible set has no cap: a member's private notes are not rationed.
  describe('uncapped', () => {
    it('keeps every tile enabled past the per-book limit', () => {
      renderTileSelector({
        selectedTiles: [TILE.reread.id, TILE.series.id, TILE.long.id],
      });

      expect(tileButton(TILE.short.name)).toBeEnabled();
    });
  });

  describe('a restricted option list', () => {
    it('offers only the tiles it is given', () => {
      renderTileSelector({ options: [TILE.series, TILE.reread] });

      expect(screen.getAllByRole('button')).toHaveLength(2);
      expect(
        screen.queryByRole('button', { name: TILE.short.name }),
      ).not.toBeInTheDocument();
    });

    it('says so when there is nothing to offer', () => {
      renderTileSelector({ options: [] });

      expect(screen.getByText(/no tiles to choose from/i)).toBeInTheDocument();
    });
  });

  // The derived isSelected/isDisabled/order live in a useMemo that must stay
  // keyed on [search, selectedTiles, atLimit]; on [search] alone, none of these
  // update after a click.
  describe('selection updates through interaction (stale-memo regression)', () => {
    it('shows a tile as pressed after it is clicked', async () => {
      const { user } = renderControlledTileSelector();

      await user.click(tileButton(TILE.series.name));

      expect(
        screen.getByRole('button', { name: TILE.series.name, pressed: true }),
      ).toBeInTheDocument();
    });

    it('disables the remaining tiles once the cap is reached by clicking', async () => {
      const { user } = renderControlledTileSelector();

      await user.click(tileButton(TILE.reread.name));
      await user.click(tileButton(TILE.series.name));
      await user.click(tileButton(TILE.long.name));

      expect(tileButton(TILE.short.name)).toBeDisabled();
    });

    it('moves a newly selected tile ahead of the unselected ones', async () => {
      const { user } = renderControlledTileSelector();

      // TILE.short sits fourth in catalog order; selecting it should float it up.
      await user.click(tileButton(TILE.short.name));

      expect(screen.getAllByRole('button')[0]).toHaveAccessibleName(
        TILE.short.name,
      );
    });
  });
});

import { useState, useMemo } from 'react';
import type { Tile } from '@bookbingo/lib-types';
import { useTileCatalog } from '../hooks/useTileCatalog';
import { cn } from '../lib/cn.js';
import { CheckIcon, PlusIcon } from './ui/icons.js';
import { Input, Label } from './ui/index.js';

interface TileSelectorProps {
  label: string;
  /** Sits under the label, where the two sets are told apart. */
  helperText?: string;
  selectedTiles: string[];
  onChange: (tiles: string[]) => void;
  /** What to offer. Defaults to the whole challenge vocabulary. */
  options?: Tile[];
  /** Most that may be selected. Omitted is uncapped, which the eligible set is. */
  cap?: number | undefined;
  /** Shown beside the label, e.g. "2 of 3 counting" or "5 picked". */
  countLabel?: string | undefined;
  /** Why a tile is unselectable once `cap` is reached. */
  capReason?: string | undefined;
  /** Off for the counting set, which offers only tiles already picked above it. */
  searchable?: boolean | undefined;
}

type TileSelectorItem = {
  id: string;
  name: string;
  isSelected: boolean;
  isDisabled: boolean;
};

// Private to TileSelector: one toggle pill. A raw <button> rather than the
// Button primitive because its padding and variants do not fit a wrapping pill.
function TileButton({
  tile,
  onToggle,
  reason,
}: {
  tile: TileSelectorItem;
  onToggle: (tileId: string) => void;
  reason?: string | undefined;
}) {
  return (
    <button
      type="button"
      onClick={() => onToggle(tile.id)}
      disabled={tile.isDisabled}
      aria-pressed={tile.isSelected}
      title={tile.isDisabled ? reason : undefined}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm px-2 py-1.5 text-left text-label-caps uppercase transition-colors',
        tile.isSelected
          ? 'bg-primary text-on-primary'
          : 'border border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-high',
        tile.isDisabled && 'cursor-not-allowed opacity-50',
      )}
    >
      {tile.isSelected ? (
        <CheckIcon className="h-3.5 w-3.5" />
      ) : (
        <PlusIcon className="h-3.5 w-3.5" />
      )}
      {tile.name}
    </button>
  );
}

export function TileSelector({
  label,
  helperText,
  selectedTiles,
  onChange,
  options,
  cap,
  countLabel,
  capReason,
  searchable = true,
}: TileSelectorProps) {
  const [search, setSearch] = useState('');
  const { tiles: vocabulary } = useTileCatalog();
  const offered = options ?? vocabulary;

  const atLimit = cap !== undefined && selectedTiles.length >= cap;

  const filteredTiles = useMemo<TileSelectorItem[]>(() => {
    const items = offered
      .map((tile) => {
        const isSelected = selectedTiles.includes(tile.id);
        return {
          id: tile.id,
          name: tile.name,
          isSelected,
          isDisabled: atLimit && !isSelected,
        };
      })
      .sort((a, b) => Number(b.isSelected) - Number(a.isSelected));
    if (!search.trim()) return items;
    const term = search.toLowerCase();
    return items.filter((tile) => tile.name.toLowerCase().includes(term));
  }, [search, selectedTiles, atLimit, offered]);

  const handleToggle = (tileId: string) => {
    if (selectedTiles.includes(tileId)) {
      onChange(selectedTiles.filter((id) => id !== tileId));
    } else {
      if (atLimit) return;
      onChange([...selectedTiles, tileId]);
    }
  };

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <Label className="mb-0">{label}</Label>
        {countLabel && (
          <span className="rounded-full bg-surface-container px-2 py-0.5 text-body-xs text-on-surface-variant">
            {countLabel}
          </span>
        )}
      </div>
      {helperText && (
        <p className="mb-2 text-body-sm text-on-surface-variant">
          {helperText}
        </p>
      )}
      {searchable && (
        <Input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tiles..."
          className="mb-2 text-body-sm"
        />
      )}
      <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto rounded-lg border border-outline-variant p-2">
        {filteredTiles.length === 0 ? (
          <p className="p-1 text-body-sm text-on-surface-variant">
            No tiles to choose from.
          </p>
        ) : (
          filteredTiles.map((tile) => (
            <TileButton
              key={tile.id}
              tile={tile}
              onToggle={handleToggle}
              reason={capReason}
            />
          ))
        )}
      </div>
      {atLimit && capReason && (
        <p className="mt-1 text-body-xs text-on-surface-variant">{capReason}</p>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import type { Tile } from '@bookbingo/lib-types';
import { cn } from '../lib/cn.js';
import { SearchFilter } from './SearchFilter';
import { ToggleGroup } from './ui/index.js';

interface TileListProps {
  tiles: Tile[];
  claimCounts: ReadonlyMap<string, number>;
  onSelect: (tileId: string) => void;
}

type TileSort = 'name' | 'covered' | 'uncovered';

const SORT_OPTIONS: { value: TileSort; label: string }[] = [
  { value: 'name', label: 'A–Z' },
  { value: 'covered', label: 'Covered first' },
  { value: 'uncovered', label: 'Uncovered first' },
];

export function TileList({ tiles, claimCounts, onSelect }: TileListProps) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<TileSort>('name');

  const visibleTiles = useMemo(() => {
    const term = search.trim().toLowerCase();
    const coveredRank = sort === 'covered' ? 0 : 1;
    const rank = (tile: Tile) =>
      claimCounts.has(tile.id) ? coveredRank : 1 - coveredRank;

    return tiles
      .filter((tile) => tile.name.toLowerCase().includes(term))
      .sort(
        (a, b) =>
          (sort === 'name' ? 0 : rank(a) - rank(b)) ||
          a.name.localeCompare(b.name),
      );
  }, [tiles, claimCounts, search, sort]);

  return (
    <div className="space-y-3">
      <SearchFilter
        value={search}
        onChange={setSearch}
        placeholder="Search tiles..."
      />
      <ToggleGroup.Root
        type="single"
        value={sort}
        onValueChange={(value) => {
          if (value) setSort(value as TileSort);
        }}
        aria-label="Sort tiles"
        className="flex-wrap"
      >
        {SORT_OPTIONS.map(({ value, label }) => (
          <ToggleGroup.Item
            key={value}
            value={value}
            className="min-h-11 px-3 text-body-sm text-on-surface-variant"
          >
            {label}
          </ToggleGroup.Item>
        ))}
      </ToggleGroup.Root>

      {visibleTiles.length === 0 ? (
        <p role="status" className="py-8 text-center text-on-surface-variant">
          No tiles match your search.
        </p>
      ) : (
        <ul className="space-y-1">
          {visibleTiles.map((tile) => {
            const count = claimCounts.get(tile.id) ?? 0;
            return (
              <li key={tile.id}>
                <button
                  type="button"
                  onClick={() => onSelect(tile.id)}
                  className={cn(
                    'flex min-h-12 w-full items-center justify-between gap-3 rounded-sm border px-3 py-2 text-left text-body-md transition-colors',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2',
                    count > 0
                      ? 'border-primary bg-primary text-on-primary hover:bg-primary/90'
                      : 'border-outline-variant bg-surface-container-lowest text-on-surface hover:bg-surface-container-low',
                  )}
                >
                  <span className="min-w-0 break-words first-letter:uppercase">
                    {tile.name}
                  </span>
                  {count > 0 && (
                    <span className="shrink-0 text-body-sm font-semibold">
                      {count}
                      <span className="sr-only">
                        {count === 1 ? ' book' : ' books'}
                      </span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

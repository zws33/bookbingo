import { useMemo, useState } from 'react';
import type { PublicReading } from '../types/schemas';
import { useTileCatalog } from '../hooks/useTileCatalog';
import { BoardCell } from './BoardCell';
import { Dialog } from './ui';

interface BingoBoardProps {
  readings: PublicReading[];
}

export function BingoBoard({ readings }: BingoBoardProps) {
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const { tiles, getTileById } = useTileCatalog();

  const tileReadingCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const reading of readings) {
      for (const tileId of reading.scoringTagIds) {
        map.set(tileId, (map.get(tileId) ?? 0) + 1);
      }
    }
    return map;
  }, [readings]);

  const selectedTile = selectedTileId ? getTileById(selectedTileId) : null;
  const selectedBooks = useMemo(() => {
    if (!selectedTileId) return [];
    return readings.filter((r) => r.scoringTagIds.includes(selectedTileId));
  }, [readings, selectedTileId]);

  return (
    <>
      <div className="overflow-x-auto p-1 sm:p-2 mx-auto bg-surface-container rounded-lg">
        <div className="grid grid-cols-3 sm:grid-cols-7 gap-1 sm:gap-2">
          {tiles.map((tile) => (
            <BoardCell
              key={tile.id}
              tileName={tile.name}
              bookCount={tileReadingCounts.get(tile.id) ?? 0}
              onClick={() => setSelectedTileId(tile.id)}
            />
          ))}
        </div>
      </div>
      <Dialog
        isOpen={selectedTileId !== null}
        onClose={() => setSelectedTileId(null)}
        title={selectedTile?.name ?? ''}
      >
        {selectedBooks.length === 0 ? (
          <p className="text-on-surface-variant">
            No books tagged with this tile yet.
          </p>
        ) : (
          <ul className="divide-y divide-outline-variant">
            {selectedBooks.map((reading) => (
              <li key={reading.id} className="py-2">
                <div className="font-medium text-on-surface">
                  {reading.book.title}
                </div>
                <div className="text-body-sm text-on-surface-variant">
                  {reading.book.author}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </>
  );
}

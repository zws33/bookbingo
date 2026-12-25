import type { Tile } from '@bookbingo/lib-types';
import { BoardCell } from './BoardCell';

interface BingoBoardProps {
  tiles: Tile[];
  claimCounts: ReadonlyMap<string, number>;
  onSelect: (tileId: string) => void;
}

export function BingoBoard({ tiles, claimCounts, onSelect }: BingoBoardProps) {
  return (
    <div className="overflow-x-auto p-1 sm:p-2 mx-auto bg-surface-container rounded-lg">
      <div className="grid grid-cols-3 sm:grid-cols-7 gap-1 sm:gap-2">
        {tiles.map((tile) => (
          <BoardCell
            key={tile.id}
            tileName={tile.name}
            bookCount={claimCounts.get(tile.id) ?? 0}
            onClick={() => onSelect(tile.id)}
          />
        ))}
      </div>
    </div>
  );
}

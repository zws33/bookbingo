import { useMemo, useState } from 'react';
import { useActiveChallenge } from '../challenge/ChallengeContext';
import { BingoBoard } from '../components/BingoBoard';
import { PageStatus } from '../components/PageStatus';
import { Dialog } from '../components/ui/index.js';
import { useReadings } from '../hooks/useReadings';
import { useTileCatalog } from '../hooks/useTileCatalog';

interface BoardPageProps {
  userId: string;
}

export function BoardPage({ userId }: BoardPageProps) {
  const { challenge } = useActiveChallenge();
  const {
    readings,
    loading: readingsLoading,
    error: readingsError,
  } = useReadings(challenge.id, userId);
  const {
    tiles,
    getTileById,
    loading: tilesLoading,
    error: tilesError,
  } = useTileCatalog();
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);

  const claimCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const reading of readings) {
      for (const tileId of reading.scoringTagIds) {
        counts.set(tileId, (counts.get(tileId) ?? 0) + 1);
      }
    }
    return counts;
  }, [readings]);

  const loading = readingsLoading || tilesLoading;
  const error = readingsError ?? tilesError;
  if (loading || error) {
    return <PageStatus loading={loading && !error} error={error} />;
  }

  const coveredCount = tiles.filter((tile) => claimCounts.has(tile.id)).length;
  const selectedTile = selectedTileId ? getTileById(selectedTileId) : undefined;
  const selectedBooks = selectedTileId
    ? readings.filter((r) => r.scoringTagIds.includes(selectedTileId))
    : [];

  return (
    <div className="space-y-4">
      <p className="text-body-md text-on-surface-variant">
        {coveredCount} of {tiles.length} covered
      </p>
      <BingoBoard
        tiles={tiles}
        claimCounts={claimCounts}
        onSelect={setSelectedTileId}
      />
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
    </div>
  );
}

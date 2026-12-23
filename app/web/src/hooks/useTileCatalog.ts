import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Tile } from '@bookbingo/lib-types';
import { useChallenges } from '../challenge/ChallengeContext';
import { getBoardConfig } from '../data/boardConfig';
import { queryKeys } from '../lib/queryClient';

/** Hoisted so the loading state does not hand out a new array each render. */
const NO_TILES: Tile[] = [];

/**
 * Every caller shares one cached request. The vocabulary is an admin's stored
 * tags, which can change while the app is open, so it keeps the default
 * staleTime. Memoized, so it is safe in a dependency array. The challenge comes
 * from context, and outside a challenge route the query stays idle.
 */
export function useTileCatalog() {
  const { active } = useChallenges();
  const challengeId = active?.challenge.id ?? '';

  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.boardConfig(challengeId),
    queryFn: () => getBoardConfig({ challengeId }),
    enabled: challengeId !== '',
  });

  const byId = useMemo(
    () => new Map((data?.tiles ?? NO_TILES).map((tile) => [tile.id, tile])),
    [data],
  );

  const getTileById = useCallback(
    (id: string): Tile | undefined => byId.get(id),
    [byId],
  );

  return {
    tiles: data?.tiles ?? NO_TILES,
    maxTilesPerBook: data?.maxTilesPerBook,
    getTileById,
    loading: challengeId === '' ? false : isPending,
    error: error ?? undefined,
  };
}

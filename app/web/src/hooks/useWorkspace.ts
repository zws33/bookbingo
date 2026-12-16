import { useQuery } from '@tanstack/react-query';
import { getWorkspace } from '../data/workspace';
import { queryKeys } from '../lib/queryClient';
import type { Workspace } from '../types/schemas';

/**
 * One request for the member's own page: readings with both tag sets, the
 * vocabulary, the cap and the score. Replaces `useReadings` + `useScore`
 * there; both still serve the read-only view of another member.
 */
export function useWorkspace(challengeId: string) {
  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.workspace(challengeId),
    queryFn: () => getWorkspace({ challengeId }),
    enabled: challengeId !== '',
  });

  return {
    workspace: data as Workspace | undefined,
    loading: challengeId === '' ? false : isPending,
    error: error ?? undefined,
  };
}

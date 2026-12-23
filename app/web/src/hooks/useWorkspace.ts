import { useQuery } from '@tanstack/react-query';
import { getWorkspace } from '../data/workspace';
import { queryKeys } from '../lib/queryClient';
import type { Workspace } from '../types/schemas';

/** The member's own page in one request: both tag sets, vocabulary, cap and score. */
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

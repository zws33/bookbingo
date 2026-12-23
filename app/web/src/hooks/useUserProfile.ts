import { useQuery } from '@tanstack/react-query';
import { getUserProfile } from '../data/userProfile';
import { queryKeys } from '../lib/queryClient';

/**
 * `profile` is undefined both while loading and when the user has no profile,
 * so callers must check `loading` first.
 */
export function useUserProfile(userId: string) {
  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.userProfile(userId),
    queryFn: () => getUserProfile({ userId }),
    enabled: userId !== '',
  });

  return {
    profile: data ?? undefined,
    loading: userId === '' ? false : isPending,
    error: error ?? undefined,
  };
}

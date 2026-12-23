import { Navigate } from 'react-router-dom';
import { useChallenges } from './ChallengeContext';
import { readLastChallengeId } from './lastChallenge';
import { PageStatus } from '../components/PageStatus';

/**
 * `/` redirects to the remembered or sole challenge, otherwise the chooser.
 * The header's switcher is how a returning user changes challenge.
 */
export function ChallengeResolver() {
  const { challenges, loading, error } = useChallenges();

  if (loading || error) {
    return <PageStatus loading={loading} error={error} />;
  }

  if (challenges.length === 0) {
    return <Navigate to="/challenges" replace />;
  }

  const remembered = readLastChallengeId();
  const target =
    challenges.find((summary) => summary.challenge.id === remembered) ??
    (challenges.length === 1 ? challenges[0] : undefined);

  return target ? (
    <Navigate to={`/c/${target.challenge.id}`} replace />
  ) : (
    <Navigate to="/challenges" replace />
  );
}

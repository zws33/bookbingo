import { useEffect } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { useChallenges } from './ChallengeContext';
import { writeLastChallengeId } from './lastChallenge';
import { PageStatus } from '../components/PageStatus';
import { buttonClasses } from '../components/ui/Button.js';

function NotFound() {
  return (
    <div className="text-center py-12">
      <h2 className="font-display text-headline-sm text-on-surface">
        Challenge not found
      </h2>
      <p className="text-on-surface-variant mt-1 mb-6">
        It may have been deleted, or you may no longer be a member.
      </p>
      <Link to="/challenges" className={buttonClasses({ variant: 'outline' })}>
        Your challenges
      </Link>
    </div>
  );
}

/**
 * Everything under `/c/:challengeId`. Resolving here rather than per page
 * means a page body never renders against a challenge the user is not in.
 */
export function ChallengeLayout() {
  const { active, loading, error } = useChallenges();
  const activeId = active?.challenge.id;

  useEffect(() => {
    if (activeId) {
      writeLastChallengeId(activeId);
    }
  }, [activeId]);

  if (loading || error) {
    return <PageStatus loading={loading} error={error} />;
  }

  if (!active) {
    return <NotFound />;
  }

  const { challenge } = active;

  return (
    <>
      {challenge.status !== 'active' && (
        <div className="mb-4 rounded-lg border border-outline-variant bg-surface-container-low px-4 py-3 text-body-sm text-on-surface-variant">
          {challenge.status === 'draft'
            ? 'This challenge has not started. Readings open once an owner starts it.'
            : 'This challenge is finished. Its books and scores are read-only.'}
        </div>
      )}

      <Outlet />
    </>
  );
}

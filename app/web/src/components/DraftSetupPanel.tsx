import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatJoinCode } from '../challenge/joinCode';
import { activationBlocker, canChangeStatus } from '../challenge/permissions';
import { getChallenge, setChallengeStatus } from '../data/challenges';
import { listTags } from '../data/tags';
import { queryKeys } from '../lib/queryClient';
import { useToast } from '../lib/ToastContext';
import { AlertDialog } from './ui/AlertDialog.js';
import { Button } from './ui/Button.js';
import type { Challenge, MemberRole } from '../types/challenges';

interface Props {
  challenge: Challenge;
  role: MemberRole;
}

function Step({
  done,
  title,
  detail,
  children,
}: {
  done: boolean;
  title: string;
  detail: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs ${
          done
            ? 'bg-primary text-on-primary'
            : 'border border-outline text-on-surface-variant'
        }`}
      >
        {done ? '✓' : ''}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-on-surface">
          {title}
          <span className="sr-only">{done ? ' — done' : ' — to do'}</span>
        </p>
        <p className="text-sm text-on-surface-variant">{detail}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * What is left before a draft challenge can be played, and the Activate step
 * itself. Mounted only while `draft`: once active there is nothing here to do
 * and the lifecycle section below owns the remaining transition.
 *
 * The tag count comes from `listTags` rather than the editor's local state, so
 * the checklist reflects what is saved, not what is typed.
 */
export function DraftSetupPanel({ challenge, role }: Props) {
  const queryClient = useQueryClient();
  const { showSuccess, showError } = useToast();
  const [isConfirming, setIsConfirming] = useState(false);
  const [isActivating, setIsActivating] = useState(false);

  const { data, isPending, error } = useQuery({
    queryKey: queryKeys.tags(challenge.id),
    queryFn: () => listTags({ challengeId: challenge.id }),
  });

  const detail = useQuery({
    queryKey: queryKeys.challenge(challenge.id),
    queryFn: () => getChallenge(challenge.id),
  });

  const tagCount = data?.tags.length ?? 0;
  const blocker = activationBlocker(tagCount, challenge.tagCap);
  const ownsLifecycle = canChangeStatus(role);

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      showSuccess('Join code copied.');
    } catch {
      showError('Could not copy the code. Select it and copy by hand.');
    }
  };

  const handleActivate = async () => {
    setIsConfirming(false);
    setIsActivating(true);
    try {
      await setChallengeStatus({ challengeId: challenge.id, status: 'active' });
      showSuccess('Challenge started.');
      void queryClient.invalidateQueries({ queryKey: queryKeys.myChallenges });
    } catch (activateError) {
      showError(
        activateError instanceof Error
          ? activateError.message
          : 'Could not start the challenge.',
      );
    } finally {
      setIsActivating(false);
    }
  };

  return (
    <section className="rounded-lg border border-outline-variant bg-surface-container-low">
      <div className="border-b border-outline-variant px-4 py-3">
        <h3 className="font-medium text-on-surface">Before you start</h3>
        <p className="mt-1 text-sm text-on-surface-variant">
          Nobody can log a book while the challenge is a draft, and the tags and
          cap freeze the moment it starts.
        </p>
      </div>

      <ul className="divide-y divide-outline-variant">
        <Step
          done={tagCount >= 2}
          title="Fill the tag vocabulary"
          detail={
            error
              ? 'Could not load the tags.'
              : isPending
                ? 'Counting the tags…'
                : `${tagCount} ${tagCount === 1 ? 'tag' : 'tags'} saved.`
          }
        />

        <Step
          done={!isPending && challenge.tagCap <= tagCount}
          title="Set tags per book"
          detail={`${challenge.tagCap} per book, out of ${tagCount}.`}
        />

        <Step
          done={detail.data !== undefined}
          title="Invite the players"
          detail="Anyone with the join code can join, draft or not."
        >
          {detail.data && (
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <code className="font-mono text-lg font-semibold tracking-wider text-on-surface">
                {formatJoinCode(detail.data.joinCode)}
              </code>
              <Button
                variant="outline"
                className="text-sm"
                onClick={() => void handleCopy(detail.data.joinCode)}
              >
                Copy
              </Button>
            </div>
          )}
        </Step>
      </ul>

      {ownsLifecycle && (
        <div className="border-t border-outline-variant px-4 py-3">
          <Button
            loading={isActivating}
            disabled={blocker !== undefined || isPending}
            onClick={() => setIsConfirming(true)}
          >
            Start challenge
          </Button>
          <p className="mt-2 text-sm text-on-surface-variant">
            {blocker ??
              'Books can be logged from then on. There is no going back to draft.'}
          </p>
        </div>
      )}

      <AlertDialog
        isOpen={isConfirming}
        onClose={() => setIsConfirming(false)}
        onConfirm={() => void handleActivate()}
        title="Start this challenge?"
        message={`Books can be logged from then on, and the ${tagCount} tags and the tags-per-book cap lock because scores depend on them. There is no going back to draft.`}
        confirmLabel="Start challenge"
      />
    </section>
  );
}

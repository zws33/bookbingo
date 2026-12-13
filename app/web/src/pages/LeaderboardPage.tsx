import { Link } from 'react-router-dom';
import { useActiveChallenge } from '../challenge/ChallengeContext';
import { useLeaderboard } from '../hooks/useLeaderboard';
import { PageStatus } from '../components/PageStatus';
import { Avatar } from '../components/ui';
import { cn } from '../lib/cn.js';
import type { LeaderboardRow } from '../types/schemas';

interface LeaderboardPageProps {
  userId: string;
}

interface RankedRow extends LeaderboardRow {
  rank: number;
  isLeader: boolean;
  isMe: boolean;
}

const PODIUM = 3;

function bookLabel(count: number): string {
  return `${count} ${count === 1 ? 'book' : 'books'}`;
}

function avatarTone({ isLeader, isMe }: RankedRow): string {
  if (isMe) {
    return 'bg-primary text-on-primary';
  }
  if (isLeader) {
    return 'bg-primary-container text-on-primary-container';
  }
  return '';
}

function rankTone(rank: number): string {
  return rank <= PODIUM
    ? 'text-primary font-semibold'
    : 'text-on-surface-variant';
}

function scoreTone(isLeader: boolean): string {
  return isLeader ? 'text-primary' : 'text-on-surface';
}

function Header({
  readerCount,
  leadingScore,
}: {
  readerCount: number;
  leadingScore: number | undefined;
}) {
  return (
    <header className="md:flex md:items-end md:justify-between md:gap-8 md:border-b md:border-outline-variant md:pb-8">
      <div className="max-w-xl">
        <p className="text-label-caps uppercase text-primary">
          Season standings
        </p>
        <h1 className="mt-2 font-display text-headline-lg text-on-surface">
          Club Leaderboard
        </h1>
        <p className="mt-3 text-body-md text-on-surface-variant">
          Standings reflect our balanced scoring system, weighing total books
          read alongside completed Bingo lines and genre variety points.
        </p>
      </div>

      <dl className="mt-6 grid grid-cols-2 divide-x divide-outline-variant rounded-lg border border-outline-variant bg-surface-container-lowest md:mt-0 md:shrink-0">
        <div className="px-5 py-4">
          <dt className="text-label-caps uppercase text-primary">
            Active readers
          </dt>
          <dd className="mt-1 text-headline-md font-semibold text-on-surface tabular-nums">
            {readerCount}
          </dd>
        </div>
        <div className="px-5 py-4">
          <dt className="text-label-caps uppercase text-primary">
            Leading score
          </dt>
          <dd className="mt-1 text-headline-md font-semibold text-primary tabular-nums">
            {leadingScore === undefined ? '–' : leadingScore.toFixed(1)}
          </dd>
        </div>
      </dl>
    </header>
  );
}

function YouBadge({ variant }: { variant: 'solid' | 'outline' }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center px-2 py-0.5 text-body-xs font-semibold leading-none tracking-wide',
        variant === 'solid'
          ? 'rounded-full bg-primary text-on-primary'
          : 'rounded-sm border border-primary text-primary',
      )}
    >
      You
    </span>
  );
}

function StandingCard({ row, href }: { row: RankedRow; href: string }) {
  return (
    <li>
      <Link
        to={href}
        aria-current={row.isMe ? 'true' : undefined}
        className={cn(
          'flex items-center gap-3 rounded-lg border border-outline-variant bg-surface-container-lowest px-4 py-4 transition-colors hover:bg-surface-container-low',
          row.isMe &&
            'border-l-4 border-l-primary bg-primary-container/40 hover:bg-primary-container/60',
        )}
      >
        <span
          className={cn(
            'w-6 shrink-0 text-center text-body-md tabular-nums',
            row.isLeader ? 'text-primary font-semibold' : 'text-on-surface',
          )}
        >
          {row.rank}
        </span>
        <Avatar
          name={row.name}
          photoURL={row.photoURL ?? undefined}
          size="lg"
          className={avatarTone(row)}
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-body-md font-medium text-on-surface">
              {row.name}
            </span>
            {row.isMe && <YouBadge variant="solid" />}
          </div>
          <div className="text-body-sm text-on-surface-variant">
            {bookLabel(row.bookCount)}
          </div>
        </div>
        <span
          className={cn(
            'shrink-0 text-headline-sm font-semibold tabular-nums',
            scoreTone(row.isLeader),
          )}
        >
          {row.score.toFixed(1)}
        </span>
      </Link>
    </li>
  );
}

function StandingsTable({
  rows,
  hrefFor,
}: {
  rows: RankedRow[];
  hrefFor: (userId: string) => string;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-outline-variant bg-surface-container-lowest">
      <table className="w-full">
        <thead className="bg-surface-container-low">
          <tr className="border-b border-outline-variant text-left text-label-caps uppercase text-on-surface-variant">
            <th scope="col" className="w-16 px-6 py-4">
              #
            </th>
            <th scope="col" className="px-4 py-4">
              Reader
            </th>
            <th scope="col" className="px-4 py-4 text-right">
              Books read
            </th>
            <th scope="col" className="px-6 py-4 text-right">
              Score
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant">
          {rows.map((row) => (
            <tr
              key={row.userId}
              aria-current={row.isMe ? 'true' : undefined}
              className={cn(
                'transition-colors hover:bg-surface-container-low',
                row.isMe &&
                  'bg-primary-container/40 shadow-[inset_4px_0_0_var(--color-primary)] hover:bg-primary-container/60',
              )}
            >
              <td
                className={cn(
                  'px-6 py-5 text-body-md tabular-nums',
                  rankTone(row.rank),
                )}
              >
                {row.rank}
              </td>
              <td className="px-4 py-5">
                <Link
                  to={hrefFor(row.userId)}
                  className="group flex items-center gap-4"
                >
                  <Avatar
                    name={row.name}
                    photoURL={row.photoURL ?? undefined}
                    size="lg"
                    className={avatarTone(row)}
                  />
                  <span className="text-body-lg text-on-surface group-hover:text-primary">
                    {row.name}
                  </span>
                  {row.isMe && <YouBadge variant="outline" />}
                </Link>
              </td>
              <td className="px-4 py-5 text-right text-body-md text-on-surface-variant tabular-nums">
                {row.bookCount}
              </td>
              <td
                className={cn(
                  'px-6 py-5 text-right text-body-lg font-semibold tabular-nums',
                  scoreTone(row.isLeader),
                )}
              >
                {row.score.toFixed(1)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LeaderboardPage({ userId }: LeaderboardPageProps) {
  const { challenge } = useActiveChallenge();
  const { rows, loading, error } = useLeaderboard(challenge.id);

  if (loading || error) {
    return <PageStatus loading={loading} error={error} />;
  }

  // Rows arrive ranked, so position is rank.
  const ranked: RankedRow[] = rows.map((row, index) => ({
    ...row,
    rank: index + 1,
    isLeader: index === 0,
    isMe: row.userId === userId,
  }));
  const hrefFor = (id: string) => `/c/${challenge.id}/users/${id}`;

  return (
    <div className="space-y-8">
      <Header readerCount={rows.length} leadingScore={rows[0]?.score} />

      {ranked.length === 0 ? (
        <div className="rounded-lg border border-outline-variant bg-surface-container-lowest py-12 text-center text-on-surface-variant">
          No participants yet.
        </div>
      ) : (
        <>
          <ol className="space-y-3 md:hidden">
            {ranked.map((row) => (
              <StandingCard
                key={row.userId}
                row={row}
                href={hrefFor(row.userId)}
              />
            ))}
          </ol>
          <div className="hidden md:block">
            <StandingsTable rows={ranked} hrefFor={hrefFor} />
          </div>
        </>
      )}
    </div>
  );
}

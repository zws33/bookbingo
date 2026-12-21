import { useActiveChallenge } from '../challenge/ChallengeContext';
import { useLibrary } from '../hooks/useLibrary';
import { PageStatus } from '../components/PageStatus';
import { Accordion, Avatar, TileBadge } from '../components/ui';
import { useTileCatalog } from '../hooks/useTileCatalog';

export function LibraryPage() {
  const { challenge } = useActiveChallenge();
  const { books, loading, error } = useLibrary(challenge.id);
  const { getTileById } = useTileCatalog();

  if (loading || error) {
    return <PageStatus loading={loading} error={error} />;
  }

  if (books.length === 0) {
    return (
      <div className="text-center py-8 text-on-surface-variant">
        No books in the library yet.
      </div>
    );
  }

  return (
    <div className="bg-surface-container-lowest rounded-lg overflow-hidden">
      <Accordion.Root type="multiple">
        {books.map(({ book, readCount, uniqueTagIds, readers }) => (
          <Accordion.Item key={book.id} value={book.id}>
            <Accordion.Trigger>
              <div className="flex flex-1 flex-col sm:flex-row sm:items-center sm:gap-4 min-w-0">
                <div className="flex-1 min-w-0">
                  <p className="font-display font-medium text-on-surface">
                    {book.title}
                  </p>
                  <p className="text-body-sm italic text-on-surface-variant mt-0.5">
                    {book.author}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 mt-1 sm:mt-0">
                  {readCount > 0 && (
                    <span className="text-body-xs text-on-surface-variant whitespace-nowrap">
                      {readCount} {readCount === 1 ? 'reader' : 'readers'}
                    </span>
                  )}
                  {uniqueTagIds.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {uniqueTagIds.map((tagId: string) => (
                        <TileBadge
                          key={tagId}
                          name={getTileById(tagId)?.name ?? tagId}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </Accordion.Trigger>
            {readers.length > 0 && (
              <Accordion.Content>
                <ul className="px-4 pb-3 space-y-2">
                  {readers.map(({ userId, name, photoURL, tagIds }) => (
                    <li key={userId} className="flex items-start gap-2">
                      <Avatar
                        name={name}
                        photoURL={photoURL ?? undefined}
                        size="sm"
                        className="mt-0.5"
                      />
                      <div className="min-w-0">
                        <p className="text-body-sm font-medium text-on-surface">
                          {name}
                        </p>
                        {tagIds.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {tagIds.map((tagId: string) => (
                              <TileBadge
                                key={tagId}
                                name={getTileById(tagId)?.name ?? tagId}
                                variant="secondary"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </Accordion.Content>
            )}
          </Accordion.Item>
        ))}
      </Accordion.Root>
    </div>
  );
}

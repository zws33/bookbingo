import { useState } from 'react';

interface BookSummaryProps {
  title: string;
  author: string;
  thumbnailUrl: string | null;
  detail?: string | null;
}

export function BookSummary({
  title,
  author,
  thumbnailUrl,
  detail,
}: BookSummaryProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {thumbnailUrl && thumbnailUrl !== failedUrl ? (
        <img
          src={thumbnailUrl}
          alt=""
          className="h-11 w-8 shrink-0 rounded-sm object-cover"
          onError={() => setFailedUrl(thumbnailUrl)}
        />
      ) : (
        <div className="h-11 w-8 shrink-0 rounded-sm bg-surface-container-high" />
      )}
      <div className="min-w-0">
        <p className="truncate text-body-sm font-medium text-on-surface">
          {title}
        </p>
        <p className="truncate text-body-xs text-on-surface-variant">
          {author}
          {detail ? ` · ${detail}` : ''}
        </p>
      </div>
    </div>
  );
}

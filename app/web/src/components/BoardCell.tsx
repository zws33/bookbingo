interface BoardCellProps {
  tileName: string;
  bookCount: number;
  onClick: () => void;
}

export function BoardCell({ tileName, bookCount, onClick }: BoardCellProps) {
  const completed = bookCount > 0;
  return (
    <button
      onClick={onClick}
      title={tileName}
      className={`aspect-square overflow-hidden rounded-sm border p-1.5 sm:p-2 text-label-caps uppercase relative cursor-pointer hover:ring-2 hover:ring-primary hover:ring-offset-1 transition-colors flex items-center justify-center text-center ${
        completed
          ? 'bg-primary text-on-primary border-primary'
          : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant'
      }`}
    >
      <span className="line-clamp-3 break-words">{tileName}</span>
      {completed && (
        <span className="absolute top-0.5 right-1 text-body-xs font-semibold normal-case tracking-normal">
          {bookCount}
        </span>
      )}
    </button>
  );
}

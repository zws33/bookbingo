export type BoardView = 'board' | 'list';

const KEY = 'bookbingo.boardView';

function defaultBoardView(): BoardView {
  return window.matchMedia('(min-width: 48rem)').matches ? 'board' : 'list';
}

/** Storage throws in Safari's private mode. */
export function readBoardView(): BoardView {
  try {
    const stored = window.localStorage.getItem(KEY);
    if (stored === 'board' || stored === 'list') return stored;
  } catch {
    return defaultBoardView();
  }
  return defaultBoardView();
}

export function writeBoardView(view: BoardView): void {
  try {
    window.localStorage.setItem(KEY, view);
  } catch {
    // Ignored: the preference just does not survive a reload.
  }
}

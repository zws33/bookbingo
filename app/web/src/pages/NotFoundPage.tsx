import { Link } from 'react-router-dom';
import { buttonClasses } from '../components/ui/Button.js';

export function NotFoundPage() {
  return (
    <div className="text-center py-12">
      <h2 className="font-display text-headline-sm text-on-surface">
        Page not found
      </h2>
      <p className="text-on-surface-variant mt-1 mb-6">
        This page may have moved, or the link may be wrong.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link to="/" className={buttonClasses()}>
          Go to your books
        </Link>
        <Link
          to="/challenges"
          className={buttonClasses({ variant: 'outline' })}
        >
          Your challenges
        </Link>
      </div>
    </div>
  );
}

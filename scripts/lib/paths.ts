import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolved from this module rather than from cwd, so a script reads the same
 * files whichever directory it is run from. Every module under `scripts/` sits
 * two levels down, so this depth holds for `scripts/lib/` and `scripts/<name>/`
 * alike.
 */
export const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

export function fromRepoRoot(...segments: string[]): string {
  return join(REPO_ROOT, ...segments);
}

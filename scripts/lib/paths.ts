import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Two levels up from scripts/lib/.
export const repoRoot = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../..',
);

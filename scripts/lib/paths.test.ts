import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

import { repoRoot } from './paths.js';

describe('repoRoot', () => {
  it('points at the workspace root whatever the cwd', () => {
    expect(existsSync(join(repoRoot, 'pnpm-workspace.yaml'))).toBeTruthy();
  });
});

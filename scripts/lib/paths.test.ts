import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { repoRoot } from './paths.js';

describe('repoRoot', () => {
  it('points at the workspace root whatever the cwd', () => {
    assert.ok(existsSync(join(repoRoot, 'pnpm-workspace.yaml')));
  });
});

import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib/paths.js';

execFileSync(
  'docker',
  ['compose', '--profile', 'local', 'down', '--volumes', 'local_db'],
  { cwd: repoRoot, stdio: 'inherit' },
);
rmSync(join(repoRoot, '.emulator-data'), { recursive: true, force: true });

console.log('Local database and Auth emulator data removed.');

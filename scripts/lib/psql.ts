import { execFileSync } from 'node:child_process';
import { repoRoot } from './paths.js';

/** Runs inside the container, so the client is always the image's. */
export function psql(sql: string): void {
  execFileSync(
    'docker',
    [
      'compose',
      '--profile',
      'local',
      'exec',
      '-T',
      'local_db',
      'psql',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'bookbingo_local',
      '-c',
      sql,
    ],
    { cwd: repoRoot, stdio: 'inherit' },
  );
}

export const sqlLiteral = (value: string) => `'${value.replaceAll("'", "''")}'`;

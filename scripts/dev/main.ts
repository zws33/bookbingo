import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  FUNCTIONS_EMULATOR_URL,
  FUNCTIONS_REGION,
  LOCAL_DB_ADMIN_URL,
  LOCAL_DB_APP_PASSWORD,
  LOCAL_DB_APP_URL,
  LOCAL_PROJECT_ID,
} from '../lib/localStack.js';
import { repoRoot } from '../lib/paths.js';

const EMULATOR_DATA = join(repoRoot, '.emulator-data');
const SECRET_FILE = join(repoRoot, 'functions', '.secret.local');

const run = (command: string, args: string[]) => {
  execFileSync(command, args, { cwd: repoRoot, stdio: 'inherit' });
};

const psql = (sql: string) =>
  run('docker', [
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
  ]);

run('docker', [
  'compose',
  '--profile',
  'local',
  'up',
  '-d',
  '--wait',
  'local_db',
]);
run('dbmate', [
  '-u',
  LOCAL_DB_ADMIN_URL,
  '--no-dump-schema',
  'migrate',
  '--strict',
]);
psql(`alter role bookbingo_app with login password '${LOCAL_DB_APP_PASSWORD}'`);
psql('grant connect on database bookbingo_local to bookbingo_app');

if (!existsSync(SECRET_FILE)) {
  writeFileSync(
    SECRET_FILE,
    `DATABASE_URL=${LOCAL_DB_APP_URL}\nGITHUB_PAT=local-dummy\n`,
  );
}

run('pnpm', ['--filter', '@bookbingo/functions', 'run', 'build']);

const children: ChildProcess[] = [];
let stopping = false;

const stop = (code: number) => {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.pid !== undefined) {
      process.kill(-child.pid, 'SIGINT');
    }
  }
  process.exitCode = code;
};

const start = (name: string, command: string, args: string[]) => {
  // Its own process group, so a stop reaches what pnpm spawns beneath it.
  const child = spawn(command, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    detached: true,
  });
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`${name} exited with ${code ?? 'a signal'}; stopping.`);
      stop(code ?? 1);
    }
  });
  children.push(child);
};

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

start('functions build', 'pnpm', [
  'exec',
  'tsc',
  '-b',
  '-w',
  '--preserveWatchOutput',
  'functions/tsconfig.build.json',
]);
start('emulators', 'pnpm', [
  'exec',
  'firebase',
  'emulators:start',
  '--project',
  LOCAL_PROJECT_ID,
  '--only',
  'auth,functions',
  ...(existsSync(EMULATOR_DATA) ? ['--import', EMULATOR_DATA] : []),
  '--export-on-exit',
  EMULATOR_DATA,
]);

// The hub reports the Functions emulator before it has loaded any function.
const waitForEmulators = async () => {
  const probe = `${FUNCTIONS_EMULATOR_URL}/${LOCAL_PROJECT_ID}/${FUNCTIONS_REGION}/getMyChallenges`;
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
    try {
      const response = await fetch(probe, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"data":{}}',
      });
      if (response.status !== 404) return;
    } catch {
      // Not listening yet.
    }
    await sleep(1000);
  }
  throw new Error('The emulators did not start within two minutes.');
};

try {
  await waitForEmulators();
  if (!stopping) {
    run('node', ['--import', 'tsx', join('scripts', 'seed-local', 'main.ts')]);
    start('web', 'pnpm', ['--filter', '@bookbingo/web', 'dev']);
  }
} catch (error) {
  console.error(error);
  stop(1);
}

import { spawn, type ChildProcess } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { REPO_ROOT } from '../lib/index.js';
import { DATABASE, SERVICE } from './mirror.js';

/**
 * The password arrives on stdin and is read into PGPASSWORD inside the
 * container, so it reaches no argv, no file, and no shell history. $1 is the
 * password-less prod URI.
 */
const DUMP = `
IFS= read -r PGPASSWORD || exit 70
export PGPASSWORD
exec pg_dump --format=custom --schema=public --no-owner --no-privileges --dbname="$1"
`;

function compose(...args: string[]): ChildProcess {
  return spawn('docker', ['compose', '--profile', 'mirror', ...args], {
    cwd: REPO_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function exitCode(child: ChildProcess): Promise<number> {
  const [code] = (await once(child, 'close')) as [number | null];
  return code ?? 1;
}

function collect(child: ChildProcess): () => string {
  const chunks: Buffer[] = [];
  child.stderr?.on('data', (chunk: Buffer) => chunks.push(chunk));
  return () => Buffer.concat(chunks).toString();
}

/** Starts the mirror container and waits for its healthcheck. */
export async function startMirror(): Promise<void> {
  // Inherited rather than collected: `up` reports image pulls as they happen.
  const child = spawn(
    'docker',
    ['compose', '--profile', 'mirror', 'up', '-d', '--wait', SERVICE],
    { cwd: REPO_ROOT, stdio: ['ignore', 'inherit', 'inherit'] },
  );

  if ((await exitCode(child)) !== 0) {
    throw new Error(
      `docker compose could not start ${SERVICE}. Is the Docker daemon running?`,
    );
  }
}

export async function dumpProd(options: {
  uri: string;
  password: string;
  destination: string;
}): Promise<void> {
  const child = compose(
    'exec',
    '-T',
    SERVICE,
    'sh',
    '-c',
    DUMP,
    'pg_dump-wrapper',
    options.uri,
  );
  const stderr = collect(child);
  const { stdin, stdout } = child;

  if (!stdin || !stdout) throw new Error('docker compose exec was not piped.');

  // EPIPE when pg_dump died before reading: its stderr is the error worth showing.
  stdin.on('error', () => {});
  stdin.end(`${options.password}\n`);

  const [, code] = await Promise.all([
    pipeline(stdout, createWriteStream(options.destination)),
    exitCode(child),
  ]);

  if (code !== 0) {
    await rm(options.destination, { force: true });
    throw new Error(`pg_dump failed (exit ${code}).`, {
      cause: new Error(stderr().trim()),
    });
  }
}

export interface RestoreResult {
  readonly ignoredErrors: number;
}

export async function restoreMirror(archive: string): Promise<RestoreResult> {
  const child = compose(
    'exec',
    '-T',
    SERVICE,
    'pg_restore',
    '--username',
    'postgres',
    '--dbname',
    DATABASE,
    '--no-owner',
    '--no-privileges',
  );
  const stderr = collect(child);
  const { stdin } = child;

  if (!stdin) throw new Error('docker compose exec was not piped.');
  stdin.on('error', () => {});

  const [, code] = await Promise.all([
    pipeline(createReadStream(archive), stdin),
    exitCode(child),
  ]);

  const output = stderr();
  const ignoredErrors = countIgnoredErrors(output);

  // pg_restore does not get --exit-on-error: one object it cannot apply — a
  // Neon control-plane extension, typically — would otherwise abandon every
  // table, which is what the mirror exists for. Such a run exits 1 and reports
  // its own count, so that count is the warning. An exit with no count is fatal.
  if (code !== 0 && ignoredErrors === 0) {
    throw new Error(`pg_restore failed (exit ${code}).`, {
      cause: new Error(output.trim()),
    });
  }

  return { ignoredErrors };
}

const IGNORED = /errors ignored on restore: (\d+)/;

export function countIgnoredErrors(stderr: string): number {
  const match = IGNORED.exec(stderr);
  return match?.[1] ? Number(match[1]) : 0;
}

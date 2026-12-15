import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../lib/paths.js';

const TEST_DATABASE_URL =
  'postgres://postgres:postgres@localhost:5422/bookbingo_test?sslmode=disable';

const COMPOSE = ['compose', '--profile', 'test'];

const run = (command: string, args: string[]) => {
  execFileSync(command, args, { cwd: repoRoot, stdio: 'inherit' });
};

const capture = (command: string, args: string[]) =>
  execFileSync(command, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });

run('docker', [...COMPOSE, 'up', '-d', '--wait']);

run('dbmate', [
  '-u',
  TEST_DATABASE_URL,
  '--no-dump-schema',
  'migrate',
  '--strict',
]);

const schema = capture('docker', [
  ...COMPOSE,
  'exec',
  '-T',
  'test_db',
  'pg_dump',
  '--schema-only',
  '--restrict-key=bookbingo',
  '-U',
  'postgres',
  'bookbingo_test',
]);

writeFileSync(join(repoRoot, 'db', 'schema.sql'), schema);

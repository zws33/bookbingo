import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describeProdSource, resolveProdSource } from './source.js';

const COMPLETE = [
  'PROD_DATABASE_HOST=ep-x-y.us-east-2.aws.neon.tech',
  'PROD_DATABASE_USER=bookbingo_owner',
  'PROD_DATABASE_NAME=bookbingo',
].join('\n');

async function withEnvFile<T>(
  contents: string,
  body: (path: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'bookbingo-mirror-'));
  const path = join(dir, '.env.prod-mirror');
  await writeFile(path, `${contents}\n`, 'utf8');
  try {
    return await body(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('resolveProdSource builds a URI with TLS and no password', async () => {
  const source = await withEnvFile(COMPLETE, resolveProdSource);

  assert.equal(
    source.uri,
    'postgres://bookbingo_owner@ep-x-y.us-east-2.aws.neon.tech:5432/bookbingo?sslmode=require',
  );
  assert.equal(source.port, 5432);
  assert.equal(new URL(source.uri).password, '');
});

test('resolveProdSource honours PROD_DATABASE_PORT', async () => {
  const source = await withEnvFile(
    `${COMPLETE}\nPROD_DATABASE_PORT=5433`,
    resolveProdSource,
  );

  assert.equal(source.port, 5433);
  assert.match(source.uri, /:5433\/bookbingo/);
});

test('resolveProdSource rejects a port that is not a port', async () => {
  await assert.rejects(
    withEnvFile(`${COMPLETE}\nPROD_DATABASE_PORT=neon`, resolveProdSource),
    /not a port/,
  );
});

test('resolveProdSource names the example file when the env file is absent', async () => {
  await assert.rejects(
    resolveProdSource(join(tmpdir(), 'bookbingo-absent.env')),
    /Copy \.env\.prod-mirror\.example/,
  );
});

test('resolveProdSource names every missing key', async () => {
  await assert.rejects(
    withEnvFile('PROD_DATABASE_HOST=ep-x.neon.tech', resolveProdSource),
    /missing a value for PROD_DATABASE_USER, PROD_DATABASE_NAME/,
  );
});

test('resolveProdSource refuses a loopback prod host', async () => {
  await assert.rejects(
    withEnvFile(
      COMPLETE.replace('ep-x-y.us-east-2.aws.neon.tech', 'localhost'),
      resolveProdSource,
    ),
    /must name the remote prod endpoint/,
  );
});

test('describeProdSource carries no password', async () => {
  const source = await withEnvFile(COMPLETE, resolveProdSource);

  assert.equal(
    describeProdSource(source),
    'ep-x-y.us-east-2.aws.neon.tech:5432/bookbingo as bookbingo_owner',
  );
});

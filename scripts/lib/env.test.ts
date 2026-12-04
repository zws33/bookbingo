import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEnvFile, requireKeys } from './env.js';

async function withEnvFile<T>(
  contents: string,
  body: (path: string) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'bookbingo-env-'));
  const path = join(dir, '.env.test');
  await writeFile(path, contents, 'utf8');
  try {
    return await body(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('readEnvFile', async (t) => {
  await t.test('reads assignments', async () => {
    const values = await withEnvFile(
      'HOST=ep-x.neon.tech\nNAME=neondb\n',
      (p) => readEnvFile(p),
    );
    assert.deepEqual(values, { HOST: 'ep-x.neon.tech', NAME: 'neondb' });
  });

  await t.test('skips comments and blank lines', async () => {
    const values = await withEnvFile('# a comment\n\n  \nHOST=x\n', (p) =>
      readEnvFile(p),
    );
    assert.deepEqual(values, { HOST: 'x' });
  });

  await t.test('strips matching quotes', async () => {
    const values = await withEnvFile(`A="x"\nB='y'\nC="z\n`, (p) =>
      readEnvFile(p),
    );
    assert.deepEqual(values, { A: 'x', B: 'y', C: '"z' });
  });

  await t.test('keeps an = inside the value', async () => {
    const values = await withEnvFile('URL=postgres://u@h/db?a=b\n', (p) =>
      readEnvFile(p),
    );
    assert.deepEqual(values, { URL: 'postgres://u@h/db?a=b' });
  });

  await t.test('is undefined when the file is absent', async () => {
    assert.equal(
      await readEnvFile(join(tmpdir(), 'bookbingo-absent.env')),
      undefined,
    );
  });
});

test('requireKeys', async (t) => {
  await t.test('returns the named keys', () => {
    assert.deepEqual(
      requireKeys({ A: '1', B: '2', C: '3' }, ['A', 'C'], '.env.test'),
      { A: '1', C: '3' },
    );
  });

  await t.test('names every missing key and its source', () => {
    assert.throws(
      () => requireKeys({ A: '1' }, ['A', 'B', 'C'], '.env.test'),
      /\.env\.test is missing a value for B, C\./,
    );
  });

  await t.test('treats an empty value as missing', () => {
    assert.throws(
      () => requireKeys({ A: '' }, ['A'], '.env.test'),
      /missing a value for A/,
    );
  });
});

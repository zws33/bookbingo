/**
 * Replaces the local mirror database with a fresh copy of prod's schema and data.
 *
 * Usage:
 *   pnpm run db:mirror                  # prompt, dump prod, restore
 *   pnpm run db:mirror -- --dry-run     # report both targets, contact nothing
 *   pnpm run db:mirror -- --reuse       # restore the newest local archive
 *   pnpm run db:mirror -- --reuse=<file>
 *
 * Prod is only ever read, by pg_dump. The restore target is a loopback
 * constant that no flag can redirect.
 */

import {
  describeTarget,
  elapsed,
  hasFlag,
  log,
  optionalFlagValue,
  promptSecret,
  reportFailure,
} from '../lib/index.js';
import { dumpProd, restoreMirror, startMirror } from './docker.js';
import {
  countMirrorTables,
  DATABASE,
  MIRROR_URL,
  readMirrorVersion,
  recreateMirrorDatabase,
} from './mirror.js';
import {
  archiveSize,
  ensureSnapshotDir,
  newestSnapshot,
  requireArchive,
  snapshotPath,
} from './snapshots.js';
import {
  describeProdSource,
  readProdVersion,
  resolveProdSource,
} from './source.js';

async function restoreInto(archive: string): Promise<void> {
  const started = Date.now();
  const { ignoredErrors } = await restoreMirror(archive);

  const tables = await countMirrorTables();
  if (tables === 0) {
    throw new Error(
      `pg_restore left ${DATABASE} with no tables. The archive is empty or every object was skipped.`,
    );
  }

  log('restored', `${tables} tables into ${DATABASE} (${elapsed(started)})`);
  if (ignoredErrors > 0) {
    log(
      'warning',
      `pg_restore skipped ${ignoredErrors} object(s) it could not apply`,
    );
  }
}

async function fromArchive(archive: string, dryRun: boolean): Promise<void> {
  log('source', `${archive} (--reuse, prod is not contacted)`);
  log('target', describeTarget(MIRROR_URL));
  if (dryRun) return;

  await startMirror();
  await recreateMirrorDatabase();
  await restoreInto(archive);
}

async function fromProd(dryRun: boolean): Promise<void> {
  const source = await resolveProdSource();
  log('source', describeProdSource(source));
  log('target', describeTarget(MIRROR_URL));
  if (dryRun) return;

  const password = await promptSecret(
    `password for ${source.user}@${source.host}`,
  );

  log('prod', await readProdVersion(source, password));

  await startMirror();
  log('mirror', await readMirrorVersion());

  await recreateMirrorDatabase();

  const destination = snapshotPath();
  const started = Date.now();
  await dumpProd({ uri: source.uri, password, destination });
  log(
    'dumped',
    `${destination} — ${await archiveSize(destination)} (${elapsed(started)})`,
  );

  await restoreInto(destination);
}

async function main(): Promise<void> {
  const started = Date.now();
  const args = process.argv.slice(2);
  const dryRun = hasFlag(args, '--dry-run');
  const reuse = optionalFlagValue(args, '--reuse');

  await ensureSnapshotDir();

  if (reuse.present) {
    const archive = reuse.value
      ? await requireArchive(reuse.value)
      : await newestSnapshot();
    await fromArchive(archive, dryRun);
  } else {
    await fromProd(dryRun);
  }

  log(
    'done',
    dryRun
      ? `dry run, nothing written (${elapsed(started)})`
      : `explore it with \`pnpm run db:psql:mirror\` (${elapsed(started)})`,
  );
}

try {
  await main();
} catch (error) {
  reportFailure(error);
  process.exitCode = 1;
}

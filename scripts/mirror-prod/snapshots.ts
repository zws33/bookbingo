import { mkdir, readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fromRepoRoot } from '../lib/index.js';

export const SNAPSHOT_DIR = fromRepoRoot('.snapshots');

const PREFIX = 'prod-';
const SUFFIX = '.dump';

/** Named so the directory listing sorts chronologically: an ISO stamp orders lexicographically. */
export function snapshotPath(now = new Date()): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return join(SNAPSHOT_DIR, `${PREFIX}${stamp}${SUFFIX}`);
}

export async function ensureSnapshotDir(): Promise<void> {
  await mkdir(SNAPSHOT_DIR, { recursive: true });
}

export async function newestSnapshot(): Promise<string> {
  const names = (await readdir(SNAPSHOT_DIR).catch(() => []))
    .filter((name) => name.startsWith(PREFIX) && name.endsWith(SUFFIX))
    .sort();

  const newest = names.at(-1);
  if (!newest) {
    throw new Error(
      `No archive to reuse: ${SNAPSHOT_DIR} holds no ${PREFIX}*${SUFFIX} file. Run without --reuse first.`,
    );
  }
  return join(SNAPSHOT_DIR, newest);
}

export async function archiveSize(path: string): Promise<string> {
  const { size } = await stat(path);
  const mb = size / 1024 / 1024;
  return mb < 1 ? `${Math.round(size / 1024)} KiB` : `${mb.toFixed(1)} MiB`;
}

export async function requireArchive(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    await stat(absolute);
  } catch {
    throw new Error(`No such archive: ${absolute}`);
  }
  return absolute;
}

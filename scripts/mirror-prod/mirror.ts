import {
  createClient,
  describeTarget,
  elapsed,
  isLoopback,
  log,
  parsePostgresUrl,
} from '../lib/index.js';

export const SERVICE = 'postgres-mirror';
export const DATABASE = 'bookbingo_prod_mirror';

const PORT = 5434;
const CREDENTIALS = 'postgres:postgres';

/** The database the script connects to in order to drop and create the mirror. */
export const MAINTENANCE_URL = `postgres://${CREDENTIALS}@localhost:${PORT}/postgres`;
export const MIRROR_URL = `postgres://${CREDENTIALS}@localhost:${PORT}/${DATABASE}`;

/**
 * No flag can redirect the drop. The mirror target is a constant, and this
 * check stands between it and anything destructive so that an edit which
 * parameterizes the target cannot quietly point it at a remote host.
 */
export function assertLocal(url: string): void {
  const { hostname } = parsePostgresUrl(url, 'the mirror target');
  if (!isLoopback(hostname)) {
    throw new Error(
      `Refusing to drop a database on ${hostname}. The mirror must be a loopback target.`,
    );
  }
}

export async function recreateMirrorDatabase(): Promise<void> {
  assertLocal(MAINTENANCE_URL);
  assertLocal(MIRROR_URL);

  const started = Date.now();
  const client = createClient(MAINTENANCE_URL);

  try {
    await client.connect();
  } catch (error) {
    await client.end().catch(() => {});
    throw new Error(
      `Could not connect to ${describeTarget(MAINTENANCE_URL)}. Is the ${SERVICE} container running?`,
      { cause: error },
    );
  }

  try {
    // A psql session left open on the mirror makes DROP DATABASE fail with
    // SQLSTATE 55006, so the sessions are closed rather than reported.
    const { rowCount } = await client.query(
      `select pg_terminate_backend(pid)
         from pg_stat_activity
        where datname = $1 and pid <> pg_backend_pid()`,
      [DATABASE],
    );
    if (rowCount) log('evicted', `${rowCount} open session(s) on ${DATABASE}`);

    // Not in a transaction: DROP DATABASE and CREATE DATABASE cannot run in one.
    await client.query(`drop database if exists ${quoteIdent(DATABASE)}`);
    await client.query(`create database ${quoteIdent(DATABASE)}`);
  } catch (error) {
    throw new Error(`Could not recreate ${DATABASE}.`, { cause: error });
  } finally {
    await client.end();
  }

  await dropPublicSchema();
  log('created', `${DATABASE} is empty (${elapsed(started)})`);
}

/**
 * A dump taken with `--schema=public` carries `create schema public`, which a
 * new database already has. Dropping it leaves the dump to define the schema
 * with prod's own properties, and keeps every run's restore error count at
 * zero — so a count above zero means something worth reading.
 */
async function dropPublicSchema(): Promise<void> {
  assertLocal(MIRROR_URL);
  const client = createClient(MIRROR_URL);
  await client.connect();
  try {
    await client.query('drop schema if exists public cascade');
  } finally {
    await client.end();
  }
}

/**
 * pg_restore without --exit-on-error reports a skipped object and carries on,
 * so an empty mirror would otherwise look like a successful run.
 */
export async function countMirrorTables(): Promise<number> {
  const client = createClient(MIRROR_URL);
  await client.connect();
  try {
    const { rows } = await client.query<{ tables: string }>(
      `select count(*)::text as tables
         from pg_tables where schemaname = 'public'`,
    );
    return Number(rows[0]?.tables ?? 0);
  } finally {
    await client.end();
  }
}

export async function readMirrorVersion(): Promise<string> {
  const client = createClient(MAINTENANCE_URL);
  await client.connect();
  try {
    const { rows } = await client.query<{ version: string }>(
      'select version()',
    );
    return (rows[0]?.version ?? 'unknown').split(' ').slice(0, 2).join(' ');
  } finally {
    await client.end();
  }
}

/**
 * DATABASE is a constant, not input, but an identifier cannot be a bind
 * parameter and this is the one place the script interpolates SQL.
 */
function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

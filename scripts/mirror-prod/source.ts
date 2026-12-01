import pg from 'pg';
import {
  fromRepoRoot,
  isLoopback,
  parsePostgresUrl,
  readEnvFile,
  requireKeys,
  sslFor,
} from '../lib/index.js';

const { Client } = pg;

export const ENV_FILE = '.env.prod-mirror';
export const EXAMPLE_FILE = '.env.prod-mirror.example';

const REQUIRED = [
  'PROD_DATABASE_HOST',
  'PROD_DATABASE_USER',
  'PROD_DATABASE_NAME',
] as const;

export interface ProdSource {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly database: string;
  /**
   * Carries no password: libpq takes that from PGPASSWORD. Keeping it out of
   * the URI keeps it out of every argv this URI is passed in.
   */
  readonly uri: string;
}

/**
 * The repo is public, so the prod endpoint lives in a gitignored file rather
 * than in this source.
 */
export async function resolveProdSource(
  path = fromRepoRoot(ENV_FILE),
): Promise<ProdSource> {
  const values = await readEnvFile(path);
  if (!values) {
    throw new Error(
      `${ENV_FILE} does not exist. Copy ${EXAMPLE_FILE} to it and fill in the prod endpoint.`,
    );
  }

  const config = requireKeys(values, REQUIRED, ENV_FILE);
  const port = Number(values.PROD_DATABASE_PORT ?? 5432);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(
      `${ENV_FILE} has a PROD_DATABASE_PORT that is not a port: ${values.PROD_DATABASE_PORT}`,
    );
  }

  const uri =
    `postgres://${encodeURIComponent(config.PROD_DATABASE_USER)}` +
    `@${config.PROD_DATABASE_HOST}:${port}` +
    `/${encodeURIComponent(config.PROD_DATABASE_NAME)}?sslmode=require`;

  const { hostname } = parsePostgresUrl(uri, ENV_FILE);
  if (isLoopback(hostname)) {
    throw new Error(
      `${ENV_FILE} points PROD_DATABASE_HOST at ${hostname}. It must name the remote prod endpoint.`,
    );
  }

  return {
    host: config.PROD_DATABASE_HOST,
    port,
    user: config.PROD_DATABASE_USER,
    database: config.PROD_DATABASE_NAME,
    uri,
  };
}

export function describeProdSource(source: ProdSource): string {
  return `${source.host}:${source.port}/${source.database} as ${source.user}`;
}

/**
 * Read-only, and run before the mirror is dropped: a wrong password should cost
 * nothing but a retry, not an emptied mirror. The version it returns is also
 * what tells you whether the container's pg_dump is new enough for prod.
 */
export async function readProdVersion(
  source: ProdSource,
  password: string,
): Promise<string> {
  const client = new Client({
    host: source.host,
    port: source.port,
    user: source.user,
    database: source.database,
    password,
    ssl: sslFor(source.uri),
  });

  try {
    await client.connect();
  } catch (error) {
    await client.end().catch(() => {});
    throw new Error(`Could not connect to ${describeProdSource(source)}.`, {
      cause: error,
    });
  }

  try {
    const { rows } = await client.query<{ version: string }>(
      'select version()',
    );
    return (rows[0]?.version ?? 'unknown').split(' ').slice(0, 2).join(' ');
  } finally {
    await client.end();
  }
}

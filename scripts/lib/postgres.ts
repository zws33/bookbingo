import pg from 'pg';

const { Client } = pg;

/**
 * `source` names where the URL came from, so a bad value points at the file or
 * flag that supplied it rather than at the script that read it.
 */
export function parsePostgresUrl(url: string, source: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(
      `The connection URL from ${source} is not a URL. Expected postgres://user:password@host:port/database.`,
    );
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error(
      `The connection URL from ${source} is ${parsed.protocol}//, not postgres:// or postgresql://.`,
    );
  }
  return parsed;
}

export function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export function sslFor(url: string): pg.ClientConfig['ssl'] {
  return isLoopback(new URL(url).hostname)
    ? false
    : { rejectUnauthorized: true };
}

/**
 * `host:port/database as user`. Never the password: this string is logged, and
 * a Neon URL carries its credential inline.
 */
export function describeTarget(url: string): string {
  const { hostname, port, pathname, username } = new URL(url);
  const host = port ? `${hostname}:${port}` : hostname;
  const database = pathname.replace(/^\//, '') || '(default)';
  return `${host}/${database}${username ? ` as ${username}` : ''}`;
}

/**
 * A single session, not a pool: an open transaction belongs to one connection,
 * and a pool hands out whichever is free.
 */
export function createClient(connectionString: string): pg.Client {
  return new Client({
    connectionString,
    ssl: sslFor(connectionString),
  });
}

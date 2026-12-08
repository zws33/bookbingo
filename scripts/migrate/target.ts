import { flagValue, parsePostgresUrl } from '../lib/index.js';

export type DatabaseTarget = { url: string; source: string };

const FLAG = '--database-url';

/**
 * DATABASE_URL is deliberately not consulted: it is the application's
 * connection, and a Neon URL in staging and prod. Defaulting to it once
 * silently migrated a remote database from a `test:db` run. The default is
 * always the local test database, and a remote one is only ever reached by
 * naming it.
 */
export function resolveDatabaseTarget(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): DatabaseTarget {
  const flagged = flagValue(args, FLAG);
  if (flagged !== undefined) {
    parsePostgresUrl(flagged, FLAG);
    return { url: flagged, source: FLAG };
  }

  const stray = args.find(
    (arg) => arg.startsWith('postgres://') || arg.startsWith('postgresql://'),
  );
  if (stray) {
    throw new Error(
      `Pass the connection URL as ${FLAG} <url>, not as a bare argument.`,
    );
  }

  const url = env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      `No connection URL. Pass ${FLAG} <url> for a remote database, or set ` +
        'TEST_DATABASE_URL (functions/.env.local) for the local Docker Postgres.',
    );
  }
  parsePostgresUrl(url, 'TEST_DATABASE_URL');
  return { url, source: 'TEST_DATABASE_URL' };
}

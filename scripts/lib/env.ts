import { readFile } from 'node:fs/promises';

const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;

function unquote(value: string): string {
  const trimmed = value.trim();
  const quote = trimmed[0];
  if ((quote === '"' || quote === "'") && trimmed.endsWith(quote)) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * `undefined` when the file is absent, because an uncommitted config file is
 * normally absent and the remedy belongs to the script that wants it. Anything
 * else — a permission error, a directory — still throws.
 */
export async function readEnvFile(
  path: string,
): Promise<Record<string, string> | undefined> {
  let contents: string;
  try {
    contents = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }

  const values: Record<string, string> = {};
  for (const line of contents.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const match = ASSIGNMENT.exec(trimmed);
    if (!match?.[1]) continue;
    values[match[1]] = unquote(match[2] ?? '');
  }
  return values;
}

/** An empty value counts as missing: a key left blank in a template is not set. */
export function requireKeys<const K extends string>(
  values: Record<string, string | undefined>,
  keys: readonly K[],
  source: string,
): Record<K, string> {
  const missing = keys.filter((key) => !values[key]);
  if (missing.length > 0) {
    throw new Error(`${source} is missing a value for ${missing.join(', ')}.`);
  }
  return Object.fromEntries(keys.map((key) => [key, values[key]])) as Record<
    K,
    string
  >;
}

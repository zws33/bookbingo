const BASE_URL = 'https://openlibrary.org';
const HEADERS = {
  'User-Agent': 'BookBingo/1.0 (+https://github.com/zws33/bookbingo)',
};

async function getJson(
  path: string,
  params: Record<string, string> = {},
): Promise<unknown> {
  const url = new URL(`${BASE_URL}${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  const response = await fetch(url, { headers: HEADERS });
  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}: ${url}`);
  }
  return response.json();
}

export const openLibrary = {
  get: (path: string, params?: Record<string, string>) => getJson(path, params),
  work: (key: string) => getJson(`${key}.json`),
  editions: (key: string, limit = 10) =>
    getJson(`${key}/editions.json`, { limit: String(limit) }),
  search: (query: string, fields?: string, limit = 5) =>
    getJson('/search.json', {
      q: query,
      limit: String(limit),
      ...(fields ? { fields } : {}),
    }),
};

const [command, arg1, arg2] = process.argv.slice(2);

if (!command || !arg1) {
  console.log(
    `Usage:
  node --import tsx scripts/ol-explore/main.ts work /works/OL26329502W
  node --import tsx scripts/ol-explore/main.ts editions /works/OL26329502W [limit]
  node --import tsx scripts/ol-explore/main.ts search "dune" [fields]
  node --import tsx scripts/ol-explore/main.ts get /authors/OL23919A.json`,
  );
  process.exit(0);
}

let result: unknown;
if (command === 'work') {
  result = await openLibrary.work(arg1);
} else if (command === 'editions') {
  result = await openLibrary.editions(arg1, arg2 ? Number(arg2) : undefined);
} else if (command === 'search') {
  result = await openLibrary.search(arg1, arg2);
} else if (command === 'get') {
  result = await openLibrary.get(arg1);
} else {
  throw new Error(`Unknown command: ${command}`);
}

console.log(JSON.stringify(result, null, 2));

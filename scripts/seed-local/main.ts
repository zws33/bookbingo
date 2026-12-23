import {
  AUTH_EMULATOR_URL,
  FUNCTIONS_EMULATOR_URL,
  FUNCTIONS_REGION,
  LOCAL_PROJECT_ID,
} from '../lib/localStack.js';
import { psql, sqlLiteral } from '../lib/psql.js';

interface SeedUser {
  uid: string;
  name: string;
}

const OWNER: SeedUser = { uid: 'seed-ava', name: 'Ava Okafor' };
const MEMBERS: SeedUser[] = [
  { uid: 'seed-ben', name: 'Ben Castillo' },
  { uid: 'seed-chloe', name: 'Chloe Nakamura' },
];
const LONER: SeedUser = { uid: 'seed-dev', name: 'Dev Patel' };

const TAGS = [
  'Fantasy',
  'Mystery',
  'Non-fiction',
  'Translated',
  'Debut novel',
  'Over 500 pages',
  'Published before 1950',
  'Short stories',
  'Book club pick',
];

// Ids are literals, not derived: nothing in the app re-derives a book id, and
// the app offers no way to create a book from a bare title and author.
const BOOKS = [
  {
    id: '5eed0000000000000000000000000001',
    title: 'The Left Hand of Darkness',
    author: 'Ursula K. Le Guin',
  },
  {
    id: '5eed0000000000000000000000000002',
    title: 'The Murder of Roger Ackroyd',
    author: 'Agatha Christie',
  },
  {
    id: '5eed0000000000000000000000000003',
    title: 'Braiding Sweetgrass',
    author: 'Robin Wall Kimmerer',
  },
  {
    id: '5eed0000000000000000000000000004',
    title: 'Kitchen',
    author: 'Banana Yoshimoto',
  },
  {
    id: '5eed0000000000000000000000000005',
    title: 'Piranesi',
    author: 'Susanna Clarke',
  },
  {
    id: '5eed0000000000000000000000000006',
    title: 'Middlemarch',
    author: 'George Eliot',
  },
  {
    id: '5eed0000000000000000000000000007',
    title: 'Interpreter of Maladies',
    author: 'Jhumpa Lahiri',
  },
  {
    id: '5eed0000000000000000000000000008',
    title: 'The Name of the Rose',
    author: 'Umberto Eco',
  },
];

interface SeedReading {
  book: number;
  tags: string[];
  completed: boolean;
  freebie?: boolean;
}

const READINGS: Record<string, SeedReading[]> = {
  [OWNER.uid]: [
    { book: 0, tags: ['Fantasy', 'Published before 1950'], completed: false },
    { book: 4, tags: ['Fantasy', 'Book club pick'], completed: true },
    { book: 5, tags: ['Over 500 pages'], completed: true },
    { book: 2, tags: ['Non-fiction'], completed: true, freebie: true },
  ],
  [MEMBERS[0]!.uid]: [
    { book: 1, tags: ['Mystery', 'Published before 1950'], completed: true },
    { book: 7, tags: ['Mystery', 'Translated'], completed: true },
  ],
  [MEMBERS[1]!.uid]: [
    { book: 3, tags: ['Translated', 'Debut novel'], completed: true },
    { book: 6, tags: ['Short stories', 'Debut novel'], completed: true },
    { book: 4, tags: ['Fantasy'], completed: false },
  ],
};

const unsignedCustomToken = (uid: string) => {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'none', typ: 'JWT' });
  const payload = encode({
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    iat: now,
    exp: now + 3600,
    iss: 'seed-local',
    sub: 'seed-local',
    uid,
  });
  return `${header}.${payload}.`;
};

async function post(url: string, body: unknown, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { ok: response.ok, body: text ? JSON.parse(text) : null };
}

const authApi = `${AUTH_EMULATOR_URL}/identitytoolkit.googleapis.com/v1`;

async function ensureAuthUser({ uid, name }: SeedUser) {
  const { ok, body } = await post(
    `${authApi}/projects/${LOCAL_PROJECT_ID}/accounts`,
    {
      localId: uid,
      displayName: name,
      email: `${uid}@example.test`,
    },
    { authorization: 'Bearer owner' },
  );
  if (!ok && body?.error?.message !== 'DUPLICATE_LOCAL_ID') {
    throw new Error(`Could not create ${uid}: ${JSON.stringify(body)}`);
  }
}

async function idTokenFor(uid: string): Promise<string> {
  const { ok, body } = await post(
    `${authApi}/accounts:signInWithCustomToken?key=demo-key`,
    { token: unsignedCustomToken(uid), returnSecureToken: true },
  );
  if (!ok) {
    throw new Error(`Could not sign in ${uid}: ${JSON.stringify(body)}`);
  }
  return body.idToken;
}

type Call = <T>(name: string, data?: unknown) => Promise<T>;

async function clientFor(user: SeedUser): Promise<Call> {
  const token = await idTokenFor(user.uid);
  return async (name, data = {}) => {
    const { ok, body } = await post(
      `${FUNCTIONS_EMULATOR_URL}/${LOCAL_PROJECT_ID}/${FUNCTIONS_REGION}/${name}`,
      { data },
      { authorization: `Bearer ${token}` },
    );
    if (!ok) {
      throw new Error(`${name} as ${user.uid}: ${JSON.stringify(body)}`);
    }
    return body.result;
  };
}

const users = [OWNER, ...MEMBERS, LONER];
for (const user of users) {
  await ensureAuthUser(user);
}

const clients = new Map<string, Call>();
for (const user of users) {
  const call = await clientFor(user);
  await call('syncMyProfile');
  clients.set(user.uid, call);
}
const as = (user: SeedUser) => clients.get(user.uid)!;

const { challenges } = await as(OWNER)<{ challenges: unknown[] }>(
  'getMyChallenges',
);
if (challenges.length > 0) {
  console.log(
    'Local data is already seeded. pnpm run db:local:reset starts over.',
  );
  process.exit(0);
}

const { challengeId, joinCode } = await as(OWNER)<{
  challengeId: string;
  joinCode: string;
}>('createChallenge', { name: 'Winter Reading 2027', tagCap: 2 });
const { tags } = await as(OWNER)<{ tags: { id: string; label: string }[] }>(
  'setTags',
  { challengeId, labels: TAGS },
);
for (const member of MEMBERS) {
  await as(member)('joinChallenge', { code: joinCode });
}
await as(OWNER)('setChallengeStatus', { challengeId, status: 'active' });

const tagId = (label: string) => tags.find((tag) => tag.label === label)!.id;

psql(
  `insert into books (id, title, author, created_by) values
     ${BOOKS.map(
       (book) =>
         `(${sqlLiteral(book.id)}, ${sqlLiteral(book.title)}, ` +
         `${sqlLiteral(book.author)}, ${sqlLiteral(OWNER.uid)})`,
     ).join(',\n     ')}
   on conflict (id) do nothing`,
);
const bookIds = BOOKS.map((book) => book.id);

for (const [uid, readings] of Object.entries(READINGS)) {
  const call = clients.get(uid)!;
  for (const reading of readings) {
    const { readingId } = await call<{ readingId: string }>('createReading', {
      challengeId,
      bookId: bookIds[reading.book],
      eligibleTagIds: reading.tags.map(tagId),
      isFreebie: reading.freebie ?? false,
    });
    if (reading.completed) {
      await call('setReadingCompletion', {
        challengeId,
        readingId,
        completed: true,
      });
      await call('replaceScoringTags', {
        challengeId,
        readingId,
        tagIds: reading.tags.map(tagId),
      });
    }
  }
}

const past = await as(OWNER)<{ challengeId: string }>('createChallenge', {
  name: 'Summer Reading 2026',
  tagCap: 1,
});
await as(OWNER)('setTags', {
  challengeId: past.challengeId,
  labels: ['Beach read', 'Classic'],
});
await as(OWNER)('setChallengeStatus', {
  challengeId: past.challengeId,
  status: 'active',
});
await as(OWNER)('setChallengeStatus', {
  challengeId: past.challengeId,
  status: 'complete',
});

console.log(
  `Seeded "Winter Reading 2027" (join code ${joinCode}) for ${users.map((user) => user.name).join(', ')}.`,
);

import { readFileSync } from 'node:fs';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vitest';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';

const migration = readFileSync(
  new URL(
    '../../../db/migrations/20261226233200_backfill_open_library_covers.sql',
    import.meta.url,
  ),
  'utf8',
).split('-- migrate:down')[0]!;

const mappings = Array.from(
  migration.matchAll(/\('([0-9a-f]{32})', '(\/works\/OL\d+W)', (\d+)\)/g),
  ([, id, workKey, coverId]) => ({
    id: id!,
    workKey: workKey!,
    coverId: Number(coverId),
  }),
);

describe('Open Library cover backfill', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  test('updates each mapped null thumbnail and is safe to repeat', async () => {
    expect(mappings).toHaveLength(20);
    expect(new Set(mappings.map((m) => m.id)).size).toBe(mappings.length);
    expect(new Set(mappings.map((m) => m.workKey)).size).toBe(mappings.length);
    expect(
      mappings.every((m) => Number.isSafeInteger(m.coverId) && m.coverId > 0),
    ).toBe(true);

    for (const mapping of mappings) {
      await testDb.db.query(
        'insert into books (id, title, author) values ($1, $2, $3)',
        [mapping.id, 'Title', 'Author'],
      );
      await testDb.db.query(
        'insert into book_external_refs (book_id, source, external_id) values ($1, $2, $3)',
        [mapping.id, 'openLibrary', mapping.workKey],
      );
    }

    await testDb.db.query(migration);
    await testDb.db.query(migration);

    const { rows } = await testDb.db.query<{
      id: string;
      title: string;
      author: string;
      thumbnail_url: string | null;
    }>('select id, title, author, thumbnail_url from books');
    expect(rows).toHaveLength(mappings.length);
    for (const mapping of mappings) {
      expect(rows).toContainEqual({
        id: mapping.id,
        title: 'Title',
        author: 'Author',
        thumbnail_url: `https://covers.openlibrary.org/b/id/${mapping.coverId}-M.jpg`,
      });
    }
  });

  test('preserves existing thumbnails and requires the exact external reference', async () => {
    const [existing, wrongSource, wrongKey, missingRef] = mappings;
    if (!existing || !wrongSource || !wrongKey || !missingRef)
      throw new Error('Missing mappings');

    for (const mapping of [existing, wrongSource, wrongKey, missingRef]) {
      await testDb.db.query(
        'insert into books (id, title, author, thumbnail_url) values ($1, $2, $3, $4)',
        [
          mapping.id,
          'Title',
          'Author',
          mapping === existing ? 'https://example.com/existing.jpg' : null,
        ],
      );
    }
    await testDb.db.query(
      `insert into book_external_refs (book_id, source, external_id) values
       ($1, 'openLibrary', $2), ($3, 'other', $4), ($5, 'openLibrary', '/works/OL1W')`,
      [
        existing.id,
        existing.workKey,
        wrongSource.id,
        wrongSource.workKey,
        wrongKey.id,
      ],
    );
    await testDb.db.query(
      `insert into books (id, title, author) values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'Unrelated', 'Author')`,
    );

    await testDb.db.query(migration);

    const { rows } = await testDb.db.query<{
      id: string;
      thumbnail_url: string | null;
    }>('select id, thumbnail_url from books order by id');
    expect(rows).toHaveLength(5);
    expect(rows.find((row) => row.id === existing.id)?.thumbnail_url).toBe(
      'https://example.com/existing.jpg',
    );
    expect(
      rows
        .filter((row) => row.id !== existing.id)
        .every((row) => row.thumbnail_url === null),
    ).toBe(true);
  });
});

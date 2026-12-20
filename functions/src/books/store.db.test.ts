import {
  test,
  describe,
  beforeAll,
  beforeEach,
  afterAll,
  expect,
} from 'vitest';
import { DomainError } from '../common/errors.js';
import { inTransaction } from '../db/transaction.js';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import { seedBook, seedUser } from '../testing/factories.js';
import { MissingBookError } from './errors.js';
import { bookRepository } from './store.js';

const OPEN_LIBRARY = 'openLibrary';

/** A derived id: 32 hex characters, as the check constraint requires. */
const bookId = (seed: string) => seed.repeat(32).slice(0, 32);

describe('bookRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => bookRepository(testDb.db);

  describe('getByIds', () => {
    test('returns an empty map for no ids', async () => {
      expect(await repository().getByIds([])).toStrictEqual(new Map());
    });

    test('keys each book by its id', async () => {
      const pool = testDb.db;
      const first = await seedBook(pool, { title: 'Dune', author: 'Herbert' });
      const second = await seedBook(pool, { title: 'Ubik', author: 'Dick' });

      const found = await repository().getByIds([first, second]);

      expect(found.size).toBe(2);
      expect(found.get(first)).toStrictEqual({
        id: first,
        title: 'Dune',
        author: 'Herbert',
        thumbnailUrl: null,
      });
      expect(found.get(second)?.title).toBe('Ubik');
    });

    test('resolves a repeated id once', async () => {
      const id = await seedBook(testDb.db);

      const found = await repository().getByIds([id, id, id]);

      expect(found.size).toBe(1);
    });

    test('returns the stored thumbnail', async () => {
      const id = await seedBook(testDb.db, {
        thumbnailUrl: 'https://example.com/cover.jpg',
      });

      expect((await repository().getByIds([id])).get(id)?.thumbnailUrl).toBe(
        'https://example.com/cover.jpg',
      );
    });

    test('names every unresolved id at once', async () => {
      const id = await seedBook(testDb.db);
      const missingA = bookId('a');
      const missingB = bookId('b');

      await expect(
        repository().getByIds([id, missingA, missingB]),
      ).rejects.toSatisfy((error: MissingBookError) => {
        expect(error).toBeInstanceOf(MissingBookError);
        expect(error.bookIds.sort()).toStrictEqual([missingA, missingB].sort());
        expect(error.kind).toBe('corrupt');
        return true;
      });
    });
  });

  describe('findByExternalRef', () => {
    test('returns the book an external id points at', async () => {
      const pool = testDb.db;
      const id = await seedBook(pool, { title: 'Dune' });
      await pool.query(
        `insert into book_external_refs (book_id, source, external_id)
         values ($1, $2, $3)`,
        [id, OPEN_LIBRARY, '/works/OL1W'],
      );

      const found = await repository().findByExternalRef(
        OPEN_LIBRARY,
        '/works/OL1W',
      );

      expect(found?.id).toBe(id);
      expect(found?.title).toBe('Dune');
    });

    test('returns undefined for an external id nothing points at', async () => {
      expect(
        await repository().findByExternalRef(OPEN_LIBRARY, '/works/OL404W'),
      ).toBeUndefined();
    });
  });

  describe('createIfAbsent', () => {
    const dune = {
      id: bookId('d'),
      title: 'Dune',
      author: 'Frank Herbert',
      thumbnailUrl: null,
      createdBy: null,
    };

    test('inserts the book and reports it created', async () => {
      const written = await repository().createIfAbsent(dune);

      expect(written).toStrictEqual({ bookId: dune.id, created: true });
      expect((await repository().getByIds([dune.id])).get(dune.id)?.title).toBe(
        'Dune',
      );
    });

    test('leaves an existing book untouched and reports it was not created', async () => {
      await repository().createIfAbsent(dune);

      const written = await repository().createIfAbsent({
        ...dune,
        title: 'Dune (revised)',
      });

      expect(written).toStrictEqual({ bookId: dune.id, created: false });
      expect((await repository().getByIds([dune.id])).get(dune.id)?.title).toBe(
        'Dune',
      );
    });

    test('records the manual creator', async () => {
      const userId = await seedUser(testDb.db);

      await repository().createIfAbsent({ ...dune, createdBy: userId });

      const { rows } = await testDb.db.query<{ created_by: string | null }>(
        'select created_by from books where id = $1',
        [dune.id],
      );
      expect(rows[0]?.created_by).toBe(userId);
    });

    test('inserts the external refs alongside the book', async () => {
      await repository().createIfAbsent(dune, [
        {
          source: OPEN_LIBRARY,
          externalId: '/works/OL1W',
          details: { coverId: 42 },
        },
        { source: OPEN_LIBRARY, externalId: '/books/OL2M', details: {} },
      ]);

      const { rows } = await testDb.db.query<{
        external_id: string;
        details: Record<string, unknown>;
      }>(
        'select external_id, details from book_external_refs where book_id = $1 order by external_id',
        [dune.id],
      );
      expect(rows.map((row) => row.external_id)).toStrictEqual([
        '/books/OL2M',
        '/works/OL1W',
      ]);
      expect(rows[1]?.details).toStrictEqual({ coverId: 42 });
    });

    test('does not duplicate a ref the book already has', async () => {
      const ref = {
        source: OPEN_LIBRARY,
        externalId: '/works/OL1W',
        details: {},
      };
      await repository().createIfAbsent(dune, [ref]);

      await repository().createIfAbsent(dune, [ref]);

      const { rowCount } = await testDb.db.query(
        'select 1 from book_external_refs where book_id = $1',
        [dune.id],
      );
      expect(rowCount).toBe(1);
    });

    test('writes nothing when a ref insert fails', async () => {
      const pool = testDb.db;
      const other = await seedBook(pool);
      await pool.query(
        `insert into book_external_refs (book_id, source, external_id)
         values ($1, $2, $3)`,
        [other, OPEN_LIBRARY, '/works/OL1W'],
      );

      await expect(
        repository().createIfAbsent(dune, [
          { source: OPEN_LIBRARY, externalId: '/works/OL1W', details: {} },
        ]),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).toMatchObject({ kind: 'corrupt' });
        return true;
      });

      const { rowCount } = await pool.query(
        'select 1 from books where id = $1',
        [dune.id],
      );
      expect(rowCount, 'the book must not survive a failed ref insert').toBe(0);
    });

    test('joins a transaction the caller already opened', async () => {
      await expect(
        inTransaction(testDb.db, async (client) => {
          await bookRepository(client).createIfAbsent(dune);
          throw new Error('caller rolled back');
        }),
      ).rejects.toThrow(/caller rolled back/);

      const { rowCount } = await testDb.db.query(
        'select 1 from books where id = $1',
        [dune.id],
      );
      expect(rowCount).toBe(0);
    });

    test('rejects a creator who does not exist', async () => {
      await expect(
        repository().createIfAbsent({ ...dune, createdBy: 'nobody' }),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).toMatchObject({ kind: 'not-found' });
        return true;
      });
    });

    test('rejects a blank title', async () => {
      await expect(
        repository().createIfAbsent({ ...dune, title: '   ' }),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(DomainError);
        expect(error).toMatchObject({ kind: 'invalid-input' });
        return true;
      });
    });
  });

  // `books_id_check` is deliberately absent from WRITE_ERRORS: ids come from
  // `deriveBookId`, never from a caller, so a violation is a bug and the 500
  // naming the constraint is how it gets found. Asserted because the schema
  // comment claims the guarantee and nothing else checks it.
  describe('schema', () => {
    test('rejects an id that was not derived', async () => {
      await expect(
        repository().createIfAbsent({
          id: 'not-a-derived-id',
          title: 'Dune',
          author: 'Frank Herbert',
          thumbnailUrl: null,
          createdBy: null,
        }),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error, 'stays a 500').not.toBeInstanceOf(DomainError);
        expect((error as { constraint?: string }).constraint).toBe(
          'books_id_check',
        );
        return true;
      });
    });
  });
});

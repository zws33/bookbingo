import { DomainError } from '../common/errors.js';
import {
  MAX_READINGS_PER_USER,
  MAX_READINGS_SCAN,
  requireCompleteScan,
} from '../common/limits.js';
import type { ConstraintMessages } from '../common/pgErrors.js';
import { dbErrors } from '../db/errors.js';
import { getPool } from '../db/pool.js';
import { inTransaction, type Db } from '../db/transaction.js';

export interface Reading {
  id: string;
  userId: string;
  bookId: string;
  eligibleTagIds: string[];
  scoringTagIds: string[];
  isFreebie: boolean;
  /** Absent for a library entry, which has no read date. */
  readAt?: Date;
  createdAt: Date;
  updatedAt?: Date;
}

export interface ReadingFields {
  bookId: string;
  eligibleTagIds: string[];
  isFreebie: boolean;
}

export interface ReadingPlanEntry {
  readingId: string;
  scoringTagIds: string[];
}

export interface ReadingRepository {
  list(challengeId: string, userId: string): Promise<Reading[]>;
  /** Keyed by user id, and only for members who are still `active` (rule 24). */
  listByChallenge(challengeId: string): Promise<Map<string, Reading[]>>;
  /**
   * The row an admin is about to edit. The author comes back with it so a
   * guard can compare ranks before allowing the write.
   */
  get(challengeId: string, readingId: string): Promise<Reading | undefined>;
  create(
    challengeId: string,
    userId: string,
    fields: ReadingFields,
  ): Promise<string>;
  /** Marks a reading read as of now, or returns it to the planned state. */
  setCompletion(
    challengeId: string,
    readingId: string,
    completed: boolean,
  ): Promise<Reading>;
  addEligibleTag(
    challengeId: string,
    readingId: string,
    tagId: string,
  ): Promise<Reading>;
  removeEligibleTag(
    challengeId: string,
    readingId: string,
    tagId: string,
  ): Promise<Reading>;
  replaceEligibleTags(
    challengeId: string,
    readingId: string,
    tagIds: string[],
  ): Promise<Reading>;
  addScoringTag(
    challengeId: string,
    readingId: string,
    tagId: string,
  ): Promise<Reading>;
  removeScoringTag(
    challengeId: string,
    readingId: string,
    tagId: string,
  ): Promise<Reading>;
  replaceScoringTags(
    challengeId: string,
    readingId: string,
    tagIds: string[],
  ): Promise<Reading>;
  moveFreebie(
    challengeId: string,
    userId: string,
    readingId: string | null,
  ): Promise<Reading | undefined>;
  applyPlan(
    challengeId: string,
    userId: string,
    plan: readonly ReadingPlanEntry[],
    freebieReadingId?: string | null,
  ): Promise<void>;
  remove(challengeId: string, readingId: string): Promise<void>;
}

interface ReadingRow {
  id: string;
  user_id: string;
  book_id: string;
  eligible_tag_ids: string[];
  scoring_tag_ids: string[];
  is_freebie: boolean;
  read_at: Date | null;
  created_at: Date;
  updated_at: Date | null;
}

function toReading(row: ReadingRow): Reading {
  return {
    id: row.id,
    userId: row.user_id,
    bookId: row.book_id,
    eligibleTagIds: row.eligible_tag_ids,
    scoringTagIds: row.scoring_tag_ids,
    isFreebie: row.is_freebie,
    createdAt: row.created_at,
    ...(row.read_at !== null && { readAt: row.read_at }),
    ...(row.updated_at !== null && { updatedAt: row.updated_at }),
  };
}

/**
 * `filter` keeps a reading with no tags, which a left join would otherwise give
 * a single null element.
 */
const SELECT_READINGS = `
  select r.id, r.user_id, r.book_id, r.is_freebie, r.read_at, r.created_at, r.updated_at,
         coalesce(
           array_agg(t.tag_id::text order by t.tag_id) filter (where t.tag_id is not null),
           '{}'
         ) as eligible_tag_ids,
         coalesce(
           array_agg(t.tag_id::text order by t.tag_id) filter (where t.is_scoring),
           '{}'
         ) as scoring_tag_ids
    from readings r
    left join reading_tags t on t.reading_id = r.id`;

/** Matches `readings_challenge_user_read_at_idx` on its leading terms. */
const ORDER_READINGS =
  'order by r.read_at desc nulls last, r.created_at desc, r.id';

const GONE = 'That reading no longer exists.';

const WRITE_ERRORS: ConstraintMessages = {
  readings_book_id_fkey: ['not-found', 'That book is not in the catalog.'],
  readings_challenge_id_user_id_fkey: [
    'not-found',
    'You are not a member of that challenge.',
  ],
  readings_one_freebie_idx: [
    'conflict',
    'You already have a freebie reading in this challenge.',
  ],
  readings_one_per_book: [
    'conflict',
    'That book is already in your reading list for this challenge.',
  ],
  reading_tags_reading_id_challenge_id_fkey: ['not-found', GONE],
  reading_tags_tag_id_challenge_id_fkey: [
    'invalid-input',
    'That tag is not part of this challenge.',
  ],
  reading_tags_cap: [
    'conflict',
    'That would score more tags than this challenge allows.',
  ],
  readings_freebie_cap: [
    'conflict',
    'Deselect a tag before moving the freebie off this book.',
  ],
};

export function readingRepository(db: Db = getPool()): ReadingRepository {
  const mapError = dbErrors('readings', {
    constraints: WRITE_ERRORS,
    malformedId: GONE,
  });

  /** A malformed challenge or reading id names no row, which reads as an empty result. */
  async function readRows(
    operation: string,
    sql: string,
    values: readonly unknown[],
  ): Promise<ReadingRow[]> {
    try {
      const { rows } = await db.query<ReadingRow>(sql, values);
      return rows;
    } catch (error) {
      const mapped = mapError(operation, error);
      if (mapped instanceof DomainError && mapped.kind === 'not-found') {
        return [];
      }
      throw mapped;
    }
  }

  async function readOne(
    client: Db,
    challengeId: string,
    readingId: string,
  ): Promise<Reading> {
    const { rows } = await client.query<ReadingRow>(
      `${SELECT_READINGS}
        where r.challenge_id = $1 and r.id = $2
        group by r.id`,
      [challengeId, readingId],
    );
    const row = rows[0];
    if (!row) throw new DomainError('not-found', GONE);
    return toReading(row);
  }

  async function touch(
    client: Db,
    challengeId: string,
    readingId: string,
  ): Promise<void> {
    const { rowCount } = await client.query(
      'update readings set updated_at = now() where challenge_id = $1 and id = $2',
      [challengeId, readingId],
    );
    if (rowCount === 0) throw new DomainError('not-found', GONE);
  }

  /**
   * Every tag write ends by re-reading the row in the same transaction, so the
   * caller sees the state its own write produced rather than a later one.
   */
  async function writeTags(
    operation: string,
    challengeId: string,
    readingId: string,
    write: (client: Db) => Promise<void>,
  ): Promise<Reading> {
    try {
      return await inTransaction(db, async (client) => {
        await touch(client, challengeId, readingId);
        await write(client);
        return readOne(client, challengeId, readingId);
      });
    } catch (error) {
      throw mapError(operation, error);
    }
  }

  async function setScoring(
    client: Db,
    challengeId: string,
    readingId: string,
    tagIds: readonly string[],
  ): Promise<void> {
    await client.query(
      `update reading_tags set is_scoring = false
        where reading_id = $2 and challenge_id = $1 and is_scoring
          and not (tag_id = any($3::uuid[]))`,
      [challengeId, readingId, tagIds],
    );

    if (tagIds.length === 0) return;

    await client.query(
      `update reading_tags set is_scoring = true
        where reading_id = $2 and challenge_id = $1 and not is_scoring
          and tag_id = any($3::uuid[])`,
      [challengeId, readingId, tagIds],
    );

    // A tag the reading does not hold updates nothing, so the selection would
    // silently come back smaller than the one asked for.
    const { rows } = await client.query<{ selected: string }>(
      `select tag_id::text as selected from reading_tags
        where reading_id = $2 and challenge_id = $1 and is_scoring`,
      [challengeId, readingId],
    );
    if (rows.length !== new Set(tagIds).size) {
      throw new DomainError('invalid-input', 'That tag is not on this book.');
    }
  }

  return {
    async list(challengeId, userId) {
      const rows = await readRows(
        'list',
        `${SELECT_READINGS}
          where r.challenge_id = $1 and r.user_id = $2
          group by r.id
          ${ORDER_READINGS}
          limit $3`,
        [challengeId, userId, MAX_READINGS_PER_USER],
      );
      return rows.map(toReading);
    },

    async listByChallenge(challengeId) {
      const rows = await readRows(
        'listByChallenge',
        `${SELECT_READINGS}
           join memberships m
             on m.challenge_id = r.challenge_id
            and m.user_id = r.user_id
            and m.status = 'active'
          where r.challenge_id = $1
          group by r.id
          ${ORDER_READINGS}
          limit $2`,
        [challengeId, MAX_READINGS_SCAN + 1],
      );
      requireCompleteScan('readings', rows, MAX_READINGS_SCAN);

      const byUser = new Map<string, Reading[]>();
      for (const row of rows) {
        const existing = byUser.get(row.user_id);
        if (existing) existing.push(toReading(row));
        else byUser.set(row.user_id, [toReading(row)]);
      }
      return byUser;
    },

    async get(challengeId, readingId) {
      const rows = await readRows(
        'get',
        `${SELECT_READINGS}
          where r.challenge_id = $1 and r.id = $2
          group by r.id`,
        [challengeId, readingId],
      );
      const row = rows[0];
      return row ? toReading(row) : undefined;
    },

    async create(challengeId, userId, { bookId, eligibleTagIds, isFreebie }) {
      try {
        return await inTransaction(db, async (client) => {
          const { rows } = await client.query<{ id: string }>(
            // A new book is planned: logging one does not assert it was read.
            // `setCompletion` is the only writer of `read_at`.
            `insert into readings (challenge_id, user_id, book_id, is_freebie, read_at)
             values ($1, $2, $3, $4, null) returning id`,
            [challengeId, userId, bookId, isFreebie],
          );
          const readingId = rows[0]?.id;
          if (!readingId) {
            throw new Error('insert into readings returned no id');
          }

          if (eligibleTagIds.length > 0) {
            await client.query(
              `insert into reading_tags (reading_id, tag_id, challenge_id, is_scoring)
               select $1::uuid, tag_id, $2::uuid, false
                 from unnest($3::uuid[]) as tag_id`,
              [readingId, challengeId, eligibleTagIds],
            );
          }
          return readingId;
        });
      } catch (error) {
        // No reading exists yet, so a malformed id can only be the challenge's.
        throw mapError('create', error, {
          malformedId: 'You are not a member of that challenge.',
        });
      }
    },

    setCompletion(challengeId, readingId, completed) {
      return writeTags('setCompletion', challengeId, readingId, (client) =>
        client
          .query(
            `update readings set read_at = case when $3 then now() else null end
              where challenge_id = $1 and id = $2`,
            [challengeId, readingId, completed],
          )
          .then(() => undefined),
      );
    },

    addEligibleTag(challengeId, readingId, tagId) {
      return writeTags('addEligibleTag', challengeId, readingId, (client) =>
        client
          .query(
            `insert into reading_tags (reading_id, tag_id, challenge_id, is_scoring)
             values ($2, $3, $1, false)
                 on conflict (reading_id, tag_id) do nothing`,
            [challengeId, readingId, tagId],
          )
          .then(() => undefined),
      );
    },

    removeEligibleTag(challengeId, readingId, tagId) {
      return writeTags('removeEligibleTag', challengeId, readingId, (client) =>
        client
          .query(
            `delete from reading_tags
              where reading_id = $2 and challenge_id = $1 and tag_id = $3`,
            [challengeId, readingId, tagId],
          )
          .then(() => undefined),
      );
    },

    replaceEligibleTags(challengeId, readingId, tagIds) {
      return writeTags(
        'replaceEligibleTags',
        challengeId,
        readingId,
        async (client) => {
          await client.query(
            `delete from reading_tags
              where reading_id = $2 and challenge_id = $1
                and not (tag_id = any($3::uuid[]))`,
            [challengeId, readingId, tagIds],
          );

          if (tagIds.length === 0) return;

          await client.query(
            `insert into reading_tags (reading_id, tag_id, challenge_id, is_scoring)
             select $2::uuid, tag_id, $1::uuid, false
               from unnest($3::uuid[]) as tag_id
                 on conflict (reading_id, tag_id) do nothing`,
            [challengeId, readingId, tagIds],
          );
        },
      );
    },

    addScoringTag(challengeId, readingId, tagId) {
      return writeTags(
        'addScoringTag',
        challengeId,
        readingId,
        async (client) => {
          const { rowCount } = await client.query(
            `update reading_tags set is_scoring = true
              where reading_id = $2 and challenge_id = $1 and tag_id = $3
                and not is_scoring`,
            [challengeId, readingId, tagId],
          );
          // Already scoring is a no-op; absent entirely is not eligible, which
          // under one table is indistinguishable from a tag the reading never
          // claimed.
          if (rowCount === 0) {
            const { rows } = await client.query<{ held: boolean }>(
              `select is_scoring as held from reading_tags
                where reading_id = $2 and challenge_id = $1 and tag_id = $3`,
              [challengeId, readingId, tagId],
            );
            if (rows.length === 0) {
              throw new DomainError(
                'invalid-input',
                'That tag is not on this book.',
              );
            }
          }
        },
      );
    },

    removeScoringTag(challengeId, readingId, tagId) {
      return writeTags('removeScoringTag', challengeId, readingId, (client) =>
        client
          .query(
            `update reading_tags set is_scoring = false
              where reading_id = $2 and challenge_id = $1 and tag_id = $3`,
            [challengeId, readingId, tagId],
          )
          .then(() => undefined),
      );
    },

    replaceScoringTags(challengeId, readingId, tagIds) {
      return writeTags('replaceScoringTags', challengeId, readingId, (client) =>
        setScoring(client, challengeId, readingId, tagIds),
      );
    },

    async moveFreebie(challengeId, userId, readingId) {
      try {
        return await inTransaction(db, async (client) => {
          await client.query(
            `update readings set is_freebie = false, updated_at = now()
              where challenge_id = $1 and user_id = $2 and is_freebie`,
            [challengeId, userId],
          );

          if (readingId === null) return undefined;

          const { rowCount } = await client.query(
            `update readings set is_freebie = true, updated_at = now()
              where challenge_id = $1 and user_id = $2 and id = $3`,
            [challengeId, userId, readingId],
          );
          if (rowCount === 0) throw new DomainError('not-found', GONE);

          return await readOne(client, challengeId, readingId);
        });
      } catch (error) {
        throw mapError('moveFreebie', error);
      }
    },

    /**
     * The freebie is cleared before it is set, or `readings_one_freebie_idx`
     * rejects the pair, and before the scoring writes, or `readings_freebie_cap`
     * sees a reading the previous plan left over cap. Readings are visited in
     * id order because the cap trigger takes `for update` on each.
     */
    /**
     * Two triggers bracket the freebie, and a swap has to satisfy both:
     * `readings_freebie_cap` refuses to clear the flag while the reading is
     * over the cap, and `reading_tags_cap` refuses a scoring tag on a reading
     * that is over the cap without it. So the tags of the book losing the
     * freebie come down first, and the tags of the book gaining it go on last.
     */
    async applyPlan(challengeId, userId, plan, freebieReadingId) {
      try {
        await inTransaction(db, async (client) => {
          const ordered = [...plan].sort((a, b) =>
            a.readingId < b.readingId ? -1 : a.readingId > b.readingId ? 1 : 0,
          );
          const incoming = ordered.filter(
            (entry) => entry.readingId === freebieReadingId,
          );
          const rest = ordered.filter(
            (entry) => entry.readingId !== freebieReadingId,
          );

          // The outgoing freebie still holds its flag here, so bringing it
          // back under the cap is allowed.
          for (const { readingId, scoringTagIds } of rest) {
            await touch(client, challengeId, readingId);
            await setScoring(client, challengeId, readingId, scoringTagIds);
          }

          // A freebie that is staying put is left alone: clearing it would
          // trip the cap trigger on a book the plan keeps over the cap.
          await client.query(
            `update readings set is_freebie = false, updated_at = now()
              where challenge_id = $1 and user_id = $2 and is_freebie
                and ($3::uuid is null or id <> $3)`,
            [challengeId, userId, freebieReadingId],
          );

          if (freebieReadingId != null) {
            const { rowCount } = await client.query(
              `update readings set is_freebie = true, updated_at = now()
                where challenge_id = $1 and user_id = $2 and id = $3`,
              [challengeId, userId, freebieReadingId],
            );
            if (rowCount === 0) throw new DomainError('not-found', GONE);
          }

          // Last, so the exemption is in place before the tags that need it.
          for (const { readingId, scoringTagIds } of incoming) {
            await touch(client, challengeId, readingId);
            await setScoring(client, challengeId, readingId, scoringTagIds);
          }
        });
      } catch (error) {
        throw mapError('applyPlan', error);
      }
    },

    /**
     * `reading_tags` references the reading with `restrict`, so its rows go
     * first and by name. A cross-challenge call is undone by the `not-found`
     * rollback; scoping both statements on `challengeId` keeps each correct on
     * its own.
     */
    async remove(challengeId, readingId) {
      try {
        await inTransaction(db, async (client) => {
          await client.query(
            'delete from reading_tags where reading_id = $2 and challenge_id = $1',
            [challengeId, readingId],
          );

          const { rowCount } = await client.query(
            'delete from readings where challenge_id = $1 and id = $2',
            [challengeId, readingId],
          );
          if (rowCount === 0) throw new DomainError('not-found', GONE);
        });
      } catch (error) {
        throw mapError('remove', error);
      }
    },
  };
}

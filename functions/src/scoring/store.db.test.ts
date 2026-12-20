import { test, describe, beforeAll, beforeEach, afterAll } from 'vitest';
import assert from 'node:assert/strict';
import { DomainError } from '../common/errors.js';
import { connectTestDatabase, type TestDatabase } from '../testing/db.js';
import {
  seedChallenge,
  seedScoringConfig,
  seedUser,
} from '../testing/factories.js';
import { scoringConfigRepository } from './store.js';

const ABSENT_ID = '00000000-0000-0000-0000-000000000000';

describe('scoringConfigRepository', () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await connectTestDatabase();
  });
  beforeEach(() => testDb.reset());
  afterAll(() => testDb.close());

  const repository = () => scoringConfigRepository(testDb.db);

  async function challenge() {
    const userId = await seedUser(testDb.db);
    return seedChallenge(testDb.db, { createdBy: userId });
  }

  describe('getEngine', () => {
    test('defaults an unconfigured challenge to shifted-harmonic', async () => {
      const challengeId = await challenge();
      assert.equal(
        await repository().getEngine(challengeId),
        'SHIFTED_HARMONIC',
      );
    });

    test('returns the configured engine', async () => {
      const challengeId = await challenge();
      await seedScoringConfig(testDb.db, {
        challengeId,
        engine: 'SHIFTED_HARMONIC',
      });
      assert.equal(
        await repository().getEngine(challengeId),
        'SHIFTED_HARMONIC',
      );
    });

    test('defaults a challenge that does not exist', async () => {
      // Scoring already refused a non-member before reaching here, so an
      // absent id is not this repository's rejection to make.
      assert.equal(await repository().getEngine(ABSENT_ID), 'SHIFTED_HARMONIC');
    });

    test('defaults a malformed id rather than raising', async () => {
      assert.equal(
        await repository().getEngine('not-a-uuid'),
        'SHIFTED_HARMONIC',
      );
    });
  });

  describe('setEngine', () => {
    test('writes the engine for a challenge with no row', async () => {
      const challengeId = await challenge();

      await repository().setEngine(challengeId, 'SHIFTED_HARMONIC');

      assert.equal(
        await repository().getEngine(challengeId),
        'SHIFTED_HARMONIC',
      );
    });

    test('overwrites an existing row and moves updated_at', async () => {
      const challengeId = await challenge();
      await seedScoringConfig(testDb.db, { challengeId });
      const { rows: before } = await testDb.db.query<{ updated_at: Date }>(
        'select updated_at from challenge_scoring_config where challenge_id = $1',
        [challengeId],
      );

      await repository().setEngine(challengeId, 'SHIFTED_HARMONIC');

      const { rows: after } = await testDb.db.query<{ updated_at: Date }>(
        'select updated_at from challenge_scoring_config where challenge_id = $1',
        [challengeId],
      );
      assert.equal(after.length, 1);
      assert.ok(
        (after[0]?.updated_at.getTime() ?? 0) >=
          (before[0]?.updated_at.getTime() ?? 0),
      );
    });

    test('rejects a challenge that does not exist', async () => {
      await assert.rejects(
        repository().setEngine(ABSENT_ID, 'SHIFTED_HARMONIC'),
        (error: unknown) => {
          assert.ok(error instanceof DomainError);
          assert.equal(error.kind, 'not-found');
          return true;
        },
      );
    });

    test('reports a malformed id as not found rather than failing', async () => {
      await assert.rejects(
        repository().setEngine('not-a-uuid', 'SHIFTED_HARMONIC'),
        { kind: 'not-found' },
      );
    });
  });

  describe('the schema', () => {
    // COVERAGE_DECAY is in the list because 0008 admitted it and 0009 narrowed
    // the constraint; a database stuck on 0008 fails here rather than silently
    // accepting a retired engine.
    for (const engine of ['HARMONIC', 'COVERAGE_DECAY']) {
      test(`refuses ${engine}, which the deployment does not implement`, async () => {
        const challengeId = await challenge();
        await assert.rejects(
          seedScoringConfig(testDb.db, { challengeId, engine }),
          /challenge_scoring_config_engine_check/,
        );
      });
    }

    test('holds one engine per challenge', async () => {
      const challengeId = await challenge();
      await seedScoringConfig(testDb.db, { challengeId });
      await assert.rejects(
        seedScoringConfig(testDb.db, {
          challengeId,
          engine: 'SHIFTED_HARMONIC',
        }),
        /challenge_scoring_config_pkey/,
      );
    });

    /**
     * The cascade is the only place this deletion is expressed — unlike the
     * rest of the subtree, no repository method names this table.
     */
    test('drops the row with the challenge', async () => {
      const challengeId = await challenge();
      await seedScoringConfig(testDb.db, { challengeId });

      await testDb.db.query('delete from challenges where id = $1', [
        challengeId,
      ]);

      const { rowCount } = await testDb.db.query(
        'select 1 from challenge_scoring_config where challenge_id = $1',
        [challengeId],
      );
      assert.equal(rowCount, 0);
    });
  });
});

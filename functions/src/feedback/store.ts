import { DomainError } from '../common/errors.js';
import { dbErrors } from '../db/errors.js';
import { getPool } from '../db/pool.js';
import { inTransaction, type Db } from '../db/transaction.js';
import type { FeedbackReport } from './schema.js';

export const MAX_REPORTS_PER_HOUR = 5;
export const MAX_REPORTS_PER_DAY = 20;

export const RATE_LIMITED =
  'You’ve sent a lot of feedback recently. Please try again later.';

export interface FeedbackRepository {
  save(userId: string, report: FeedbackReport): Promise<string>;
}

export function feedbackRepository(db: Db = getPool()): FeedbackRepository {
  const mapError = dbErrors('feedback', {
    constraints: {
      feedback_user_id_fkey: ['not-found', 'That user no longer exists.'],
    },
  });

  return {
    async save(userId, { type, title, description }) {
      try {
        return await inTransaction(db, async (client) => {
          // Serializes one user's saves; without it parallel calls all count
          // the same rows and pass the limit together.
          await client.query('select id from users where id = $1 for update', [
            userId,
          ]);

          const { rows: counts } = await client.query<{
            hour: number;
            day: number;
          }>(
            `select count(*) filter
                      (where created_at > now() - interval '1 hour')::int as hour,
                    count(*)::int as day
               from feedback
              where user_id = $1 and created_at > now() - interval '1 day'`,
            [userId],
          );
          const { hour = 0, day = 0 } = counts[0] ?? {};
          if (hour >= MAX_REPORTS_PER_HOUR || day >= MAX_REPORTS_PER_DAY) {
            throw new DomainError('rate-limited', RATE_LIMITED, { hour, day });
          }

          const { rows } = await client.query<{ id: string }>(
            `insert into feedback (user_id, type, title, description)
             values ($1, $2, $3, $4) returning id`,
            [userId, type, title, description],
          );
          const id = rows[0]?.id;
          if (!id) throw new Error('insert into feedback returned no id');
          return id;
        });
      } catch (error) {
        throw mapError('save', error);
      }
    },
  };
}

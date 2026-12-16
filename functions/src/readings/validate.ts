import { DomainError } from '../common/errors.js';

/**
 * No catalog check: an unknown tag fails
 * `reading_tags_tag_id_challenge_id_fkey` on insert, so checking the vocabulary
 * here would cost a query to reach the same rejection. The duplicate check has
 * to run before the insert so the message names the cause rather than a primary
 * key.
 */
export function validateDistinctTags(tagIds: string[]): void {
  if (new Set(tagIds).size !== tagIds.length) {
    throw new DomainError(
      'invalid-input',
      'A tag list cannot use the same tag twice.',
    );
  }
}

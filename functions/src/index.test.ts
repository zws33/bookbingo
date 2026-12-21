import { describe, it, expect } from 'vitest';
import * as api from './index.js';

/**
 * The deployed wire surface, as a committed list.
 *
 * `firebase deploy` runs `--force` (see `.github/workflows/deploy-*.yml`), so
 * a callable that disappears from this module is deleted from the live project
 * rather than aborting the deploy. The prompt that used to catch that cannot
 * be answered in a workflow; this list can, and it fails in CI before the
 * merge. Updating it is how a rename or a retirement gets reviewed.
 *
 * Every client call site reads one of these names as a string, so a rename
 * breaks the app whatever TypeScript says.
 */
const CALLABLES = [
  'addEligibleTag',
  'addScoringTag',
  'applyTagPlan',
  'createChallenge',
  'createManualBook',
  'createReading',
  'createTag',
  'deleteChallenge',
  'deleteReading',
  'deleteTag',
  'fetchBookDetails',
  'getBoardConfig',
  'getChallenge',
  'getLeaderboard',
  'getLibrary',
  'getMyChallenges',
  'getScore',
  'getUserProfile',
  'getWorkspace',
  'joinChallenge',
  'leaveChallenge',
  'listReadings',
  'listTags',
  'listUsers',
  'lookupBookByIsbn',
  'moveFreebie',
  'recommendTagPlan',
  'removeEligibleTag',
  'removeMember',
  'removeScoringTag',
  'replaceEligibleTags',
  'replaceScoringTags',
  'rotateJoinCode',
  'searchBooks',
  'setChallengeScoringEngine',
  'setChallengeStatus',
  'setMemberRole',
  'setReadingCompletion',
  'setTags',
  'submitFeedback',
  'syncMyProfile',
  'updateChallengeConfig',
  'updateTag',
];

describe('the deployed callables', () => {
  it('are exactly the committed list', () => {
    expect(
      Object.keys(api).sort(),
      'A name added, removed or renamed here changes what `firebase deploy` ' +
        'creates and deletes. Update CALLABLES deliberately, and the client ' +
        'call site with it.',
    ).toStrictEqual(CALLABLES);
  });

  it('carries no V2 suffix', () => {
    expect(
      CALLABLES.filter((name) => /V\d$/.test(name)),
      'The suffix marked the Firestore-to-Postgres migration and is retired.',
    ).toStrictEqual([]);
  });
});

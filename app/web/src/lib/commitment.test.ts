import { describe, it, expect } from 'vitest';
import { makeReading, TILE } from '../testing/fixtures';
import { commitmentChip, commitmentHint } from './commitment';

describe('commitmentChip', () => {
  // `commitment` reports `candidate` for both of the first two cases, which is
  // why the chip reads the tag sets instead.
  it('separates an empty library entry from a book with no claim', () => {
    const queued = commitmentChip(
      makeReading({
        eligibleTagIds: [],
        scoringTagIds: [],
        commitment: 'candidate',
      }),
    );
    const candidate = commitmentChip(
      makeReading({
        eligibleTagIds: [TILE.series.id],
        scoringTagIds: [],
        commitment: 'candidate',
      }),
    );

    expect(queued.label).toBe('Want to read');
    expect(candidate.label).toBe('Not counting yet');
    expect(queued.label).not.toBe(candidate.label);
  });

  it('counts a selection against its budget', () => {
    const chip = commitmentChip(
      makeReading({
        eligibleTagIds: [TILE.series.id, TILE.long.id, TILE.short.id],
        scoringTagIds: [TILE.series.id, TILE.long.id],
        tagBudget: 3,
      }),
    );

    expect(chip).toEqual({ label: '2 of 3 counting', tone: 'partial' });
  });

  it('marks a selection that fills its budget', () => {
    const chip = commitmentChip(
      makeReading({ eligibleTagIds: [TILE.series.id], tagBudget: 1 }),
    );

    expect(chip).toEqual({ label: '1 of 1 counting', tone: 'full' });
  });

  it('reports a freebie as uncapped', () => {
    const chip = commitmentChip(
      makeReading({
        isFreebie: true,
        eligibleTagIds: [TILE.series.id, TILE.long.id],
        scoringTagIds: [TILE.series.id, TILE.long.id],
        tagBudget: 2,
      }),
    );

    expect(chip.label).toBe('2 counting (unlimited)');
  });

  it('does not call a freebie with no selection counting', () => {
    const chip = commitmentChip(
      makeReading({
        isFreebie: true,
        eligibleTagIds: [TILE.series.id],
        scoringTagIds: [],
      }),
    );

    expect(chip).toEqual({ label: '0 counting (unlimited)', tone: 'idle' });
  });
});

describe('commitmentHint', () => {
  it('explains an empty state and stays quiet otherwise', () => {
    expect(commitmentHint(makeReading({ eligibleTagIds: [] }))).toMatch(
      /library/i,
    );
    expect(commitmentHint(makeReading({ scoringTagIds: [] }))).toMatch(
      /no counting tiles/i,
    );
    expect(commitmentHint(makeReading())).toBeUndefined();
  });
});

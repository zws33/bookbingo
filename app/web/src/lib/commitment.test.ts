import { describe, it, expect } from 'vitest';
import { makeReading, TILE } from '../testing/fixtures';
import { commitmentChip, commitmentHint } from './commitment';

describe('commitmentChip', () => {
  // Completion outranks the tag sets: an unread book cannot claim a tile, so
  // reporting how many it counts for would be a number that never applies.
  it('reads planned before anything the tag sets say', () => {
    const chip = commitmentChip(
      makeReading({
        readAt: undefined,
        eligibleTagIds: [TILE.series.id, TILE.long.id],
        scoringTagIds: [TILE.series.id],
        tagBudget: 2,
      }),
    );

    expect(chip).toEqual({ label: 'Planned', tone: 'planned' });
  });

  it('separates a read book with no claim from a planned one', () => {
    const planned = commitmentChip(makeReading({ readAt: undefined }));
    const candidate = commitmentChip(
      makeReading({
        eligibleTagIds: [TILE.series.id],
        scoringTagIds: [],
        commitment: 'candidate',
      }),
    );

    expect(planned.label).toBe('Planned');
    expect(candidate.label).toBe('Not counting yet');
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
    expect(commitmentHint(makeReading({ readAt: undefined }))).toMatch(
      /mark as read/i,
    );
    expect(commitmentHint(makeReading({ eligibleTagIds: [] }))).toMatch(
      /no tiles picked/i,
    );
    expect(commitmentHint(makeReading({ scoringTagIds: [] }))).toMatch(
      /no counting tiles/i,
    );
    expect(commitmentHint(makeReading())).toBeUndefined();
  });
});

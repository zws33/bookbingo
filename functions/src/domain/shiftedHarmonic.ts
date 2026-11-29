import type { ScoreBreakdown, ScoringInput } from '@bookbingo/lib-types';
import { DomainError } from '../common/errors.js';
import type { ScoringEngine } from './engine.js';
import { calculateTagCounts } from './statistics.js';

/**
 * `y_min = 0` would make every repeat worth exactly nothing rather than less,
 * which is I2 gone; `y_max = 1` makes a repeat worth a full new tag. At
 * `shift = 0` the denominator is zero at the first repeat; `shift >= 1` is a
 * preference, not an invariant.
 */
export function requireParamsInBounds(
  yMin: number,
  yMax: number,
  shift: number,
): void {
  if (!(yMin > 0 && yMin <= yMax && yMax < 1)) {
    throw new DomainError(
      'corrupt',
      `Scoring parameters out of bounds: need 0 < y_min <= y_max < 1, got y_min=${yMin}, y_max=${yMax}.`,
    );
  }
  if (!(shift > 0)) {
    throw new DomainError(
      'corrupt',
      `Scoring parameters out of bounds: need shift > 0, got shift=${shift}.`,
    );
  }
}

const yMin = 0.45;
const yMax = 0.75;
const shift = 2;

requireParamsInBounds(yMin, yMax, shift);

/**
 * The shifted-harmonic algorithm:
 *
 *     S = k + Σᵢ Σ_{j=2}^{cᵢ} ρ(j)    ρ(j) = y·a/(j − 2 + a)
 *     y = y_min + (y_max − y_min)·(k−1)/(N−1)
 *
 * `a` in the numerator is the scale forced by ρ(2) = y, so the first repeat is
 * worth `y` whatever the shift. The 1/j tail holds a tile's volume to
 * logarithmic growth, which is why the curve is harmonic rather than a power
 * law: with `ρ(j) = 1/j^p` and the exponent derived from `y`, a bounded tag
 * needs `p > 1`, which caps `y_max` at 0.5.
 */
export function shiftedHarmonic(tagsCount: number): ScoringEngine {
  return (inputs: ScoringInput[]): ScoreBreakdown => {
    const tagCounts = calculateTagCounts(inputs);
    const varietyPoints = tagCounts.size;

    if (varietyPoints === 0) {
      return {
        score: 0,
        varietyPoints: 0,
        volumePoints: 0,
        tagCounts,
        totalBooks: inputs.length,
      };
    }

    let volumePoints = 0;
    for (const count of tagCounts.values()) {
      for (let j = 2; j <= count; j++) {
        volumePoints += repeatValue(tagsCount, varietyPoints, j);
      }
    }

    return {
      score: varietyPoints + volumePoints,
      varietyPoints,
      volumePoints,
      tagCounts,
      totalBooks: inputs.length,
    };
  };
}

/**
 * ρ(j), the value of the j-th book in a tag at coverage `k`.
 *
 * Exported for the tag-plan optimizer, which needs the marginal without a
 * `ScoringInput[]` to score. The multiply precedes the divide because the
 * calibration case for ρ(2) asserts strict float equality with `y`.
 *
 * @param tagsCount - `N`, the whole vocabulary, covered or not — the span the
 * ramp interpolates over.
 * @param k - Tags holding at least one book, 1 to `tagsCount`. Below 1 the
 * ramp extrapolates under `y_min`.
 * @param j - Which book within the tag, from 1. Only `j >= 2` has meaning: a
 * tag's first book is the `+1` in `k`, not a repeat.
 */
export function repeatValue(tagsCount: number, k: number, j: number): number {
  return (coverageRamp(k, tagsCount) * shift) / (j - 2 + shift);
}

/**
 * ρ(2). The ramp divides by `N − 1` so that `y_min` and `y_max` are reached
 * exactly, which leaves `N = 1` with no range to ramp over.
 */
function coverageRamp(k: number, tagsCount: number): number {
  if (tagsCount <= 1) {
    return yMin;
  }
  const progress = (k - 1) / (tagsCount - 1);
  return yMin + (yMax - yMin) * progress;
}

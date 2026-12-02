import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  choose,
  countConfigurations,
  createRandom,
  formatDuration,
} from './bruteForce.js';

test('the hand-countable example from docs/scoreable-sets.md', () => {
  assert.equal(countConfigurations([4, 3, 5, 3, 4], 3), 256);
});

test('the realistic six-reading spread from docs/scoreable-sets.md', () => {
  assert.equal(countConfigurations([7, 4, 5, 6, 3, 5], 3), 428_000);
});

test('uniform pools collapse to n * C(p, c)^(n-1)', () => {
  for (const readings of [4, 5, 6, 7, 8]) {
    assert.equal(
      countConfigurations(Array(readings).fill(6), 3),
      readings * choose(6, 3) ** (readings - 1),
    );
  }
});

test('readings at or under the cap contribute one collapsed branch', () => {
  assert.equal(countConfigurations([3, 3, 3], 3), 1);
  assert.equal(countConfigurations([2, 3], 3), 1);
});

test('an empty collection has nothing to enumerate', () => {
  assert.equal(countConfigurations([], 3), 0);
});

test('choose is exact over the widths the script uses', () => {
  assert.equal(choose(6, 3), 20);
  assert.equal(choose(10, 3), 120);
  assert.equal(choose(3, 3), 1);
  assert.equal(choose(2, 3), 0);
});

test('a seed reproduces its sequence, in [0, 1)', () => {
  const first = createRandom(7);
  const second = createRandom(7);
  for (let i = 0; i < 64; i++) {
    const value = first();
    assert.equal(value, second());
    assert.ok(value >= 0 && value < 1, `out of range: ${value}`);
  }
  assert.notEqual(createRandom(8)(), createRandom(7)());
});

test('durations read in the largest unit that fits', () => {
  assert.equal(formatDuration(0.02), '20 ms');
  assert.equal(formatDuration(5), '5.00 s');
  assert.equal(formatDuration(600), '10.0 min');
  assert.equal(formatDuration(7200), '2.0 hr');
  assert.equal(formatDuration(1e9), '32 yr');
  assert.equal(formatDuration(1e15), '3.17e+7 yr');
});

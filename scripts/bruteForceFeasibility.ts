/**
 * Why a brute-force tag-plan search is unusable past a handful of readings:
 * counts the assignments it would have to score, measures the engine's cost
 * per assignment, and multiplies.
 *
 * Usage:
 *   pnpm run analyze:brute-force
 *   pnpm run analyze:brute-force -- --pool 8 --readings 4-12
 *   pnpm run analyze:brute-force -- --tags 49 --tag-cap 3 --budget 600
 *
 * The counting formula and its worked examples are in docs/scoreable-sets.md.
 */

import { parseArgs } from 'node:util';
import {
  choose,
  countConfigurations,
  createRandom,
  formatDuration,
  measureScoringTime,
} from './lib/bruteForce.js';

interface Options {
  tags: number;
  pool: number;
  tagCap: number;
  readings: number[];
  budget: number;
  rounds: number;
  seed: number;
}

interface Row {
  readings: number;
  configurations: number;
  usPerCall: number;
  seconds: number;
}

const options = parseOptions();
const random = createRandom(options.seed);

printHeader(options);
printWorkedExample(options.tagCap);

const rows = options.readings.map((readings) => measure(readings, options));
printTable(rows, options);
printVerdict(rows, options);

function measure(readings: number, config: Options): Row {
  const poolWidths = Array<number>(readings).fill(config.pool);
  const configurations = countConfigurations(poolWidths, config.tagCap);
  const { usPerCall } = measureScoringTime(
    {
      tagsCount: config.tags,
      readingsCount: readings,
      tagCap: config.tagCap,
      freebiePool: config.pool,
    },
    config.rounds,
    random,
  );

  return {
    readings,
    configurations,
    usPerCall,
    seconds: (configurations * usPerCall) / 1e6,
  };
}

function printHeader(config: Options): void {
  console.log(
    '\nBrute-force tag-plan search: cost of proving a plan optimal\n',
  );
  field('vocabulary', `${config.tags} tags`);
  field('candidate pool', `${config.pool} tags per reading`);
  field(
    'tag cap',
    `${config.tagCap} per reading, the one freebie claims all ${config.pool}`,
  );
  field('time budget', formatDuration(config.budget));
  field('timing', `${config.rounds} rounds, seed ${config.seed}`);
}

/**
 * Reproduces the hand-countable case in docs/scoreable-sets.md, so the table's
 * counts can be checked against arithmetic a reader can redo.
 */
function printWorkedExample(tagCap: number): void {
  const widths = [4, 3, 5, 3, 4];
  const weights = widths.map((width) =>
    width > tagCap ? choose(width, tagCap) : 1,
  );
  const product = weights.reduce((total, weight) => total * weight, 1);
  const branches = weights
    .filter((weight) => weight > 1)
    .map((weight) => product / weight);

  console.log(`\nWorked example: 5 readings, pools ${widths.join(' ')}\n`);
  field('ways to choose', `${weights.join(' ')} (product ${product})`);
  field('freebie branches', branches.join(' + '));
  field('collapsed branch', `${product} (pools at or under the cap)`);
  field('total', `${countConfigurations(widths, tagCap)} assignments`);
}

function printTable(rows: readonly Row[], config: Options): void {
  const header = [
    'Readings',
    'Assignments',
    'us/call',
    'Est. runtime',
    `Under ${formatDuration(config.budget)}`,
  ];
  const body = rows.map((row) => [
    String(row.readings),
    row.configurations.toExponential(2),
    row.usPerCall.toFixed(2),
    formatDuration(row.seconds),
    row.seconds <= config.budget ? 'yes' : 'no',
  ]);
  const widths = header.map((cell, i) =>
    Math.max(cell.length, ...body.map((row) => (row[i] ?? '').length)),
  );
  const line = (cells: readonly string[]): string =>
    cells.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join('  ');

  console.log(`\n${line(header)}`);
  console.log(widths.map((width) => '-'.repeat(width)).join('  '));
  for (const row of body) {
    console.log(line(row));
  }
}

function printVerdict(rows: readonly Row[], config: Options): void {
  const growth = choose(config.pool, config.tagCap);
  const feasible = rows.filter((row) => row.seconds <= config.budget);
  const last = feasible.at(-1);
  const first = rows.find((row) => row.seconds > config.budget);

  console.log('');
  field(
    'growth',
    `each added reading multiplies the search by C(${config.pool}, ${config.tagCap}) = ${growth}`,
  );
  field(
    'feasible',
    last === undefined
      ? `no reading count in this range finishes inside ${formatDuration(config.budget)}`
      : `through ${last.readings} readings (${formatDuration(last.seconds)})`,
  );
  if (first !== undefined) {
    field(
      'cliff',
      `${first.readings} readings takes ${formatDuration(first.seconds)}`,
    );
  }
  const largest = rows.at(-1);
  if (largest !== undefined) {
    field(
      'real target',
      `a ${largest.readings}-book member takes ${formatDuration(largest.seconds)}`,
    );
  }
  console.log(
    '\nBrute force is therefore an oracle for small instances only. The planners',
  );
  console.log(
    'in functions/src/domain/ are what run against a real collection.\n',
  );
}

function field(label: string, value: string): void {
  console.log(`  ${label.padEnd(18)}${value}`);
}

function parseOptions(): Options {
  const { values } = parseArgs({
    options: {
      tags: { type: 'string', default: '49' },
      pool: { type: 'string', default: '6' },
      'tag-cap': { type: 'string', default: '3' },
      readings: { type: 'string', default: '4-10,15,20,25' },
      budget: { type: 'string', default: '60' },
      rounds: { type: 'string', default: '50' },
      seed: { type: 'string', default: '1' },
    },
  });

  const config: Options = {
    tags: positiveInt(values.tags, 'tags'),
    pool: positiveInt(values.pool, 'pool'),
    tagCap: positiveInt(values['tag-cap'], 'tag-cap'),
    readings: parseReadings(values.readings),
    budget: Number(values.budget),
    rounds: positiveInt(values.rounds, 'rounds'),
    seed: Number(values.seed),
  };

  if (!(config.budget > 0)) {
    throw new Error(`--budget must be a positive number of seconds`);
  }
  if (config.pool > config.tags) {
    throw new Error(`--pool (${config.pool}) exceeds --tags (${config.tags})`);
  }
  return config;
}

function parseReadings(spec: string): number[] {
  const readings = spec.split(',').flatMap((part) => {
    const range = /^(\d+)-(\d+)$/.exec(part.trim());
    if (range === null) {
      return [positiveInt(part.trim(), 'readings')];
    }
    const from = Number(range[1]);
    const to = Number(range[2]);
    if (to < from) {
      throw new Error(`--readings range is backwards: ${part}`);
    }
    return Array.from({ length: to - from + 1 }, (_, i) => from + i);
  });

  return [...new Set(readings)].sort((a, b) => a - b);
}

function positiveInt(value: string, name: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`--${name} must be an integer >= 1, got ${value}`);
  }
  return parsed;
}

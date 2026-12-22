import { test, expect } from 'vitest';
import { parseIsbn } from './isbn.js';

test('a valid ISBN-13 is returned unchanged', () => {
  expect(parseIsbn('9781635575637')).toBe('9781635575637');
});

test('hyphens and spaces are stripped', () => {
  expect(parseIsbn('978-0-593-13520-4')).toBe('9780593135204');
  expect(parseIsbn(' 978 0 593 13520 4 ')).toBe('9780593135204');
});

test('a valid ISBN-10 converts to ISBN-13', () => {
  expect(parseIsbn('0441172717')).toBe('9780441172719');
});

test('an ISBN-10 with an X check digit converts to ISBN-13', () => {
  expect(parseIsbn('043942089X')).toBe('9780439420891');
});

test('lowercase x is accepted', () => {
  expect(parseIsbn('043942089x')).toBe('9780439420891');
});

test('a bad ISBN-13 check digit is rejected', () => {
  expect(parseIsbn('9781635575630')).toBeNull();
});

test('a bad ISBN-10 check digit is rejected', () => {
  expect(parseIsbn('0441172718')).toBeNull();
});

test('an ISBN-13 with a prefix other than 978 or 979 is rejected', () => {
  expect(parseIsbn('9770000000003')).toBeNull();
});

test('an empty string is rejected', () => {
  expect(parseIsbn('')).toBeNull();
});

test('a wrong length is rejected', () => {
  expect(parseIsbn('978163557')).toBeNull();
  expect(parseIsbn('97816355756370')).toBeNull();
});

test('letters are rejected', () => {
  expect(parseIsbn('abcdefghij')).toBeNull();
});

test('X outside the final position is rejected', () => {
  expect(parseIsbn('04394208X9')).toBeNull();
});

import { readFileSync } from 'node:fs';
import { RULES } from '@mavuno/shared';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const rows = read('../../../docs/rule-tests.md')
  .split('\n')
  .filter((line) => line.endsWith('.test.ts |'))
  .map((line) => line.split('|').map((cell) => cell.trim()))
  .map(([, rule = '', name = '', file = '']) => ({ rule, name, file }));

test('every rule is in the table of tests', () => {
  const inTable = new Set(rows.map((row) => row.rule));
  // The rules for staff are not in RULES, because nobody gets a strike for them.
  expect([...RULES, 'S1', 'S2', 'S3', 'S4', 'S5'].filter((rule) => !inTable.has(rule))).toEqual([]);
});

test('every test in the table exists', () => {
  const missing = rows.filter(({ name, file }) => !read(`../src/modules/${file}`).includes(`test('${name}'`));
  expect(missing).toEqual([]);
});

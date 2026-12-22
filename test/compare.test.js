import test from 'node:test';
import assert from 'node:assert/strict';
import { baselineProblem, compare, formatMarkdown, formatText } from '../src/index.js';

const result = (minPass, cases) => ({
  tool: 'minieval', minPass, ms: 100,
  cases: Object.entries(cases).map(([id, [passed, runs, hash = 'h']]) => ({ id, hash, passed, runs, rate: passed / runs, low: 0, high: 1, ok: passed / runs >= minPass, flaky: false, results: [] })),
});
const ids = (diff) => Object.fromEntries(['regressions', 'improvements', 'unclear'].map((k) => [k, diff[k].map((e) => e.id)]));

test('flips and clear moves are reported, small moves are called unclear', () => {
  const diff = compare(
    result(1, { broke: [10, 10], fixed: [0, 10], worse: [18, 20], wobble: [7, 10], same: [5, 10], gone: [1, 1], edited: [1, 1, 'old'] }),
    result(1, { broke: [2, 10], fixed: [10, 10], worse: [5, 20], wobble: [6, 10], same: [5, 10], fresh: [1, 1], edited: [0, 1, 'new'] }),
  );
  assert.deepEqual(ids(diff), { regressions: ['broke', 'worse'], improvements: ['fixed'], unclear: ['wobble'] });
  assert.deepEqual([diff.same, diff.changed, diff.added, diff.removed], [1, ['edited'], ['fresh'], ['gone']]);
});

test('a flip after a single run counts, but is marked as possible chance', () => {
  const { regressions: [entry] } = compare(result(1, { a: [1, 1] }), result(1, { a: [0, 1] }));
  assert.equal(entry.sure, false);
  assert.match(formatText(result(1, { a: [0, 1] }), compare(result(1, { a: [1, 1] }), result(1, { a: [0, 1] }))), /a: 1\/1 -> 0\/1 \(may be chance, p=1\.00/);
});

test('the threshold decides what a flip is', () => {
  const diff = compare(result(1, { a: [10, 10] }), result(0.8, { a: [9, 10] }));
  assert.deepEqual(ids(diff), { regressions: [], improvements: [], unclear: ['a'] });
});

test('only results files are accepted as a baseline', () => {
  assert.equal(baselineProblem(result(1, { a: [1, 1] })), null);
  for (const bad of [null, [], { cases: [] }, { tool: 'minieval', cases: [{ id: 'a' }] }, result(1, { a: [2, 1] })]) assert.equal(typeof baselineProblem(bad), 'string');
});

test('Markdown survives pipes, tags and newlines in names and reasons', () => {
  const r = result(1, { 'a|b <i>': [0, 1] });
  r.cases[0].results = [{ pass: false, output: '', failures: [{ type: 'regex', reason: 'x|y\nz' }] }];
  const row = formatMarkdown(r).split('\n').find((l) => l.startsWith('| a'));
  assert.equal(row.replace(/\\\|/g, '').split('|').length, 8);
  assert.doesNotMatch(row, /<i>/);
});

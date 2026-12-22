import test from 'node:test';
import assert from 'node:assert/strict';
import { fisher, wilson } from '../src/index.js';

const near = (actual, expected, tolerance = 0.00006) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not close to ${expected}`);

test('Wilson interval matches the published table (Newcombe 1998, method 3)', () => {
  for (const [passed, runs, low, high] of [[81, 263, 0.2553, 0.3662], [15, 148, 0.0624, 0.1605], [0, 20, 0, 0.1611], [1, 29, 0.0061, 0.1718]]) {
    const [a, b] = wilson(passed, runs);
    near(a, low);
    near(b, high);
  }
});

test('Wilson interval is symmetric, stays in 0..1 and narrows with more runs', () => {
  const [low, high] = wilson(20, 20);
  near(low, 1 - wilson(0, 20)[1], 1e-12);
  assert.equal(high, 1);
  assert.ok(wilson(50, 100)[0] > wilson(5, 10)[0]);
  assert.deepEqual(wilson(0, 0), [0, 1]);
});

test('Fisher test matches known values', () => {
  near(fisher(3, 4, 1, 4), 0.4857, 0.0001);     // Fisher's tea experiment, two-sided: 34/70
  near(fisher(1, 12, 9, 12), 0.002759, 0.000001); // the 2x2 table 1, 9 / 11, 3
  assert.equal(fisher(5, 5, 5, 5), 1);
  near(fisher(0, 1, 1, 1), 1, 1e-9);
});

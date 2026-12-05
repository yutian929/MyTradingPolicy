import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateKdj } from '../src/kdj.ts';

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9);
test('recursive K/D smoothing and unclipped J match hand calculations', () => {
  const values = calculateKdj(Array.from({ length: 4 }, () => ({ high: 100, low: 0, close: 100 })));
  near(values[0].k, 200 / 3);
  near(values[0].d, 500 / 9);
  near(values[0].j, 800 / 9);
  near(values[1].k, 700 / 9);
  near(values[1].d, 1700 / 27);
  assert.ok(values[1].j > 100);
});
test('rolling extrema expire and custom smoothing periods are respected', () => {
  const values = calculateKdj([
    { high: 100, low: 0, close: 50 },
    { high: 60, low: 40, close: 60 },
    { high: 60, low: 40, close: 40 },
  ], [2, 1, 1]);
  assert.deepEqual(values, [{ k: 50, d: 50, j: 50 }, { k: 60, d: 60, j: 60 }, { k: 0, d: 0, j: 0 }]);
});
test('flat prices stay neutral; missing OHLC leaves gaps and resets the seed', () => {
  const flat = { high: 5, low: 5, close: 5 };
  assert.deepEqual(calculateKdj([flat, { high: null, low: null, close: 5 }, flat]), [
    { k: 50, d: 50, j: 50 }, null, { k: 50, d: 50, j: 50 },
  ]);
  assert.deepEqual(calculateKdj([]), []);
  for (const p of [[0, 3, 3], [9, 1.5, 3], [9, 3, Infinity]]) assert.throws(() => calculateKdj([], p));
});

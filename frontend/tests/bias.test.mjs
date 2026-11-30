import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBias, periodLabel } from '../src/bias.ts';

test('full SMA window, positive and negative deviation', () => {
  const values = calculateBias([95, 100, 105, 95], 3);
  assert.deepEqual(values.slice(0, 2), [null, null]);
  assert.ok(Math.abs(values[2] - 5) < 1e-10);
  assert.ok(Math.abs(values[3] + 5) < 1e-10);
});
test('one bar, zero average, long warmup and invalid inputs', () => {
  assert.deepEqual(calculateBias([10, 20], 1), [0, 0]);
  assert.deepEqual(calculateBias([0, 0], 2), [null, null]);
  assert.deepEqual(calculateBias([10, 20], 250), [null, null]);
  assert.deepEqual(calculateBias([1, NaN, 3, 3], 2), [null, null, null, 0]);
  for (const value of [0, -1, 1.5, Infinity]) assert.throws(() => calculateBias([1], value));
});
test('rolling window matches independent SMA for custom periods', () => {
  const closes = Array.from({ length: 400 }, (_, i) => 100 + Math.sin(i) * 20);
  for (const period of [5, 10, 20, 45, 250, 301]) {
    const result = calculateBias(closes, period);
    for (let i = period - 1; i < closes.length; i++) {
      const mean = closes.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period;
      assert.ok(Math.abs(result[i] - (closes[i] - mean) / mean * 100) < 1e-9);
    }
  }
});
test('period labels follow the chart timeframe', () => {
  assert.equal(periodLabel(20, 'day'), '20日');
  assert.equal(periodLabel(20, 'week'), '20周');
  assert.equal(periodLabel(20, '60'), '20根（60分钟）');
});

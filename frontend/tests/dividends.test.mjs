import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignDividends } from '../src/dividends.ts';

const bars = (...times) => times.map((time) => ({ time }));
test('daily gaps stay empty, zero remains valid, and future data never leaks', () => {
  const points = [{ time: '2025-01-03', value: 3 }, { time: '2025-01-01', value: 0 }];
  assert.deepEqual(alignDividends(bars('2024-12-31', '2025-01-01', '2025-01-02', '2025-01-03', '2025-01-04'), points, 'day'),
    [null, points[1], null, points[0], null]);
});
test('higher timeframes select last observation in their own period with original date', () => {
  const points = [{ time: '2025-01-02', value: 2 }, { time: '2025-01-06', value: 3 }, { time: '2025-02-04', value: 4 }];
  assert.deepEqual(alignDividends(bars('2025-01-03', '2025-01-10', '2025-01-17'), points, 'week'), [points[0], points[1], null]);
  assert.deepEqual(alignDividends(bars('2025-01-31', '2025-02-03', '2025-02-28', '2025-03-31'), points, 'month'), [points[1], null, points[2], null]);
  assert.deepEqual(alignDividends(bars('2025-03-31', '2025-06-30'), points, 'quarter'), [points[2], null]);
  assert.deepEqual(alignDividends(bars('2025-12-31', '2026-12-31'), points, 'year'), [points[2], null]);
});
test('invalid values and minute charts have no fabricated yield', () => {
  const points = [{ time: '2025-01-02', value: null }, { time: '2025-01-03', value: NaN }, { time: '2025-01-06', value: -1 }];
  assert.deepEqual(alignDividends(bars('2025-01-02', '2025-01-03', '2025-01-06'), points, 'day'), [null, null, null]);
  assert.deepEqual(alignDividends(bars('2025-01-02 09:31:00'), [{ time: '2025-01-02', value: 2 }], '1'), [null]);
});

test('monthly snapshots on non-trading dates appear once and retain actual dates', () => {
  const point = { time: '2026-10-31', value: 1.32 };
  assert.deepEqual(alignDividends(bars('2026-10-30', '2026-11-02', '2026-11-03'), [point], 'day', 'monthly'), [null, point, null]);
  assert.deepEqual(alignDividends(bars('2026-10-30', '2026-11-06', '2026-11-13'), [point], 'week', 'monthly'), [null, point, null]);
  assert.deepEqual(alignDividends(bars('2026-11-02'), [{time: '2025-10-31', value: 1}], 'day', 'monthly'), [null]);
});

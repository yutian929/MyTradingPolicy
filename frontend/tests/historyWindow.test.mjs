import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyStart } from '../src/historyWindow.ts';
const bars = (...dates) => dates.map(time => ({ time }));
test('ten-year inclusive boundary excludes older bars', () => {
  assert.equal(historyStart(bars('2015-01-01', '2016-11-29', '2016-11-30', '2026-11-30'), 10), 2);
});
test('short and empty histories remain available', () => {
  assert.equal(historyStart([], 10), 0);
  assert.equal(historyStart(bars('2025-01-01', '2026-11-30'), 10), 0);
});
test('calendar years handle leap day and intraday timestamps', () => {
  assert.equal(historyStart(bars('2014-02-27', '2014-02-28', '2024-02-29'), 10), 1);
  assert.equal(historyStart(bars('2025-11-29 15:00:00', '2025-11-30 09:30:00', '2026-11-30 10:00:00'), 1), 1);
});

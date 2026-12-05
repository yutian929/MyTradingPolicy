import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../src/types.ts';
import { initialSettings } from '../src/settings.ts';

test('KDJ upgrade preserves custom settings and subsequent disable', () => {
  const old = structuredClone(DEFAULTS);
  delete old.kdj;
  old.enabled = old.enabled.filter((key) => key !== 'KDJ');
  old.paneOrder = old.paneOrder.filter((key) => key !== 'KDJ');
  old.boll = [30, 3];
  globalThis.localStorage = { getItem: () => JSON.stringify(old) };
  const upgraded = initialSettings();
  assert.deepEqual(upgraded.kdj, [9, 3, 3]);
  assert.deepEqual(upgraded.boll, [30, 3]);
  assert.ok(upgraded.enabled.includes('KDJ'));
  assert.equal(upgraded.paneOrder.indexOf('KDJ'), upgraded.paneOrder.indexOf('MACD') + 1);
  upgraded.enabled = upgraded.enabled.filter((key) => key !== 'KDJ');
  upgraded.kdj = [14, 5, 5];
  globalThis.localStorage = { getItem: () => JSON.stringify(upgraded) };
  assert.ok(!initialSettings().enabled.includes('KDJ'));
  assert.deepEqual(initialSettings().kdj, [14, 5, 5]);
  delete globalThis.localStorage;
});

test('old settings gain the DY pane without losing parameters; an explicit disable persists', () => {
  const old = structuredClone(DEFAULTS);
  old.enabled = old.enabled.filter((key) => key !== 'DY');
  old.paneOrder = old.paneOrder.filter((key) => key !== 'DY');
  old.boll = [30, 3];
  globalThis.localStorage = { getItem: () => JSON.stringify(old) };
  const upgraded = initialSettings();
  assert.ok(upgraded.enabled.includes('DY'));
  assert.ok(upgraded.paneOrder.includes('DY'));
  assert.deepEqual(upgraded.boll, [30, 3]);
  upgraded.enabled = upgraded.enabled.filter((key) => key !== 'DY');
  globalThis.localStorage = { getItem: () => JSON.stringify(upgraded) };
  assert.ok(!initialSettings().enabled.includes('DY'));
  delete globalThis.localStorage;
});

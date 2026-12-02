import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../src/types.ts';
import { initialSettings } from '../src/settings.ts';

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

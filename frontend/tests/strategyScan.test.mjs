import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS } from '../src/types.ts';
import { STRATEGY_REGISTRY } from '../src/strategies.ts';
import { currentTradingDate, evaluateStrategyMarket } from '../src/strategyScan.ts';

const china = { symbol: 'sh000001', name: '上证指数', market: '中国市场' };
const usa = { symbol: 'usgspc', name: '标普500', market: '美国市场' };
const now = new Date('2026-12-04T06:30:00Z');
function market(time = '2026-12-04') {
  return { instrument: china, period: 'day', bars: [{ time, close: 100 }],
    quote: { change_pct: 1 }, meta: { live_daily_provisional: true } };
}

test('placeholder never fabricates a buy or sell point', () => {
  const result = evaluateStrategyMarket(china, market(), 'PLACEHOLDER', DEFAULTS, now);
  assert.equal(result.status, 'current');
  assert.equal(result.result.action, null);
  assert.equal(result.result.close, 100);
});

test('scanner evaluates the latest unfinished daily candle on each refresh', () => {
  const original = STRATEGY_REGISTRY.PLACEHOLDER.evaluate;
  const seen = [];
  STRATEGY_REGISTRY.PLACEHOLDER.evaluate = (data) => {
    seen.push(data.bars.at(-1).close);
    return data.bars.at(-1).close > 100 ? 'sell' : 'buy';
  };
  try {
    const data = market();
    assert.equal(evaluateStrategyMarket(china, data, 'PLACEHOLDER', DEFAULTS, now).result.action, 'buy');
    data.bars.at(-1).close = 101;
    assert.equal(evaluateStrategyMarket(china, data, 'PLACEHOLDER', DEFAULTS, now).result.action, 'sell');
    assert.deepEqual(seen, [100, 101]);
  } finally { STRATEGY_REGISTRY.PLACEHOLDER.evaluate = original; }
});

test('outdated and unusable candles are skipped rather than marked no signal', () => {
  assert.equal(evaluateStrategyMarket(china, market('2026-12-03'), 'PLACEHOLDER', DEFAULTS, now).reason, 'outdated');
  for (const data of [
    { ...market(), period: 'week' }, { ...market(), bars: [] },
    { ...market(), instrument: usa }, { ...market(), bars: [{ time: '2026-12-04', close: NaN }] },
  ]) assert.equal(evaluateStrategyMarket(china, data, 'PLACEHOLDER', DEFAULTS, now).reason, 'no-data');
});

test('freshness follows the exchange local date, including US daylight saving time', () => {
  const winter = new Date('2026-12-05T01:00:00Z');
  assert.equal(currentTradingDate(china, winter), '2026-12-05');
  assert.equal(currentTradingDate(usa, winter), '2026-12-04');
  assert.equal(currentTradingDate(usa, new Date('2026-07-01T04:30:00Z')), '2026-07-01');
  const data = { ...market('2026-12-04'), instrument: usa };
  assert.equal(evaluateStrategyMarket(usa, data, 'PLACEHOLDER', DEFAULTS, winter).status, 'current');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { withIndicators } from '../backend/indicators.mjs';
import { loadMarket, normalizeBars } from '../backend/market.mjs';
import { createApp } from '../server/app.mjs';

test('MA and population BOLL only use the trailing window, MACD seeds from first close', () => {
  const bars = Array.from({length: 21}, (_, i) => ({close: i + 1}));
  const data = withIndicators(bars);
  assert.equal(data[3].ma5, null);
  assert.equal(data[4].ma5, 3);
  assert.equal(data[9].ma10, 5.5);
  assert.equal(data[18].boll, null);
  assert.deepEqual(data[20].boll, {middle: 11.5, upper: 23.0326, lower: -0.0326});
  assert.deepEqual(data[0].macd, {dif: 0, dea: 0, histogram: 0});
  assert.deepEqual(data[1].macd, {dif: 0.0798, dea: 0.016, histogram: 0.1276});
});

test('bad OHLC, reversed timestamps and repeated updates are normalized before computing', () => {
  const rows = [['202612141005', 9, 10, 10, 8, 200], ['202612141000', 8, 8, 9, 8, 50],
    ['202612141005', 9, 11, 11, 8, 300], ['202612141010', 11, 12, 10, 8, 1]];
  assert.deepEqual(normalizeBars(rows, '5m').map(r => [r.date, r.close]), [
    ['2026-12-14 10:00', 8], ['2026-12-14 10:05', 11],
  ]);
});

test('minute fallback selects only the latest session, with STAR volumes in lots and day OHLC', async () => {
  const fetcher = async url => {
    if (!url.includes('mkline')) return new Response('', {status: 503});
    assert.match(url, /sh688981,m1/);
    return Response.json({data: {sh688981: {qt: {sh688981: ['1', '中芯国际', '688981', '12', '10']},
      m1: [['202612111500', 9, 10, 10, 9, 100], ['202612140931', 10, 11, 11, 9, 400], ['202612140932', 11, 12, 12, 11, 250]],
    }}});
  };
  const result = await loadMarket('688981', '1m', fetcher);
  assert.equal(result.source, '腾讯财经');
  assert.equal(result.history.length, 2);
  assert.deepEqual([result.low, result.open, result.price, result.volume, result.changePercent], [9, 10, 12, 6.5, 20]);
});

test('A-share quote rejects unsupported periods and never substitutes a demo on upstream outage', async () => {
  const app = createApp({}, undefined, async () => new Response('', {status: 503}));
  const query = s => app(new Request('http://localhost/api/quote?symbol=' + s));
  assert.equal((await query('600519&period=3h')).status, 400);
  assert.equal((await query('999999')).status, 400);
  assert.equal((await query('600519')).status, 503);
});

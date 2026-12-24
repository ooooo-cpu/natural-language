import test from 'node:test';
import assert from 'node:assert/strict';
import { withIndicators } from '../backend/indicators.mjs';
import { scoreText } from '../backend/sentiment.mjs';
import { analyzeStock } from '../backend/analysis.mjs';
import { renderReport } from '../backend/report.mjs';
import { createApp } from '../server/app.mjs';

const times = ['02', '03', '04', '05', '06', '09', '10', '11', '12', '13', '16', '17', '18', '19', '20'];
const history = withIndicators(times.map((d, i) => ({ date: '2026-03-' + d, close: 10 + i, volume: 100 })));
const now = new Date('2026-03-20T09:00:00Z');
const market = { symbol: '600519', period: 'day', name: '测试', history, fetchedAt: now.toISOString(), source: '测试数据' };
const feed = items => ({ stock: {code: market.symbol}, items, sources: [], checkedAt: now.toISOString() });
const item = (date, title, kind = 'news') => ({ code: '600519', kind, publishedAt: '2026-03-' + date, title });
const analyze = (items, values = {}) => analyzeStock(feed(items), { ...market, ...values }, now);

test('NLP scores each event once, prioritizes headlines and handles negation and risk disclosures', () => {
  const result = scoreText({ title: '业绩预增', text: '净利润增长，股东减持。风险提示：债务违约。' });
  assert.deepEqual(result.evidence.map(hit => hit.points), [2, -1]);
  assert.equal(result.score, 100 / 3);
  assert.equal(scoreText({ title: '公司未增持，未发生重大诉讼，收盘涨幅5%' }).evidence.length, 0);
  assert.equal(scoreText({ title: '业绩不及预期，净利润同比下降' }).score, -100);
  assert.equal(scoreText({ title: '取消回购股份计划，但营收同比增加' }).evidence.length, 1);
});

test('Beijing close, date-only reports and weekends map to the first eligible completed daily bar', () => {
  const r = analyze([item('13T14:59:59', '中标'), item('13T15:00:00', '预亏'), item('13', '分红落地', 'notice'),
    item('13T00:00:00', '业绩向好', 'research'), item('14T09:00', '中标项目'), item('20T15:01', '增持'),
    item('20T20:00', '减持'), item('00', '未发布')]);
  assert.deepEqual(r.days.map(d => [d.date, d.items.length]), [['2026-03-16', 4], ['2026-03-13', 1]]);
  assert.equal(r.pending.length, 1);
  assert.equal(r.excluded.invalid, 2);
  const early = analyze([item('20T10:00', '订单落地')], { fetchedAt: '2026-03-20T06:59:59Z' });
  assert.equal(early.latest.date, '2026-03-19');
  assert.equal(early.pending.length, 1);
  assert.equal(early.score, null);
});

test('equal source weights, duplicate filtering, 50:50 fusion and five-session decay are reproducible', () => {
  const r = analyze([item('13T12:00', '减持'), item('20T11:00', '增持'), item('20T12:00', '增 持'),
    item('20T12:00', '预亏'), item('20T14:00', '中标', 'notice'), item('20T14:01', '股价上涨')]);
  assert.equal(r.matched, 4);
  assert.equal(r.excluded.duplicate, 1);
  assert.deepEqual(r.days.map(d => [d.text, d.score, d.combined, d.weight]), [[50, 100, 75, 1], [-100, 100, 0, 0.5]]);
  assert.equal(r.score, 50);
  assert.equal(r.text, 0);
  assert.equal(r.technical, 100);
});

test('incomplete signals and unrelated records do not silently contribute zero', () => {
  const r = analyze([item('04T09:00', '增持'), item('20T09:00', '收盘上涨'), { ...item('20T12:00', '减持'), code: '000001' }]);
  assert.equal(r.excluded.unrelated, 1);
  assert.equal(r.sessions, 0);
  assert.equal(r.score, null);
  assert.match(r.summary, /暂不计算/);
  assert.throws(() => analyze([], { source: 'mock' }), { status: 422 });
  assert.throws(() => analyze([], { period: '1m' }), { status: 422 });
  assert.throws(() => analyze([], { symbol: '000001' }), { status: 422 });
});

test('HTML escapes external text and limits source links to HTTPS', () => {
  const html = renderReport(analyze([{ ...item('20T11:00', '增持<script>alert(1)</script>'), url: 'javascript:alert(1)' }]));
  assert.doesNotMatch(html, /<script>|javascript:/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /逐步复算/);
});

test('analysis endpoints validate inputs and offer HTML and JSON based on one daily series', async () => {
  const fetcher = async url => {
    if (!url.includes('push2his')) return new Response('', {status: 503});
    return Response.json({data: {code: '600519', name: '测试', klines: history.map(b =>
      [b.date, b.close, b.close, b.close, b.close, b.volume].join(',')) }});
  };
  const app = createApp({}, async () => feed([item('20T11:00', '增持')]), fetcher);
  const get = suffix => app(new Request('http://localhost/api/analysis?symbol=' + suffix));
  assert.equal((await get('AAPL')).status, 400);
  assert.equal((await get('600519&format=pdf')).status, 400);
  const data = await (await get('600519')).json();
  assert.equal(data.score, 100);
  const result = await get('600519&format=download');
  assert.match(result.headers.get('Content-Disposition'), /attachment; filename="600519-2026-03-20.html"/);
  assert.match(await result.text(), /场内外综合分析/);
});

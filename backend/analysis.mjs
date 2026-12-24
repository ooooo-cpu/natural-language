import { scoreText } from './sentiment.mjs';

const WINDOW = 30;
const HALF_LIFE = 5;
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
export const sourceNames = { news: '财经新闻', notice: '公司公告', research: '券商研报' };
export const beijing = date => new Date(+new Date(date) + 8 * 3600000).toISOString().slice(0, 19);
export const signed = n => n == null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1);
export const direction = n => n == null ? '证据不足' : n >= 15 ? '偏正面' : n <= -15 ? '偏负面' : '中性';

function parsePublication(input) {
  if (typeof input !== 'string') return null;
  const match = /^(\d{4}-\d\d-\d\d)(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?)?$/.exec(input);
  if (!match) return null;
  const date = match[1];
  const time = match[2] ? [match[2], match[3], match[4] || '00'].join(':') : '00:00:00';
  const instant = date + 'T' + time;
  if (!Number.isFinite(Date.parse(instant + 'Z')) || new Date(instant + 'Z').toISOString().slice(0, 10) !== date) return null;
  return { date, time, instant, dateOnly: time === '00:00:00' };
}

function session(bars, index) {
  const bar = bars[index];
  const previous = bars[index - 1];
  const averageVolume = index >= 5 ? mean(bars.slice(index - 5, index).map(b => b.volume)) : null;
  const { date, close, ma5, ma10, macd, volume } = bar;
  const score = ma5 != null && ma10 != null && Number.isFinite(macd?.histogram)
    ? 50 * (Math.sign(ma5 - ma10) + Math.sign(macd.histogram)) : null;
  return {
    date, close, volume, ma5, ma10, histogram: macd?.histogram, score,
    change: previous?.close ? (close / previous.close - 1) * 100 : null,
    volumeRatio: averageVolume ? volume / averageVolume : null,
    age: bars.length - 1 - index, items: [],
  };
}

// Count each source category once per session, even if a story is widely syndicated.
function combine(day) {
  const groups = new Map();
  for (const item of day.items) {
    if (!item.evidence.length) continue;
    if (!groups.has(item.kind)) groups.set(item.kind, []);
    groups.get(item.kind).push(item.score);
  }
  const text = groups.size ? mean([...groups.values()].map(mean)) : null;
  const combined = text != null && day.score != null ? (text + day.score) / 2 : null;
  return { ...day, text, combined, weight: combined === null ? 0 : 2 ** (-day.age / HALF_LIFE) };
}

export function analyzeStock(feed, market, now = new Date()) {
  if (market.period !== 'day' || market.source === 'mock' || feed.stock?.code !== market.symbol) {
    throw Object.assign(new Error('需提供同一只 A 股的文本和真实日线。'), { status: 422 });
  }
  const cutoff = beijing(now);
  const fetched = market.fetchedAt ? beijing(market.fetchedAt) : cutoff;
  const bars = market.history.filter(b => b.date + 'T15:00:00' <= cutoff && b.date + 'T15:00:00' <= fetched);
  if (!bars.length) throw Object.assign(new Error('尚无已收盘的日线。'), { status: 422 });
  const sessions = bars.map((_, i) => session(bars, i));
  const window = sessions.slice(-WINDOW);
  const pending = [];
  const excluded = { invalid: 0, outside: 0, unrelated: 0, duplicate: 0 };
  const seen = new Set();
  for (const item of feed.items) {
    if (item.code !== market.symbol || !Object.hasOwn(sourceNames, item.kind)) {
      excluded.unrelated++;
      continue;
    }
    const pub = parsePublication(item.publishedAt);
    if (!pub || pub.instant > cutoff) {
      excluded.invalid++;
      continue;
    }
    if (pub.date < sessions[0].date) {
      excluded.outside++;
      continue;
    }
    const shift = pub.dateOnly || pub.time >= '15:00:00';
    const day = sessions.find(s => s.date > pub.date || (!shift && s.date === pub.date));
    if (day && day.date < window[0].date) {
      excluded.outside++;
      continue;
    }
    const key = [item.kind, pub.date, item.title.replace(/\s/g, '')].join('|');
    const excerpt = item.text?.length >= 60 ? item.kind + '|' + pub.date + '|' + item.text : null;
    if (seen.has(key) || (item.url && seen.has(item.url)) || (excerpt && seen.has(excerpt))) {
      excluded.duplicate++;
      continue;
    }
    seen.add(key);
    if (item.url) seen.add(item.url);
    if (excerpt) seen.add(excerpt);
    const record = { kind: item.kind, title: item.title, publisher: item.publisher, url: item.url,
      published: pub.dateOnly ? pub.date : pub.instant.replace('T', ' '),
      reason: pub.dateOnly ? '仅日期' : shift ? '收盘后' : day?.date === pub.date ? '当日' : '等待有效日线' };
    if (!day) {
      pending.push(record);
      continue;
    }
    if (!shift && day.date !== pub.date) record.reason = '当日无日线';
    day.items.push({ ...record, ...scoreText(item) });
  }

  const days = window.filter(d => d.items.length).map(combine).reverse();
  const paired = days.filter(d => d.weight);
  const total = paired.reduce((sum, d) => sum + d.weight, 0);
  const weighted = field => total ? paired.reduce((sum, d) => sum + d[field] * d.weight, 0) / total : null;
  const items = days.flatMap(d => d.items);
  const report = {
    symbol: market.symbol, name: market.name || feed.stock.name, generated: cutoff.replace('T', ' '),
    source: market.source, stale: Boolean(market.stale), feedChecked: feed.checkedAt, fetchedAt: market.fetchedAt,
    unavailable: (feed.sources || []).filter(s => !s.ok).map(s => s.label),
    start: window[0].date, length: window.length, latest: session(bars, bars.length - 1), days, pending, excluded,
    count: items.length, matched: items.filter(r => r.evidence.length).length, sessions: paired.length,
    text: weighted('text'), technical: weighted('score'), score: weighted('combined'),
    halfLife: HALF_LIFE, lastPair: paired[0]?.date ?? null,
  };
  report.summary = explain(report, paired);
  return report;
}

function explain(report, paired) {
  if (!paired.length) return '缺少同时具备可识别文本信号和完整技术指标的交易日，本期暂不计算综合指数。';
  const { text, technical, score } = report;
  const newest = paired[0];
  const parts = [
    '在有配对证据的 ' + paired.length + ' 个交易日中，文本得分为 ' + signed(text) +
      '，盘面得分为 ' + signed(technical) + '，综合指数为 ' + signed(score) + '（' + direction(score) + '）。',
  ];
  if (text * technical < 0) parts.push('两类信号方向相反，合并后部分抵消。');
  else if (text * technical > 0) parts.push('文本倾向和盘面信号方向一致。');
  else parts.push('至少一项得分为零，需结合逐日记录解读。');
  const events = [...new Set(newest.items.flatMap(item => item.evidence.map(hit => hit.event)))];
  const trend = newest.ma5 > newest.ma10 ? '高于' : newest.ma5 < newest.ma10 ? '低于' : '等于';
  const momentum = newest.histogram > 0 ? '为正' : newest.histogram < 0 ? '为负' : '为零';
  parts.push('最近一次配对在 ' + newest.date + '，识别到' + events.join('、') + '。当日 MA5 ' + trend +
    ' MA10，MACD 柱' + momentum + '，当日合成得分为 ' + signed(newest.combined) + '。');
  if (newest.age) parts.push('此后有 ' + newest.age + ' 个交易日没有新增可配对信号。');
  if (paired.length < 3) parts.push('配对日少于 3 天，个别报道对指数影响较大。');
  return parts.join('');
}

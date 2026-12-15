import { withIndicators } from './indicators.mjs';

const periods = { day: 101, '5m': 5, '1m': 1 };
const exchanges = { sh: '上交所', sz: '深交所', bj: '北交所' };
const price = value => Number(value.toFixed(2));
const invalid = () => Object.assign(new Error('未找到这只股票的行情，请核对代码或稍后再试。'), { status: 404 });

export function tickerFor(symbol) {
  if (/^(60[0135]|68[89])\d{3}$/.test(symbol)) return 'sh' + symbol;
  if (/^(00[0123]|30[01])\d{3}$/.test(symbol)) return 'sz' + symbol;
  if (/^(92\d|[48]\d\d)\d{3}$/.test(symbol)) return 'bj' + symbol;
  return null;
}

function formatTime(time) {
  return String(time).replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/, (_, y, m, d, h, min, sec) =>
    y + '-' + m + '-' + d + ' ' + h + ':' + min + (sec ? ':' + sec : ''));
}

export function normalizeBars(rows, period, divisor = 1) {
  const byTime = new Map();
  for (const row of rows) {
    const [time, open, close, high, low, volume] = row;
    const date = formatTime(time);
    const values = [open, close, high, low, volume];
    if (values.some(n => n == null || String(n).trim() === '' || !Number.isFinite(Number(n)))) continue;
    if (!(period === 'day' ? /^\d{4}-\d\d-\d\d$/ : /^\d{4}-\d\d-\d\d \d\d:\d\d$/).test(date)) continue;
    if (+low <= 0 || +low > Math.min(+open, +close) || +high < Math.max(+open, +close) || +volume < 0) continue;
    byTime.set(date, { date, open: +open, close: +close, high: +high, low: +low, volume: +volume / divisor });
  }
  return [...byTime.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function request(url, fetcher, encoding = 'utf-8') {
  const response = await fetcher(url, { signal: AbortSignal.timeout(5200),
    headers: { 'User-Agent': 'Mozilla/5.0', Referer: new URL(url).origin + '/' } });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return new TextDecoder(encoding).decode(await response.arrayBuffer());
}

async function eastmoney(ticker, period, fetcher) {
  const code = ticker.slice(2);
  const params = new URLSearchParams({
    secid: (ticker.startsWith('sh') ? '1.' : '0.') + code, fqt: 0, klt: periods[period],
    fields1: 'f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13',
    fields2: 'f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61', end: '20500101', lmt: 360,
  });
  const body = await request('https://push2his.eastmoney.com/api/qt/stock/kline/get?' + params, fetcher);
  const { data, rc } = JSON.parse(body);
  if (!data && rc === 0) throw invalid();
  if (data?.code !== code || !Array.isArray(data.klines)) throw new Error('行情响应异常');
  const bars = normalizeBars(data.klines.map(row => row.split(',')), period);
  if (!bars.length) throw invalid();
  return { name: data.name, bars, previousClose: +data.prePrice, source: '东方财富' };
}

// Tencent quotes and candles for the STAR Market use shares, other listings use lots.
const volumeDivisor = ticker => ticker.startsWith('sh68') ? 100 : 1;

async function tencent(ticker, period, fetcher) {
  const url = period === 'day'
    ? 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=' + ticker + ',day,,,360,'
    : 'https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=' + ticker + ',m' + periods[period] + ',,360';
  const json = JSON.parse(await request(url, fetcher));
  const record = json.data?.[ticker];
  const quote = record?.qt?.[ticker];
  const rows = record?.[period === 'day' ? 'day' : 'm' + periods[period]];
  if (!Array.isArray(rows) || quote?.[2] !== ticker.slice(2)) throw invalid();
  const bars = normalizeBars(rows, period, volumeDivisor(ticker));
  if (!bars.length) throw invalid();
  return { name: quote[1], bars, previousClose: +quote[4], source: '腾讯财经' };
}

async function quoteSnapshot(ticker, fetcher) {
  const text = await request('https://qt.gtimg.cn/q=' + ticker, fetcher, 'gbk');
  const parts = text.split('"')[1]?.split('~');
  if (parts?.[2] !== ticker.slice(2) || !/^\d{14}$/.test(parts[30])) return null;
  if (![3, 4, 5, 33, 34].every(i => Number.isFinite(+parts[i]) && +parts[i] > 0) ||
      !Number.isFinite(+parts[6]) || +parts[6] < 0) return null;
  return { name: parts[1], asOf: formatTime(parts[30]), price: +parts[3], previousClose: +parts[4], open: +parts[5],
    high: +parts[33], low: +parts[34], volume: +parts[6] / volumeDivisor(ticker), quoteSource: '腾讯财经' };
}

async function sina(ticker, period, fetcher) {
  const scale = period === 'day' ? 240 : periods[period];
  const params = new URLSearchParams({ symbol: ticker, scale, ma: 'no', datalen: 360 });
  const url = 'https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?' + params;
  const rows = JSON.parse(await request(url, fetcher));
  if (!Array.isArray(rows)) throw invalid();
  const bars = normalizeBars(rows.map(row =>
    [row.day.slice(0, 16), row.open, row.close, row.high, row.low, row.volume]), period, 100);
  if (!bars.length) throw invalid();
  return { bars, source: '新浪财经' };
}

async function history(ticker, period, fetcher) {
  // Tencent may return just one daily bar and no minutes for Beijing listings.
  const providers = ticker.startsWith('bj') ? [sina, eastmoney] : [eastmoney, tencent, sina];
  let unavailable = false;
  for (const provider of providers) {
    try {
      return await provider(ticker, period, fetcher);
    } catch (error) {
      if (error.status !== 404) unavailable = true;
    }
  }
  if (!unavailable) throw invalid();
  throw Object.assign(new Error('行情源暂时无法连接，请稍后重试。'), { status: 503 });
}

export async function loadMarket(symbol, period, fetcher = fetch) {
  const ticker = tickerFor(symbol);
  if (!ticker || !Object.hasOwn(periods, period)) {
    throw Object.assign(new Error('请使用六位 A 股代码，周期可选 day、5m 或 1m。'), { status: 400 });
  }
  const [series, snapshot] = await Promise.all([
    history(ticker, period, fetcher), quoteSnapshot(ticker, fetcher).catch(() => null),
  ]);
  const { bars, source } = series;
  const name = series.name || snapshot?.name || symbol;
  const last = bars.at(-1);
  const date = last.date.slice(0, 10);
  const today = bars.filter(b => b.date.startsWith(date));
  // Keep session statistics distinct from the last minute candle.
  const quote = snapshot && snapshot.asOf.slice(0, 10) >= date ? snapshot : {
    price: last.close, asOf: last.date, quoteSource: source,
    previousClose: series.previousClose > 0 ? series.previousClose :
      bars.at(-today.length - 1)?.close ?? null,
    open: today[0].open, high: Math.max(...today.map(b => b.high)), low: Math.min(...today.map(b => b.low)),
    volume: today.reduce((sum, b) => sum + b.volume, 0),
  };
  const change = quote.previousClose ? price(quote.price - quote.previousClose) : null;
  const historyBars = period === '1m' ? today : bars;
  return {
    symbol, name, company: name, exchange: exchanges[ticker.slice(0, 2)], currency: 'CNY', volumeUnit: '手',
    period, source, ...quote, change, changePercent: change === null ? null : price(change * 100 / quote.previousClose),
    fetchedAt: new Date().toISOString(), history: withIndicators(historyBars),
  };
}

const cache = new Map(), pending = new Map();
export async function marketQuote(symbol, period, fetcher) {
  const key = symbol + ':' + period;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.time < 15000) return cached.data;
  if (pending.has(key)) return pending.get(key);
  const result = loadMarket(symbol, period, fetcher).then(data => {
    cache.delete(key);
    cache.set(key, { data, time: Date.now() });
    if (cache.size > 80) cache.delete(cache.keys().next().value);
    return data;
  }).catch(error => {
    if (cached && error.status === 503 && Date.now() - cached.time < 86400000) return { ...cached.data, stale: true };
    throw error;
  }).finally(() => pending.delete(key));
  pending.set(key, result);
  return result;
}

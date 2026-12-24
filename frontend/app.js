import { searchFeed } from './feed.js';
import { loadAnalysis } from './analysis.js';
import { showChart, resetZoom, resizeChart } from './chart.js';

const $ = id => document.getElementById(id);
const input = $('feed-query');
const money = value => value == null ? '—' : value.toFixed(2);
const signed = value => (value > 0 ? '+' : '') + money(value);
const demos = ['AAPL', 'NVDA', 'MSFT', 'TSLA'];
let current, symbol, pending, generation = 0;
let period = 'day', days = 30;

function status(message = '', isError = false) {
  $('status').textContent = message;
  $('status').hidden = !message;
  $('status').classList.toggle('error', isError);
}

function render({ keepZoom = false } = {}) {
  const data = current;
  const demo = data.source === 'mock';
  $('quote').hidden = false;
  $('company-name').textContent = data.name;
  $('code').textContent = data.symbol;
  $('exchange').textContent = data.exchange;
  $('price').textContent = money(data.price);
  $('value').className = data.change > 0 ? 'rise' : data.change < 0 ? 'fall' : '';
  $('change').textContent = data.change === null ? '—' : signed(data.change);
  $('percent').textContent = data.changePercent === null ? '—' : signed(data.changePercent) + '%';
  for (const field of ['open', 'high', 'low']) {
    $(field).textContent = money(data[field]);
    $(field).className = !data.previousClose ? '' : data[field] > data.previousClose ? 'rise' : data[field] < data.previousClose ? 'fall' : '';
  }
  $('previous-close').textContent = money(data.previousClose);
  $('volume').textContent = data.volume.toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + (demo ? ' 股' : ' 手');
  $('amplitude').textContent = data.previousClose ? money((data.high - data.low) * 100 / data.previousClose) + '%' : '—';
  $('as-of').textContent = demo ? '美股模拟 · ' + data.asOf : data.asOf + ' 北京时间';
  $('periods').hidden = demo;
  $('demo-periods').hidden = !demo;
  $('indicators').hidden = demo;
  $('refresh').hidden = demo;
  $('source').textContent = demo ? '模拟收盘价 · 美元' :
    '报价 ' + data.quoteSource + ' · 图表 ' + data.source + ' · 不复权 · 元 / 手';
  for (const button of document.querySelectorAll('[data-period]')) {
    button.setAttribute('aria-pressed', String(period === button.dataset.period));
  }
  for (const button of document.querySelectorAll('[data-days]')) {
    button.setAttribute('aria-pressed', String(days === +button.dataset.days));
  }
  document.title = data.name + ' ' + data.symbol + ' · 行情簿';
  showChart(data, days, keepZoom);
}

async function loadQuote(nextPeriod, refresh = false) {
  if (!symbol) return;
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  $('refresh').disabled = true;
  if (!refresh) status('正在读取 ' + symbol + ' 行情…');
  try {
    const response = await fetch('/api/quote?' + new URLSearchParams({ symbol, period: nextPeriod }),
      { signal: controller.signal });
    const data = await response.json();
    if (pending !== controller) return;
    if (!response.ok) throw new Error(data.error || '查询失败，请重试。');
    current = data;
    period = nextPeriod;
    status(data.stale ? '行情源暂时不可用，正在显示上次成功获取的数据。' : '', data.stale);
    render({ keepZoom: refresh });
  } catch (error) {
    if (pending === controller) status(error.message + (current ? ' 已保留上次图表。' : ''), true);
  } finally {
    if (pending === controller) {
      $('refresh').disabled = false;
      pending = null;
    }
  }
}

async function search(value) {
  const query = value.normalize('NFKC').trim();
  if (!query) return;
  const id = ++generation;
  loadAnalysis();
  pending?.abort();
  pending = null;
  current = null;
  symbol = null;
  input.value = query;
  $('quote').hidden = true;
  const demo = demos.includes(query.toUpperCase());
  $('feed').hidden = demo;
  $('feed-link').hidden = demo;
  document.title = query + ' · 行情簿';
  const url = new URL(location.href);
  url.searchParams.set('q', query);
  url.hash = '';
  history.replaceState(null, '', url);
  window.scrollTo(0, 0);
  const feed = searchFeed(demo ? '' : query);
  status('正在匹配股票…');
  // Code searches can start immediately, independently of the news archive.
  if (/^\d{6}$/.test(query) || demo) symbol = query.toUpperCase();
  else {
    const stock = await feed;
    if (generation !== id) return;
    symbol = stock?.code;
  }
  for (const button of document.querySelectorAll('[data-query]')) {
    button.setAttribute('aria-pressed', String(button.dataset.query === (symbol || query)));
  }
  if (symbol) loadQuote(demo ? 'day' : period);
  else status();
  if (symbol && !demo) loadAnalysis(symbol, query);
}

$('feed-form').onsubmit = event => { event.preventDefault(); search(input.value); };
for (const btn of document.querySelectorAll('[data-query]')) btn.onclick = () => search(btn.dataset.query);
for (const btn of document.querySelectorAll('[data-period]')) btn.onclick = () => loadQuote(btn.dataset.period);
for (const btn of document.querySelectorAll('[data-days]')) {
  btn.onclick = () => { days = +btn.dataset.days; render(); };
}
$('indicators').onchange = () => render({ keepZoom: true });
$('refresh').onclick = () => {
  loadQuote(period, true);
  if (!$('analysis').hidden) loadAnalysis(symbol, new URL(location.href).searchParams.get('q'));
};
$('reset').onclick = resetZoom;
$('expand').onclick = async () => {
  const panel = $('chart-panel');
  if (document.fullscreenElement) await document.exitFullscreen();
  else if (panel.requestFullscreen) await panel.requestFullscreen();
  else panel.classList.toggle('expanded');
  resizeChart();
};
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? '退出全屏' : '全屏图表';
  $('expand').title = label;
  $('expand').setAttribute('aria-label', label);
  resizeChart();
});

function refreshDuringSession() {
  if (document.hidden || pending || !current || current.source === 'mock') return;
  const beijing = new Date(Date.now() + 8 * 3600000);
  const clock = beijing.getUTCHours() * 100 + beijing.getUTCMinutes();
  if (beijing.getUTCDay() % 6 && ((clock >= 925 && clock <= 1131) || (clock >= 1300 && clock <= 1502))) {
    loadQuote(period, true);
  }
}
setInterval(refreshDuringSession, 30000);
document.addEventListener('visibilitychange', refreshDuringSession);
search(new URL(location.href).searchParams.get('q')?.trim().slice(0, 48) || '600519');

const $ = id => document.getElementById(id);
const signed = value => value == null ? '—' : (value > 0 ? '+' : '') + value.toFixed(1);
let active;

function renderScores(report) {
  $('analysis-scores').replaceChildren();
  for (const [label, value] of [['综合指数', report.score], ['文本', report.text], ['盘面', report.technical]]) {
    const row = document.createElement('div');
    const name = document.createElement('dt');
    const score = document.createElement('dd');
    const track = document.createElement('span');
    const fill = document.createElement('i');
    name.textContent = label;
    score.textContent = signed(value);
    score.className = value > 0 ? 'rise' : value < 0 ? 'fall' : '';
    fill.style.width = Math.abs(value) / 2 + '%';
    fill.style.left = 50 + Math.min(0, value) / 2 + '%';
    track.setAttribute('aria-hidden', 'true');
    track.append(fill);
    score.prepend(track);
    row.append(name, score);
    $('analysis-scores').append(row);
  }
}

function renderAnalysis(r, path) {
  $('analysis-title').textContent = '场内外综合分析 · ' + r.name;
  const coverage = [r.start + ' 至 ' + r.latest.date, r.count + ' 条文本', r.matched + ' 条命中',
    r.sessions + ' 个配对日'];
  if (r.pending.length) coverage.push(r.pending.length + ' 条待收盘');
  if (r.stale) coverage.push('使用缓存行情');
  if (r.unavailable.length) coverage.push(r.unavailable.join('、') + '未更新');
  $('analysis-status').textContent = coverage.join(' · ');
  renderScores(r);
  $('analysis-summary').textContent = r.summary;
  $('analysis-days').replaceChildren();
  for (const day of r.days) {
    const row = document.createElement('tr');
    const events = new Set(day.items.flatMap(item => item.evidence.map(e => e.event)));
    for (const value of [day.date, [...events].join('、') || '未命中', signed(day.text), signed(day.score), signed(day.combined)]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    $('analysis-days').append(row);
  }
  $('analysis-detail').hidden = !r.days.length;
  $('analysis-detail').open = false;
  $('report-view').href = path + '&format=html';
  $('report-download').href = path + '&format=download';
  $('analysis-body').hidden = false;
}

export async function loadAnalysis(symbol, query) {
  active?.abort();
  $('analysis').hidden = $('analysis-link').hidden = !symbol;
  if (!symbol) return;
  active = new AbortController();
  const { signal } = active;
  const path = '/api/analysis?' + new URLSearchParams({ symbol, q: query });
  $('analysis-body').hidden = $('analysis-retry').hidden = true;
  $('analysis-retry').onclick = () => loadAnalysis(symbol, query);
  $('analysis-title').textContent = '场内外综合分析 · ' + symbol;
  $('analysis-status').textContent = '正在按交易日匹配消息与盘面指标…';
  try {
    const response = await fetch(path, { signal });
    const result = await response.json();
    if (signal.aborted) return;
    if (!response.ok) throw new Error(result.error || '分析暂不可用。');
    renderAnalysis(result, path);
  } catch (error) {
    if (signal.aborted) return;
    $('analysis-status').textContent = error.message;
    $('analysis-retry').hidden = false;
  }
}

const $ = id => document.getElementById(id);
const up = '#d84649', down = '#059677', neutral = '#82929d';
const blue = '#306ad5', gold = '#c07a13', violet = '#8961ca';
const decimal = n => n == null ? '—' : n.toFixed(2);
const volume = n => n >= 10000 ? +(n / 10000).toFixed(2) + '万' : +n.toFixed(2);
const color = value => value > 0 ? up : value < 0 ? down : neutral;
const area = $('chart');
let chart, historyBars, settings, zoom, initialZoom, pointer;

function updateLegend(index) {
  const bar = historyBars[index];
  if (!bar) return;
  pointer = index;
  const values = [[bar.date]];
  if (settings.demo) values.push(['收盘 ' + decimal(bar.close)]);
  else {
    if (settings.ma) values.push(['MA5 ' + decimal(bar.ma5), blue], ['MA10 ' + decimal(bar.ma10), gold]);
    if (settings.boll) values.push(['BOLL(20,2)', violet], ['上 ' + decimal(bar.boll?.upper)],
      ['中 ' + decimal(bar.boll?.middle)], ['下 ' + decimal(bar.boll?.lower)]);
  }
  const nodes = values.map(([label, ink]) => {
    const span = document.createElement('span');
    span.textContent = label;
    if (ink) span.style.color = ink;
    return span;
  });
  $('legend').replaceChildren(...nodes);
}

function showRange() {
  const last = historyBars.length - 1;
  const from = Math.round(zoom.start * last / 100);
  const to = Math.round(zoom.end * last / 100);
  $('range-label').textContent = historyBars[from].date + ' — ' + historyBars[to].date;
}

function tip(params) {
  const b = historyBars[params[0]?.dataIndex];
  if (!b) return '';
  const rows = settings.demo ? [['收盘', decimal(b.close)]] : [
    ['开盘', decimal(b.open)], ['收盘', decimal(b.close)], ['最高', decimal(b.high)],
    ['最低', decimal(b.low)], ['成交量', b.volume.toLocaleString('zh-CN') + ' 手'],
  ];
  if (settings.macd) rows.push(['DIF', b.macd.dif], ['DEA', b.macd.dea], ['MACD', b.macd.histogram]);
  return '<strong>' + b.date + '</strong>' + rows.map(([k, v]) =>
    '<div class="tip-row"><span>' + k + '</span><b>' + v + '</b></div>').join('');
}

function initChart() {
  chart = window.echarts.init(area);
  new ResizeObserver(resizeChart).observe(area);
  chart.on('datazoom', () => {
    const { start, end } = chart.getOption().dataZoom[0];
    zoom = { start, end };
    showRange();
  });
  chart.on('updateAxisPointer', event => {
    const index = event.axesInfo?.find(a => a.axisDim === 'x')?.value;
    if (Number.isInteger(index) && index !== pointer) updateLegend(index);
  });
  chart.on('globalout', () => updateLegend(historyBars.length - 1));
  area.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const last = historyBars.length - 1;
    const next = Math.min(Math.round(zoom.end * last / 100), Math.max(Math.round(zoom.start * last / 100),
      pointer + (e.key === 'ArrowLeft' ? -1 : 1)));
    updateLegend(next);
    chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: next });
  });
}

export function resizeChart() {
  if (chart && area.clientWidth) chart.resize();
}

export function resetZoom() {
  chart.dispatchAction({ type: 'dataZoom', ...initialZoom });
  updateLegend(historyBars.length - 1);
}

export function showChart(data, days, keepZoom) {
  const demo = data.source === 'mock', minute = data.period === '1m';
  settings = { demo, ma: !demo && $('ma').checked, boll: !demo && $('boll').checked, macd: !demo && $('macd').checked };
  historyBars = demo ? data.history.slice(-days) : data.history;
  const bars = historyBars;
  const n = bars.length;
  const visible = data.period === '5m' ? 96 : 90;
  initialZoom = { start: demo || minute || n <= visible ? 0 : (n - visible) * 100 / (n - 1), end: 100 };
  if (!keepZoom || !zoom) zoom = initialZoom;
  area.setAttribute('aria-label', data.name + (demo ? '模拟收盘价' : minute ? '分时走势与成交量' : 'K 线与成交量') + '，使用左右键逐条查看');
  updateLegend(n - 1);
  showRange();
  if (!chart) initChart();
  resizeChart();

  const pane = (top, height) => ({ left: 12, right: 74, top, height, outerBoundsMode: 'none' });
  const grids = [pane('2%', demo ? '81%' : settings.macd ? '44%' : '62%')];
  if (!demo) grids.push(pane(settings.macd ? '52%' : '70%', '13%'));
  if (settings.macd) grids.push(pane('71%', '12%'));
  const indices = grids.map((_, i) => i);
  const xAxis = indices.map(i => ({
    type: 'category', gridIndex: i, data: bars.map(b => b.date), boundaryGap: true,
    axisTick: { show: false }, axisLine: { lineStyle: { color: '#dde6eb' } },
    axisLabel: { show: i === indices.at(-1), hideOverlap: true, color: '#687988',
      formatter: text => minute ? text.slice(11) : text.slice(5) },
    axisPointer: { show: true, label: { show: i === indices.at(-1) } },
  }));
  const yAxis = indices.map(i => ({
    type: 'value', gridIndex: i, position: 'right', scale: i !== 1, splitNumber: i ? 2 : 5,
    min: i === 1 ? 0 : undefined, minInterval: !i ? 0.01 : undefined,
    axisLabel: { color: '#687988', hideOverlap: true, formatter: i === 1 ? volume : i === 0 ? decimal : undefined },
    splitLine: { lineStyle: { color: '#e8edf1', type: i ? 'solid' : 'dashed' } },
    axisPointer: { label: { precision: i === 1 ? 0 : 2 } },
  }));

  const line = (name, value, ink, index = 0, dashed = false) => ({
    type: 'line', name, data: bars.map(value), xAxisIndex: index, yAxisIndex: index,
    showSymbol: false, lineStyle: { color: ink, width: 1.5, type: dashed ? 'dashed' : 'solid' }, color: ink,
  });
  const series = [];
  if (minute || demo) {
    series.push({ ...line('价格', b => b.close, '#176bbf'),
      areaStyle: { color: '#3886db', opacity: 0.08 }, z: 4 });
  } else {
    series.push({ name: 'K线', type: 'candlestick', barMaxWidth: 16,
      data: bars.map(b => [b.open, b.close, b.low, b.high]),
      itemStyle: { color: up, color0: down, borderColor: up, borderColor0: down, borderColorDoji: neutral } });
  }

  if (settings.ma) series.push(line('MA5', b => b.ma5, blue), line('MA10', b => b.ma10, gold));
  if (settings.boll) series.push(line('上轨', b => b.boll?.upper, violet, 0, true),
    line('中轨', b => b.boll?.middle, violet), line('下轨', b => b.boll?.lower, violet, 0, true));
  if (!demo) {
    series.push({ name: '成交量', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 16,
      data: bars.map(b => ({ value: b.volume, itemStyle: { color: color(b.close - b.open), opacity: 0.84 } })) });
  }
  if (settings.macd) {
    series.push({ name: 'MACD', type: 'bar', xAxisIndex: 2, yAxisIndex: 2, barMaxWidth: 5,
      data: bars.map(b => ({ value: b.macd.histogram, itemStyle: { color: color(b.macd.histogram) } })) },
      line('DIF', b => b.macd.dif, blue, 2), line('DEA', b => b.macd.dea, gold, 2));
  }
  const label = (text, top, left = 12, fill = '#556778') => ({
    type: 'text', top, left, silent: true, style: { text, fill, font: '12px Inter, Microsoft YaHei, sans-serif' },
  });
  const graphic = demo ? [] : [label('成交量（手）', settings.macd ? '48%' : '66%')];
  if (settings.macd) graphic.push(label('MACD (12, 26, 9)', '67%'), label('DIF', '67%', 126, blue), label('DEA', '67%', 158, gold));
  chart.setOption({
    animation: false, grid: grids, xAxis, yAxis, series, graphic,
    tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'cross' }, transitionDuration: 0,
      formatter: tip, textStyle: { fontSize: 12 }, backgroundColor: '#fff', borderColor: '#cfdce4' },
    axisPointer: { link: [{ xAxisIndex: 'all' }], label: { backgroundColor: '#27423d' } },
    dataZoom: [
      { type: 'inside', xAxisIndex: indices, ...zoom, minValueSpan: Math.min(7, n - 1), zoomOnMouseWheel: 'ctrl' },
      { type: 'slider', xAxisIndex: indices, ...zoom, minValueSpan: Math.min(7, n - 1), height: 22,
        left: 12, right: 74, bottom: 6, showDetail: false, brushSelect: false,
        borderColor: '#dce5e5', fillerColor: '#217e6426', handleStyle: { color: '#fff', borderColor: '#267058' } },
    ],
  }, true);
}

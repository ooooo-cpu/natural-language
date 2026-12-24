import { beijing, direction, signed, sourceNames } from './analysis.mjs';

const html = value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const fixed = (n, digits = 2) => n == null ? '—' : n.toFixed(digits);
const colour = n => n > 0 ? 'positive' : n < 0 ? 'negative' : '';
const score = n => `<b class="${colour(n)}">${signed(n)}</b>`;
const sourceLink = item => {
  const title = html(item.title);
  return /^https:\/\//i.test(item.url) ? `<a href="${html(item.url)}" target="_blank" rel="noopener noreferrer">${title}</a>` : title;
};

function example(day) {
  if (!day) return '';
  const groups = Object.keys(sourceNames).map(kind => {
    const members = day.items.filter(i => i.kind === kind && i.evidence.length);
    if (!members.length) return null;
    const average = members.reduce((total, i) => total + i.score, 0) / members.length;
    return sourceNames[kind] + ' ' + signed(average) + ' 分';
  }).filter(Boolean);
  return `<aside><strong>逐步复算 · ${day.date}</strong><p>${groups.join('、')}，按类别等权得到文本分 ${signed(day.text)}。
  当日 MA5 为 ${fixed(day.ma5, 4)}，MA10 为 ${fixed(day.ma10, 4)}，MACD 柱为 ${fixed(day.histogram, 4)}，盘面分为 ${signed(day.score)}。
  二者等权得 ${signed(day.combined)} 分。距截止日 ${day.age} 个交易日，时间权重为 ${fixed(day.weight, 4)}。</p></aside>`;
}

function largestContribution(paired, total) {
  if (paired.length < 2) return '';
  const impact = day => day.combined * day.weight / total;
  const strongest = paired.reduce((best, d) => Math.abs(impact(d)) > Math.abs(impact(best)) ? d : best);
  if (!impact(strongest)) return '';
  const events = new Set(strongest.items.flatMap(i => i.evidence.map(e => e.event)));
  return `<p>对总分影响最大的是 <strong>${strongest.date}</strong>。当日文本涉及${[...events].join('、')}，
    文本分为 ${signed(strongest.text)}，盘面分为 ${signed(strongest.score)}，合成得分为 ${signed(strongest.combined)}。
    该日权重占 ${fixed(strongest.weight / total * 100)}%，对综合指数的贡献为 <strong>${signed(impact(strongest))} 分</strong>。</p>`;
}

function eventList(day) {
  const rows = day.items.map(item => {
    const evidence = item.evidence.map(hit =>
      `<span class="hit">${hit.event} · ${hit.section}「${html(hit.phrase)}」${hit.points > 0 ? '+' : ''}${hit.points}</span>`
    ).join(' ');
    return `<li><div class="event"><strong>${sourceLink(item)}</strong>${item.evidence.length ? score(item.score) : '未命中'}</div>
      <div class="meta">${html(item.published)} · ${item.reason} · ${sourceNames[item.kind]} · ${html(item.publisher)}</div>
      ${evidence ? '<div class="hits">' + evidence + '</div>' : ''}</li>`;
  }).join('');
  return `<section id="d-${day.date}"><h3>${day.date} <small>收盘 ${fixed(day.close)} 元 · 当日合成 ${score(day.combined)}</small></h3><ul>${rows}</ul></section>`;
}

export function renderReport(r) {
  const latest = r.latest;
  const title = html(r.name) + '（' + r.symbol + '）';
  const paired = r.days.filter(d => d.weight);
  const total = paired.reduce((sum, d) => sum + d.weight, 0);
  const selected = paired.find(d => new Set(d.items.filter(i => i.evidence.length).map(i => i.kind)).size > 1) || paired[0];
  const coverage = Object.entries(sourceNames).map(([kind, name]) =>
    name + ' ' + r.days.flatMap(d => d.items).filter(i => i.kind === kind).length + ' 条').join('、');
  const data = r.days.map(d => `<tr>
    <td><a href="#d-${d.date}">${d.date}</a></td><td>${d.items.length}</td><td>${score(d.text)}</td>
    <td>${fixed(d.close)}</td><td>${fixed(d.change)}%</td><td>${fixed(d.volumeRatio)}</td>
    <td>${fixed(d.ma5)}</td><td>${fixed(d.ma10)}</td><td>${fixed(d.histogram, 4)}</td>
    <td>${score(d.score)}</td><td>${score(d.combined)}</td><td>${d.weight ? fixed(d.weight / total * 100, 2) + '%' : '—'}</td></tr>`).join('');
  const pending = r.pending.map(i => `<li>${html(i.published)} · ${sourceLink(i)}</li>`).join('');
  const contributions = paired.map(d => `<li>${d.date}　${signed(d.combined)} 分 × ${fixed(d.weight / total * 100)}% ＝ ${signed(d.combined * d.weight / total)} 分</li>`).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · 场内外综合分析</title><link rel="icon" href="data:,">
<style>
*{box-sizing:border-box}body{margin:0;background:#f3f6f6;color:#18352f;font:16px/1.8 "Microsoft YaHei","PingFang SC",sans-serif}
main{max-width:1120px;margin:24px auto;background:white;padding:clamp(20px,4vw,56px);border-top:6px solid #166650}
h1,h2,h3,p,ul{margin:0}h1{font-size:clamp(24px,3vw,35px);line-height:1.4;margin:12px 0}
h2{font-size:21px;margin:32px 0 12px}h3{font-size:18px;margin-top:20px;padding:8px 0;border-bottom:1px solid #d4e1df}
h1,h2,h3,section,aside{break-after:avoid}p{margin:8px 0}li,aside,tr,.summary{break-inside:avoid}
a{color:#12654f;text-underline-offset:3px}small,.meta{font-size:13px;color:#556d68;font-weight:400}
.summary{display:flex;gap:16px;margin:24px 0;flex-wrap:wrap;background:#eef6f3;padding:20px}
.summary div{flex:1;min-width:120px}.summary b{display:block;font:600 28px/1.5 monospace}
.positive{color:#bb3741}.negative{color:#08715c}
aside{background:#f4f7f6;padding:15px 20px;border-left:3px solid #397563;margin:20px 0}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;text-align:right;white-space:nowrap;font-size:13px;font-variant-numeric:tabular-nums}
th,td{padding:10px 6px;border-bottom:1px solid #dce6e4}th{background:#edf4f1}
ul{list-style:none;padding:0}li{padding:10px 0;border-bottom:1px solid #e7eeed}
.event{display:flex;align-items:baseline;justify-content:space-between;gap:16px;font-size:14px;overflow-wrap:anywhere}
.event b{white-space:nowrap}.event strong{flex:1}.hits{margin-top:4px}.hit{display:inline-block;background:#edf3f2;font-size:13px;margin:3px 0;padding:1px 6px}
footer{margin-top:30px;border-top:1px solid #cedbd8;padding-top:16px}
@media(max-width:600px){main{margin:0 auto;padding:18px}h1 span{display:block}.summary{display:grid;grid-template-columns:1fr 1fr;padding:14px;gap:12px}
.summary div{min-width:0;font-size:14px}.summary div:first-child{grid-column:1/-1;border-bottom:1px solid #cedbd8;padding-bottom:8px}
.summary b{font-size:23px}.summary div:first-child b{font-size:30px}h3 small{display:block}p{font-size:15px}.meta p{font-size:13px}}
@media print{body{font-size:11pt;background:white}main{margin:0;padding:0}table{font-size:8pt}td,th{padding:4px 2px}.scroll{overflow:visible}a{text-decoration:none}h3,h2{break-after:avoid}}
</style></head><body><main>
<div class="meta">行情簿　／　场内外综合分析　·　北京时间 ${r.generated} 生成</div>
<h1>${title} <span>场内外综合分析</span></h1>
<div class="meta">${r.start} 至 ${latest.date} · ${r.length} 个已收盘交易日 · ${coverage}</div>
<div class="summary"><div>综合指数 · ${direction(r.score)}${score(r.score)}</div><div>配对日文本${score(r.text)}</div><div>配对日盘面${score(r.technical)}</div></div>
<p>${html(r.summary)}</p>
${largestContribution(paired, total)}
<p>截至 ${latest.date}，收盘价为 ${fixed(latest.close)} 元，较上一交易日收盘变动 ${fixed(latest.change)}%，
成交量为 ${latest.volume.toLocaleString('zh-CN')} 手。MA5 为 ${fixed(latest.ma5)}，MA10 为 ${fixed(latest.ma10)}，MACD 柱为 ${fixed(latest.histogram, 4)}。
这一日的盘面分为 ${score(latest.score)}。</p>
${r.stale ? '<p>行情源暂时不可用，本报告使用上次成功获取的缓存。</p>' : ''}
${r.unavailable.length ? '<p>本次未能更新' + html(r.unavailable.join('、')) + '，这些来源仅使用已有归档。</p>' : ''}
<h2>事件与盘面如何对应</h2>
<p>窗口内共 ${r.count} 条文本，${r.matched} 条命中事件规则。下表按归属交易日列出有文本的日期。点击日期可以查看原始报道和触发评分的词组。</p>
<div class="scroll" tabindex="0" role="region" aria-label="逐日指标，可横向滚动"><table><thead><tr><th>交易日</th><th>篇数</th><th>文本</th><th>收盘/元</th><th>变动</th><th>量倍数</th><th>MA5</th><th>MA10</th><th>MACD 柱</th><th>盘面</th><th>合成</th><th>占比</th></tr></thead>
<tbody>${data}</tbody></table></div>
<p class="meta">变动为相邻不复权收盘价之差除以前收，可能包含除权除息影响。量倍数为当日成交量除以前 5 日均量。两者仅作对照。破折号表示数据不足或该日未参与合成。</p>
<h2>融合逻辑与复算</h2>
<p><strong>时间对齐。</strong>以北京时间 15:00 为界。盘前和盘中消息归入当日，15:00 起以及仅有日期或零点占位的消息，归入严格晚于发布日期的首根日线。无交易日线时顺延。仅纳入最近 30 个已收盘交易日。</p>
<p><strong>文本打分。</strong>对清洗后的标题、正文节选匹配中文金融事件词组。过滤否定表达与文末风险提示，同一事件类别每篇只记一次，标题优先。标题正负各记 ±2，正文各记 ±1。单篇分为 100 × 净分 ÷ 所有命中分值的绝对值之和。无命中不计分。先在同日同类来源内平均，再对有命中的来源类别等权平均，减少集中转载的影响。</p>
<p><strong>盘面打分。</strong>MA5 高于、等于或低于 MA10 分别记 +50、0、−50。MACD 柱为正、零或负再记 +50、0、−50。MACD 柱为 2 × (DIF − DEA)，参数为 12、26、9。两项相加得到盘面分。</p>
<p><strong>合成指数。</strong>只取同时有文本分和盘面分的日期，两项各占 50%。距截止日 d 个交易日的权重为 2<sup>−d/${r.halfLife}</sup>，按全部配对日的权重之和归一。指数范围为 −100 到 +100，≥ +15 为偏正面，≤ −15 为偏负面，其余为中性。中间结果用原始精度计算，展示值四舍五入。</p>
${example(selected)}
${contributions ? '<h3>各日对总分的贡献</h3><ul>' + contributions + '</ul><p>加权合计 <strong>' + signed(r.score) + ' 分</strong>。</p>' : ''}
<h2>逐条证据</h2>${r.days.map(eventList).join('')}
${pending ? '<h2>等待后续收盘的消息</h2><p>以下消息尚未匹配到已收盘日线，未计入本期。</p><ul>' + pending + '</ul>' : ''}
<footer class="meta">
<p>数据来源为东方财富检索归档及${html(r.source)}日线。日线读取于 ${beijing(r.fetchedAt).replace('T',' ')}，资讯检查于 ${beijing(r.feedChecked).replace('T',' ')}。<a href="https://one.sse.com.cn/onething/gptz/">交易时段参考</a></p>
<p>另有 ${r.excluded.outside} 条超出窗口、${r.excluded.invalid} 条时间无效或尚未发布、${r.excluded.unrelated} 条不匹配、${r.excluded.duplicate} 条重复记录被剔除。归档只覆盖检索到的样本。词典可能遗漏否定语境及多公司报道中的指向。权重与阈值为规则设定，未用未来收益校准。本报告是按公开日期回顾同期表现，不能据此推断消息引起了涨跌或将指数解读为上涨概率。</p>
</footer></main></body></html>`;
}

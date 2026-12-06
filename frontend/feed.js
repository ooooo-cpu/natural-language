const byId = id => document.getElementById(id);
const input = byId('feed-query');
const list = byId('feed-list');
const tabs = byId('feed-tabs');
let latest, filter = '', active;
const formatCheck = time => new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false });
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function render() {
  const { sources, items } = latest;
  tabs.replaceChildren();
  const types = [{ kind: '', label: '全部' }, ...sources];
  for (const source of types) {
    const n = source.kind ? items.filter(i => i.kind === source.kind).length : items.length;
    const btn = el('button', source.label + ' · ' + n + (source.ok === false ? '（来源未响应）' : ''));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(filter === source.kind));
    btn.onclick = () => { filter = source.kind; render(); tabs.querySelector('[aria-pressed="true"]').focus(); };
    tabs.append(btn);
  }
  list.replaceChildren();
  for (const item of items.filter(i => !filter || i.kind === filter)) {
    const article = el('article', '', 'feed-item');
    const src = sources.find(s => s.kind === item.kind);
    const meta = el('p', [src.label, item.publisher, item.publishedAt.replace('T', ' ').slice(0, 16), item.textType].filter(Boolean).join(' · '), 'feed-meta');
    const heading = el('h3');
    const link = el('a', item.title);
    link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
    heading.append(link);
    article.append(meta, heading, el('p', item.text.length > 170 ? item.text.slice(0, 170) + '…' : item.text));
    const detail = el('details'), columns = el('div', '', 'compare');
    detail.append(el('summary', '对照原始文本与清洗结果'));
    for (const [label, title, body] of [['原始文本', item.rawTitle, item.rawText], ['清洗后文本', item.title, item.text]]) {
      const section = el('section');
      section.append(el('strong', label), el('pre', [title, body].filter(Boolean).join('\n\n')));
      columns.append(section);
    }
    detail.append(columns, el('p', '采集时间（北京时间） ' + formatCheck(item.fetchedAt), 'feed-meta'));
    article.append(detail); list.append(article);
  }
  if (!list.children.length) list.append(el('p', '当前范围内无已归档记录。'));
}

async function search(value) {
  const query = value.trim();
  if (!query) return;
  input.value = query; active?.abort();
  const controller = new AbortController(); active = controller;
  tabs.replaceChildren(); list.replaceChildren();
  byId('feed-heading').textContent = query;
  byId('feed-status').textContent = '正在查询新闻、公告和研报…';
  try {
    const response = await fetch('/api/feed?q=' + encodeURIComponent(query), { signal: controller.signal });
    const data = await response.json();
    if (active !== controller) return;
    if (!response.ok) throw new Error(data.error || '采集失败，请重试。');
    latest = data; filter = '';
    byId('feed-heading').textContent = data.stock ? [data.stock.name, data.stock.code].filter(Boolean).join(' · ') : query;
    const successes = data.sources.filter(s => s.ok).length;
    byId('feed-status').textContent = '已归档 ' + data.items.length + ' 条 · 上次检查 ' + formatCheck(data.checkedAt) +
      '（北京） · ' + successes + '/3 个来源响应' + (data.cached ? ' · 缓存结果' : '') +
      (successes < 3 ? ' · 未响应来源保留历史记录' : '') + ' · 按发布时间排序';
    render();
  } catch (e) {
    if (active === controller) byId('feed-status').textContent = e.message || '查询失败，请重试。';
  }
}
byId('feed-form').addEventListener('submit', e => { e.preventDefault(); search(input.value); });
document.querySelectorAll('[data-query]').forEach(btn => btn.onclick = () => search(btn.dataset.query));
document.querySelector('a[href="#quotes-section"]').onclick = () => { byId('quotes-section').open = true; };
search(new URL(location.href).searchParams.get('q')?.slice(0, 48) || '600519');

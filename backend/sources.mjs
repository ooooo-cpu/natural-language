import { EnvHttpProxyAgent, fetch } from 'undici';

const dispatcher = new EnvHttpProxyAgent();
export const marketFetch = (url, options) => fetch(url, { ...options, dispatcher });
const LIMIT = 5;
const searchEndpoint = 'https://search-api-web.eastmoney.com/search/jsonp';
export const sources = { news: '财经新闻', notice: '公司公告', research: '券商研报' };
export const aShare = /^(?:60[0135]|68[89]|00[0123]|30[01]|92\d|[48]\d\d)\d{3}$/;

async function read(url, params = {}, referer = 'https://data.eastmoney.com/') {
  const endpoint = new URL(url);
  endpoint.search = new URLSearchParams(params);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(endpoint, { dispatcher, headers: { 'User-Agent': 'Mozilla/5.0', Referer: referer },
        signal: AbortSignal.timeout(4300) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = await res.text();
      if (!body.trim()) throw new Error('来源返回空响应');
      return body;
    } catch (err) {
      if (attempt) throw err;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
}

async function search(kind, keyword, count = LIMIT) {
  const options = { client: 'web', preTag: '<em>', postTag: '</em>', pageIndex: 1, pageSize: count };
  if (kind === 'cmsArticleWebOld') Object.assign(options, { searchScope: 'default', sort: 'default' });
  const param = { uid: '', keyword, type: [kind], client: 'web', clientType: 'web', clientVersion: 'curr', param: { [kind]: options } };
  const text = await read(searchEndpoint, { cb: 'feed', param: JSON.stringify(param) }, 'https://so.eastmoney.com/');
  const wrapped = /^feed\(([\s\S]+)\);?$/.exec(text.trim());
  const data = JSON.parse(wrapped ? wrapped[1] : text);
  const rows = data.result?.[kind];
  if (data.code !== 0 || !Array.isArray(rows)) throw new Error('检索接口未返回列表');
  return rows;
}

export async function resolveStock(query) {
  const json = JSON.parse(await read('https://searchapi.eastmoney.com/api/suggest/get', {
    input: query, type: 14, count: 8, token: 'D43BF722C8E33BDC906FB84D85E326E8',
  }));
  const row = json.QuotationCodeTable?.Data?.find(r => r.Classify === 'AStock' && (r.Code === query || r.Name === query));
  return row ? { code: row.Code, name: row.Name } : null;
}

async function news({ query, stock }) {
  const rows = await search('cmsArticleWebOld', stock?.name || query);
  return rows.filter(r => /^\d+$/.test(r.code)).map(r => ({
    sourceId: r.code, rawTitle: r.title, rawText: r.content, publisher: r.mediaName,
    date: r.date, url: 'https://finance.eastmoney.com/a/' + r.code + '.html', textType: '新闻摘要',
  }));
}

async function notice({ query, stock }) {
  let list;
  if (stock) {
    const json = JSON.parse(await read('https://np-anotice-stock.eastmoney.com/api/security/ann', {
      sr: -1, page_size: LIMIT, page_index: 1, stock_list: stock.code, ann_type: 'A', client_source: 'web',
    }));
    list = json.data.list.filter(r => r.codes.some(c => c.stock_code === stock.code)).map(r => ({
      sourceId: r.art_code, rawTitle: r.title, date: r.notice_date, publisher: stock.name || r.codes.find(c => c.stock_code === stock.code).short_name,
      code: stock.code, rawText: '',
    }));
  } else {
    const rows = await search('noticeWeb', query, 50);
    list = rows.map(r => ({ sourceId: r.code, rawTitle: r.title, date: r.date, publisher: r.securityFullName,
      code: r.url?.match(/\/detail\/(\d{6})\//)?.[1], rawText: r.content })).filter(r => aShare.test(r.code));
  }
  return Promise.all(list.filter(r => /^AN\d+$/.test(r.sourceId)).slice(0, LIMIT).map(async r => {
    r.url = 'https://data.eastmoney.com/notices/detail/' + r.code + '/' + r.sourceId + '.html';
    try {
      const detail = JSON.parse(await read('https://np-cnotice-stock.eastmoney.com/api/content/ann',
        { art_code: r.sourceId, page_index: 1, client_source: 'web' }));
      if (detail.data?.notice_content) return { ...r, rawText: detail.data.notice_content.slice(0, 1800), textType: '公告正文节选' };
    } catch { /* Retain the authentic list excerpt when the detail page is unavailable. */ }
    return { ...r, textType: r.rawText ? '公告检索摘要' : '仅公告标题' };
  }));
}

async function research({ query, stock }) {
  let list;
  if (stock) {
    const json = JSON.parse(await read('https://reportapi.eastmoney.com/report/list', {
      code: stock.code, qType: 0, pageNo: 1, pageSize: LIMIT, beginTime: '2000-01-01',
      endTime: new Date(Date.now() + 86400000).toISOString().slice(0, 10), industryCode: '*',
    }));
    list = json.data.filter(r => r.stockCode === stock.code).map(r => ({
      sourceId: r.infoCode, rawTitle: r.title, date: r.publishDate, publisher: r.orgSName, code: r.stockCode, rawText: '',
    }));
  } else {
    list = (await search('researchReport', query)).map(r => ({
      sourceId: r.code, rawTitle: r.title, date: r.date, publisher: r.source, rawText: r.content,
    }));
  }
  return Promise.all(list.filter(r => /^AP\d+$/.test(r.sourceId)).slice(0, LIMIT).map(async r => {
    r.url = 'https://data.eastmoney.com/report/info/' + r.sourceId + '.html';
    try {
      const page = await read(r.url);
      const content = page.match(/<div\b[^>]*id=["']ctx-content["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]?.trim();
      if (content) return { ...r, rawText: content.slice(0, 2200), textType: '研报正文节选' };
    } catch { /* List titles and publisher remain available. */ }
    return { ...r, textType: r.rawText ? '研报检索摘要' : '仅研报标题' };
  }));
}

export const collectors = { news, notice, research };

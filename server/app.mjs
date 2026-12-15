import { quoteApi } from '../backend/quotes.mjs';

export const assetTypes = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/chart.js': ['chart.js', 'text/javascript; charset=utf-8'],
  '/feed.js': ['feed.js', 'text/javascript; charset=utf-8'],
  '/echarts.min.js': ['../node_modules/echarts/dist/echarts.min.js', 'text/javascript; charset=utf-8'],
};

export function createApp(assets, collect, fetcher) {
  return function handleRequest(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/health' && collect && request.method === 'GET') {
      return Response.json({status: 'ok', source: 'market', quoteSource: 'eastmoney/tencent/sina', quoteVersion: 2, feedVersion: 1,
        archive: typeof process !== 'undefined' && process.env.DATABASE_URL ? 'postgres' : 'filesystem'});
    }
    if (url.pathname === '/api/feed') {
      if (request.method !== 'GET') return Response.json({ error: '请使用 GET 请求。' }, { status: 405, headers: { Allow: 'GET' } });
      const q = (url.searchParams.get('q') || '').normalize('NFKC').trim().replace(/\s+/g, ' ');
      if (!q || q.length > 48 || /[\u0000-\u001f]/.test(q)) return Response.json({ error: '请输入 1 至 48 个字符的股票代码或关键词。' }, { status: 400 });
      if (!collect) return Response.json({ error: '当前运行环境未连接采集存储，请使用 Node 服务。' }, { status: 503 });
      return collect(q).then(result => Response.json(result, { headers: { 'Cache-Control': 'no-store' } })).catch(err => {
        console.error('Feed:', err.message);
        return Response.json({ error: err.status ? err.message : '存储服务暂不可用，请稍后再试。' }, { status: err.status || 503 });
      });
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return quoteApi(request, url, fetcher);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
    }
    if (!Object.hasOwn(assetTypes, url.pathname)) {
      return new Response('Not found', { status: 404 });
    }
    const [filename, contentType] = assetTypes[url.pathname];
    return new Response(request.method === 'HEAD' ? null : assets[filename], {
      headers: { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff',
        'Cache-Control': url.pathname === '/echarts.min.js' ? 'public, max-age=86400' : 'no-cache' },
    });
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, mergeRecords, records } from '../backend/archive.mjs';
import { createApp } from '../server/app.mjs';

test('HTML, entities and width normalization preserve the source excerpt', () => {
  const [r] = records('news', [{ rawTitle: '<em>股票</em>', rawText: 'Ａ&nbsp;股\n  <b>回购</b><script>noise()</script>', url: 'https://example.com', date: '2026-12-01' }], {code:'600519'}, '2026-12-02');
  assert.equal(r.text, 'A 股 回购');
  assert.equal(r.title, '股票');
  assert.equal(r.code, '600519');
  assert.match(r.rawText, /<script>/);
  assert.equal(clean(null), '');
});

test('repeated fetches and syndicated URLs do not multiply archived records', () => {
  const r = {url: 'https://example.com/1', kind: 'news', publisher: '日报', publishedAt: '2026-12-01', title: '测试', text: 'new'};
  const other = {...r, publisher:'另一报', url:'https://example.com/3', publishedAt:'2026-12-02'};
  assert.deepEqual(mergeRecords([r, {...r,url:'https://example.com/2'}],[{...r,text:'old'},other]), [other,r]);
});

test('input validation, method and upstream error status', async () => {
  const handle = createApp({}, async () => { throw Object.assign(new Error('unavailable'), {status:503}); });
  const request = (path, method='GET') => handle(new Request('https://example.com' + path, { method }));
  assert.equal((await request('/api/feed?q=')).status, 400);
  assert.equal((await request('/api/feed?q=600519','POST')).status, 405);
  assert.equal((await request('/api/feed?q=600519')).status, 503);
  assert.equal((await request('/api/quote?symbol=AAPL')).status, 200);
});

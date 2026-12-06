import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import pg from 'pg';
import { convert } from 'html-to-text';
import { collectors, resolveStock, sources, aShare } from './sources.mjs';

export function clean(value = '') {
  return convert(String(value ?? ''), { wordwrap: false, selectors: [
    { selector: 'a', options: { ignoreHref: true } }, { selector: 'img', format: 'skip' },
  ] }).normalize('NFKC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/gu, ' ').trim();
}

export function records(kind, rows, stock, at) {
  return rows.map(row => ({
    ...row, rawTitle: row.rawTitle || '', rawText: row.rawText || '', kind, code: row.code || stock?.code || null,
    title: clean(row.rawTitle), text: clean(row.rawText), publisher: clean(row.publisher),
    publishedAt: String(row.date || '').slice(0, 19).replace(' ', 'T'), fetchedAt: at,
  })).filter(r => r.title && r.url);
}

export function mergeRecords(fresh, previous = []) {
  const urls = new Set(), titles = new Set();
  return [...fresh, ...previous].filter(r => {
    // Scope title matching by source, publisher and day: two issuers can use the same headline.
    const titleKey = [r.kind, r.publisher, r.publishedAt.slice(0, 10), r.title.replace(/\s/g, '').toLowerCase()].join('|');
    const duplicate = urls.has(r.url) || titles.has(titleKey);
    urls.add(r.url);
    titles.add(titleKey);
    return !duplicate;
  }).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 150);
}

const directory = resolve(process.env.DATA_DIR || 'data');
const pool = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000 }) : null;
let init;
function ensureTable() {
  return init ??= pool.query('CREATE TABLE IF NOT EXISTS offmarket_search (query text PRIMARY KEY, snapshot jsonb NOT NULL)')
    .catch(error => { init = undefined; throw error; });
}
const fileFor = q => join(directory, createHash('sha256').update(q).digest('hex') + '.json');
async function load(q) {
  if (pool) {
    await ensureTable();
    const { rows } = await pool.query('SELECT snapshot FROM offmarket_search WHERE query=$1', [q]);
    return rows[0]?.snapshot;
  }
  try { return JSON.parse(await readFile(fileFor(q), 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
}
async function save(q, value) {
  if (pool) {
    await pool.query('INSERT INTO offmarket_search VALUES ($1,$2) ON CONFLICT (query) DO UPDATE SET snapshot=excluded.snapshot', [q, JSON.stringify(value)]);
  } else {
    await mkdir(directory, { recursive: true });
    const tmp = fileFor(q) + '.' + randomUUID() + '.tmp';
    await writeFile(tmp, JSON.stringify(value));
    await rename(tmp, fileFor(q));
  }
}

const running = new Map();
const ttl = 10 * 60000;
export async function collect(query) {
  if (running.has(query)) return running.get(query);
  if (running.size >= 4) throw Object.assign(new Error('采集繁忙，请稍后再试。'), { status: 429 });
  const promise = update(query).finally(() => running.delete(query));
  running.set(query, promise);
  return promise;
}

async function update(query) {
  let prior = await load(query);
  if (prior && Date.now() - Date.parse(prior.checkedAt) < (prior.sources.every(s => s.ok) ? ttl : 60000)) {
    return { ...prior, cached: true };
  }
  // A checked-in capture allows the selected stock to be inspected during an upstream outage.
  if (!prior && ['贵州茅台', '600519'].includes(query)) {
    try { prior = JSON.parse(await readFile(new URL('../examples/600519.json', import.meta.url), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  const stock = await resolveStock(query).catch(() => null) || prior?.stock ||
    (aShare.test(query) ? { code: query, name: '' } : null);
  const at = new Date().toISOString();
  const batches = await Promise.all(Object.entries(collectors).map(async ([kind, fn]) => {
    try {
      const items = records(kind, await fn({ stock, query }), stock, at);
      return { kind, ok: true, items, count: items.length };
    } catch (err) {
      console.warn('Upstream failed:', kind, err.message);
      return { kind, ok: false, items: [], count: 0 };
    }
  }));
  const snapshot = { query, stock, checkedAt: at, sources: batches.map(({ kind, ok, count }) =>
    ({ kind, label: sources[kind], ok, count })), items: mergeRecords(batches.flatMap(b => b.items), prior?.items) };
  if (!prior && batches.every(b => !b.ok)) throw Object.assign(new Error('三个来源暂不可用，请稍后重试。'), { status: 503 });
  await save(query, snapshot);
  return { ...snapshot, cached: false };
}

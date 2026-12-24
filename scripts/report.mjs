import { mkdir, writeFile } from 'node:fs/promises';
import { collect } from '../backend/archive.mjs';
import { marketFetch } from '../backend/sources.mjs';
import { marketQuote, tickerFor } from '../backend/market.mjs';
import { analyzeStock } from '../backend/analysis.mjs';
import { renderReport } from '../backend/report.mjs';

const symbol = process.argv[2] || '600519';
if (!tickerFor(symbol)) throw new Error('请提供六位 A 股代码。');
const [feed, market] = await Promise.all([collect(symbol), marketQuote(symbol, 'day', marketFetch)]);
const report = analyzeStock(feed, market);
if (!report.sessions) throw new Error('没有可配对的数据，保留原报告。');
const directory = new URL('../frontend/reports/', import.meta.url);
await mkdir(directory, { recursive: true });
await writeFile(new URL(symbol + '.html', directory), renderReport(report), 'utf8');
console.log('frontend/reports/' + symbol + '.html', report.name, report.generated);
console.log(report.count, '条文本，命中', report.matched, '条。', report.summary);
for (const day of report.days) console.log(day.date, day.items.map(i => i.title + ' ' + i.evidence.map(e => e.phrase).join('/')));

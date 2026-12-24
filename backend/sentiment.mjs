// A rule fires at most once per document. Long boilerplate should not outvote a headline.
const lexicon = [
  ['业绩向好', 1, /扭亏(?:为盈)?|预增|业绩(?:向好|稳健向上|增速转正)|(?:利润|盈利|净利)[^,。;!?]{0,15}?(?:增长|上升|提升|增加|转正|改善|企稳|\+\d+\.?\d*%)/gu],
  ['业绩承压', -1, /预亏|预减|首亏|由盈转亏|亏损扩大|(?:利润|盈利|净利)[^,。;!?]{0,15}?(?:下滑|下降|减少|下跌|回落|承压|-\d+\.?\d*%)/gu],
  ['营收增长', 1, /(?:营收|营业总?收入|销售额)[^,。;!?]{0,16}?(?:增长|增加|上升|\+\d+\.?\d*%)/gu],
  ['营收下降', -1, /(?:营收|营业总?收入|销售额)[^,。;!?]{0,16}?(?:下滑|下降|减少|回落|-\d+\.?\d*%)/gu],
  ['现金分红', 1, /现金分红|每股派现|派发现金红利|现金红利|分红落地|权益分派实施/gu],
  ['回购股份', 1, /(?:拟|实施|首次|集中竞价)回购|回购(?:公司)?股份/gu],
  ['增持', 1, /增持(?![”"']?评级)/gu],
  ['减持', -1, /减持(?![”"']?评级)/gu],
  ['订单落地', 1, /中标|签订重大合同|订单落地/gu],
  ['积极预期', 1, /超(?:市场)?预期|强推|看好|上调评级|上调目标价|维持[“"']?(?:买入|增持)/gu],
  ['预期走弱', -1, /(?:低于|不及)(?:市场)?预期|下调评级|下调目标价|下调盈利预测|维持[“"']?减持/gu],
  ['风险事件', -1, /立案调查|行政处罚|债务违约|退市风险警示|重大诉讼|暂停上市|被执行人/gu],
];

const negation = /(?:未(?:有|曾|能|发生|出现|发现|实施|计划|进行)?|不(?:存在|会|再|拟|计划|涉及)?|无|并非|否认|取消|终止|暂无|没有|避免|尚未)(?:任何|进一步|被|相关|发生|进行|实施|拟|股份|股票|股东|的|重大|大幅|明显){0,3}$/u;

// Plain price commentary is excluded to avoid counting the same move on both sides.
export function scoreText({ title = '', text = '' }) {
  const hits = new Map();
  for (const [section, content, weight] of [['标题', title, 2], ['正文', text, 1]]) {
    const clean = content.normalize('NFKC').replace(/\s/g, '');
    const body = section === '正文' ? clean.split(/(?:风险提示|风险因素):/u)[0] : clean;
    const clauses = body.split(/[。;!?]|但(?:是)?|然而|不过/u);
    for (const [event, polarity, pattern] of lexicon) {
      if (hits.has(event)) continue;
      for (const clause of clauses) {
        for (const match of clause.matchAll(pattern)) {
          const before = clause.slice(0, match.index);
          const after = clause.slice(match.index + match[0].length);
          if (negation.test(before) || /(?:没有|并未|未能|并非|未|不会|不再|不增长|不下降)/u.test(match[0]) ||
              /^(?:计划)?(?:终止|取消|未实施|不及预期|的风险)/u.test(after)) continue;
          hits.set(event, { event, section, phrase: match[0], points: polarity * weight });
          break;
        }
        if (hits.has(event)) break;
      }
    }
  }
  const evidence = [...hits.values()];
  const points = evidence.reduce((sum, hit) => sum + hit.points, 0);
  const total = evidence.reduce((sum, hit) => sum + Math.abs(hit.points), 0);
  return { score: total ? 100 * points / total : 0, evidence };
}

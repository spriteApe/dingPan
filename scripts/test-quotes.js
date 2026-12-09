/* 行情链路回归测试：验证各品类接口取数与字段解析 */
const { fetchQuotes, searchCodes, probeCode } = require('../dist/main/quotes.js');

const CODES = [
  ['sh600519', 'A股'], ['sh000001', '沪深指数'], ['sz399006', '深市指数'],
  ['hk00700', '港股'], ['gb_aapl', '美股'], ['gb_tsla', '美股'],
  ['int_nasdaq', '美股指数'], ['int_dji', '美股指数'], ['int_sp500', '美股指数'],
  ['hf_nq', '外盘期货'], ['hf_es', '外盘期货'], ['hf_gc', '外盘期货'], ['hf_cl', '外盘期货'],
  ['nf_rb0', '国内期货'], ['nf_au0', '国内期货'],
  ['znb_kospi', '全球指数'], ['znb_kosdaq', '全球指数'], ['znb_ukx', '全球指数'],
  ['kr005930', '韩股'], ['kr000660', '韩股']
];

(async () => {
  console.log('=== 行情抓取 ===');
  const quotes = await fetchQuotes(CODES.map((c) => c[0]));
  let fail = 0;
  for (const q of quotes) {
    const label = CODES.find((c) => c[0] === q.code)?.[1] || '';
    const flag = q.ok ? '  ' : '!!';
    if (!q.ok) fail++;
    console.log(
      `${flag} ${q.code.padEnd(12)} ${label.padEnd(10)} ${String(q.price).padStart(11)} ` +
      `${String(q.changePct).padStart(8)}% ${q.source.padEnd(7)} ${q.name}`
    );
  }

  console.log('\n=== 搜索联想 ===');
  for (const kw of ['中国平安', '茅台', '三星', '腾讯']) {
    const hits = await searchCodes(kw);
    console.log(`"${kw}" -> ${hits.length} 条: ${hits.slice(0, 3).map((h) => `${h.name}(${h.code})`).join(', ')}`);
    if (!hits.length) fail++;
  }

  console.log('\n=== 探测单个代码 ===');
  for (const c of ['sh600519', 'hf_cl', 'kr005930', 'sh999999']) {
    const p = await probeCode(c);
    console.log(`${c} -> ok=${p.ok} name=${p.name || '-'}`);
    if (c !== 'sh999999' && !p.ok) fail++;
  }

  console.log(`\n失败项: ${fail}`);
  process.exit(fail > 0 ? 1 : 0);
})();

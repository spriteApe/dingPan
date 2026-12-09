/* 输入规范化测试：验证各种用户输入能否正确映射为行情接口代码 */
const { normalizeInput, marketOf } = require('../dist/shared/codes.js');

const cases = [
  // [输入, 期望代码, 期望品类]
  ['600519', 'sh600519', 'cn'],
  ['000001', 'sz000001', 'cn'],
  ['430047', 'bj430047', 'cn'],
  ['sh600519', 'sh600519', 'cn'],
  ['sz399006', 'sz399006', 'cn'],
  ['hk00700', 'hk00700', 'hk'],
  ['700', 'hk00700', 'hk'],
  ['AAPL', 'gb_aapl', 'us'],
  ['aapl', 'gb_aapl', 'us'],
  ['TSLA', 'gb_tsla', 'us'],
  ['kr005930', 'kr005930', 'kr'],
  ['nasdaq', 'int_nasdaq', 'idx'],
  ['道琼斯', null, null],
  ['dji', 'int_dji', 'idx'],
  ['sp500', 'int_sp500', 'idx'],
  ['KOSPI', 'znb_kospi', 'idx'],
  ['UKX', 'znb_ukx', 'idx'],
  ['CL', 'hf_cl', 'hf'],
  ['hf_CL', 'hf_cl', 'hf'],
  ['hf_NQ', 'hf_nq', 'hf'],
  ['GC', 'hf_gc', 'hf'],
  ['RB0', 'nf_rb0', 'nf'],
  ['nf_RB0', 'nf_rb0', 'nf'],
  ['RB2601', 'nf_rb2601', 'nf'],
  ['AU0', 'nf_au0', 'nf'],
  ['usIXIC', 'int_nasdaq', 'idx'],
  ['usAAPL', 'gb_aapl', 'us'],
  ['', null, null],
  ['!!!', null, null]
];

let pass = 0;
let fail = 0;
for (const [input, wantCode, wantMarket] of cases) {
  const r = normalizeInput(input);
  const gotCode = r ? r.code : null;
  const gotMarket = r ? r.market : null;
  const ok = gotCode === wantCode && gotMarket === wantMarket;
  if (ok) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL  "${input}" -> ${gotCode}/${gotMarket}  (期望 ${wantCode}/${wantMarket})`);
  }
}
console.log(`\n输入规范化: ${pass} 通过, ${fail} 失败`);

// 校验所有默认自选都能被正确归一化
const { defaultConfig } = require('../dist/shared/types.js');
const d = defaultConfig();
let wfail = 0;
for (const w of d.watchlist) {
  const r = normalizeInput(w.code);
  if (!r || r.code !== w.code) {
    wfail++;
    console.log(`FAIL 默认自选 ${w.code} -> ${r ? r.code : 'null'}`);
  }
}
console.log(`默认自选归一化: ${d.watchlist.length - wfail}/${d.watchlist.length} 通过`);
process.exit(fail + wfail > 0 ? 1 : 0);

import type { Quote } from './types';
import { krName } from './kr-names';

/**
 * 行情解析器。
 *
 * 所有字段下标均来自对真实接口返回的实测，务必对照注释修改：
 *
 * 新浪 A股  hq_str_sh600519="名称,今开,昨收,现价,最高,最低,买一,卖一,成交量,成交额,...,日期,时间,.."
 *                              [0] [1] [2] [3] [4] [5]
 * 新浪 港股  hq_str_hk00700="英文名,中文名,今开,昨收,最高,最低,现价,涨跌,涨跌幅,..."
 *                                          [2] [3] [4] [5] [6] [7] [8]
 * 新浪 美股  hq_str_gb_aapl="名称,现价,涨跌幅,时间,涨跌额,..."
 *                                [1] [2]  [3] [4]
 * 新浪 指数  hq_str_int_nasdaq="名称,现价,涨跌额,涨跌幅"
 *                                     [1] [2]   [3]
 * 新浪 外盘  hq_str_hf_CL="现价,,买价,卖价,最高,最低,时间,昨收,开盘,...名称"
 *                             [0]        [4] [5] [6] [7] [8]      [13]
 * 新浪 国内  hq_str_nf_RB0="名称,时间,今开,最高,最低,?,买价,卖价,现价,结算,昨结,买量,卖量,持仓,成交量,交易所,品种简称,日期,..."
 *                                [0] [1] [2] [3] [4]      [5] [6] [7] [8] [9] [10]       [15] [16]
 * 新浪 全球  hq_str_znb_KOSPI="名称,现价,涨跌额,涨跌幅,...,时间,开盘,昨收,最高,最低"
 *                                     [1] [2]   [3]
 * 腾讯 通用  v_sh600519="市场~名称~代码~现价~昨收~今开~...~时间(30)~涨跌(31)~涨跌幅(32)~最高~最低~..."
 * 腾讯 韩股  v_kr005930="市场~英文名~代码~现价~昨收~今开~...~时间(30)~涨跌(31)~涨跌幅(32)~最高~最低~..."
 */

function num(v: string | undefined): number | null {
  if (v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 去掉多余精度，避免 0.30000000000000004 之类的浮点噪音 */
function round(v: number | null, digits = 4): number | null {
  if (v === null) return null;
  const p = Math.pow(10, digits);
  return Math.round(v * p) / p;
}

/**
 * 解析 "var hq_str_xxx=\"...\";" 形式的新浪返回。
 * 键统一转小写：接口对期货等品种保留大写（如 hf_NQ），而调用方按小写归一化。
 */
export function splitSina(body: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const re = /var hq_str_([a-zA-Z0-9_]+)="([^"]*)";?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const [, code, payload] = m;
    map.set(code.toLowerCase(), payload.length ? payload.split(',') : []);
  }
  return map;
}

/** 解析腾讯 "v_xxx=\"...\";" 返回，键同样统一小写 */
export function splitTencent(body: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const re = /v_([a-zA-Z0-9_]+)="([^"]*)";?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const [, code, payload] = m;
    map.set(code.toLowerCase(), payload.length ? payload.split('~') : []);
  }
  return map;
}

/** 腾讯通用字段（A股/港股/美股/期货/指数/韩股 均适用） */
function parseTencent(code: string, f: string[], source: 'sina' | 'tencent' = 'tencent'): Quote | null {
  if (!f || f.length < 5) return null;
  const name = (f[1] || '').trim();
  const price = num(f[3]);
  if (price === null) return null;

  let change = num(f[31]);
  let changePct = num(f[32]);
  const prevClose = num(f[4]);

  // 部分品种（如国内期货、外盘期货）没有 31/32 字段，用昨收自行计算
  if (change === null && prevClose !== null && prevClose !== 0) {
    change = price - prevClose;
  }
  if (changePct === null && prevClose !== null && prevClose !== 0) {
    changePct = ((price - prevClose) / prevClose) * 100;
  }

  return {
    code,
    name: krName(code) || name || code,
    price: round(price),
    change: round(change),
    changePct: round(changePct, 2),
    time: f[30] || null,
    source,
    ok: true
  };
}

/** 解析新浪单条 */
export function parseSina(code: string, f: string[]): Quote | null {
  if (!f || f.length === 0) return null;

  // A股：sh600519 / sz000001 / bj430047
  if (/^(sh|sz|bj)\d{6}$/.test(code)) {
    if (f.length < 4) return null;
    const name = (f[0] || '').trim();
    const price = num(f[3]);
    const prevClose = num(f[2]);
    if (price === null || price === 0) return null;
    let change = prevClose !== null ? price - prevClose : null;
    let changePct = prevClose && prevClose !== 0 ? ((price - prevClose) / prevClose) * 100 : null;
    return {
      code, name: name || code, price: round(price),
      change: round(change), changePct: round(changePct, 2),
      time: f[30] && f[31] ? `${f[30]} ${f[31]}` : null,
      source: 'sina', ok: true
    };
  }

  // 港股
  if (/^hk\d{5}$/.test(code)) {
    if (f.length < 9) return null;
    const price = num(f[6]);
    if (price === null) return null;
    return {
      code, name: (f[1] || f[0] || code).trim(), price: round(price),
      change: round(num(f[7])), changePct: round(num(f[8]), 2),
      time: f[17] && f[18] ? `${f[17]} ${f[18]}` : null,
      source: 'sina', ok: true
    };
  }

  // 美股个股：gb_aapl
  if (/^gb_/.test(code)) {
    if (f.length < 5) return null;
    const price = num(f[1]);
    if (price === null) return null;
    return {
      code, name: (f[0] || code).trim(), price: round(price),
      change: round(num(f[4])), changePct: round(num(f[2]), 2),
      time: f[3] || null,
      source: 'sina', ok: true
    };
  }

  // 美股指数：int_nasdaq / int_dji / int_sp500
  if (/^int_/.test(code)) {
    if (f.length < 4) return null;
    const price = num(f[1]);
    if (price === null) return null;
    return {
      code, name: (f[0] || code).trim(), price: round(price),
      change: round(num(f[2])), changePct: round(num(f[3]), 2),
      time: null, source: 'sina', ok: true
    };
  }

  // 全球指数：znb_KOSPI
  if (/^znb_/.test(code)) {
    if (f.length < 4) return null;
    const price = num(f[1]);
    if (price === null) return null;
    const t = f[7] && f[6] ? `${f[6]} ${f[7]}` : f[4] || null;
    return {
      code, name: (f[0] || code).trim(), price: round(price),
      change: round(num(f[2])), changePct: round(num(f[3]), 2),
      time: t, source: 'sina', ok: true
    };
  }

  // 外盘期货：hf_CL
  if (/^hf_/.test(code)) {
    if (f.length < 8) return null;
    const price = num(f[0]);
    if (price === null || price === 0) return null;
    const prevClose = num(f[7]);
    const change = prevClose !== null ? price - prevClose : null;
    const changePct = prevClose && prevClose !== 0 ? ((price - prevClose) / prevClose) * 100 : null;
    return {
      code, name: (f[13] || code).trim(), price: round(price),
      change: round(change), changePct: round(changePct, 2),
      time: f[6] && f[12] ? `${f[12]} ${f[6]}` : null,
      source: 'sina', ok: true
    };
  }

  // 国内期货：nf_RB0 —— 现价[8]、昨结[10]
  if (/^nf_/.test(code)) {
    if (f.length < 11) return null;
    const name = (f[0] || code).trim();
    const price = num(f[8]);
    const prevSettle = num(f[10]);
    if (price === null || price === 0) return null;
    const change = prevSettle !== null ? price - prevSettle : null;
    const changePct = prevSettle && prevSettle !== 0 ? ((price - prevSettle) / prevSettle) * 100 : null;
    const hhmmss = f[1] || '';
    const time = hhmmss.length === 6
      ? `${hhmmss.slice(0, 2)}:${hhmmss.slice(2, 4)}:${hhmmss.slice(4, 6)}`
      : hhmmss || null;
    return {
      code, name, price: round(price),
      change: round(change), changePct: round(changePct, 2),
      time, source: 'sina', ok: true
    };
  }

  return null;
}

/** 统一入口：根据代码决定解析器 */
export function parseQuote(code: string, fields: string[], source: 'sina' | 'tencent'): Quote | null {
  if (source === 'tencent') return parseTencent(code, fields);
  return parseSina(code, fields);
}

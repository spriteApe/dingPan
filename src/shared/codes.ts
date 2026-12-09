import type { Market } from './types';

/**
 * 代码规范化。
 *
 * 规范化后的代码直接用于行情接口（新浪 hq.sinajs.cn / 腾讯 qt.gtimg.cn），
 * 各市场的前缀规则依据实测接口行为：
 *  - A股：sh600519 / sz000001 / bj430047
 *  - 港股：hk00700
 *  - 美股：gb_aapl（新浪） / usAAPL（腾讯）
 *  - 韩股：kr005930（仅腾讯有数据）
 *  - 国内期货：nf_RB0（连续合约）、nf_RB2601（具体合约）
 *  - 外盘期货：hf_CL / hf_GC / hf_NQ
 *  - 指数：int_nasdaq / int_dji / int_sp500 / znb_KOSPI / znb_KOSDAQ / znb_UKX
 */

/** 外盘期货常用品种（代码 -> 中文名，仅用于提示与展示） */
export const HF_FUTURES: Record<string, string> = {
  CL: '纽约原油',
  GC: '纽约黄金',
  SI: '纽约白银',
  HG: '纽约铜',
  NG: '纽约天然气',
  NQ: '纳斯达克指数期货',
  ES: '标普500指数期货',
  YM: '道琼斯指数期货',
  ZB: '美债期货',
  CHA50CFD: '富时A50',
  CT: '纽约棉花',
  SB: '纽约原糖',
  KC: '咖啡',
  ZC: '玉米',
  ZS: '大豆',
  ZW: '小麦'
};

/** 国内期货交易所代码（用于拼接具体合约，如 RB2601 -> nf_RB2601） */
const NF_EXCHANGE_PREFIX = ['RB', 'HC', 'I', 'J', 'JM', 'CU', 'AL', 'ZN', 'PB', 'NI', 'SN', 'AU', 'AG',
  'FU', 'BU', 'RU', 'SP', 'SR', 'CF', 'TA', 'MA', 'FG', 'SA', 'M', 'Y', 'P', 'C', 'A', 'B', 'JM',
  'IF', 'IH', 'IC', 'IM', 'TS', 'TF', 'T', 'TL', 'SC', 'NR', 'LU', 'PP', 'L', 'V', 'EG', 'PF', 'PK'];

/** 美股指数（新浪 int_ 系列与腾讯 us 系列） */
export const US_INDEX: Record<string, { sina: string; tencent: string; name: string }> = {
  nasdaq: { sina: 'int_nasdaq', tencent: 'usIXIC', name: '纳斯达克' },
  dji: { sina: 'int_dji', tencent: 'usDJI', name: '道琼斯' },
  sp500: { sina: 'int_sp500', tencent: 'usINX', name: '标普500' }
};

/** 全球指数（新浪 znb_ 系列） */
export const GLOBAL_INDEX: Record<string, string> = {
  KOSPI: '韩国综合指数',
  KOSDAQ: '韩国创业板指数',
  UKX: '英国富时100',
  DAX: '德国DAX',
  CAC: '法国CAC40',
  NKX: '日经225',
  HSI: '恒生指数',
  SENSEX: '印度SENSEX'
};

export interface NormalizeResult {
  code: string;
  market: Market;
}

/** 判断是否为已规范化的代码 */
export function isNormalized(code: string): boolean {
  return /^(sh|sz|bj)\d{6}$/.test(code) || /^hk\d{5}$/.test(code) ||
    /^gb_[a-z.]+$/i.test(code) || /^kr\d{6}$/i.test(code) ||
    /^nf_[A-Za-z]+\d*$/i.test(code) || /^hf_[A-Za-z0-9]+$/i.test(code) ||
    /^int_[a-z0-9]+$/i.test(code) || /^znb_[A-Za-z0-9]+$/i.test(code) ||
    /^us[A-Z.]+$/i.test(code);
}

/** 从规范化代码推断品类 */
export function marketOf(code: string): Market {
  if (/^(sh|sz|bj)\d{6}$/.test(code)) return 'cn';
  if (/^hk\d{5}$/.test(code)) return 'hk';
  if (/^gb_/i.test(code)) return 'us';
  if (/^kr\d{6}$/i.test(code)) return 'kr';
  if (/^nf_/i.test(code)) return 'nf';
  if (/^hf_/i.test(code)) return 'hf';
  if (/^(int_|znb_)/i.test(code)) return 'idx';
  if (/^us/i.test(code)) return 'us';
  return 'cn';
}

/**
 * 把用户输入转成规范化代码。
 * 支持：6 位数字（A股）、hk00700、005930（韩股需带 kr）、CL/黄金（外盘期货简称）、
 * aapl（美股）、nasdaq（指数）。
 */
export function normalizeInput(raw: string): NormalizeResult | null {
  const s = raw.trim();
  if (!s) return null;

  // 已是规范化代码
  if (isNormalized(s)) {
    const lower = s.toLowerCase();
    // 腾讯格式的美股/美股指数：usAAPL / usIXIC -> 统一用新浪格式
    if (lower.startsWith('us')) {
      const idxKey = Object.keys(US_INDEX).find((k) => US_INDEX[k].tencent.toLowerCase() === lower);
      if (idxKey) return { code: US_INDEX[idxKey].sina, market: 'idx' };
      return { code: `gb_${lower.slice(2)}`, market: 'us' };
    }
    return { code: lower, market: marketOf(lower) };
  }

  // A股：6 位数字，按首位推断交易所
  if (/^\d{6}$/.test(s)) {
    const h = s[0];
    if (h === '6' || h === '9') return { code: `sh${s}`, market: 'cn' };
    if (h === '0' || h === '3') return { code: `sz${s}`, market: 'cn' };
    if (h === '4' || h === '8') return { code: `bj${s}`, market: 'cn' };
    return { code: `sh${s}`, market: 'cn' };
  }

  // 美股指数别名
  const lower = s.toLowerCase().replace(/^int_|^us/, '');
  if (US_INDEX[lower]) return { code: US_INDEX[lower].sina, market: 'idx' };

  // 全球指数（znb_kospi 形式，内部统一小写）
  const giKey = s.toUpperCase().replace(/^ZNB_/, '');
  if (GLOBAL_INDEX[giKey]) return { code: `znb_${giKey.toLowerCase()}`, market: 'idx' };

  // 外盘期货：hf_ 前缀或直接写品种代码
  const hfKey = s.toUpperCase().replace(/^HF_/, '');
  if (HF_FUTURES[hfKey]) return { code: `hf_${hfKey.toLowerCase()}`, market: 'hf' };

  // 国内期货：品种+月份，如 RB2601 / rb0
  const nfMatch = s.toUpperCase().replace(/^NF_/, '').match(/^([A-Z]{1,2})(\d{0,4})$/);
  if (nfMatch) {
    const [, prod, month] = nfMatch;
    if (NF_EXCHANGE_PREFIX.includes(prod)) {
      return { code: `nf_${prod.toLowerCase()}${month}`, market: 'nf' };
    }
  }

  // 港股：5 位以内数字，如 700 -> hk00700
  if (/^\d{1,5}$/.test(s)) {
    return { code: `hk${s.padStart(5, '0')}`, market: 'hk' };
  }

  // 美股：纯字母
  if (/^[A-Za-z.]{1,6}$/.test(s)) {
    return { code: `gb_${s.toLowerCase()}`, market: 'us' };
  }

  return null;
}

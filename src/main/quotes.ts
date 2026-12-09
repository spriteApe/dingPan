import https from 'node:https';
import http from 'node:http';
import zlib from 'node:zlib';
import { parseQuote, splitSina, splitTencent } from '../shared/parse';
import type { Quote } from '../shared/types';

/**
 * 行情抓取。只用 node 原生 http(s)，避免引入额外依赖。
 * 新浪接口必须带 Referer，否则返回 403。
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36';

function request(url: string, referer: string, timeoutMs = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(
      url,
      {
        timeout: timeoutMs,
        headers: {
          'User-Agent': UA,
          Referer: referer,
          'Accept-Encoding': 'gzip, deflate',
          'Cache-Control': 'no-cache'
        }
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          let buf = Buffer.concat(chunks);
          const enc = String(res.headers['content-encoding'] || '');
          try {
            if (enc.includes('gzip')) buf = zlib.gunzipSync(buf);
            else if (enc.includes('deflate')) buf = zlib.inflateSync(buf);
          } catch {
            /* 未压缩则原样使用 */
          }
          // 新浪/腾讯均为 GBK 编码，需转 UTF-8
          const text = decodeGBK(buf);
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}`));
          } else {
            resolve(text);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('请求超时'));
    });
    req.on('error', reject);
  });
}

/** GBK 解码：优先使用内置 TextDecoder（Node 支持 gbk） */
function decodeGBK(buf: Buffer): string {
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

/** 代码 -> 数据源 */
function sourceOf(code: string): 'sina' | 'tencent' {
  // 韩股只有腾讯有数据
  if (/^kr\d{6}$/i.test(code)) return 'tencent';
  return 'sina';
}

/**
 * 腾讯接口对期货品种同样大小写敏感（hf_CL 有数据，hf_cl 无），
 * 因此请求 URL 使用规范大写形式，内部 Map 键仍统一小写。
 */
function canonicalTencent(code: string): string {
  const c = code.toLowerCase();
  if (/^hf_/.test(c)) return 'hf_' + c.slice(3).toUpperCase();
  if (/^nf_/.test(c)) {
    const rest = c.slice(3);
    const m = rest.match(/^([a-z]+)(\d*)$/);
    return m ? `nf_${m[1].toUpperCase()}${m[2]}` : c;
  }
  return c;
}

/** 腾讯侧代码映射（用于腾讯兜底） */
function tencentCode(code: string): string {
  if (/^int_nasdaq$/.test(code)) return 'usIXIC';
  if (/^int_dji$/.test(code)) return 'usDJI';
  if (/^int_sp500$/.test(code)) return 'usINX';
  if (/^gb_/.test(code)) return `us${code.slice(3).toUpperCase()}`;
  return canonicalTencent(code);
}

/**
 * 新浪对期货品种代码大小写敏感（hf_NQ 有数据，hf_nq 无数据），
 * 因此请求 URL 必须还原成规范形式，而内部 Map 键统一小写。
 */
function canonicalSina(code: string): string {
  const c = code.toLowerCase();
  // 外盘期货：hf_cl -> hf_CL
  if (/^hf_/.test(c)) return 'hf_' + c.slice(3).toUpperCase();
  // 国内期货：nf_rb0 -> nf_RB0
  if (/^nf_/.test(c)) {
    const rest = c.slice(3);
    const m = rest.match(/^([a-z]+)(\d*)$/);
    return m ? `nf_${m[1].toUpperCase()}${m[2]}` : c;
  }
  // 全球指数：znb_kospi -> znb_KOSPI
  if (/^znb_/.test(c)) return 'znb_' + c.slice(4).toUpperCase();
  return c;
}

/** 新浪侧代码映射（用于新浪兜底） */
function sinaCode(code: string): string {
  if (/^usixic$/.test(code)) return 'int_nasdaq';
  if (/^usdji$/.test(code)) return 'int_dji';
  if (/^usinx$/.test(code)) return 'int_sp500';
  if (/^us/.test(code)) return `gb_${code.slice(2).toLowerCase()}`;
  return canonicalSina(code);
}

/** 分批，接口一次可查较多代码，但过长 URL 可能被截断 */
function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function fetchSina(codes: string[]): Promise<Map<string, Quote>> {
  const result = new Map<string, Quote>();
  for (const group of chunk(codes, 40)) {
    const list = group.map(sinaCode).join(',');
    const body = await request(`https://hq.sinajs.cn/list=${list}`, 'https://finance.sina.com.cn');
    const parsed = splitSina(body);
    group.forEach((orig, i) => {
      const key = sinaCode(group[i]).toLowerCase();
      const fields = parsed.get(key);
      if (!fields) return;
      const q = parseQuote(orig.toLowerCase(), fields, 'sina');
      if (q) result.set(orig.toLowerCase(), { ...q, code: orig.toLowerCase() });
    });
  }
  return result;
}

async function fetchTencent(codes: string[]): Promise<Map<string, Quote>> {
  const result = new Map<string, Quote>();
  for (const group of chunk(codes, 40)) {
    const list = group.map(tencentCode).join(',');
    const body = await request(`https://qt.gtimg.cn/q=${list}`, 'https://gu.qq.com');
    const parsed = splitTencent(body);
    group.forEach((orig, i) => {
      const key = tencentCode(group[i]).toLowerCase();
      const fields = parsed.get(key);
      if (!fields) return;
      const q = parseQuote(orig.toLowerCase(), fields, 'tencent');
      if (q) result.set(orig.toLowerCase(), { ...q, code: orig.toLowerCase() });
    });
  }
  return result;
}

/** 单个代码的名称（用于添加自选时校验） */
export async function probeCode(code: string): Promise<{ ok: boolean; name?: string; quote?: Quote }> {
  const src = sourceOf(code);
  const primary = src === 'tencent' ? await fetchTencent([code]) : await fetchSina([code]);
  const q = primary.get(code.toLowerCase());
  if (q && q.price !== null) return { ok: true, name: q.name, quote: q };
  // 兜底换源
  const backup = src === 'tencent' ? await fetchSina([code]) : await fetchTencent([code]);
  const q2 = backup.get(code.toLowerCase());
  if (q2 && q2.price !== null) return { ok: true, name: q2.name, quote: q2 };
  return { ok: false };
}

/**
 * 批量拉取行情。
 * 按数据源分组：韩股走腾讯，其余走新浪；某个源失败时整体换源兜底，
 * 单个标的失败不影响其他标的。
 */
export async function fetchQuotes(codes: string[]): Promise<Quote[]> {
  if (codes.length === 0) return [];
  const uniq = Array.from(new Set(codes.map((c) => c.toLowerCase())));

  const tencentList = uniq.filter((c) => sourceOf(c) === 'tencent');
  const sinaList = uniq.filter((c) => sourceOf(c) !== 'tencent');

  const jobs: Array<Promise<Map<string, Quote>>> = [];
  if (sinaList.length) jobs.push(fetchSina(sinaList).catch(() => new Map<string, Quote>()));
  if (tencentList.length) jobs.push(fetchTencent(tencentList).catch(() => new Map<string, Quote>()));

  const maps = await Promise.all(jobs);
  const merged = new Map<string, Quote>();
  for (const m of maps) for (const [k, v] of m) merged.set(k, v);

  // 对失败的标的换源重试一次
  const missing = uniq.filter((c) => !merged.has(c));
  if (missing.length) {
    const retryTencent = missing.filter((c) => sourceOf(c) !== 'tencent');
    const retrySina = missing.filter((c) => sourceOf(c) === 'tencent');
    const retries: Array<Promise<Map<string, Quote>>> = [];
    if (retryTencent.length) retries.push(fetchTencent(retryTencent).catch(() => new Map<string, Quote>()));
    if (retrySina.length) retries.push(fetchSina(retrySina).catch(() => new Map<string, Quote>()));
    for (const m of await Promise.all(retries)) for (const [k, v] of m) merged.set(k, v);
  }

  return uniq.map((c) => {
    const q = merged.get(c);
    if (q) return q;
    return {
      code: c, name: c, price: null, change: null, changePct: null,
      time: null, source: sourceOf(c), ok: false
    } as Quote;
  });
}

/** 腾讯智能搜索：名称/拼音/代码 -> 候选 */
export async function searchCodes(keyword: string): Promise<Array<{ code: string; name: string }>> {
  const q = encodeURIComponent(keyword.trim());
  if (!q) return [];
  const body = await request(
    `https://smartbox.gtimg.cn/s3/?q=${q}&t=all&c=1&p=1&v=2`,
    'https://gu.qq.com'
  );
  const m = body.match(/v_hint="([^"]*)"/);
  if (!m || m[1] === 'N' || !m[1]) return [];
  const out: Array<{ code: string; name: string }> = [];
  for (const item of m[1].split('^')) {
    const parts = item.split('~');
    if (parts.length < 3) continue;
    const [market, code, name] = parts;
    const decodedName = name.replace(/\\u([0-9a-fA-F]{4})/g, (_s, h) =>
      String.fromCharCode(parseInt(h, 16))
    );
    let normalized: string | null = null;
    if (market === 'sh' || market === 'sz' || market === 'bj') normalized = `${market}${code}`;
    else if (market === 'hk') normalized = `hk${code.padStart(5, '0')}`;
    else if (market === 'us') normalized = `gb_${code.toLowerCase()}`;
    else if (market === 'kr') normalized = `kr${code}`;
    else if (market === 'jj' || market === 'zs') normalized = `${market === 'zs' ? 'sh' : 'sz'}${code}`;
    if (normalized) out.push({ code: normalized, name: decodedName });
  }
  return out.slice(0, 12);
}

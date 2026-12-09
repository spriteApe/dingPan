/** 品类 */
export type Market =
  | 'cn' // A股 / 沪深指数
  | 'hk' // 港股
  | 'us' // 美股 / 美股指数
  | 'kr' // 韩股 / 韩国指数
  | 'nf' // 国内期货
  | 'hf' // 外盘期货（纽约/伦敦等）
  | 'idx'; // 全球指数（新浪 int_ / znb_）

/** 自选项（盯盘标的） */
export interface WatchItem {
  /** 规范化代码，如 sh600519 / int_nasdaq / hf_CL / nf_RB0 / kr005930 / hk00700 */
  code: string;
  /** 自定义显示别名（优先于接口名称） */
  alias?: string;
  /** 是否置顶（置顶项固定排在列表最前面，与普通项各自保持自己的相对顺序） */
  pinned?: boolean;
}

export interface AppearanceCfg {
  /** 背景色 #RRGGBB */
  bg: string;
  /** 正文字色 */
  text: string;
  /** 上涨色 */
  up: string;
  /** 下跌色 */
  down: string;
  /** 字号 px（10-20） */
  fontSize: number;
  /** 行高 px（16-40） */
  rowHeight: number;
  /** 窗口宽度 px（200-460） */
  width: number;
  /** 可见行数（3-24）（超出滚动） */
  visibleRows: number;
  /** 圆角 px（0-16） */
  radius: number;
  /** 整窗不透明度 0.2-1 */
  windowOpacity: number;
  /** true=红涨绿跌（A股习惯），false=绿涨红跌（欧美习惯） */
  redUp: boolean;
  /** 价格加粗 */
  boldPrice: boolean;
}

export interface BehaviorCfg {
  /** 全局显示/隐藏快捷键（Electron accelerator） */
  hotkey: string;
  /** 刷新间隔秒（5-60） */
  pollSeconds: number;
  /** 窗口置顶 */
  alwaysOnTop: boolean;
  /** 关闭窗口时隐藏到托盘而非退出 */
  closeToTray: boolean;
}

export interface WindowCfg {
  x?: number;
  y?: number;
}

export interface AppConfig {
  watchlist: WatchItem[];
  appearance: AppearanceCfg;
  behavior: BehaviorCfg;
  window: WindowCfg;
}

/** 行情快照 */
export interface Quote {
  code: string;
  name: string;
  price: number | null;
  /** 涨跌额 */
  change: number | null;
  /** 涨跌幅 % */
  changePct: number | null;
  /** 数据时间（各源格式不一，仅展示用） */
  time: string | null;
  source: 'sina' | 'tencent';
  /** 是否成功取到 */
  ok: boolean;
}

export interface AddWatchResult {
  ok: boolean;
  code?: string;
  name?: string;
  error?: string;
}

export interface SaveResult {
  config: AppConfig;
  warnings: string[];
}

/** 搜索结果候选 */
export interface SearchHit {
  code: string;
  name: string;
  market: Market;
}

export interface BridgeApi {
  appName: string;
  getConfig(): Promise<AppConfig>;
  /** 局部保存（按节浅合并），返回新配置与告警（如快捷键注册失败） */
  saveConfig(patch: Partial<Pick<AppConfig, 'appearance' | 'behavior'>>): Promise<SaveResult>;
  addWatch(input: string): Promise<AddWatchResult>;
  removeWatch(code: string): Promise<AppConfig>;
  moveWatch(code: string, dir: -1 | 1): Promise<AppConfig>;
  /** 按给定的代码顺序重排自选（用于拖拽排序）；未出现在列表中的项保持原相对位置追加在后 */
  reorderWatch(codes: string[]): Promise<AppConfig>;
  /** 切换置顶状态 */
  togglePin(code: string): Promise<AppConfig>;
  /** 置顶并移到最前；已置顶的项仅调整到置顶区首位 */
  pinToTop(code: string): Promise<AppConfig>;
  /** 移到最前（不改变置顶状态，仅在本组内排到第一位） */
  moveToFront(code: string): Promise<AppConfig>;
  search(input: string): Promise<SearchHit[]>;
  refreshNow(): void;
  hideWindow(): void;
  quit(): void;
  /** 视图切换联动窗口尺寸：open=true 打开设置面板（窗口变高变宽） */
  setSettingsOpen(open: boolean): void;
  onQuotes(cb: (quotes: Quote[]) => void): () => void;
  onToast(cb: (msg: string) => void): () => void;
  onConfig(cb: (cfg: AppConfig) => void): () => void;
}

/** 默认自选：覆盖全部品类，开箱即用 */
export function defaultConfig(): AppConfig {
  return {
    watchlist: [
      { code: 'sh000001', alias: '上证指数' },
      { code: 'sz399006', alias: '创业板指' },
      { code: 'int_nasdaq', alias: '纳斯达克' },
      { code: 'hf_nq', alias: '纳指期货' },
      { code: 'int_dji', alias: '道琼斯' },
      { code: 'hf_es', alias: '标普期货' },
      { code: 'hf_gc', alias: 'COMEX黄金' },
      { code: 'hf_cl', alias: 'WTI原油' },
      { code: 'nf_rb0', alias: '螺纹连续' },
      { code: 'nf_au0', alias: '沪金连续' },
      { code: 'kr005930', alias: '三星电子' },
      { code: 'kr000660', alias: 'SK海力士' },
      { code: 'znb_kospi', alias: '韩国综指' },
      { code: 'hk00700', alias: '腾讯控股' }
    ],
    appearance: {
      bg: '#17181d',
      text: '#ececee',
      up: '#ff5757',
      down: '#2ecc71',
      fontSize: 13,
      rowHeight: 26,
      width: 300,
      visibleRows: 10,
      radius: 10,
      windowOpacity: 1,
      redUp: true,
      boldPrice: true
    },
    behavior: {
      hotkey: 'CommandOrControl+Shift+M',
      pollSeconds: 8,
      alwaysOnTop: true,
      closeToTray: true
    },
    window: {}
  };
}

import type { AppConfig, Quote, SearchHit, BridgeApi } from '../shared/types';
import { sortWatchlist } from '../shared/order';
import { enableDragSort } from './drag-sort';
import { showMenu, closeMenu, type MenuItem } from './menu';

declare global {
  interface Window {
    api: BridgeApi;
  }
}

const api = window.api;

let cfg: AppConfig;
let quotes: Quote[] = [];
let prevPrice = new Map<string, number>();
let settingsOpen = false;
let hits: SearchHit[] = [];
let searchTimer: number | undefined;
let searchGeneration = 0;
let toastTimer: number | undefined;

/** 拖拽中的临时顺序（仅用于本地即时预览，松手后由主进程回推正式配置） */
let previewOrder: string[] | null = null;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/* ------------------------------------------------------------------ 外观应用 */

function applyAppearance(): void {
  const a = cfg.appearance;
  const root = document.documentElement.style;
  root.setProperty('--bg', a.bg);
  root.setProperty('--fg', a.text);
  root.setProperty('--up', a.redUp ? a.up : a.down);
  root.setProperty('--down', a.redUp ? a.down : a.up);
  root.setProperty('--fs', `${a.fontSize}px`);
  root.setProperty('--rh', `${a.rowHeight}px`);
  root.setProperty('--radius', `${a.radius}px`);
  root.setProperty('--w', `${a.width}px`);
  // 弱化色跟随文字色，保证换肤后依然协调
  root.setProperty('--muted', hexToRgba(a.text, 0.45));
  root.setProperty('--line', hexToRgba(a.text, 0.1));
  root.setProperty('--panel', hexToRgba(a.text, 0.07));
  root.setProperty('--accent-soft', hexToRgba(a.text, 0.14));
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return `rgba(255,255,255,${alpha})`;
  const v = parseInt(m[1], 16);
  const r = (v >> 16) & 255;
  const g = (v >> 8) & 255;
  const b = v & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

/* ------------------------------------------------------------------ 列表渲染 */

function fmtPrice(p: number | null): string {
  if (p === null) return '--';
  if (Math.abs(p) >= 10000) return p.toFixed(0);
  if (Math.abs(p) >= 1000) return p.toFixed(2);
  if (Math.abs(p) >= 100) return p.toFixed(2);
  return p.toFixed(p < 10 ? 3 : 2);
}

function fmtPct(p: number | null): string {
  if (p === null) return '--';
  const s = p > 0 ? '+' : '';
  return `${s}${p.toFixed(2)}%`;
}

function dirClass(p: number | null): string {
  if (p === null || p === 0) return 'flat';
  return p > 0 ? 'up' : 'down';
}

/**
 * 当前应显示的条目顺序。
 *
 * 拖拽预览期间用 previewOrder（拖拽模块已保证不跨组）；
 * 平时用 sortWatchlist 做一次稳定分区，保证置顶项在前。
 */
function currentOrder(): AppConfig['watchlist'] {
  if (!previewOrder) return sortWatchlist(cfg.watchlist);
  const map = new Map(cfg.watchlist.map((w) => [w.code, w]));
  const out: AppConfig['watchlist'] = [];
  for (const c of previewOrder) {
    const it = map.get(c);
    if (it) {
      out.push(it);
      map.delete(c);
    }
  }
  for (const w of cfg.watchlist) if (map.has(w.code)) out.push(w);
  return out;
}

function renderList(): void {
  const list = $('list');
  list.innerHTML = '';

  if (cfg.watchlist.length === 0) {
    const div = document.createElement('div');
    div.className = 'empty';
    div.textContent = '暂无自选，点击 ⚙ 添加';
    list.appendChild(div);
    return;
  }

  const qmap = new Map(quotes.map((q) => [q.code, q]));
  const ordered = currentOrder();
  const firstNormal = ordered.findIndex((w) => !w.pinned);
  ordered.forEach((item, idx) => {
    const q = qmap.get(item.code);
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.code = item.code;
    if (cfg.appearance.boldPrice) row.classList.add('bold');
    if (!q || !q.ok) row.classList.add('stale');
    if (item.pinned) row.classList.add('pinned');
    // 置顶区与普通区之间画一条分隔线
    if (firstNormal > 0 && idx === firstNormal) row.classList.add('group-start');

    const name = item.alias || q?.name || item.code;
    const price = q?.ok ? q.price : null;
    const pct = q?.ok ? q.changePct : null;

    const elName = document.createElement('span');
    elName.className = 'name';
    elName.textContent = name;
    elName.title = `${name} ${item.code}　（右键更多操作，按住可拖拽排序）`;

    if (item.pinned) {
      const pin = document.createElement('span');
      pin.className = 'pin-mark';
      pin.textContent = '📌';
      elName.prepend(pin);
    }

    const elPrice = document.createElement('span');
    elPrice.className = `price ${dirClass(q?.ok ? q.change : null)}`;
    elPrice.textContent = fmtPrice(price);

    const elPct = document.createElement('span');
    elPct.className = `pct ${dirClass(q?.ok ? q.change : null)}`;
    elPct.textContent = fmtPct(pct);

    // 价格变化闪烁提示
    if (q?.ok && q.price !== null) {
      const prev = prevPrice.get(item.code);
      if (prev !== undefined && prev !== q.price) {
        const cls = q.price > prev ? 'flash-up' : 'flash-down';
        row.classList.add(cls);
        window.setTimeout(() => row.classList.remove(cls), 720);
      }
      prevPrice.set(item.code, q.price);
    }

    row.append(elName, elPrice, elPct);
    row.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openRowMenu(item.code, e.clientX, e.clientY);
    };
    list.appendChild(row);
  });
}

/* ------------------------------------------------------------------ 行右键菜单 */

function openRowMenu(code: string, x: number, y: number): void {
  const ordered = sortWatchlist(cfg.watchlist);
  const i = ordered.findIndex((w) => w.code === code);
  if (i < 0) return;
  const item = ordered[i];
  const pinnedCount = ordered.filter((w) => w.pinned).length;
  const groupStart = item.pinned ? 0 : pinnedCount;
  const isFirstInGroup = i === groupStart;
  const name = item.alias || quotes.find((q) => q.code === code)?.name || code;

  const items: MenuItem[] = [
    { label: name, hint: code, disabled: true },
    { separator: true },
    {
      label: item.pinned ? '取消置顶' : '置顶',
      icon: item.pinned ? '📌' : '📍',
      onClick: () => { void applyPin(code, 'toggle'); }
    },
    {
      label: '置顶并移到最前',
      icon: '⬆',
      disabled: item.pinned && isFirstInGroup,
      onClick: () => { void applyPin(code, 'top'); }
    },
    {
      label: '移到最前',
      icon: '⇤',
      disabled: isFirstInGroup,
      onClick: () => { void applyPin(code, 'front'); }
    },
    { separator: true },
    {
      label: '上移',
      icon: '↑',
      disabled: i <= groupStart,
      onClick: () => { void moveBy(code, -1); }
    },
    {
      label: '下移',
      icon: '↓',
      // 置顶项不能下移到普通区；普通项可下移到列表末尾
      disabled: item.pinned ? i >= pinnedCount - 1 : i >= ordered.length - 1,
      onClick: () => { void moveBy(code, 1); }
    },
    { separator: true },
    { label: '删除', icon: '×', danger: true, onClick: () => { void removeItem(code); } }
  ];

  showMenu(x, y, items);
}

async function applyPin(code: string, mode: 'toggle' | 'top' | 'front'): Promise<void> {
  if (mode === 'toggle') cfg = await api.togglePin(code);
  else if (mode === 'top') cfg = await api.pinToTop(code);
  else cfg = await api.moveToFront(code);
  renderList();
  if (settingsOpen) renderWatchList();
}

async function moveBy(code: string, dir: -1 | 1): Promise<void> {
  cfg = await api.moveWatch(code, dir);
  renderList();
  if (settingsOpen) renderWatchList();
}

async function removeItem(code: string): Promise<void> {
  cfg = await api.removeWatch(code);
  renderList();
  if (settingsOpen) renderWatchList();
  showToast('已删除');
}

/* ------------------------------------------------------------------ 设置面板渲染 */

function renderWatchList(): void {
  const box = $('watch-list');
  box.innerHTML = '';
  const qmap = new Map(quotes.map((q) => [q.code, q]));
  const ordered = sortWatchlist(cfg.watchlist);
  const pinnedCount = ordered.filter((w) => w.pinned).length;
  const firstNormal = pinnedCount;

  ordered.forEach((w, i) => {
    const row = document.createElement('div');
    row.className = 'w-item';
    row.dataset.code = w.code;
    if (w.pinned) row.classList.add('pinned');
    if (firstNormal > 0 && i === firstNormal) row.classList.add('group-start');

    const handle = document.createElement('span');
    handle.className = 'w-grip';
    handle.textContent = '⋮⋮';
    handle.title = '按住拖拽排序';

    const pin = document.createElement('button');
    pin.className = 'w-pin';
    pin.textContent = w.pinned ? '📌' : '📍';
    pin.title = w.pinned ? '取消置顶' : '置顶';
    pin.onclick = () => { void applyPin(w.code, 'toggle'); };

    const nm = document.createElement('span');
    nm.className = 'w-name';
    nm.textContent = w.alias || qmap.get(w.code)?.name || w.code;
    nm.title = `${nm.textContent} ${w.code}`;

    const cd = document.createElement('span');
    cd.className = 'w-code';
    cd.textContent = w.code;

    const top = document.createElement('button');
    top.textContent = '⇤';
    top.title = '移到最前';
    const groupStart = w.pinned ? 0 : pinnedCount;
    top.disabled = i === groupStart;
    top.onclick = () => { void applyPin(w.code, 'front'); };

    const up = document.createElement('button');
    up.textContent = '↑';
    up.title = '上移';
    up.disabled = i === groupStart;
    up.onclick = () => { void moveBy(w.code, -1); };

    const down = document.createElement('button');
    down.textContent = '↓';
    down.title = '下移';
    down.disabled = i >= ordered.length - 1;
    down.onclick = () => { void moveBy(w.code, 1); };

    const del = document.createElement('button');
    del.textContent = '×';
    del.title = '删除';
    del.onclick = () => { void removeItem(w.code); };

    row.append(handle, pin, nm, cd, top, up, down, del);
    box.appendChild(row);
  });
}

function syncStyleInputs(): void {
  const a = cfg.appearance;
  ($('c-bg') as HTMLInputElement).value = a.bg;
  ($('c-text') as HTMLInputElement).value = a.text;
  ($('c-up') as HTMLInputElement).value = a.up;
  ($('c-down') as HTMLInputElement).value = a.down;
  setRange('r-font', 'v-font', a.fontSize, 'px');
  setRange('r-row', 'v-row', a.rowHeight, 'px');
  setRange('r-width', 'v-width', a.width, 'px');
  setRange('r-rows', 'v-rows', a.visibleRows, '');
  setRange('r-opacity', 'v-opacity', Math.round(a.windowOpacity * 100), '%');
  setRange('r-radius', 'v-radius', a.radius, 'px');
  ($('c-redup') as HTMLInputElement).checked = a.redUp;
  ($('c-bold') as HTMLInputElement).checked = a.boldPrice;
}

function syncBehaviorInputs(): void {
  const b = cfg.behavior;
  ($('i-hotkey') as HTMLInputElement).value = b.hotkey;
  setRange('r-poll', 'v-poll', b.pollSeconds, 's');
  ($('c-top') as HTMLInputElement).checked = b.alwaysOnTop;
}

function setRange(id: string, valId: string, v: number, unit: string): void {
  ($(id) as HTMLInputElement).value = String(v);
  $(valId).textContent = `${v}${unit}`;
}

/* ------------------------------------------------------------------ 保存 */

async function save(patch: Partial<Pick<AppConfig, 'appearance' | 'behavior'>>): Promise<void> {
  const res = await api.saveConfig(patch);
  cfg = res.config;
  if (res.warnings.length) showToast(res.warnings.join('；'));
}

function showToast(msg: string): void {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, 2200);
}

/* ------------------------------------------------------------------ 设置开关 */

function setSettings(open: boolean): void {
  settingsOpen = open;
  $('settings').hidden = !open;
  $('app').classList.toggle('settings-open', open);
  $('btn-settings').textContent = open ? '◀' : '⚙';
  api.setSettingsOpen(open);
  if (open) {
    syncStyleInputs();
    syncBehaviorInputs();
    renderWatchList();
    window.setTimeout(() => ($('add-input') as HTMLInputElement).focus(), 60);
  } else {
    $('hits').hidden = true;
    hits = [];
    closeMenu();
  }
}

/* ------------------------------------------------------------------ 搜索/添加 */

/** 品类中文标签，用于搜索候选区分同名标的 */
const MARKET_LABEL: Record<string, string> = {
  cn: 'A股',
  hk: '港股',
  us: '美股',
  kr: '韩股',
  nf: '期货',
  hf: '外盘',
  idx: '指数'
};

async function runSearch(kw: string): Promise<void> {
  const box = $('hits');
  const text = kw.trim();
  const generation = ++searchGeneration;
  if (text.length < 1) {
    box.hidden = true;
    hits = [];
    return;
  }
  const found = await api.search(text);
  // 用户继续输入后，丢弃旧关键词的响应，避免联想列表闪回。
  if (generation !== searchGeneration || ($('add-input') as HTMLInputElement).value.trim() !== text) {
    return;
  }
  hits = found;
  box.innerHTML = '';
  if (!found.length) {
    box.hidden = true;
    return;
  }
  for (const h of found.slice(0, 8)) {
    const el = document.createElement('div');
    el.className = 'hit';
    const n = document.createElement('span');
    n.textContent = `${MARKET_LABEL[h.market] || ''} ${h.name}`.trim();
    const c = document.createElement('span');
    c.className = 'code';
    c.textContent = h.code;
    el.append(n, c);
    el.onclick = () => {
      ($('add-input') as HTMLInputElement).value = h.code;
      box.hidden = true;
      void addCurrent();
    };
    box.appendChild(el);
  }
  box.hidden = false;
}

async function addCurrent(): Promise<void> {
  const input = $('add-input') as HTMLInputElement;
  const val = input.value.trim();
  if (!val) return;
  const res = await api.addWatch(val);
  if (res.ok) {
    cfg = await api.getConfig();
    input.value = '';
    $('hits').hidden = true;
    renderWatchList();
    renderList();
    showToast(`已添加 ${res.name || res.code}`);
  } else {
    showToast(res.error || '添加失败');
  }
}

/* ------------------------------------------------------------------ 拖拽排序 */

function setupDragSort(): void {
  // 分组：置顶项一组、普通项一组，两组之间不允许拖拽跨越
  const groupOfRow = (el: HTMLElement): string =>
    el.classList.contains('pinned') ? 'pinned' : 'normal';

  // 主行情列表：拖拽即改顺序，松手后落盘
  enableDragSort($('list'), {
    itemSelector: '.row',
    keyOf: (el) => el.dataset.code || '',
    groupOf: groupOfRow,
    onStart: () => { closeMenu(); },
    onPreview: (keys) => { previewOrder = keys; },
    onDrop: (keys) => {
      previewOrder = null;
      void api.reorderWatch(keys).then((next) => {
        cfg = next;
        renderList();
        if (settingsOpen) renderWatchList();
      });
    }
  });

  // 设置面板里的自选列表也支持拖拽，方便精细调整
  enableDragSort($('watch-list'), {
    itemSelector: '.w-item',
    keyOf: (el) => el.dataset.code || '',
    groupOf: groupOfRow,
    onStart: () => { closeMenu(); },
    onPreview: (keys) => { previewOrder = keys; },
    onDrop: (keys) => {
      previewOrder = null;
      void api.reorderWatch(keys).then((next) => {
        cfg = next;
        renderWatchList();
        renderList();
      });
    }
  });
}

/* ------------------------------------------------------------------ 事件绑定 */

function bindEvents(): void {
  $('btn-hide').onclick = () => api.hideWindow();
  $('btn-refresh').onclick = () => {
    api.refreshNow();
    showToast('正在刷新…');
  };
  $('btn-settings').onclick = () => setSettings(!settingsOpen);

  // Tab 切换
  document.querySelectorAll<HTMLButtonElement>('.tab').forEach((tab) => {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      const name = tab.dataset.tab;
      ['watch', 'style', 'behavior'].forEach((n) => {
        $('tab-' + n).hidden = n !== name;
      });
    };
  });

  // 添加自选
  $('add-btn').onclick = () => { void addCurrent(); };
  const addInput = $('add-input') as HTMLInputElement;
  addInput.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void addCurrent();
    } else if (e.key === 'Escape') {
      addInput.value = '';
      $('hits').hidden = true;
    }
  };
  addInput.oninput = () => {
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { void runSearch(addInput.value); }, 260);
  };

  // 外观：颜色即时预览 + 保存
  const colorIds: Array<[string, keyof AppConfig['appearance']]> = [
    ['c-bg', 'bg'],
    ['c-text', 'text'],
    ['c-up', 'up'],
    ['c-down', 'down']
  ];
  for (const [id, key] of colorIds) {
    const el = $(id) as HTMLInputElement;
    el.oninput = () => {
      (cfg.appearance as unknown as Record<string, unknown>)[key] = el.value;
      applyAppearance();
      renderList();
    };
    el.onchange = () => {
      void save({ appearance: { ...cfg.appearance, [key]: el.value } });
    };
  }

  // 外观：滑杆
  const rangeBind = (
    id: string, valId: string, unit: string,
    key: keyof AppConfig['appearance'], map: (v: number) => number = (v) => v
  ): void => {
    const el = $(id) as HTMLInputElement;
    el.oninput = () => {
      const v = Number(el.value);
      $(valId).textContent = `${v}${unit}`;
      (cfg.appearance as unknown as Record<string, unknown>)[key] = map(v);
      applyAppearance();
      renderList();
    };
    el.onchange = () => {
      const v = Number(el.value);
      void save({ appearance: { ...cfg.appearance, [key]: map(v) } });
    };
  };
  rangeBind('r-font', 'v-font', 'px', 'fontSize');
  rangeBind('r-row', 'v-row', 'px', 'rowHeight');
  rangeBind('r-width', 'v-width', 'px', 'width');
  rangeBind('r-rows', 'v-rows', '', 'visibleRows');
  rangeBind('r-opacity', 'v-opacity', '%', 'windowOpacity', (v) => v / 100);
  rangeBind('r-radius', 'v-radius', 'px', 'radius');

  // 外观：开关
  const chkBind = (id: string, key: keyof AppConfig['appearance']): void => {
    const el = $(id) as HTMLInputElement;
    el.onchange = () => {
      (cfg.appearance as unknown as Record<string, unknown>)[key] = el.checked;
      applyAppearance();
      renderList();
      void save({ appearance: { ...cfg.appearance, [key]: el.checked } });
    };
  };
  chkBind('c-redup', 'redUp');
  chkBind('c-bold', 'boldPrice');

  // 预设主题
  document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
    btn.onclick = () => {
      const preset = PRESETS[btn.dataset.preset || ''];
      if (!preset) return;
      cfg.appearance = { ...cfg.appearance, ...preset };
      applyAppearance();
      syncStyleInputs();
      renderList();
      void save({ appearance: cfg.appearance });
      showToast('已应用预设');
    };
  });

  // 行为：快捷键
  const hk = $('i-hotkey') as HTMLInputElement;
  hk.onchange = () => {
    const v = hk.value.trim();
    if (!v) {
      hk.value = cfg.behavior.hotkey;
      return;
    }
    void save({ behavior: { ...cfg.behavior, hotkey: v } }).then(() => {
      hk.value = cfg.behavior.hotkey;
    });
  };

  // 行为：刷新间隔
  const poll = $('r-poll') as HTMLInputElement;
  poll.oninput = () => {
    $('v-poll').textContent = `${poll.value}s`;
  };
  poll.onchange = () => {
    void save({ behavior: { ...cfg.behavior, pollSeconds: Number(poll.value) } });
  };

  // 行为：置顶
  const top = $('c-top') as HTMLInputElement;
  top.onchange = () => {
    void save({ behavior: { ...cfg.behavior, alwaysOnTop: top.checked } });
  };

  // 列表空白处右键：全部取消置顶（有置顶项时才显示）
  $('list').oncontextmenu = (e) => {
    if ((e.target as HTMLElement).closest('.row')) return;
    e.preventDefault();
    const pinned = cfg.watchlist.filter((w) => w.pinned);
    if (!pinned.length) return;
    showMenu(e.clientX, e.clientY, [
      {
        label: `取消全部置顶（${pinned.length} 项）`,
        icon: '📌',
        onClick: () => { void unpinAll(); }
      }
    ]);
  };

  // Esc 关闭设置
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && settingsOpen && document.activeElement?.tagName !== 'INPUT') {
      setSettings(false);
    }
  });
}

async function unpinAll(): Promise<void> {
  const pinned = cfg.watchlist.filter((w) => w.pinned).map((w) => w.code);
  for (const code of pinned) {
    cfg = await api.togglePin(code);
  }
  renderList();
  if (settingsOpen) renderWatchList();
  showToast('已取消全部置顶');
}

const PRESETS: Record<string, Partial<AppConfig['appearance']>> = {
  stealth: {
    bg: '#121212', text: '#8a8a8a', up: '#a55b5b', down: '#4f8f6a',
    fontSize: 11, rowHeight: 20, windowOpacity: 0.72, radius: 4, width: 260
  },
  dark: {
    bg: '#17181d', text: '#ececee', up: '#ff5757', down: '#2ecc71',
    fontSize: 13, rowHeight: 26, windowOpacity: 1, radius: 10, width: 300
  },
  light: {
    bg: '#f7f8fa', text: '#1b1d23', up: '#e33b3b', down: '#1a9c58',
    fontSize: 13, rowHeight: 26, windowOpacity: 1, radius: 10, width: 300
  },
  green: {
    bg: '#0e1a14', text: '#b8e6c8', up: '#e05a5a', down: '#38d27e',
    fontSize: 12, rowHeight: 24, windowOpacity: 0.92, radius: 8, width: 290
  }
};

/* ------------------------------------------------------------------ 启动 */

async function init(): Promise<void> {
  cfg = await api.getConfig();
  applyAppearance();
  renderList();
  bindEvents();
  setupDragSort();

  api.onQuotes((list) => {
    quotes = list;
    renderList();
    if (settingsOpen) renderWatchList();
  });

  api.onConfig((next) => {
    cfg = next;
    applyAppearance();
    renderList();
    if (settingsOpen) renderWatchList();
  });

  api.onToast((msg) => showToast(msg));
}

void init();

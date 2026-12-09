import {
  app, BrowserWindow, globalShortcut, ipcMain, Menu, nativeImage, screen, shell, Tray
} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { defaultConfig, type AppConfig, type Quote, type SaveResult, type SearchHit, type WatchItem } from '../shared/types';
import { marketOf, normalizeInput } from '../shared/codes';
import { applyDisplayOrder, moveToIndex, sortWatchlist } from '../shared/order';
import { loadConfig, saveConfig, getCache } from './store';
import { fetchQuotes, probeCode, searchCodes } from './quotes';

/** 设置面板打开时窗口额外尺寸 */
const SETTINGS_EXTRA_W = 260;
const SETTINGS_EXTRA_H = 60;

// 必须在 app ready 之前调用：无 GPU 环境（虚拟机/远程桌面/部分沙箱）回退软件渲染，
// 否则 GPU 进程崩溃会导致白屏。也可在启动参数加 --software-gpu 强制开启。
if (process.argv.includes('--software-gpu')) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('in-process-gpu');
  app.commandLine.appendSwitch('disable-gpu-compositing');
}

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let pollTimer: NodeJS.Timeout | null = null;
let settingsOpen = false;
let registeredHotkey = '';
let lastQuotes: Quote[] = [];
let isQuitting = false;
// 防止重叠刷新时，较慢的旧请求覆盖较新的行情。
let refreshGeneration = 0;

/* ------------------------------------------------------------------ 窗口 */

function listHeight(cfg: AppConfig): number {
  const a = cfg.appearance;
  // 列表高度 = 行数 * 行高 + 上下内边距 + 顶部工具栏
  return a.visibleRows * a.rowHeight + 18 + 26;
}

function windowSize(cfg: AppConfig): { width: number; height: number } {
  const a = cfg.appearance;
  const width = a.width + (settingsOpen ? SETTINGS_EXTRA_W : 0);
  const height = listHeight(cfg) + (settingsOpen ? SETTINGS_EXTRA_H : 0);
  return { width, height };
}

function ensureVisiblePosition(x: number, y: number, w: number, h: number): { x: number; y: number } {
  const displays = screen.getAllDisplays();
  const visible = displays.some((d) => {
    const b = d.workArea;
    return x < b.x + b.width - 40 && x + w > b.x + 40 && y < b.y + b.height - 20 && y + h > b.y;
  });
  if (visible) return { x, y };
  const primary = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(primary.x + primary.width - w - 24),
    y: Math.round(primary.y + 60)
  };
}

function createWindow(): void {
  const cfg = loadConfig();
  const { width, height } = windowSize(cfg);
  const saved = cfg.window;
  const fallback = {
    x: 0, y: 0
  };
  const pos = typeof saved.x === 'number' && typeof saved.y === 'number'
    ? ensureVisiblePosition(saved.x, saved.y, width, height)
    : (() => {
        const wa = screen.getPrimaryDisplay().workArea;
        return { x: Math.round(wa.x + wa.width - width - 24), y: Math.round(wa.y + 60) };
      })();
  void fallback;

  win = new BrowserWindow({
    width,
    height,
    x: pos.x,
    y: pos.y,
    minWidth: 200,
    minHeight: 90,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    skipTaskbar: true,
    alwaysOnTop: cfg.behavior.alwaysOnTop,
    fullscreenable: false,
    maximizable: false,
    minimizable: false,
    show: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false
    }
  });

  win.setAlwaysOnTop(cfg.behavior.alwaysOnTop, 'screen-saver');
  win.setOpacity(cfg.appearance.windowOpacity);
  win.loadFile(path.join(__dirname, '../web/index.html'));

  win.once('ready-to-show', () => {
    win?.show();
    win?.setAlwaysOnTop(cfg.behavior.alwaysOnTop, 'screen-saver');
    pushQuotes();
    maybeDebugShot();
  });

  // 关闭 -> 隐藏（除非真的退出）
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win?.hide();
    }
  });

  win.on('closed', () => {
    win = null;
  });

  // 记住位置
  win.on('moved', () => {
    if (!win) return;
    const [x, y] = win.getPosition();
    const c = getCache();
    c.window = { x, y };
    saveConfig(c);
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

/** 应用外观设置到窗口（尺寸/透明度/置顶） */
function applyWindowStyle(cfg: AppConfig): void {
  if (!win) return;
  const { width, height } = windowSize(cfg);
  const [x, y] = win.getPosition();
  win.setBounds({ x, y, width, height });
  win.setOpacity(cfg.appearance.windowOpacity);
  win.setAlwaysOnTop(cfg.behavior.alwaysOnTop, 'screen-saver');
}

/** 调试用：--shot <路径> 时把窗口截图存盘，便于无人值守验证界面 */
function maybeDebugShot(): void {
  const idx = process.argv.indexOf('--shot');
  if (idx < 0) return;
  const target = process.argv[idx + 1];
  if (!target || !win) return;
  // --shot-script "<js>"：截图前先在渲染层执行脚本（用于验证交互后的界面）
  // --shot-file <路径>：从文件读脚本内容执行（脚本含换行时用这个，避免命令行转义问题）
  const sIdx = process.argv.indexOf('--shot-script');
  let script = sIdx >= 0 ? process.argv[sIdx + 1] : null;
  const fIdx = process.argv.indexOf('--shot-file');
  if (fIdx >= 0 && process.argv[fIdx + 1]) {
    try {
      script = fs.readFileSync(process.argv[fIdx + 1], 'utf8');
    } catch (e) {
      console.error('shot-file 读取失败', e);
    }
  }
  setTimeout(async () => {
    if (script) {
      try {
        await win!.webContents.executeJavaScript(script, true);
        await new Promise((r) => setTimeout(r, 1200));
      } catch (e) {
        console.error('shot-script 执行失败', e);
      }
    }
    try {
      const img = await win!.webContents.capturePage();
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, img.toPNG());
      console.log('shot saved:', target);
    } catch (e) {
      console.error('shot failed', e);
    }
  }, 5000);
}

/* ------------------------------------------------------------------ 托盘 */

function trayIconPath(): string {
  const p = path.join(app.getAppPath(), 'assets', 'tray.png');
  return fs.existsSync(p) ? p : '';
}

function createTray(): void {
  const p = trayIconPath();
  let img = p ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
  if (img.isEmpty()) {
    // 兜底：1x1 透明，避免无图标时托盘创建失败
    img = nativeImage.createEmpty();
  }
  try {
    tray = new Tray(img);
  } catch {
    tray = null;
    return;
  }
  tray.setToolTip('盯盘小助手');
  rebuildTrayMenu();
  tray.on('click', () => toggleWindow());
}

function rebuildTrayMenu(): void {
  if (!tray) return;
  const cfg = getCache();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 / 隐藏', click: () => toggleWindow() },
      { label: '立即刷新', click: () => { void refresh(); } },
      { type: 'separator' },
      { label: `快捷键：${registeredHotkey || cfg.behavior.hotkey}`, enabled: false },
      { type: 'separator' },
      { label: '退出', click: () => quitApp() }
    ])
  );
}

/* ------------------------------------------------------------------ 显示/隐藏 */

function toggleWindow(): void {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    win.show();
    win.setAlwaysOnTop(getCache().behavior.alwaysOnTop, 'screen-saver');
    win.focus();
    void refresh();
  }
}

function quitApp(): void {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (pollTimer) clearInterval(pollTimer);
  app.quit();
}

/* ------------------------------------------------------------------ 行情轮询 */

function pushQuotes(): void {
  if (win && !win.isDestroyed()) {
    win.webContents.send('quotes:update', lastQuotes);
  }
}

async function refresh(): Promise<void> {
  const generation = ++refreshGeneration;
  const cfg = getCache();
  const codes = cfg.watchlist.map((w) => w.code);
  if (codes.length === 0) {
    if (generation !== refreshGeneration) return;
    lastQuotes = [];
    pushQuotes();
    return;
  }
  try {
    const next = await fetchQuotes(codes);
    // 只提交最后一次刷新结果，旧请求即使晚返回也不能回写过期价格。
    if (generation !== refreshGeneration) return;
    lastQuotes = next;
  } catch (e) {
    if (generation !== refreshGeneration) return;
    console.error('拉取行情失败', e);
  }
  pushQuotes();
}

function restartPolling(): void {
  if (pollTimer) clearInterval(pollTimer);
  const sec = getCache().behavior.pollSeconds;
  pollTimer = setInterval(() => { void refresh(); }, sec * 1000);
  void refresh();
}

/* ------------------------------------------------------------------ 快捷键 */

/** 备用快捷键：首选被占用时依次尝试，保证用户总能唤起窗口 */
const FALLBACK_HOTKEYS = [
  'CommandOrControl+Shift+M',
  'Alt+`',
  'CommandOrControl+Shift+D',
  'Control+Shift+Space',
  'CommandOrControl+Alt+S'
];

/**
 * 注册全局快捷键。
 * 返回 null 表示成功；否则返回告警文本（此时会尝试备用快捷键）。
 */
function registerHotkey(cfg: AppConfig): string | null {
  globalShortcut.unregisterAll();
  const acc = cfg.behavior.hotkey;

  const tryRegister = (key: string): boolean => {
    try {
      return globalShortcut.register(key, () => toggleWindow());
    } catch {
      return false;
    }
  };

  if (tryRegister(acc)) {
    registeredHotkey = acc;
    return null;
  }

  // 首选失败 -> 依次尝试备用
  for (const fb of FALLBACK_HOTKEYS) {
    if (fb === acc) continue;
    if (tryRegister(fb)) {
      registeredHotkey = fb;
      return `快捷键 ${acc} 不可用，已自动切换为 ${fb}`;
    }
  }

  return `快捷键 ${acc} 注册失败，且无可用备用键，请手动设置`;
}

/* ------------------------------------------------------------------ 自选管理 */

function persist(cfg: AppConfig): AppConfig {
  saveConfig(cfg);
  if (win && !win.isDestroyed()) win.webContents.send('config:update', cfg);
  rebuildTrayMenu();
  return cfg;
}

function applySave(patch: Partial<Pick<AppConfig, 'appearance' | 'behavior'>>): SaveResult {
  const cfg = getCache();
  const warnings: string[] = [];
  const prevHotkey = cfg.behavior.hotkey;

  if (patch.appearance) cfg.appearance = { ...cfg.appearance, ...patch.appearance };
  if (patch.behavior) cfg.behavior = { ...cfg.behavior, ...patch.behavior };

  if (patch.behavior && patch.behavior.hotkey && patch.behavior.hotkey !== prevHotkey) {
    const err = registerHotkey(cfg);
    if (err) {
      // 注册失败（含自动回退）时，回滚到之前的键并重新注册，
      // 但以"实际生效的快捷键"为准，避免用户彻底无法唤起窗口
      cfg.behavior.hotkey = prevHotkey;
      const rollbackErr = registerHotkey(cfg);
      if (rollbackErr) {
        warnings.push(`${err}；${rollbackErr}`);
      } else {
        warnings.push(`${err}（当前生效：${registeredHotkey}）`);
        if (registeredHotkey) cfg.behavior.hotkey = registeredHotkey;
      }
    }
  }

  applyWindowStyle(cfg);
  persist(cfg);

  if (patch.behavior && typeof patch.behavior.pollSeconds === 'number') restartPolling();
  return { config: cfg, warnings };
}

/* ------------------------------------------------------------------ IPC */

function setupIpc(): void {
  ipcMain.handle('config:get', () => getCache());

  ipcMain.handle('config:save', (_e, patch: Partial<Pick<AppConfig, 'appearance' | 'behavior'>>) => {
    return applySave(patch || {});
  });

  ipcMain.handle('watch:add', async (_e, input: string) => {
    const cfg = getCache();
    const raw = String(input || '').trim();
    if (!raw) return { ok: false, error: '请输入代码或名称' };

    // 先尝试本地规范化；失败则走搜索接口取第一条
    let code: string | null = null;
    let name: string | undefined;
    const norm = normalizeInput(raw);
    if (norm) {
      code = norm.code;
    } else {
      try {
        const hits = await searchCodes(raw);
        if (hits.length) {
          code = hits[0].code;
          name = hits[0].name;
        }
      } catch {
        /* 忽略 */
      }
    }
    if (!code) return { ok: false, error: '无法识别的代码或名称' };
    // 统一为内部标准（小写），确保与自选列表中的已有项可比对
    code = code.toLowerCase();

    if (cfg.watchlist.some((w) => w.code === code)) {
      return { ok: false, error: '已在自选列表中' };
    }

    // 校验能否取到行情
    try {
      const probe = await probeCode(code);
      if (!probe.ok) return { ok: false, error: `${code} 暂无行情数据` };
      name = probe.name || name;
    } catch {
      return { ok: false, error: '网络异常，请稍后再试' };
    }

    // 保留接口返回的名称作为别名，界面显示更友好
    const item: WatchItem = { code, alias: name ? name.trim() : undefined };
    cfg.watchlist.push(item);
    persist(cfg);
    void refresh();
    return { ok: true, code, name: name || code };
  });

  ipcMain.handle('watch:remove', (_e, code: string) => {
    const cfg = getCache();
    const key = String(code).toLowerCase();
    cfg.watchlist = cfg.watchlist.filter((w) => w.code !== key);
    persist(cfg);
    void refresh();
    return cfg;
  });

  ipcMain.handle('watch:move', (_e, code: string, dir: -1 | 1) => {
    const cfg = getCache();
    const key = String(code).toLowerCase();
    const ordered = sortWatchlist(cfg.watchlist);
    const i = ordered.findIndex((w) => w.code === key);
    if (i < 0) return cfg;
    const pinnedCount = ordered.filter((w) => w.pinned).length;
    const isPinned = ordered[i].pinned === true;
    // 置顶项只能在自己的区内上下移动，普通项同理
    const lo = isPinned ? 0 : pinnedCount;
    const hi = isPinned ? pinnedCount - 1 : ordered.length - 1;
    const j = i + dir;
    if (j < lo || j > hi) return cfg;
    cfg.watchlist = moveToIndex(cfg.watchlist, key, j);
    persist(cfg);
    return cfg;
  });

  /** 拖拽排序：按前端给出的显示顺序重写数组 */
  ipcMain.handle('watch:reorder', (_e, codes: string[]) => {
    const cfg = getCache();
    const next = applyDisplayOrder(cfg.watchlist, Array.isArray(codes) ? codes : []);
    if (next.length === cfg.watchlist.length) {
      cfg.watchlist = next;
      persist(cfg);
    }
    return cfg;
  });

  /** 切换置顶 */
  ipcMain.handle('watch:pin', (_e, code: string) => {
    const cfg = getCache();
    const key = String(code).toLowerCase();
    const it = cfg.watchlist.find((w) => w.code === key);
    if (it) {
      it.pinned = !it.pinned;
      // 置顶/取消置顶后重新整理数组，保证「置顶项在前」的不变式
      cfg.watchlist = sortWatchlist(cfg.watchlist);
      persist(cfg);
    }
    return cfg;
  });

  /** 置顶并移到最前 */
  ipcMain.handle('watch:pin-top', (_e, code: string) => {
    const cfg = getCache();
    const key = String(code).toLowerCase();
    const it = cfg.watchlist.find((w) => w.code === key);
    if (it) {
      it.pinned = true;
      cfg.watchlist = moveToIndex(cfg.watchlist, key, 0);
      persist(cfg);
    }
    return cfg;
  });

  /** 移到最前（仅在本组内排第一，不改置顶状态） */
  ipcMain.handle('watch:to-front', (_e, code: string) => {
    const cfg = getCache();
    const key = String(code).toLowerCase();
    const it = cfg.watchlist.find((w) => w.code === key);
    if (it) {
      // 置顶项 -> 置顶区首位；普通项 -> 普通区首位（即所有置顶项之后）
      const pinnedCount = cfg.watchlist.filter((w) => w.pinned).length;
      const groupStart = it.pinned ? 0 : pinnedCount;
      cfg.watchlist = moveToIndex(cfg.watchlist, key, groupStart);
      persist(cfg);
    }
    return cfg;
  });

  ipcMain.handle('watch:search', async (_e, kw: string): Promise<SearchHit[]> => {
    try {
      const hits = await searchCodes(String(kw || ''));
      return hits.map((h) => ({ code: h.code, name: h.name, market: marketOf(h.code) }));
    } catch {
      return [];
    }
  });

  ipcMain.on('quotes:refresh', () => { void refresh(); });

  ipcMain.on('window:hide', () => {
    win?.hide();
    console.log('[hide] window hidden, visible =', win?.isVisible());
  });

  ipcMain.on('window:show', () => {
    win?.show();
    win?.focus();
    console.log('[show] window shown, visible =', win?.isVisible());
  });

  ipcMain.on('app:quit', () => quitApp());

  ipcMain.on('settings:toggle', (_e, open: boolean) => {
    settingsOpen = !!open;
    applyWindowStyle(getCache());
  });
}

/* ------------------------------------------------------------------ 启动 */

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      win.show();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.dingpan.pal');

    createWindow();
    createTray();
    setupIpc();

    const cfg = loadConfig();
    const err = registerHotkey(cfg);
    if (err) {
      console.warn(err);
      // 稍后推送到界面提示用户
      setTimeout(() => {
        if (win && !win.isDestroyed()) win.webContents.send('toast', err);
      }, 1500);
    }

    restartPolling();
    rebuildTrayMenu();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else win?.show();
    });
  });

  app.on('window-all-closed', () => {
    // 常驻托盘，不随窗口关闭退出
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    if (pollTimer) clearInterval(pollTimer);
  });
}

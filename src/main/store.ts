import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { defaultConfig, type AppConfig } from '../shared/types';

/**
 * 配置持久化：存放在 userData/config.json。
 * 读取时与默认值深合并，保证升级后新增字段有值、旧配置不丢。
 */

let cache: AppConfig | null = null;

function configPath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.min(max, Math.max(min, v));
}

function isHex(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : fallback;
}

/** 校验并修正配置，避免脏数据把界面搞崩 */
export function sanitize(input: Partial<AppConfig> | null | undefined): AppConfig {
  const d = defaultConfig();
  const raw = input || {};
  const a = (raw.appearance || {}) as AppConfig['appearance'];
  const b = (raw.behavior || {}) as AppConfig['behavior'];

  // 自选代码统一小写为内部标准（接口请求时会还原成规范大小写）
  // 同时去重：同一代码只保留第一次出现的那条，避免历史脏数据导致重复行
  const seen = new Set<string>();
  const watchlist = Array.isArray(raw.watchlist)
    ? raw.watchlist
        .filter((w) => w && typeof w.code === 'string' && w.code.trim())
        .map((w) => ({
          code: w.code.trim().toLowerCase(),
          alias: w.alias?.trim() || undefined,
          pinned: w.pinned === true
        }))
        .filter((w) => {
          if (seen.has(w.code)) return false;
          seen.add(w.code);
          return true;
        })
    : d.watchlist;

  return {
    watchlist,
    appearance: {
      bg: isHex(a.bg, d.appearance.bg),
      text: isHex(a.text, d.appearance.text),
      up: isHex(a.up, d.appearance.up),
      down: isHex(a.down, d.appearance.down),
      fontSize: clamp(a.fontSize, 10, 20, d.appearance.fontSize),
      rowHeight: clamp(a.rowHeight, 16, 40, d.appearance.rowHeight),
      width: clamp(a.width, 200, 460, d.appearance.width),
      visibleRows: clamp(a.visibleRows, 3, 24, d.appearance.visibleRows),
      radius: clamp(a.radius, 0, 16, d.appearance.radius),
      windowOpacity: clamp(a.windowOpacity, 0.2, 1, d.appearance.windowOpacity),
      redUp: typeof a.redUp === 'boolean' ? a.redUp : d.appearance.redUp,
      boldPrice: typeof a.boldPrice === 'boolean' ? a.boldPrice : d.appearance.boldPrice
    },
    behavior: {
      hotkey: typeof b.hotkey === 'string' && b.hotkey.trim() ? b.hotkey.trim() : d.behavior.hotkey,
      pollSeconds: clamp(b.pollSeconds, 5, 60, d.behavior.pollSeconds),
      alwaysOnTop: typeof b.alwaysOnTop === 'boolean' ? b.alwaysOnTop : d.behavior.alwaysOnTop,
      closeToTray: typeof b.closeToTray === 'boolean' ? b.closeToTray : d.behavior.closeToTray
    },
    window: {
      x: typeof raw.window?.x === 'number' ? raw.window.x : undefined,
      y: typeof raw.window?.y === 'number' ? raw.window.y : undefined
    }
  };
}

export function loadConfig(): AppConfig {
  if (cache) return cache;
  try {
    const txt = fs.readFileSync(configPath(), 'utf8');
    cache = sanitize(JSON.parse(txt));
  } catch {
    cache = defaultConfig();
  }
  return cache;
}

export function saveConfig(cfg: AppConfig): void {
  cache = cfg;
  try {
    const file = configPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (e) {
    console.error('保存配置失败', e);
  }
}

export function getCache(): AppConfig {
  return cache || loadConfig();
}

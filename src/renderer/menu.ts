/**
 * 轻量右键菜单。
 *
 * Electron 渲染层里用自绘菜单而不是系统菜单，原因：
 *   1. 系统菜单要过 IPC，且弹出时会阻塞主窗口的鼠标事件，拖拽排序体验会断；
 *   2. 自绘菜单可以直接跟随当前主题（背景/文字色），在「隐蔽」外观下更协调。
 */

export interface MenuItem {
  /** 分隔线 */
  separator?: boolean;
  label?: string;
  /** 右侧快捷键/状态提示 */
  hint?: string;
  disabled?: boolean;
  danger?: boolean;
  /** 前置图标（单字符即可，如 📌） */
  icon?: string;
  onClick?: () => void;
}

let current: HTMLElement | null = null;
let closeHandler: ((e: Event) => void) | null = null;

export function closeMenu(): void {
  if (!current) return;
  current.remove();
  current = null;
  if (closeHandler) {
    window.removeEventListener('pointerdown', closeHandler, true);
    window.removeEventListener('keydown', closeHandler as unknown as EventListener, true);
    window.removeEventListener('blur', closeHandler);
    closeHandler = null;
  }
}

export function showMenu(x: number, y: number, items: MenuItem[]): void {
  closeMenu();

  const menu = document.createElement('div');
  menu.className = 'ctx-menu';

  for (const it of items) {
    if (it.separator) {
      const sep = document.createElement('div');
      sep.className = 'ctx-sep';
      menu.appendChild(sep);
      continue;
    }
    const row = document.createElement('div');
    row.className = 'ctx-item';
    if (it.disabled) row.classList.add('disabled');
    if (it.danger) row.classList.add('danger');

    const ic = document.createElement('span');
    ic.className = 'ctx-icon';
    ic.textContent = it.icon || '';

    const lb = document.createElement('span');
    lb.className = 'ctx-label';
    lb.textContent = it.label || '';

    const hint = document.createElement('span');
    hint.className = 'ctx-hint';
    hint.textContent = it.hint || '';

    row.append(ic, lb, hint);
    if (!it.disabled && it.onClick) {
      row.onclick = (e) => {
        e.stopPropagation();
        closeMenu();
        it.onClick!();
      };
    }
    menu.appendChild(row);
  }

  // 先放到 body 外测量，避免闪烁
  menu.style.visibility = 'hidden';
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const maxX = window.innerWidth - rect.width - 4;
  const maxY = window.innerHeight - rect.height - 4;
  menu.style.left = `${Math.max(4, Math.min(x, maxX))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, maxY))}px`;
  menu.style.visibility = 'visible';

  current = menu;

  closeHandler = (e: Event): void => {
    if (e.type === 'pointerdown' && menu.contains(e.target as Node)) return;
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Escape') return;
    closeMenu();
  };
  // 捕获阶段监听，保证点到任何地方都能关
  window.setTimeout(() => {
    window.addEventListener('pointerdown', closeHandler!, true);
    window.addEventListener('keydown', closeHandler! as unknown as EventListener, true);
    window.addEventListener('blur', closeHandler!);
  }, 0);
}

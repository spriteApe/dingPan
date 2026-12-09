/**
 * 通用拖拽排序（鼠标）。
 *
 * 不依赖 HTML5 drag-and-drop —— Electron 里 `-webkit-app-region: drag`
 * 与原生 DnD 容易互相干扰，且原生 DnD 的落点指示不够细腻。
 * 这里用 pointer 事件自己算：
 *   - 位移超过阈值（5px）才进入拖拽态，避免影响单击；
 *   - 用一条指示线标出松手后会插到哪里；
 *   - 靠近列表上下边缘时自动滚动。
 *
 * 使用方只需提供一个容器，以及「把 DOM 顺序读成 code 数组」和「提交」两个回调。
 */

export interface DragSortOptions {
  /** 可排序项的选择器（相对 container） */
  itemSelector: string;
  /** 从元素上取排序键 */
  keyOf: (el: HTMLElement) => string;
  /**
   * 判断某个元素属于哪一组，返回组标识。
   * 返回值不同的元素之间不允许互相拖拽跨越（置顶项只能在置顶区内移动）。
   * 不提供则所有元素同组。
   */
  groupOf?: (el: HTMLElement) => string;
  /** 拖拽开始（此时应进入拖拽态，例如给容器加 class） */
  onStart?: (el: HTMLElement) => void;
  /** 拖拽结束，返回新的键顺序；若没有变化则不回调 */
  onDrop: (orderedKeys: string[]) => void;
  /** 拖拽中每次顺序变化时回调（用于实时预览），可选 */
  onPreview?: (orderedKeys: string[]) => void;
}

const THRESHOLD = 5;
const EDGE = 22;
const MAX_SPEED = 12;

export function enableDragSort(container: HTMLElement, opts: DragSortOptions): void {
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let dragEl: HTMLElement | null = null;
  let lastOrder: string[] = [];
  let autoScrollTimer: number | null = null;
  let autoScrollDir = 0;
  let pointerY = 0;

  const indicator = document.createElement('div');
  indicator.className = 'drag-indicator';
  indicator.hidden = true;

  const items = (): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>(opts.itemSelector));

  const keys = (): string[] => items().map((el) => opts.keyOf(el));

  const groupOf = (el: HTMLElement): string =>
    opts.groupOf ? opts.groupOf(el) : '';

  /**
   * 计算落点。
   *
   * 返回「被拖元素最终应该排在哪个同组元素之前」。
   * 落点始终被钳制在本组范围内 —— 置顶项无法被拖到普通区，普通项也无法被拖到置顶区，
   * 这样就保持了「置顶项恒在前」的不变式。
   *
   * 同组元素在 DOM 里是连续的（置顶区在上、普通区在下），
   * 所以只要找到同组区间的起止位置即可。
   */
  function computeDropTarget(y: number): { before: HTMLElement | null; anchor: HTMLElement } | null {
    const all = items();
    if (!dragEl) return null;
    const srcGroup = groupOf(dragEl);
    // 本组元素（排除被拖元素自己），保持 DOM 顺序
    const same = all.filter((el) => el !== dragEl && groupOf(el) === srcGroup);
    if (!same.length) return null;

    // 找到指针落在哪个同组元素之前
    let before: HTMLElement | null = null;
    for (const el of same) {
      const r = el.getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        before = el;
        break;
      }
    }
    // 落在本组末尾：插到本组最后一个元素之后
    const anchor = before || same[same.length - 1];
    return { before, anchor };
  }

  function stopAutoScroll(): void {
    if (autoScrollTimer !== null) {
      cancelAnimationFrame(autoScrollTimer);
      autoScrollTimer = null;
    }
    autoScrollDir = 0;
  }

  function tickAutoScroll(): void {
    if (!dragging || autoScrollDir === 0) {
      autoScrollTimer = null;
      return;
    }
    container.scrollTop += autoScrollDir;
    // 滚动后落点会变，重新算一次指示线位置
    placeIndicator();
    autoScrollTimer = requestAnimationFrame(tickAutoScroll);
  }

  function updateAutoScroll(y: number): void {
    const r = container.getBoundingClientRect();
    if (y < r.top + EDGE) {
      autoScrollDir = -Math.ceil(((r.top + EDGE - y) / EDGE) * MAX_SPEED);
    } else if (y > r.bottom - EDGE) {
      autoScrollDir = Math.ceil(((y - (r.bottom - EDGE)) / EDGE) * MAX_SPEED);
    } else {
      autoScrollDir = 0;
    }
    autoScrollDir = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, autoScrollDir));
    if (autoScrollDir !== 0 && autoScrollTimer === null) {
      autoScrollTimer = requestAnimationFrame(tickAutoScroll);
    } else if (autoScrollDir === 0) {
      stopAutoScroll();
    }
  }

  /** 计算当前指针应插入到第几个元素之前 */
  function insertionIndex(y: number): number {
    const list = items();
    for (let i = 0; i < list.length; i++) {
      const r = list[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) return i;
    }
    return list.length;
  }

  function placeIndicator(): void {
    const list = items();
    if (list.length === 0) return;
    const cRect = container.getBoundingClientRect();

    // 优先按「同组落点」显示，这样指示线与实际插入位置一致
    const target = computeDropTarget(pointerY);
    let y: number;
    if (target && target.before) {
      const r = target.before.getBoundingClientRect();
      y = r.top - cRect.top + container.scrollTop;
    } else if (target) {
      const r = target.anchor.getBoundingClientRect();
      y = r.bottom - cRect.top + container.scrollTop;
    } else {
      const idx = insertionIndex(pointerY);
      if (idx >= list.length) {
        const r = list[list.length - 1].getBoundingClientRect();
        y = r.bottom - cRect.top + container.scrollTop;
      } else {
        const r = list[idx].getBoundingClientRect();
        y = r.top - cRect.top + container.scrollTop;
      }
    }
    indicator.style.top = `${y - 1}px`;
    indicator.hidden = false;
  }

  function beginDrag(e: PointerEvent): void {
    dragging = true;
    container.classList.add('dragging');
    dragEl?.classList.add('drag-src');
    if (!indicator.isConnected) container.appendChild(indicator);
    lastOrder = keys();
    opts.onStart?.(dragEl!);
    updateAutoScroll(e.clientY);
  }

  function endDrag(commit: boolean): void {
    stopAutoScroll();
    if (dragEl) dragEl.classList.remove('drag-src');
    container.classList.remove('dragging');
    indicator.hidden = true;
    indicator.remove();

    if (dragging && commit) {
      const order = keys();
      const changed = order.length !== lastOrder.length || order.some((k, i) => k !== lastOrder[i]);
      if (changed) opts.onDrop(order);
    }
    dragging = false;
    dragEl = null;
    lastOrder = [];
  }

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(opts.itemSelector);
    if (!target || !container.contains(target)) return;
    // 点在按钮/输入框上时不启动拖拽
    if ((e.target as HTMLElement | null)?.closest('button, input, select, textarea')) return;
    dragEl = target;
    startX = e.clientX;
    startY = e.clientY;
    pointerY = e.clientY;
  });

  container.addEventListener('pointermove', (e) => {
    if (!dragEl) return;
    pointerY = e.clientY;
    if (!dragging) {
      if (Math.abs(e.clientX - startX) < THRESHOLD && Math.abs(e.clientY - startY) < THRESHOLD) return;
      beginDrag(e);
    }
    e.preventDefault();
    // 拖拽期间实时把源元素挪到落点，形成「跟着走」的直观反馈
    const target = computeDropTarget(pointerY);
    if (target) {
      if (target.before) {
        if (dragEl.nextElementSibling !== target.before) {
          container.insertBefore(dragEl, target.before);
        }
      } else {
        // 落到本组末尾：插到本组最后一个同组元素之后
        const anchor = target.anchor;
        if (anchor.nextElementSibling !== dragEl) {
          container.insertBefore(dragEl, anchor.nextElementSibling);
        }
      }
    }
    // 保持指示线在容器内（insertBefore 可能把它挤走）
    if (!indicator.isConnected) container.appendChild(indicator);
    placeIndicator();
    updateAutoScroll(pointerY);
    opts.onPreview?.(keys());
  });

  const finish = (commit: boolean) => (): void => {
    if (!dragEl) return;
    endDrag(commit);
  };

  container.addEventListener('pointerup', finish(true));
  container.addEventListener('pointercancel', finish(false));
  // 指针移出窗口时（比如快速拖到屏幕外）也要收尾
  window.addEventListener('blur', () => endDrag(true));
  container.addEventListener('pointerleave', (e) => {
    if (dragging && e.buttons === 0) endDrag(true);
  });

  // 拖拽期间屏蔽文本选择
  container.addEventListener('selectstart', (e) => {
    if (dragging) e.preventDefault();
  });
}

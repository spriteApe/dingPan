import type { WatchItem } from './types';

/**
 * 自选列表排序规则（主进程与渲染层共用，保证两边显示一致）。
 *
 * 模型说明：
 * - `watchlist` 数组本身存的是 **显示顺序**（用户拖出来的顺序）。
 * - 置顶项在显示时统一提到数组头部，形成「置顶区 + 普通区」两段结构。
 * - 两区内部各自保持数组里的相对顺序。
 *
 * 关键语义 —— **取消置顶时条目留在原位**：
 *   数组里 a 在置顶区第 2 位（b, a, c, d），用户取消 a 的置顶，
 *   显示变成 b, c, d, a？不对 —— 应该是 b, a, c, d（a 掉到普通区首位）。
 *
 *   为了实现这一点，数组里存的不是纯粹的显示顺序，而是
 *   「置顶项在前 + 普通项按用户排的顺序」两部分拼接。
 *   取消置顶时，a 从置顶区末尾挪到普通区首位 —— 这正是 sortWatchlist
 *   用 filter 稳定分区时自然发生的行为。
 *
 * 所有会改变顺序的操作，最终都要保证数组满足「置顶项在前」这一不变式。
 */

/** 按显示顺序返回列表：置顶项在前，普通项在后，各区内部保持相对顺序 */
export function sortWatchlist(list: WatchItem[]): WatchItem[] {
  const pinned = list.filter((w) => w.pinned);
  const normal = list.filter((w) => !w.pinned);
  return [...pinned, ...normal];
}

/**
 * 把传入的顺序写回数组，并强制满足「置顶项在前」的不变式。
 *
 * 传入的 codes 是期望的**显示顺序**：
 *   - 置顶项按传入顺序排到头部；
 *   - 普通项按传入顺序排在其后；
 *   - 两区内部的相对顺序都按传入顺序保留。
 */
export function applyDisplayOrder(list: WatchItem[], codes: string[]): WatchItem[] {
  const byCode = new Map(list.map((w) => [w.code, w]));
  const picked = new Set<string>();

  const ordered: WatchItem[] = [];
  for (const c of codes) {
    const key = String(c || '').toLowerCase();
    const it = byCode.get(key);
    if (it && !picked.has(key)) {
      ordered.push(it);
      picked.add(key);
    }
  }
  // 兜底：前端没提到的项保持原相对位置接在后面，避免丢数据
  for (const w of list) {
    if (!picked.has(w.code)) {
      ordered.push(w);
      picked.add(w.code);
    }
  }
  return sortWatchlist(ordered);
}

/** 该代码在显示顺序中的下标（找不到返回 -1） */
export function displayIndex(list: WatchItem[], code: string): number {
  const key = code.toLowerCase();
  return sortWatchlist(list).findIndex((w) => w.code === key);
}

/**
 * 把 code 移到显示顺序中的 targetIndex 位置。
 *
 * targetIndex 是「显示顺序」下的下标。置顶项只能移到置顶区内，
 * 普通项只能移到普通区内 —— 避免出现「置顶项被排到普通区后面」
 * 或「普通项插到置顶区中间」这种违反不变式的状态。
 */
export function moveToIndex(list: WatchItem[], code: string, targetIndex: number): WatchItem[] {
  const key = code.toLowerCase();
  const ordered = sortWatchlist(list);
  const from = ordered.findIndex((w) => w.code === key);
  if (from < 0) return list;

  const pinnedCount = ordered.filter((w) => w.pinned).length;
  const isPinned = ordered[from].pinned === true;
  // 置顶区范围 [0, pinnedCount)，普通区范围 [pinnedCount, len)
  const lo = isPinned ? 0 : pinnedCount;
  const hi = isPinned ? pinnedCount - 1 : ordered.length - 1;
  const to = Math.max(lo, Math.min(hi, targetIndex));
  if (from === to) return list;

  const [it] = ordered.splice(from, 1);
  ordered.splice(to, 0, it);
  return sortWatchlist(ordered);
}

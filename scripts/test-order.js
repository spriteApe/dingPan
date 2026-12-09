/* 排序逻辑测试：置顶 / 移到最前 / 拖拽重排 的纯函数行为 */
const { sortWatchlist, applyDisplayOrder, moveToIndex } = require('../dist/shared/order.js');

let pass = 0;
let fail = 0;

function check(name, got, want) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) {
    pass++;
  } else {
    fail++;
    console.log(`FAIL  ${name}\n      得到 ${g}\n      期望 ${w}`);
  }
}

const codes = (list) => list.map((w) => w.code);
const mk = (arr) => arr.map(([c, p]) => ({ code: c, pinned: !!p }));

/* 1. sortWatchlist：置顶项在前，各区内部保持相对顺序 */
{
  const list = mk([['a'], ['b'], ['c', 1], ['d', 1], ['e']]);
  check('sortWatchlist 置顶项提前', codes(sortWatchlist(list)), ['c', 'd', 'a', 'b', 'e']);
}

/* 2. applyDisplayOrder：按传入的显示顺序写回 */
{
  const list = mk([['a'], ['b'], ['c']]);
  check('applyDisplayOrder 反转', codes(applyDisplayOrder(list, ['c', 'b', 'a'])), ['c', 'b', 'a']);
}

/* 3. applyDisplayOrder：置顶项即使传在后面，也会被提到头部（不变式） */
{
  const list = mk([['a', 1], ['b'], ['c']]);
  const r = applyDisplayOrder(list, ['b', 'c', 'a']);
  check('applyDisplayOrder 保持置顶在前', codes(r), ['a', 'b', 'c']);
}

/* 4. applyDisplayOrder：漏传的项不能丢 */
{
  const list = mk([['a'], ['b'], ['c']]);
  const r = applyDisplayOrder(list, ['c', 'a']);
  check('applyDisplayOrder 兜底不丢数据', codes(r), ['c', 'a', 'b']);
}

/* 5. applyDisplayOrder：重复项只保留一个 */
{
  const list = mk([['a'], ['b']]);
  const r = applyDisplayOrder(list, ['a', 'a', 'b']);
  check('applyDisplayOrder 去重', codes(r), ['a', 'b']);
}

/* 6. moveToIndex：置顶项只能在置顶区内移动 */
{
  const list = mk([['a', 1], ['b', 1], ['c'], ['d']]);
  // 把 a 移到下标 3 —— 应被钳制到置顶区末尾（1）
  const r = moveToIndex(list, 'a', 3);
  check('moveToIndex 置顶项不越区', codes(r), ['b', 'a', 'c', 'd']);
}

/* 7. moveToIndex：普通项不能移到置顶区 */
{
  const list = mk([['a', 1], ['b', 1], ['c'], ['d']]);
  const r = moveToIndex(list, 'c', 0);
  check('moveToIndex 普通项不越区', codes(r), ['a', 'b', 'c', 'd']);
}

/* 8. moveToIndex：普通项在本区内正常移动 */
{
  const list = mk([['a', 1], ['b'], ['c'], ['d']]);
  const r = moveToIndex(list, 'd', 1);
  check('moveToIndex 普通项区内移动', codes(r), ['a', 'd', 'b', 'c']);
}

/* 9. moveToIndex：找不到的代码原样返回 */
{
  const list = mk([['a'], ['b']]);
  check('moveToIndex 未知代码', codes(moveToIndex(list, 'zzz', 0)), ['a', 'b']);
}

/* 10. 组合场景：置顶 + 拖拽重排后，仍满足「置顶在前」 */
{
  let list = mk([['a'], ['b'], ['c'], ['d']]);
  list = applyDisplayOrder(list, ['d', 'c', 'b', 'a']);
  list = list.map((w) => (w.code === 'c' ? { ...w, pinned: true } : w));
  list = sortWatchlist(list);
  list = applyDisplayOrder(list, ['a', 'd', 'b', 'c']);
  check('组合场景 置顶项仍在前', codes(list), ['c', 'a', 'd', 'b']);
}

/* 11. 取消置顶后条目留在原位（不跳到末尾） */
{
  let list = mk([['a', 1], ['b'], ['c'], ['d']]);
  // 拖拽：b 拖到 a 前面（a 是置顶项，会被提到头部，所以显示仍是 a* b c d）
  list = applyDisplayOrder(list, ['b', 'a', 'c', 'd']);
  check('拖拽后置顶项仍在前', codes(list), ['a', 'b', 'c', 'd']);
  // 取消 a 的置顶 -> a 从置顶区掉到普通区首位，位置不跳到末尾
  list = list.map((w) => (w.code === 'a' ? { ...w, pinned: false } : w));
  list = sortWatchlist(list);
  check('取消置顶后落在普通区首位', codes(list), ['a', 'b', 'c', 'd']);
}

/* 12. 取消置顶后不跳到列表末尾（b 取消置顶时应留在原位） */
{
  let list = mk([['a', 1], ['b', 1], ['c'], ['d']]);
  // b 在置顶区第 2 位；取消置顶后应落到普通区首位，而不是末尾
  list = list.map((w) => (w.code === 'b' ? { ...w, pinned: false } : w));
  list = sortWatchlist(list);
  check('取消置顶不跳到末尾', codes(list), ['a', 'b', 'c', 'd']);
}

console.log(`\n排序逻辑: ${pass} 通过, ${fail} 失败`);
process.exit(fail > 0 ? 1 : 0);

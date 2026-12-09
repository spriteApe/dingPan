#!/usr/bin/env node
/**
 * 打包前的输出目录准备。
 *
 * 背景：electron-builder 每次打包都会先清空 `release/win-unpacked`。
 * 如果上一次打包的产物还被占用（最典型的是 Windows Defender 实时防护
 * 正在扫描 `resources/app.asar`，或者用户还开着 `盯盘小助手.exe`），
 * 清空就会失败并报：
 *   EBUSY: resource busy or locked, unlink '...\release\win-unpacked\resources\app.asar'
 *
 * 对策：不去碰被锁的旧目录，改用一个全新的空目录作为输出。
 *   1. 若 `release` 不存在 → 直接建一个空的。
 *   2. 若 `release` 存在且能整体改名 → 改名为 `release.bak-<时间戳>`，
 *      再建一个全新的空 `release`，然后尽力删掉备份（删不掉就留着，无害）。
 *   3. 若 `release` 被锁、改名失败 → 退到 `release-<时间戳>` 作为本次输出目录，
 *      并通过 `.release-output` 文件告诉后面的 electron-builder 用哪个目录。
 *
 * 用法：
 *   node scripts/prepare-release.js          # 自动选目录
 *   node scripts/prepare-release.js --keep   # 只清空不备份（release 可写时）
 *
 * 输出：把选定的目录名写进 `.release-output`，由 package.json 的 dist 脚本读取。
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASE = 'release';
const POINTER = path.join(ROOT, '.release-output');

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

/** 尽力删除目录，失败不抛错（被锁时删不掉很正常） */
function tryRemove(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 300 });
    return true;
  } catch {
    return false;
  }
}

/** 检查目录是否可写：尝试在其中创建并删除一个探测文件 */
function isWritable(dir) {
  const probe = path.join(dir, `.write-probe-${process.pid}`);
  try {
    fs.writeFileSync(probe, 'x');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function main() {
  const basePath = path.join(ROOT, BASE);
  let chosen = BASE;
  const notes = [];

  if (!exists(basePath)) {
    fs.mkdirSync(basePath, { recursive: true });
    notes.push(`创建空目录 ${BASE}`);
  } else if (isWritable(basePath)) {
    // 目录可写，说明没有被整体锁住，但仍然可能有单个文件被锁（app.asar）。
    // 为保险起见：能改名就改名挪走，避免 electron-builder 去删它。
    const bak = `${BASE}.bak-${stamp()}`;
    try {
      fs.renameSync(basePath, path.join(ROOT, bak));
      fs.mkdirSync(basePath, { recursive: true });
      notes.push(`旧目录改名为 ${bak}`);
      if (tryRemove(path.join(ROOT, bak))) {
        notes.push(`已删除备份 ${bak}`);
      } else {
        notes.push(`备份 ${bak} 暂时删不掉（被占用），已保留，可稍后手动删除`);
      }
    } catch {
      chosen = `${BASE}-${stamp()}`;
      fs.mkdirSync(path.join(ROOT, chosen), { recursive: true });
      notes.push(`旧目录无法改名，本次改用全新目录 ${chosen}`);
    }
  } else {
    chosen = `${BASE}-${stamp()}`;
    fs.mkdirSync(path.join(ROOT, chosen), { recursive: true });
    notes.push(`旧目录被占用（多半是杀软正在扫描 app.asar），本次改用全新目录 ${chosen}`);
  }

  fs.writeFileSync(POINTER, chosen, 'utf8');

  console.log('[prepare-release] 输出目录:', chosen);
  for (const n of notes) console.log('[prepare-release]  -', n);
  if (chosen !== BASE) {
    console.log('[prepare-release] 提示：被占用的旧目录可以稍后手动删除，不影响本次打包。');
  }
}

main();

#!/usr/bin/env node
/**
 * 读取 `.release-output`（由 prepare-release.js 写入），
 * 执行 electron-builder，并把产物统一归集到 `release/`。
 *
 * 为什么不直接在 package.json 里写 `-c.directories.output=xxx`：
 * Windows 下 npm scripts 里传 `-c.xxx=yyy` 这种点号参数，
 * 经 cmd 解析后容易出岔子；用 Node 起子进程最稳，也方便做产物归集。
 *
 * 用法：node scripts/run-builder.js [额外参数...]
 *   node scripts/run-builder.js               # 打 NSIS 安装包
 *   node scripts/run-builder.js portable      # 打便携版
 *   node scripts/run-builder.js --dir         # 只出 win-unpacked
 */

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const POINTER = path.join(ROOT, '.release-output');
const FINAL_DIR = path.join(ROOT, 'release');

function readOutputDir() {
  if (fs.existsSync(POINTER)) {
    const name = fs.readFileSync(POINTER, 'utf8').trim();
    if (name && !/[\\/:]/.test(name)) return name;
  }
  return 'release';
}

/** 把临时输出目录里的产物搬到 release/，跳过被占用的文件 */
function collectArtifacts(tmpDir) {
  if (path.resolve(tmpDir) === path.resolve(FINAL_DIR)) return;
  if (!fs.existsSync(FINAL_DIR)) fs.mkdirSync(FINAL_DIR, { recursive: true });

  const entries = fs.readdirSync(tmpDir);
  let moved = 0;
  const skipped = [];

  for (const name of entries) {
    // win-unpacked 体积大且常被占用，跳过；需要时用 --dir 直接看临时目录
    if (name === 'win-unpacked' || name === 'win-unpacked.tmp') continue;
    const src = path.join(tmpDir, name);
    const dst = path.join(FINAL_DIR, name);
    try {
      if (fs.existsSync(dst)) fs.rmSync(dst, { recursive: true, force: true, maxRetries: 1 });
      fs.renameSync(src, dst);
      moved++;
      console.log(`[run-builder] 产物已归集: ${name}`);
    } catch (e) {
      skipped.push(name);
    }
  }

  if (skipped.length) {
    console.log(`[run-builder] 以下产物没能移动到 release/（被占用），仍在 ${tmpDir}/ 里：`);
    for (const s of skipped) console.log('  -', s);
  }
  if (moved) console.log(`[run-builder] 共归集 ${moved} 个产物到 release/`);
}

function main() {
  const outDir = readOutputDir();
  const extra = process.argv.slice(2);

  // 便携版 / 目录模式不需要 NSIS 相关参数，统一交给 electron-builder 自己判断
  const args = ['--win', ...extra, `-c.directories.output=${outDir}`];

  const bin = path.join(
    ROOT,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder'
  );

  console.log(`[run-builder] 输出目录: ${outDir}`);
  const r = spawnSync(bin, args, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });

  if (r.status === 0) {
    collectArtifacts(path.join(ROOT, outDir));
  } else {
    console.error(`[run-builder] electron-builder 退出码 ${r.status}`);
  }
  process.exit(r.status === null ? 1 : r.status);
}

main();

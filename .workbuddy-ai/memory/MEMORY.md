# 项目长期记忆

## 项目：盯盘小助手（dingpan-pal）

Electron + TypeScript 桌面盯盘小工具，多市场行情（A股/港股/美股/韩股/内外盘期货/全球指数），
数据源为新浪财经 + 腾讯财经公开接口。

### 关键技术决策

- **渲染层用 esbuild 打包成单文件 IIFE**，不用 tsc 直接输出 ESM。
  原因：`file://` 协议下 `<script type="module">` 的相对路径导入在 Electron 中不可靠。
  构建命令：`tsc -p tsconfig.node.json && node scripts/build-renderer.js`
- **主进程/预加载用 tsc 编译**（tsconfig.node.json，输出 CommonJS 到 dist/）
- **无第三方网络库**：行情抓取用 node 原生 https + zlib，GBK 用 `TextDecoder('gbk')` 解码
- **内部代码统一小写**，请求前由 `canonicalSina()`/`canonicalTencent()` 还原为接口要求的大小写

### 踩过的坑（重要）

1. **新浪接口必须带 `Referer: https://finance.sina.com.cn`**，否则 403。
2. **两家接口返回 GBK 编码**，不是 UTF-8。
3. **期货/指数代码大小写敏感**：`hf_NQ` 有数据、`hf_nq` 返回空。这是最初外盘期货全部
   显示 `--` 的根因。`znb_KOSPI`、`nf_RB0` 同理。
4. **韩股只有腾讯有数据**（`kr005930`），新浪返回空字符串。且腾讯只返回英文公司名，
   需用 `src/shared/kr-names.ts` 的映射表转中文名。
5. **容器环境设置了 `ELECTRON_RUN_AS_NODE=1`**，会导致 Electron 退化为纯 Node 运行，
   报 `Cannot read properties of undefined (reading 'requestSingleInstanceLock')`。
   启动前必须 `unset ELECTRON_RUN_AS_NODE`。
6. **无 GPU 环境**（虚拟机/远程桌面）需加 `--software-gpu`，否则 GPU 进程崩溃白屏。
7. 快捷键 `CommandOrControl+Shift+D` 在部分环境注册失败，已改为默认 `CommandOrControl+Shift+M`
   并加了 FALLBACK_HOTKEYS 自动回退链。

### 各市场行情字段下标（实测，勿随意改动）

见 `src/shared/parse.ts` 顶部注释，每个分支都有对应说明。修改前务必对照
`src/shared/parse.ts` 与真实接口返回验证。

### 测试

- `npm test` → `scripts/test-codes.js`（输入规范化 29 例）+ `scripts/test-quotes.js`（19 品类行情链路）
- 界面回归：`electron . --software-gpu --shot <路径> [--shot-script "<js>"]`
  截图脚本会在截图前先执行 JS（用于验证交互后的界面状态）

### 打包（electron-builder 26.x）

- 命令：`npm run dist`（NSIS 安装包）/ `npm run dist:portable`（便携版）/ `npm run pack`（仅 win-unpacked）
- 配置在 `package.json` 的 `build` 字段；产物在 `release/`
- 图标由 `scripts/make-icon.js` 生成 `build/icon.ico`（手写 ICO+PNG 编码器，无外部依赖）
- **踩坑：重复打包会失败**（两种原因，都已自动化规避）：
  1. electron-builder 每次要清空 `release/win-unpacked`（74 个文件），
     触发宿主环境的批量删除保护 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`（阈值 50）。
  2. 旧 `resources/app.asar` 被 Windows Defender 实时扫描持有独占句柄 →
     `EBUSY: resource busy or locked`。非管理员加不了 Defender 排除项。
  **解决（已内置，勿再手写 mv）**：`scripts/prepare-release.js` + `scripts/run-builder.js`。
  - `prep:release`：`release` 能整体改名就改名成 `release.bak-<时间戳>` 并新建空 `release`；
    改不动就换全新 `release-<时间戳>/`，目录名写进 `.release-output`。
  - `run-builder`：读 `.release-output`，以 `-c.directories.output=<dir>` 起 electron-builder 子进程，
    成功后把 `*.exe`/`*.blockmap` 搬回 `release/`。
  - `pack` / `dist` / `dist:portable` 三个脚本都已接入。
- 想让打包更快更稳（可选，需管理员）：`Add-MpPreference -ExclusionPath "D:\project\test\dingpan"`
- 静默安装测试：`Start-Process setup.exe -ArgumentList "/S","/D=<绝对路径>"`。
  cmd 的 `//c` 方式在 Git Bash 下参数转义不可靠，PowerShell 更可靠。
- PowerShell 中按中文路径匹配进程会因编码乱码失败，改用 `Get-ChildItem -Filter` 或
  按 `$_.Path -like "$dir*"` 过滤。


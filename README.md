# 盯盘小助手（dingpan-pal）

一款基于 **Electron + TypeScript** 的轻量多市场盯盘小工具。窗口极小、可全局快捷键一键隐藏，
支持 A股、港股、美股、韩股、国内期货、外盘期货、全球指数等品类，
行情数据来自 **新浪财经** 与 **腾讯财经** 公开接口。

![主界面](docs/screenshot.png)

## 功能特性

| 能力 | 说明 |
|---|---|
| 多市场 | A股 / 港股 / 美股 / 韩股 / 国内期货 / 外盘期货 / 全球指数（纳指、道指、标普、KOSPI 等） |
| 双数据源 | 新浪 `hq.sinajs.cn` + 腾讯 `qt.gtimg.cn`，主源失败自动换源兜底 |
| 一键隐藏 | 全局快捷键（默认 `Ctrl+Shift+M`）随时显示/隐藏，首选键被占用时自动回退备用键 |
| 界面极小 | 无边框透明小窗，可拖动、可置顶、可调不透明度，适合贴在屏幕角落 |
| 深度换肤 | 背景色 / 文字色 / 涨色 / 跌色 / 字号 / 行高 / 宽度 / 行数 / 圆角 / 不透明度，另有 4 套预设主题 |
| 涨跌配色 | 支持「红涨绿跌」（A股习惯）与「绿涨红跌」（欧美习惯）一键切换 |
| 智能添加 | 输入代码或中文名称（如 `600519`、`中国平安`、`AAPL`、`CL`、`RB0`、`KOSPI`）即可添加，支持搜索联想 |
| 实时刷新 | 可配置 5–60 秒轮询间隔，价格变动时行背景闪烁提示 |
| 常驻托盘 | 关闭窗口不退出，托盘菜单可显示/隐藏、立即刷新、查看当前快捷键、退出 |

## 快速开始

```bash
npm install       # 安装依赖
npm start         # 构建并启动
npm run build     # 仅构建
npm test          # 运行测试（输入规范化 + 行情链路回归）
```

构建产物位于 `dist/`：

```
dist/
├── main/         主进程（窗口、托盘、快捷键、IPC、配置持久化）
├── preload/      预加载脚本（contextBridge 安全桥接）
├── shared/       主进程与渲染层共用（类型、代码规范化、行情解析、韩股中文名）
└── web/          渲染层（index.html / style.css / app.js）
```

## 打包成安装包

### 一条命令

```bash
npm run dist
```

产物输出到 `release/`：

| 文件 | 说明 |
|---|---|
| `盯盘小助手-1.0.0-x64-setup.exe` | **NSIS 安装包**（推荐） |
| `盯盘小助手-1.0.0-portable.exe` | 便携版单文件 exe（`npm run dist:portable`） |

### 打包流程（含自动避让文件占用）

`npm run dist` 内部按三步走：

```
npm run build          # tsc 编译主进程 + esbuild 打包渲染层
npm run prep:release   # 准备一个干净的输出目录
node scripts/run-builder.js  # 调 electron-builder，并把产物归集到 release/
```

`scripts/prepare-release.js` 的作用是**避免 electron-builder 去删除被占用的旧文件**：

1. `release/` 不存在 → 直接新建空目录。
2. `release/` 存在且可整体改名 → 改名为 `release.bak-<时间戳>`，新建空 `release`，然后尽力删除备份。
3. `release/` 被锁（改名失败）→ 本次改用全新的 `release-<时间戳>/` 作为输出目录，
   打完包后 `scripts/run-builder.js` 会把 `*.exe` 等产物搬回 `release/`。

被占用的旧目录（通常是 `release/win-unpacked/resources/app.asar`）可以稍后手动删除，不影响本次打包。

### 相关命令

```bash
npm run dist           # 打安装包（NSIS）
npm run dist:portable  # 打便携版（单文件 exe，免安装）
npm run pack           # 只产出 win-unpacked 目录（调试打包问题用，最快）
npm run prep:release   # 单独执行输出目录准备（排查打包问题时用）
npm run icon           # 重新生成 build/icon.ico 应用图标
```

### 安装包特性

- 中文安装界面（NSIS `language: 2052`）
- 可选安装路径（`allowToChangeInstallationDirectory`）
- 创建桌面 + 开始菜单快捷方式
- 按用户安装（`perMachine: false`），默认不需管理员权限
- 卸载时保留用户配置（`deleteAppDataOnUninstall: false`）

### 打包配置说明

配置写在 `package.json` 的 `build` 字段：

```jsonc
{
  "build": {
    "appId": "com.dingpan.pal",          // 应用唯一标识
    "directories": {
      "output": "release",               // 产物输出目录
      "buildResources": "build"          // 图标等资源目录
    },
    "files": [                           // 打进 app.asar 的文件
      "dist/**/*",
      "assets/**/*",
      "package.json"
    ],
    "win": {
      "icon": "build/icon.ico",
      "target": [{ "target": "nsis", "arch": ["x64"] }],
      "artifactName": "${productName}-${version}-${arch}-setup.${ext}"
    },
    "nsis": {
      "oneClick": false,                 // 显示安装向导而非一键静默安装
      "allowToChangeInstallationDirectory": true,
      "shortcutName": "盯盘小助手",
      "language": "2052"                 // 简体中文
    }
  }
}
```

### 代码签名（可选）

未签名时安装会弹出 SmartScreen 警告（「Windows 已保护你的电脑」），用户点「更多信息 → 仍要运行」即可。
如需消除警告，需购买代码签名证书（OV/EV），在 `build` 中补充：

```jsonc
{
  "build": {
    "win": {
      "certificateFile": "path/to/cert.pfx",
      "certificatePassword": "${env.CERT_PASSWORD}"
    }
  }
}
```

### 打包常见问题

| 现象 | 原因与处理 |
|---|---|
| `Cannot find module 'app-builder-bin'` | 网络问题，执行 `npm i -D electron-builder` 重装 |
| 首次打包很慢 | 需下载 Electron 二进制与 NSIS 工具链，已缓存到 `.cache/electron` |
| 杀毒软件误报 | 未签名的 Electron 应用常见误报，可加白名单或配置签名 |
| 打包后界面空白 | 检查 `files` 是否包含 `dist/**/*`；本项目渲染层产物在 `dist/web` |
| 找不到 `dist/web` | 打包前必须先 `npm run build`，`dist` 命令已内置该步骤 |
| `EBUSY: resource busy or locked, unlink '...app.asar'` | 旧产物被占用（Windows Defender 实时扫描 `app.asar`，或程序还在运行）。现已由 `scripts/prepare-release.js` 自动改用全新输出目录规避，直接重跑即可 |
| `Response code 502`（下载 NSIS 工具链时） | 网络抖动，重跑 `npm run dist` |
| `SAFE_DELETE_BULK_CONFIRM_REQUIRED` | 宿主环境的批量删除保护（阈值 50 个文件），`prep:release` 已避免触发 |

#### 关于 `EBUSY app.asar`

根因是 Windows Defender 的实时防护会在 `app.asar` 刚写入时对它持有独占句柄，
导致 electron-builder 下一次打包清理旧目录时删不掉。两个层面的处理：

1. **已内置规避**：`npm run dist` 不再原地覆盖 `release/`，被锁就换新目录（见上一节）。
2. **彻底解决（可选，需要管理员权限）**：把项目目录加入 Defender 排除列表，能顺带加快打包：

   ```powershell
   # 以管理员身份运行 PowerShell
   Add-MpPreference -ExclusionPath "D:\project\test\dingpan"
   ```

   或在「Windows 安全中心 → 病毒和威胁防护 → 管理设置 → 排除项」里添加该文件夹。

   注意：排除项会降低该目录的安全防护，请只排除自己信任的代码目录。

清理历史遗留的被锁目录：

```bash
# 关掉所有 盯盘小助手.exe 后再执行
rm -rf release/win-unpacked
# 如果仍失败，等 10~30 秒让杀软扫描结束后重试，或直接留着不管（不影响后续打包）
```


> **注意**：`release/`、`release-<时间戳>/` 与 `.cache/` 体积较大（约 200MB+），已加入 `.gitignore`。


## 使用说明

### 添加自选

在设置面板「自选」页输入以下任一形式：

| 输入示例 | 解析结果 | 说明 |
|---|---|---|
| `600519` / `000001` / `430047` | `sh600519` / `sz000001` / `bj430047` | A股，按首位自动判断交易所 |
| `hk00700` / `700` | `hk00700` | 港股 |
| `AAPL` / `TSLA` | `gb_aapl` / `gb_tsla` | 美股 |
| `kr005930` | `kr005930` | 韩股 |
| `CL` / `hf_NQ` / `黄金` | `hf_cl` / `hf_nq` | 外盘期货 |
| `RB0` / `AU0` / `RB2601` | `nf_rb0` / `nf_au0` / `nf_rb2601` | 国内期货（连续/具体合约） |
| `nasdaq` / `dji` / `sp500` | `int_nasdaq` / `int_dji` / `int_sp500` | 美股指数 |
| `KOSPI` / `KOSDAQ` / `UKX` | `znb_kospi` / `znb_kosdaq` / `znb_ukx` | 全球指数 |
| `中国平安` | `sh601318` | 中文名走腾讯搜索联想 |

> 期货与指数不在腾讯的股票搜索库内，请直接输入品种代码（如 `CL`、`RB0`、`KOSPI`）。

### 快捷键

默认 `Ctrl+Shift+M`（macOS 为 `Cmd+Shift+M`）。可在「行为」页自定义，格式参考 Electron Accelerator：
`Ctrl+Shift+D`、`Alt+\``、`CommandOrControl+Shift+M`。

若所设快捷键被其他程序占用，应用会自动尝试备用键并在界面提示当前实际生效的键。

### 隐蔽使用建议

1. 打开「外观」页点击 **隐蔽** 预设：字号缩小、文字变暗、背景接近纯黑、不透明度降至 72%。
2. 进一步把「不透明度」拉到 20–40%，窗口几乎不可见但仍可读取涨跌。
3. 用快捷键随时隐藏/唤出，比点击任务栏更不容易被发现。
4. 关闭窗口不退出，托盘图标常驻。

## 行情接口说明

### 数据源与代码格式

| 品类 | 代码格式 | 主数据源 | 接口字段位置 |
|---|---|---|---|
| A股 | `sh600519` / `sz000001` / `bj430047` | 新浪 | 名称[0] 昨收[2] 现价[3] |
| 港股 | `hk00700` | 新浪 | 中文名[1] 现价[6] 涨跌[7] 涨跌幅[8] |
| 美股 | `gb_aapl` | 新浪 | 名称[0] 现价[1] 涨跌幅[2] 涨跌额[4] |
| 美股指数 | `int_nasdaq` / `int_dji` / `int_sp500` | 新浪 | 名称[0] 现价[1] 涨跌额[2] 涨跌幅[3] |
| 全球指数 | `znb_KOSPI` / `znb_KOSDAQ` / `znb_UKX` | 新浪 | 名称[0] 现价[1] 涨跌额[2] 涨跌幅[3] |
| 外盘期货 | `hf_CL` / `hf_GC` / `hf_NQ` / `hf_ES` | 新浪 | 现价[0] 昨收[7] 名称[13] |
| 国内期货 | `nf_RB0` / `nf_AU0` / `nf_RB2601` | 新浪 | 名称[0] 现价[8] 昨结[10] |
| 韩股 | `kr005930` / `kr000660` | **腾讯**（新浪无韩股数据） | 名称[1] 现价[3] 时间[30] 涨跌[31] 涨跌幅[32] |

### 重要约束

- **新浪接口必须带 `Referer: https://finance.sina.com.cn`**，否则返回 403。
- 两家接口均为 **GBK 编码**，代码内需用 `TextDecoder('gbk')` 解码。
- **期货与指数代码大小写敏感**：`hf_NQ` 有数据而 `hf_nq` 无数据。内部统一使用小写，
  请求前由 `canonicalSina()` / `canonicalTencent()` 还原为规范大小写。
- 韩股仅腾讯提供数据，且只返回英文名 —— `src/shared/kr-names.ts` 提供常用标的的中文名映射。
- 腾讯搜索接口 `smartbox.gtimg.cn` 支持中文名/拼音检索，返回 `\uXXXX` 转义需解码。

## 项目结构

```
src/
├── shared/
│   ├── types.ts       类型定义、默认配置
│   ├── codes.ts       代码规范化（用户输入 -> 接口代码）
│   ├── parse.ts       行情字段解析（各市场下标规则）
│   └── kr-names.ts    韩股中文名映射
├── main/
│   ├── index.ts       窗口 / 托盘 / 快捷键 / IPC / 轮询
│   ├── quotes.ts      行情抓取与搜索（纯 node http，无额外依赖）
│   └── store.ts       配置持久化与校验
├── preload/index.ts   contextBridge 安全桥接
└── renderer/
    ├── index.html     界面结构
    ├── style.css      主题变量驱动的样式
    └── app.ts         渲染逻辑
```

## 安全说明

- `contextIsolation: true`、`nodeIntegration: false`，渲染层无法直接访问 Node API。
- CSP 禁止外部脚本与资源加载。
- 配置以 JSON 存于 `userData/config.json`，读取时逐字段校验并钳制到合法范围。

## 环境变量注意事项

在某些容器 / CI 环境中存在 `ELECTRON_RUN_AS_NODE=1`，会导致 Electron 退化为纯 Node 运行而报错。
此时需先清除该变量：

```bash
unset ELECTRON_RUN_AS_NODE
```

无 GPU 环境（虚拟机 / 远程桌面）可加 `--software-gpu` 参数回退软件渲染。

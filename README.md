# javdb-magnet-pipeline

**简体中文** | [English](./README_EN.md)

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](#为什么选择它)
[![MCP Ready](https://img.shields.io/badge/MCP-stdio%20Server-6e56cf)](#ai-agent--mcp-接入)
[![Release](https://img.shields.io/github/v/release/KLsingDis/javdb-magnet-pipeline)](https://github.com/KLsingDis/javdb-magnet-pipeline/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

**零外部依赖**的多网站、多浏览器、多 Agent 磁力链接自动化采集流水线：从片单或番号清单批量抓取磁链，自动跳过本机已有资源，支持直接推送到 **Motrix / Aria2 / qBittorrent / Transmission** 实现全自动下载，同时内置标准 **MCP Server** 供 AI Agent 调用。

---

## 为什么选择它

| 特性 | 说明 |
| --- | --- |
| **零运行时依赖** | 基于 Node.js ≥ 22.5 原生 `node:sqlite` 与 Type Stripping，克隆即用，**无需 `npm install`** |
| **多网站 + 自动回退** | 支持 `javdb`、`javbus`、`sukebei`、`nyaa`、`bitsearch`，`codes` 模式支持 `--site javdb,sukebei` / `all` 跨站点回退 |
| **多浏览器读取 Cookie** | 自动探测 `firefox`、`librewolf`、`edge`、`chrome`、`brave`、`opera`，也支持 `cookies.txt` / JSON |
| **多 Agent 并发 + MCP** | `--agents <n>` 按域名独立限速并发；内置零依赖 stdio MCP Server（`npm run mcp`）与 `--json` 输出 |
| **真自动化下载推送** | 一条命令直接推送至 **Motrix**、**Aria2**、**qBittorrent**、**Transmission**，同时保留迅雷 `txt`/`csv` 输出 |

---

## 核心能力

### 1. 多网站适配器（`src/sites/`）
- `javdb`（`javdb.com` 及镜像站）：片单翻页抓取、番号搜索、详情页磁链提取。
- `javbus`（`javbus.com` 及镜像站）：列表翻页、搜索与 AJAX 磁链接口解析。
- `sukebei`（`sukebei.nyaa.si`）& `nyaa`（`nyaa.si`）：搜索/列表直接提取磁链、体积、做种数与字幕标识。
- `bitsearch`（`bitsearch.to` / `solidtorrents.to`）：通用 BT 索引，按番号查能补上 javdb 与 sukebei 都缺的片子；结果页里的磁链是 HTML 实体转义的，解析前要先还原 `&#x3D;`／`&amp;`。
- 支持同时识别 `FC2-xxx` 与标准番号（如 `SSIS-001`）。

### 2. 多浏览器 Cookie（`src/browsers/`）
- 支持 `--browser <auto|firefox|librewolf|chrome|edge|brave|opera|file>`。
- Windows 下支持读取 Chromium `Local State` 并通过 DPAPI + `AES-256-GCM` 解密 `v10`/`v11` Cookie（若遇到 Chrome/Edge `v20` App-Bound Encryption，会提示改用 Firefox 或 `--cookies` 导入 `cookies.txt`）。
- 支持 Netscape `cookies.txt` 与 JSON Cookie 文件（`--cookies <path>`）。

### 3. 本地去重与最佳磁链优选（`src/local.ts`）
- 扫描本机媒体目录（`LOCAL_DIRS`）与迅雷任务库（`TaskDb.dat` 的 `TaskBase.Name` 与 `BtTask.InfoId`），已有资源直接跳过。
- 同一部作品多条磁链按 **「字幕优先 → 体积最大 → 做种数最高」** 自动优选。

### 4. 自动化下载器推送（`src/downloaders/`）
- `motrix`：内置 Aria2 JSON-RPC（默认 `http://127.0.0.1:16800/jsonrpc`）
- `aria2`：标准 Aria2 JSON-RPC（默认 `http://127.0.0.1:6800/jsonrpc`）
- `qbittorrent`：WebUI API v2（默认 `http://127.0.0.1:8080`，支持账号密码登录与分类标签）
- `transmission`：Transmission JSON-RPC（默认 `http://127.0.0.1:9091/transmission/rpc`，自动处理 `409` Session-Id）
- 无论是否启用自动推送，都会输出 `output/magnets-<tag>.txt` 与 `output/list-<tag>.csv`。

### 5. AI Agent / MCP 接入（`src/agents/`）
- **内部多 Agent 调度**：`--agents <n>` 并发采集与解析，内置 `DomainRateLimiter` 确保同站点遵守 `DELAY_MS` 防风控、不同站点并行不阻塞。
- **外部 AI Agent 接入**：支持 `npm run mcp` 启动标准 stdio MCP Server（暴露 `list_sites`、`list_browsers`、`list_downloaders`、`check_local`、`fetch_list`、`search_codes`、`push_to_downloader`），详情见 [AGENTS.md](./AGENTS.md)。

---

## 环境要求

- **Node.js ≥ 22.5**（推荐 Node.js 24+，无需安装任何第三方 npm 包）
- 本机迅雷 `TaskDb.dat`（可选，用于本地历史下载去重）

---

## 快速开始

```bash
# 1. 克隆仓库（无需 npm install）
git clone https://github.com/KLsingDis/javdb-magnet-pipeline.git
cd javdb-magnet-pipeline

# 2. 查看支持的站点、本机浏览器与自动化下载器
node --experimental-sqlite src/index.ts sites
node --experimental-sqlite src/index.ts browsers
node --experimental-sqlite src/index.ts downloaders

# 3. 抓取片单并自动推送到 Motrix 下载
node --experimental-sqlite src/index.ts list "https://javdb.com/lists/meyyDY?f=download" meyyDY \
  --browser auto --agents 2 --downloader motrix --save-dir "K:\迅雷下载"

# 4. 按番号清单跨站点搜索（优先 javdb，未命中自动回退 sukebei）并推送到 qBittorrent
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist \
  --site javdb,sukebei --agents 3 \
  --downloader qbittorrent --rpc-user admin --rpc-pass yourpassword --category av

# 5. 只查本机有没有，不抓磁链（支持 --json 结构化输出）
node --experimental-sqlite src/index.ts check 4866747 SSIS-001 --json

# 6. 启动 MCP Server 供 Claude Code / Cursor / Antigravity / Codex 调用
node --experimental-sqlite src/index.ts mcp
```

---

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SITE` | `javdb` | 默认站点或逗号分隔站点列表 / `all` |
| `BROWSER` | `auto` | 默认浏览器（`auto/firefox/librewolf/edge/chrome/brave/opera/file`） |
| `COOKIES_FILE` / `JAVDB_COOKIES` | 自动探测 | 指定 Cookie 数据库或 `cookies.txt` 路径 |
| `AGENTS` | `2` | 并发 Agent 数量 |
| `DELAY_MS` | `7000` | 同域名请求间隔毫秒，防风控 |
| `DOWNLOADER` | `none` | 自动推送下载器（`none/motrix/aria2/qbittorrent/transmission`） |
| `DOWNLOADER_URL` | 按下载器默认 | 下载器 RPC / WebUI 地址 |
| `DOWNLOADER_SECRET` | - | Motrix / Aria2 RPC 密钥 |
| `DOWNLOADER_USER` / `DOWNLOADER_PASS` | - | qBittorrent / Transmission 登录凭据 |
| `DOWNLOADER_DIR` | - | 自动下载保存目录 |
| `DOWNLOADER_CATEGORY` | - | qBittorrent 分类标签 |
| `THUNDER_DB` | `E:\Thunder\profiles\TaskDb.dat` | 迅雷任务库路径 |
| `LOCAL_DIRS` | `J:\_01_FC2PPV;K:\媒体\视频;K:\迅雷下载;H:\迅雷下载;I:\迅雷下载` | 本机媒体目录，分号分隔 |
| `OUT_DIR` | `./output` | 输出目录 |

---

## 测试

```bash
npm test
```

## License

[MIT](./LICENSE)

### 过 Cloudflare（需要人工点一次）

被 Cloudflare 挡住的站点（missav / jable / supjav / fd2ppv 等）用下面这条：开一个**可见**的 Chrome，卡在验证时你在窗口里点一下复选框，之后同一会话里连续抓多页。

```bash
node scripts/cf-crawl.mjs ./out "https://missav.ws/search/FC2-PPV-1616189" "https://missav.ws/search/4642343"
```

- 每页 HTML 存成 `out/page-N.html`
- 实测：`curl_cffi` / `nodriver` / `patchright` / 自动点 Turnstile **都过不了** missav；headless Chrome 一定被挡
- **cf_clearance 不能搬到 curl_cffi**：换任何 impersonate + 相同 UA 仍 403（站点校验 TLS 指纹），所以只能留在浏览器会话里用

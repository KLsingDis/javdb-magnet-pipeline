# javdb-magnet-pipeline

多网站、多浏览器、多 Agent 磁力链接采集流水线：从片单或番号清单批量抓取磁力链接，自动跳过本机已有资源，输出可直接粘贴进迅雷的 txt/csv 清单，并提供 MCP 服务供 AI Agent 直接调用。

## 核心特性

- **多网站支持**（`src/sites/`）：
  - `javdb`（`javdb.com` 及镜像站，片单翻页 / 搜索 / 详情页磁链）
  - `javbus`（`javbus.com` 及镜像站，列表 / 搜索 / AJAX 磁链）
  - `sukebei`（`sukebei.nyaa.si`，搜索 / 列表直接提取磁链与做种数）
  - `nyaa`（`nyaa.si`，搜索 / 列表直接提取磁链与做种数）
  - `codes` 模式支持 `--site javdb,sukebei` 或 `--site all` 跨站点回退搜索。
- **多浏览器支持**（`src/browsers/`）：
  - 自动探测或通过 `--browser` 指定：`auto`、`firefox`、`librewolf`、`edge`、`chrome`、`brave`、`opera`、`file`
  - Windows 下支持读取 Chromium `Local State` 并通过 DPAPI + AES-256-GCM 解密 `v10`/`v11` Cookie（若遇到 Chrome v20 App-Bound Encryption，会提示改用 Firefox 或 `--cookies` 导入 `cookies.txt`）。
  - 支持 Netscape `cookies.txt` 与 JSON Cookie 文件（`--cookies <path>`）。
- **多 Agent 支持**（`src/agents/`）：
  - **内部并发多 Agent 调度**：通过 `--agents <n>` 启动多 Agent 并发采集与解析，内置按域名（Per-Domain）速率限制器，同站点遵守 `DELAY_MS` 防风控，不同站点并行不阻塞。
  - **外部 AI Agent 兼容**：内置零依赖 stdio MCP Server（`npm run mcp`）与 `--json` 结构化输出模式，详见 [AGENTS.md](./AGENTS.md)。
- **多下载器自动化推送**（`src/downloaders/`）：
  - `motrix`（内置 Aria2 JSON-RPC，默认 `http://127.0.0.1:16800/jsonrpc`）
  - `aria2`（标准 Aria2 JSON-RPC，默认 `http://127.0.0.1:6800/jsonrpc`）
  - `qbittorrent`（WebUI API v2，支持账号密码登录与分类标签，默认 `http://127.0.0.1:8080`）
  - `transmission`（Transmission JSON-RPC，自动处理 `X-Transmission-Session-Id`，默认 `http://127.0.0.1:9091/transmission/rpc`）
  - 抓取完成后通过 `--downloader motrix` 等参数直接自动推送下载，无需手动粘贴；默认仍同时写出 `output/magnets-<tag>.txt` 供迅雷使用。
- **本地去重与优选**：
  - 迅雷 `TaskDb.dat`（`BtTask.InfoId` + `TaskBase.Name`）+ 本地媒体目录去重，支持 `FC2-xxx` 与标准番号（如 `SSIS-001`）。
  - 同一片多条磁链按「字幕优先 → 体积最大 → 做种数最高」优选。

## 环境要求

- Node.js ≥ 22.5（内置 `node:sqlite`，无需 `npm install`）
- 本机装有迅雷（可选，默认 `E:\Thunder\profiles\TaskDb.dat`）

## 快速开始

```bash
# 1. 查看支持的站点与本机探测到的浏览器
node --experimental-sqlite src/index.ts sites
node --experimental-sqlite src/index.ts browsers

# 2. 抓片单（自动识别站点 + 自动探测浏览器 Cookie）
node --experimental-sqlite src/index.ts list "https://javdb.com/lists/meyyDY?f=download" meyyDY --browser auto --agents 2

# 3. 按番号清单跨站点抓取（优先 javdb，未命中或无磁链自动回退 sukebei）
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist --site javdb,sukebei --agents 3

# 4. 抓完自动推送到 Motrix / qBittorrent / Aria2 / Transmission
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist --site javdb,sukebei --downloader motrix --save-dir "K:\迅雷下载"

# 5. 只查本机有没有，不抓磁链（支持 --json）
node --experimental-sqlite src/index.ts check 4866747 SSIS-001 --json

# 6. 启动 MCP 服务供 AI Agent 调用
node --experimental-sqlite src/index.ts mcp
```

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `SITE` | `javdb` | 默认站点或逗号分隔站点列表 / `all` |
| `BROWSER` | `auto` | 默认浏览器（`auto/firefox/edge/chrome/brave/opera/file`） |
| `COOKIES_FILE` / `JAVDB_COOKIES` | 自动探测 | 指定 Cookie 数据库或 `cookies.txt` 路径 |
| `AGENTS` | `2` | 并发 Agent 数量 |
| `DELAY_MS` | `7000` | 同域名请求间隔毫秒，防风控 |
| `DOWNLOADER` | `none` | 自动推送下载器（`none/motrix/aria2/qbittorrent/transmission`） |
| `DOWNLOADER_URL` | 按下载器默认 | 下载器 RPC/WebUI 地址 |
| `DOWNLOADER_SECRET` | - | Motrix / Aria2 RPC 密钥 |
| `DOWNLOADER_USER` / `DOWNLOADER_PASS` | - | qBittorrent / Transmission 登录凭据 |
| `DOWNLOADER_DIR` | - | 自动下载保存目录 |
| `THUNDER_DB` | `E:\Thunder\profiles\TaskDb.dat` | 迅雷任务库 |
| `LOCAL_DIRS` | `J:\_01_FC2PPV;K:\媒体\视频;K:\迅雷下载;H:\迅雷下载;I:\迅雷下载` | 本机媒体目录，分号分隔 |
| `OUT_DIR` | `./output` | 输出目录 |

## 测试

```bash
npm test
```

## License

MIT

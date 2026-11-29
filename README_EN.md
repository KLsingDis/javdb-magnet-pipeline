# javdb-magnet-pipeline

[简体中文](./README.md) | **English**

[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A522.5-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](#why-javdb-magnet-pipeline)
[![MCP Ready](https://img.shields.io/badge/MCP-stdio%20Server-6e56cf)](#ai-agent--mcp-integration)
[![Release](https://img.shields.io/github/v/release/KLsingDis/javdb-magnet-pipeline)](https://github.com/KLsingDis/javdb-magnet-pipeline/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

A **zero-dependency** Node.js CLI & MCP server for multi-site magnet scraping, multi-browser cookie extraction, local deduplication, multi-agent concurrent orchestration, and automated download dispatch to **Motrix, Aria2, qBittorrent, and Transmission**.

---

## Why `javdb-magnet-pipeline`

| Feature | Details |
| --- | --- |
| **Zero Runtime Dependencies** | Powered by Node.js ≥ 22.5 native `node:sqlite` and Type Stripping — clone and run with **no `npm install`** |
| **Multi-Site + Auto Fallback** | Supports `javdb`, `javbus`, `sukebei`, and `nyaa`; `codes` mode supports cross-site fallback (`--site javdb,sukebei` or `all`) |
| **Multi-Browser Cookies** | Auto-detects `firefox`, `librewolf`, `edge`, `chrome`, `brave`, `opera`, plus Netscape `cookies.txt` & JSON files |
| **Multi-Agent + MCP Server** | Concurrent agents (`--agents <n>`) with per-domain rate limiting; built-in stdio MCP server (`npm run mcp`) & `--json` output |
| **True Downloader Automation** | Pushes magnets directly to **Motrix**, **Aria2**, **qBittorrent**, or **Transmission**, while still exporting `txt` & `csv` lists |

---

## Key Capabilities

### 1. Multi-Site Adapters (`src/sites/`)
- `javdb` (`javdb.com` & mirrors): Paginated list scraping, code search, and detail magnet extraction.
- `javbus` (`javbus.com` & mirrors): List pagination, search, and AJAX magnet table parsing.
- `sukebei` (`sukebei.nyaa.si`) & `nyaa` (`nyaa.si`): Extracts magnets, sizes, seeders, and subtitle flags directly from list/search pages.
- Supports both `FC2-xxx` and standard codes (e.g., `SSIS-001`).

### 2. Multi-Browser Cookie Extraction (`src/browsers/`)
- Select via `--browser <auto|firefox|librewolf|chrome|edge|brave|opera|file>`.
- On Windows, decrypts Chromium `Local State` + `v10`/`v11` cookies using native DPAPI + `AES-256-GCM` (if Chrome/Edge `v20` App-Bound Encryption is encountered, it warns cleanly and suggests Firefox or `--cookies cookies.txt`).
- Supports Netscape `cookies.txt` and JSON cookie files (`--cookies <path>`).

### 3. Local Deduplication & Best-Magnet Ranking (`src/local.ts`)
- Deduplicates against local media directories (`LOCAL_DIRS`) and Thunder `TaskDb.dat` (`TaskBase.Name` and `BtTask.InfoId` infohashes).
- Ranks multiple candidates per title by: **Subtitled first → Largest size → Highest seeders**.

### 4. Automated Downloader Dispatch (`src/downloaders/`)
- `motrix`: Built-in Aria2 JSON-RPC (default `http://127.0.0.1:16800/jsonrpc`)
- `aria2`: Standard Aria2 JSON-RPC (default `http://127.0.0.1:6800/jsonrpc`)
- `qbittorrent`: WebUI API v2 (default `http://127.0.0.1:8080`, supports login & categories)
- `transmission`: Transmission JSON-RPC (default `http://127.0.0.1:9091/transmission/rpc`, handles `409` Session-Id automatically)
- Always exports `output/magnets-<tag>.txt` and `output/list-<tag>.csv` alongside optional RPC dispatch.

### 5. AI Agent & MCP Integration (`src/agents/`)
- **Concurrent Agent Pool**: `--agents <n>` runs multiple workers in parallel while `DomainRateLimiter` enforces `DELAY_MS` per domain so different sites run concurrently without triggering rate limits.
- **Built-in stdio MCP Server**: Run `npm run mcp` to expose `list_sites`, `list_browsers`, `list_downloaders`, `check_local`, `fetch_list`, `search_codes`, and `push_to_downloader` to Claude Code, Cursor, Antigravity, or Codex. See [AGENTS.md](./AGENTS.md).

---

## Requirements

- **Node.js ≥ 22.5** (Node.js 24+ recommended; zero third-party packages required)
- Optional: Local Thunder `TaskDb.dat` for historical download deduplication

---

## Quick Start

```bash
# 1. Clone the repository (no npm install required)
git clone https://github.com/KLsingDis/javdb-magnet-pipeline.git
cd javdb-magnet-pipeline

# 2. Inspect supported sites, detected browsers, and downloaders
node --experimental-sqlite src/index.ts sites
node --experimental-sqlite src/index.ts browsers
node --experimental-sqlite src/index.ts downloaders

# 3. Scrape a list and push magnets directly to Motrix
node --experimental-sqlite src/index.ts list "https://javdb.com/lists/meyyDY?f=download" meyyDY \
  --browser auto --agents 2 --downloader motrix --save-dir "K:\Downloads"

# 4. Search a code list across multiple sites and push to qBittorrent
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist \
  --site javdb,sukebei --agents 3 \
  --downloader qbittorrent --rpc-user admin --rpc-pass yourpassword --category av

# 5. Check local availability only (supports --json)
node --experimental-sqlite src/index.ts check 4866747 SSIS-001 --json

# 6. Start the stdio MCP Server for AI Agents
node --experimental-sqlite src/index.ts mcp
```

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `SITE` | `javdb` | Default site ID, comma-separated list, or `all` |
| `BROWSER` | `auto` | Default browser (`auto/firefox/librewolf/edge/chrome/brave/opera/file`) |
| `COOKIES_FILE` / `JAVDB_COOKIES` | Auto-detect | Path to cookie SQLite DB or `cookies.txt` |
| `AGENTS` | `2` | Number of concurrent agents |
| `DELAY_MS` | `7000` | Per-domain request interval in ms |
| `DOWNLOADER` | `none` | Downloader target (`none/motrix/aria2/qbittorrent/transmission`) |
| `DOWNLOADER_URL` | Per-downloader default | Downloader RPC / WebUI URL |
| `DOWNLOADER_SECRET` | - | Motrix / Aria2 RPC secret token |
| `DOWNLOADER_USER` / `DOWNLOADER_PASS` | - | qBittorrent / Transmission credentials |
| `DOWNLOADER_DIR` | - | Download save directory |
| `DOWNLOADER_CATEGORY` | - | qBittorrent category tag |
| `THUNDER_DB` | `E:\Thunder\profiles\TaskDb.dat` | Path to Thunder `TaskDb.dat` |
| `LOCAL_DIRS` | `J:\_01_FC2PPV;K:\媒体\视频;K:\迅雷下载;H:\迅雷下载;I:\迅雷下载` | Semicolon-separated local media directories |
| `OUT_DIR` | `./output` | Output directory |

---

## Tests

```bash
npm test
```

## License

[MIT](./LICENSE)

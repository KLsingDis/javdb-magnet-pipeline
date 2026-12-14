# AGENTS.md — 多 AI Agent 接入指南

本仓库同时支持 **内部多 Agent 并发采集** 与 **外部多 AI Agent（Antigravity / Claude Code / Codex / Cursor / OpenCode）接入**。

## 1. 通过 MCP (Model Context Protocol) 接入

任何支持 stdio MCP 的 AI Agent 均可直接挂载本工具（零外部依赖）：

```json
{
  "mcpServers": {
    "magnet-pipeline": {
      "command": "node",
      "args": ["--experimental-sqlite", "src/index.ts", "mcp"]
    }
  }
}
```

可用 MCP Tools：
- `list_sites`: 列出支持的站点适配器（`javdb`, `javbus`, `sukebei`, `nyaa`, `bitsearch`）
- `list_browsers`: 探测本机浏览器 Cookie 库（`firefox`, `librewolf`, `edge`, `chrome`, `brave`, `opera`）
- `list_downloaders`: 列出支持的自动化下载器（`motrix`, `aria2`, `qbittorrent`, `transmission`）
- `push_to_downloader`: 将磁力链接批量推送到指定自动化下载器
- `check_local`: 检查番号是否已存在于本地目录或迅雷任务库
- `fetch_list`: 抓取片单 URL 并去重优选磁链
- `search_codes`: 跨多站点搜索番号并优选磁链

## 2. 通过 CLI `--json` 模式接入

对于直接调用 Shell 的 Agent（如 Codex、Claude Code、Gemini CLI），可追加 `--json` 获取结构化输出：

```bash
node --experimental-sqlite src/index.ts check 4866747 SSIS-001 --json
node --experimental-sqlite src/index.ts codes examples/codes.txt mylist --site javdb,sukebei --browser auto --agents 3 --json
```

// 零依赖 MCP (Model Context Protocol) stdio JSON-RPC 2.0 服务，
// 允许 Claude Code、Antigravity、Cursor、Codex 等多 AI Agent 直接调用本流水线工具。
import { createInterface } from "node:readline";
import { detectBrowsers, type BrowserName } from "../browsers/index.ts";
import {
  listDownloaders,
  pushMagnetsToDownloader,
  type DownloaderId,
} from "../downloaders/index.ts";
import { localCodes, normalizeCodeInput, thunderHashes } from "../local.ts";
import { listSites } from "../sites/index.ts";
import { executePipeline } from "./orchestrator.ts";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

function sendResponse(msg: Record<string, unknown>) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

function ok(id: string | number | null | undefined, result: unknown) {
  if (id === undefined) return;
  sendResponse({ jsonrpc: "2.0", id, result });
}

function errResp(id: string | number | null | undefined, code: number, message: string) {
  if (id === undefined) return;
  sendResponse({ jsonrpc: "2.0", id, error: { code, message } });
}

const TOOLS = [
  {
    name: "list_sites",
    description: "列出所有支持的站点适配器（如 javdb、javbus、sukebei、nyaa）及其域名和 Cookie 要求",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_browsers",
    description: "探测本机已安装的浏览器 Cookie 数据库（Firefox、LibreWolf、Edge、Chrome、Brave、Opera）",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "list_downloaders",
    description: "列出支持的自动化下载器（motrix、aria2、qbittorrent、transmission）及其默认 RPC 地址",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "push_to_downloader",
    description: "将磁力链接批量推送到自动化下载器（Motrix / Aria2 / qBittorrent / Transmission）",
    inputSchema: {
      type: "object",
      properties: {
        downloader: { type: "string", description: "下载器 ID：motrix / aria2 / qbittorrent / transmission" },
        magnets: {
          type: "array",
          items: { type: "string" },
          description: "磁力链接列表",
        },
        rpcUrl: { type: "string", description: "可选：自定义 RPC/WebUI 地址" },
        secret: { type: "string", description: "可选：Motrix/Aria2 RPC 密钥" },
        username: { type: "string", description: "可选：qBittorrent/Transmission 用户名" },
        password: { type: "string", description: "可选：qBittorrent/Transmission 密码" },
        saveDir: { type: "string", description: "可选：下载保存目录" },
      },
      required: ["downloader", "magnets"],
    },
  },
  {
    name: "check_local",
    description: "检查指定番号列表是否已存在于本地媒体目录或迅雷任务库",
    inputSchema: {
      type: "object",
      properties: {
        codes: {
          type: "array",
          items: { type: "string" },
          description: "番号列表，例如 ['4866747', 'SSIS-001']",
        },
      },
      required: ["codes"],
    },
  },
  {
    name: "fetch_list",
    description: "从片单/列表 URL 批量抓取磁力链接，自动跳过本机已有资源",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "片单或列表页 URL" },
        site: { type: "string", description: "站点 ID（默认按 URL 自动识别）" },
        browser: { type: "string", description: "浏览器（auto/firefox/edge/chrome/brave/opera/file）" },
        agents: { type: "number", description: "并发 Agent 数量，默认 2" },
        delayMs: { type: "number", description: "同站点请求间隔毫秒，默认 7000" },
      },
      required: ["url"],
    },
  },
  {
    name: "search_codes",
    description: "按番号列表跨多个站点搜索并优选磁力链接（字幕优先、体积最大），自动跳过本机已有资源",
    inputSchema: {
      type: "object",
      properties: {
        codes: {
          type: "array",
          items: { type: "string" },
          description: "番号列表",
        },
        sites: { type: "string", description: "站点列表，如 'javdb,sukebei' 或 'all'" },
        browser: { type: "string", description: "浏览器（auto/firefox/edge/chrome/brave/opera/file）" },
        agents: { type: "number", description: "并发 Agent 数量，默认 2" },
        delayMs: { type: "number", description: "同站点请求间隔毫秒，默认 7000" },
      },
      required: ["codes"],
    },
  },
];

async function handleToolCall(name: string, args: Record<string, unknown>) {
  switch (name) {
    case "list_sites": {
      const sites = listSites().map((s) => ({
        id: s.id,
        name: s.name,
        domains: s.domains,
        requiresCookies: s.requiresCookies,
      }));
      return { content: [{ type: "text", text: JSON.stringify(sites, null, 2) }] };
    }
    case "list_browsers": {
      const browsers = detectBrowsers();
      return { content: [{ type: "text", text: JSON.stringify(browsers, null, 2) }] };
    }
    case "list_downloaders": {
      const dls = listDownloaders().map((d) => ({
        id: d.id,
        name: d.name,
        defaultUrl: d.defaultUrl,
        description: d.description,
      }));
      return { content: [{ type: "text", text: JSON.stringify(dls, null, 2) }] };
    }
    case "push_to_downloader": {
      const magnets = Array.isArray(args.magnets) ? args.magnets.map(String) : [];
      const res = await pushMagnetsToDownloader(
        magnets.map((m, idx) => ({ code: `item-${idx + 1}`, title: "", magnet: m })),
        {
          id: String(args.downloader ?? "motrix") as DownloaderId,
          rpcUrl: args.rpcUrl ? String(args.rpcUrl) : undefined,
          secret: args.secret ? String(args.secret) : undefined,
          username: args.username ? String(args.username) : undefined,
          password: args.password ? String(args.password) : undefined,
          saveDir: args.saveDir ? String(args.saveDir) : undefined,
        },
      );
      return { content: [{ type: "text", text: JSON.stringify(res, null, 2) }] };
    }
    case "check_local": {
      const raw = Array.isArray(args.codes) ? args.codes.map(String) : [];
      const local = localCodes();
      const th = thunderHashes();
      const checked = raw.map((c) => {
        const norm = normalizeCodeInput(c);
        return {
          input: c,
          normalized: norm,
          inLocalDir: local.has(norm) || local.has(`FC2-${norm}`),
          inThunderHash: th.has(norm.toLowerCase()),
        };
      });
      return { content: [{ type: "text", text: JSON.stringify(checked, null, 2) }] };
    }
    case "fetch_list": {
      const summary = await executePipeline({
        mode: "list",
        url: String(args.url ?? ""),
        siteArg: args.site ? String(args.site) : undefined,
        browser: args.browser ? (String(args.browser) as BrowserName) : "auto",
        agents: typeof args.agents === "number" ? args.agents : 2,
        delayMs: typeof args.delayMs === "number" ? args.delayMs : undefined,
      });
      return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
    }
    case "search_codes": {
      const codes = Array.isArray(args.codes) ? args.codes.map(String) : [];
      const summary = await executePipeline({
        mode: "codes",
        codes,
        siteArg: args.sites ? String(args.sites) : "javdb,sukebei",
        browser: args.browser ? (String(args.browser) as BrowserName) : "auto",
        agents: typeof args.agents === "number" ? args.agents : 2,
        delayMs: typeof args.delayMs === "number" ? args.delayMs : undefined,
      });
      return { content: [{ type: "text", text: JSON.stringify(summary, null, 2) }] };
    }
    default:
      throw new Error(`未知工具: ${name}`);
  }
}

export function startMcpServer() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let req: JsonRpcRequest;
    try {
      req = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      errResp(null, -32700, "Parse error");
      return;
    }

    try {
      switch (req.method) {
        case "initialize":
          ok(req.id, {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "javdb-magnet-pipeline", version: "0.2.0" },
          });
          break;
        case "notifications/initialized":
          break;
        case "ping":
          ok(req.id, {});
          break;
        case "tools/list":
          ok(req.id, { tools: TOOLS });
          break;
        case "tools/call": {
          const params = req.params ?? {};
          const toolName = String(params.name ?? "");
          const toolArgs = (params.arguments ?? {}) as Record<string, unknown>;
          const res = await handleToolCall(toolName, toolArgs);
          ok(req.id, res);
          break;
        }
        default:
          errResp(req.id, -32601, `Method not found: ${req.method}`);
      }
    } catch (e) {
      errResp(req.id, -32000, e instanceof Error ? e.message : String(e));
    }
  });
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}` || process.argv[1]?.endsWith("mcp.ts")) {
  startMcpServer();
}

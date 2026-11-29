// 多站点、多浏览器、多 Agent、多下载器磁力链接采集流水线
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { startMcpServer } from "./agents/mcp.ts";
import { executePipeline } from "./agents/orchestrator.ts";
import { detectBrowsers, SUPPORTED_BROWSERS, type BrowserName } from "./browsers/index.ts";
import {
  listDownloaders,
  pushMagnetsToDownloader,
  type DownloaderId,
} from "./downloaders/index.ts";
import { localCodes, normalizeCodeInput, thunderHashes } from "./local.ts";
import { listSites } from "./sites/index.ts";

interface CliParsed {
  cmd: string;
  positionals: string[];
  site?: string;
  browser?: BrowserName;
  cookiesPath?: string;
  agents?: number;
  delayMs?: number;
  outDir: string;
  downloader: DownloaderId;
  rpcUrl?: string;
  rpcSecret?: string;
  rpcUser?: string;
  rpcPass?: string;
  saveDir?: string;
  category?: string;
  json: boolean;
  help: boolean;
}

function parseCli(argv: string[]): CliParsed {
  const positionals: string[] = [];
  let site: string | undefined;
  let browser: BrowserName | undefined;
  let cookiesPath: string | undefined;
  let agents: number | undefined;
  let delayMs: number | undefined;
  let outDir = process.env.OUT_DIR ?? "./output";
  let downloader = (process.env.DOWNLOADER ?? "none").toLowerCase() as DownloaderId;
  let rpcUrl = process.env.DOWNLOADER_URL;
  let rpcSecret = process.env.DOWNLOADER_SECRET;
  let rpcUser = process.env.DOWNLOADER_USER;
  let rpcPass = process.env.DOWNLOADER_PASS;
  let saveDir = process.env.DOWNLOADER_DIR;
  let category = process.env.DOWNLOADER_CATEGORY;
  let json = false;
  let help = false;

  const takeVal = (idx: number, flag: string): [string, number] => {
    const eq = argv[idx].indexOf("=");
    if (eq !== -1) return [argv[idx].slice(eq + 1), idx];
    if (idx + 1 < argv.length) return [argv[idx + 1], idx + 1];
    throw new Error(`参数 ${flag} 缺少值`);
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      help = true;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--site" || a.startsWith("--site=")) {
      [site, i] = takeVal(i, "--site");
    } else if (a === "--browser" || a.startsWith("--browser=")) {
      let val: string;
      [val, i] = takeVal(i, "--browser");
      browser = val as BrowserName;
    } else if (a === "--cookies" || a.startsWith("--cookies=")) {
      [cookiesPath, i] = takeVal(i, "--cookies");
    } else if (a === "--agents" || a.startsWith("--agents=")) {
      let val: string;
      [val, i] = takeVal(i, "--agents");
      agents = Number(val);
    } else if (a === "--delay" || a.startsWith("--delay=")) {
      let val: string;
      [val, i] = takeVal(i, "--delay");
      delayMs = Number(val);
    } else if (a === "--out" || a.startsWith("--out=")) {
      [outDir, i] = takeVal(i, "--out");
    } else if (a === "--downloader" || a.startsWith("--downloader=")) {
      let val: string;
      [val, i] = takeVal(i, "--downloader");
      downloader = val.toLowerCase() as DownloaderId;
    } else if (a === "--rpc-url" || a.startsWith("--rpc-url=")) {
      [rpcUrl, i] = takeVal(i, "--rpc-url");
    } else if (a === "--rpc-secret" || a.startsWith("--rpc-secret=")) {
      [rpcSecret, i] = takeVal(i, "--rpc-secret");
    } else if (a === "--rpc-user" || a.startsWith("--rpc-user=")) {
      [rpcUser, i] = takeVal(i, "--rpc-user");
    } else if (a === "--rpc-pass" || a.startsWith("--rpc-pass=")) {
      [rpcPass, i] = takeVal(i, "--rpc-pass");
    } else if (a === "--save-dir" || a.startsWith("--save-dir=")) {
      [saveDir, i] = takeVal(i, "--save-dir");
    } else if (a === "--category" || a.startsWith("--category=")) {
      [category, i] = takeVal(i, "--category");
    } else {
      positionals.push(a);
    }
  }

  const [cmd = "", ...rest] = positionals;
  return {
    cmd,
    positionals: rest,
    site,
    browser,
    cookiesPath,
    agents,
    delayMs,
    outDir,
    downloader,
    rpcUrl,
    rpcSecret,
    rpcUser,
    rpcPass,
    saveDir,
    category,
    json,
    help,
  };
}

function usage() {
  console.log(`用法：node --experimental-sqlite src/index.ts <命令> [参数] [选项]

命令：
  list <url> [tag]      抓取片单/列表页磁链（自动按域名识别站点）
  codes <file> [tag]    按番号清单抓（每行一个番号，支持多站点搜索与回退）
  check <code...>       只查本机/迅雷有没有这些番号，不抓磁链
  sites                 列出支持的网站适配器
  browsers              探测本机可用浏览器 Cookie 库
  downloaders           列出支持的自动化下载器（Motrix / Aria2 / qBittorrent / Transmission）
  mcp                   启动标准 MCP (stdio JSON-RPC) 服务供 AI Agent 调用

选项：
  --site <id|list|all>  指定站点，如 javdb / javbus / sukebei / nyaa / javdb,sukebei / all
  --browser <name>      指定浏览器：${SUPPORTED_BROWSERS.join(" | ")}
  --cookies <path>      指定 Cookie 文件（sqlite / cookies.txt / json）
  --agents <n>          并发 Agent 数量（默认 2，同站点仍遵守 delay 防风控）
  --delay <ms>          同站点请求间隔毫秒（默认 7000）
  --out <dir>           输出目录（默认 ./output）
  --downloader <id>     自动推送磁链到下载器：none | motrix | aria2 | qbittorrent | transmission
  --rpc-url <url>       下载器 RPC/WebUI 地址（默认按下载器自动匹配）
  --rpc-secret <token>  Motrix / Aria2 RPC 密钥
  --rpc-user <user>     qBittorrent / Transmission 用户名
  --rpc-pass <pass>     qBittorrent / Transmission 密码
  --save-dir <path>     指定下载器保存目录
  --category <name>     指定 qBittorrent 分类标签
  --json                输出结构化 JSON（便于外部 AI Agent 或脚本解析）`);
}

async function main() {
  const cli = parseCli(process.argv.slice(2));
  if (cli.help || !cli.cmd) {
    usage();
    process.exit(cli.help ? 0 : 1);
  }

  if (cli.cmd === "mcp") {
    startMcpServer();
    return;
  }

  if (cli.cmd === "sites") {
    const sites = listSites().map((s) => ({
      id: s.id,
      name: s.name,
      domains: s.domains,
      requiresCookies: s.requiresCookies,
    }));
    if (cli.json) {
      console.log(JSON.stringify(sites, null, 2));
    } else {
      for (const s of sites) {
        console.log(`${s.id}\t${s.name}\tdomains=${s.domains.join(",")}\tcookies=${s.requiresCookies ? "需要" : "可选"}`);
      }
    }
    return;
  }

  if (cli.cmd === "browsers") {
    const detected = detectBrowsers();
    if (cli.json) {
      console.log(JSON.stringify(detected, null, 2));
    } else if (detected.length === 0) {
      console.log("未探测到受支持的浏览器 Cookie 数据库。");
    } else {
      for (const b of detected) {
        console.log(`${b.browser}\t${b.profileName}\t${b.dbPath}`);
      }
    }
    return;
  }

  if (cli.cmd === "downloaders") {
    const dls = listDownloaders().map((d) => ({
      id: d.id,
      name: d.name,
      defaultUrl: d.defaultUrl,
      description: d.description,
    }));
    if (cli.json) {
      console.log(JSON.stringify(dls, null, 2));
    } else {
      for (const d of dls) {
        console.log(`${d.id}\t${d.name}\t${d.defaultUrl}\t${d.description}`);
      }
    }
    return;
  }

  if (cli.cmd === "check") {
    const th = thunderHashes();
    const local = localCodes();
    const rawCodes = cli.positionals.flatMap((a) => a.split(/[\s,]+/)).filter(Boolean);
    const items = rawCodes.map((raw) => {
      const norm = normalizeCodeInput(raw);
      const inLocal = local.has(norm) || local.has(`FC2-${norm}`);
      const inThunder = th.has(norm.toLowerCase());
      return { input: raw, code: norm, inLocal, inThunder, exists: inLocal || inThunder };
    });
    if (cli.json) {
      console.log(JSON.stringify(items, null, 2));
    } else {
      for (const it of items) {
        const hit = it.inLocal ? "✅ 本机已有" : it.inThunder ? "✅ 迅雷下过" : "❌ 缺";
        console.log(`${it.code}\t${hit}`);
      }
    }
    return;
  }

  let mode: "list" | "codes";
  let url: string | undefined;
  let codes: string[] | undefined;
  let tag = "list";

  if (cli.cmd === "list") {
    mode = "list";
    url = cli.positionals[0];
    if (!url) {
      usage();
      process.exit(1);
    }
    tag = cli.positionals[1] ?? url.match(/lists\/([^/?]+)/)?.[1] ?? "list";
  } else if (cli.cmd === "codes") {
    mode = "codes";
    const file = cli.positionals[0];
    if (!file) {
      usage();
      process.exit(1);
    }
    tag = cli.positionals[1] ?? "codes";
    codes = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    usage();
    process.exit(1);
    return;
  }

  const summary = await executePipeline({
    mode,
    url,
    codes,
    siteArg: cli.site,
    browser: cli.browser,
    cookiesPath: cli.cookiesPath,
    agents: cli.agents,
    delayMs: cli.delayMs,
    onLog: cli.json ? () => {} : (m) => console.log(m),
  });

  const outDir = resolve(cli.outDir);
  mkdirSync(outDir, { recursive: true });
  const txt = join(outDir, `magnets-${tag}.txt`);
  const csv = join(outDir, `list-${tag}.csv`);

  writeFileSync(
    txt,
    summary.results
      .filter((r) => r.magnet)
      .map((r) => r.magnet)
      .join("\n") + (summary.foundMagnets > 0 ? "\n" : ""),
    "utf8",
  );

  const header = "番号,标题,站点,大小,字幕,状态,磁链,详情页";
  const rows = summary.results.map((r) =>
    [r.code, r.title, r.site, r.size, r.sub ? "是" : "", r.status, r.magnet, r.detailUrl]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(","),
  );
  writeFileSync(csv, [header, ...rows].join("\n"), "utf8");

  const magnetItems = summary.results
    .filter((r) => Boolean(r.magnet))
    .map((r) => ({ code: r.code, title: r.title, magnet: r.magnet }));

  const downloadPush = await pushMagnetsToDownloader(magnetItems, {
    id: cli.downloader,
    rpcUrl: cli.rpcUrl,
    secret: cli.rpcSecret,
    username: cli.rpcUser,
    password: cli.rpcPass,
    saveDir: cli.saveDir,
    category: cli.category,
  });

  if (cli.json) {
    console.log(JSON.stringify({ ...summary, files: { txt, csv }, downloadPush }, null, 2));
  } else {
    console.log(
      `\n共 ${summary.total} 条，本机已有 ${summary.skippedLocal} 条，新增磁链 ${summary.foundMagnets} 条（Agents=${summary.agentsUsed}，站点=${summary.sitesUsed.join(",")}，浏览器=${summary.browserUsed}）`,
    );
    console.log(`已写出：${txt}（${summary.foundMagnets} 条）`);
    console.log(`已写出：${csv}`);
    if (cli.downloader !== "none") {
      console.log(
        `已推送至 ${cli.downloader}：成功 ${downloadPush.succeeded} 条，失败 ${downloadPush.failed} 条`,
      );
      for (const fail of downloadPush.results.filter((r) => !r.ok)) {
        console.log(`  [失败] ${fail.code}: ${fail.error}`);
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

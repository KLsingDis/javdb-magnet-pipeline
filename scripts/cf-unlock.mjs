// 用法: node scripts/cf-unlock.mjs <url> [out.json] [最长等待秒]
//
// 打开一个**可见**的 Chrome（持久 profile，cf_clearance 会留着），等到 Cloudflare 挑战过去，
// 然后把该站点的 cookies 导出成项目能直接吃的 JSON（[{name,value,domain}]）。
//
// 遇到 Turnstile 需要真人点一下时，脚本会打印提示并在窗口里等——你点完它自动继续。
// 之后所有抓取都可以复用这份 cookie：node src/index.ts codes list.txt tag --browser file:cf-cookies.json
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [url, outArg, waitArg] = process.argv.slice(2);
if (!url) {
  console.error("用法: node scripts/cf-unlock.mjs <url> [out.json] [最长等待秒]");
  process.exit(1);
}
const out = outArg ?? path.join(process.cwd(), "cf-cookies.json");
const maxWait = Number(waitArg ?? 180);
const PORT = 9343;
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PROFILE = path.join(process.env.TEMP ?? ".", "cf-unlock-profile");

const chrome = spawn(
  CHROME,
  [
    "--disable-gpu",
    "--hide-scrollbars",
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--window-size=1280,900",
    "about:blank",
  ],
  { stdio: "ignore" },
);
process.on("exit", () => {
  try {
    chrome.kill();
  } catch {}
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wsUrl() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {}
    await sleep(300);
  }
  throw new Error("Chrome 没起来（CDP 端口没响应）");
}

const ws = new WebSocket(await wsUrl());
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
});
const send = (method, params = {}) => {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params }));
  return new Promise((r) => pending.set(mid, r));
};

await send("Page.enable");
await send("Network.enable");
await send("Page.navigate", { url });

const deadline = Date.now() + maxWait * 1000;
let passed = false;
let told = false;
while (Date.now() < deadline) {
  await sleep(2500);
  const res = await send("Runtime.evaluate", {
    expression: "JSON.stringify({title: document.title, len: document.documentElement.outerHTML.length})",
    returnByValue: true,
  });
  const info = JSON.parse(res.result?.result?.value ?? "{}");
  const challenged = /请稍候|Just a moment|进行安全验证|Verifying/i.test(info.title ?? "");
  if (!challenged && (info.len ?? 0) > 20000) {
    passed = true;
    break;
  }
  if (!told && /请稍候|Just a moment|进行安全验证/i.test(info.title ?? "")) {
    console.error("[cf] 正在等 Cloudflare 验证 —— 如果窗口里出现「请验证你是人类」，请手动点一下复选框");
    told = true;
  }
}

const cookiesRes = await send("Storage.getCookies");
const all = cookiesRes.result?.cookies ?? [];
let host = "";
try {
  host = new URL(url).hostname;
} catch {}
const kept = all
  .filter((c) => {
    const d = String(c.domain ?? "").replace(/^\./, "");
    return d === host || host.endsWith(`.${d}`) || d.endsWith(host);
  })
  .map((c) => ({ name: c.name, value: c.value, domain: c.domain }));

fs.writeFileSync(out, JSON.stringify(kept, null, 1));
console.log(`${passed ? "UNLOCKED" : "STILL_CHALLENGED"} cookies=${kept.length} → ${out}`);
if (kept.length) console.log("之后可用: --browser file:" + path.relative(process.cwd(), out));

ws.close();
chrome.kill();
process.exit(passed ? 0 : 2);

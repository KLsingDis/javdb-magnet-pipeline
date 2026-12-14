// 用法: node scripts/cf-crawl.mjs <outDir> <url1> [url2 ...]
//
// 一个可见的 Chrome 会话里连续抓多个 URL，用来过 Cloudflare：
// 第一个页面卡在挑战时，请在窗口里点一下「验证你是人类」，脚本会等到通过再往下跑，
// 后续页面因为已经拿到 cf_clearance，通常直接放行。每页 HTML 存到 <outDir>/page-N.html。
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [outDir, ...urls] = process.argv.slice(2);
if (!outDir || urls.length === 0) {
  console.error("用法: node scripts/cf-crawl.mjs <outDir> <url1> [url2 ...]");
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

const PORT = 9345;
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PROFILE = path.join(process.env.TEMP ?? ".", "cf-crawl-profile");

const chrome = spawn(
  CHROME,
  [
    "--disable-gpu",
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
  throw new Error("Chrome 没起来");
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
await send("Runtime.enable");

const CHALLENGE = /请稍候|Just a moment|进行安全验证|Verifying you are human/i;

async function grab(url, index) {
  await send("Page.navigate", { url });
  const deadline = Date.now() + 180000;
  let hinted = false;
  while (Date.now() < deadline) {
    await sleep(2500);
    const res = await send("Runtime.evaluate", {
      expression: "JSON.stringify({title: document.title, len: document.documentElement.outerHTML.length})",
      returnByValue: true,
    });
    const info = JSON.parse(res.result?.result?.value ?? "{}");
    const bad = CHALLENGE.test(info.title ?? "");
    if (!bad && (info.len ?? 0) > 20000) {
      // 结果常是 JS 异步渲染，等一会儿再取，否则抓到的是空壳
      await sleep(8000);
      const htmlRes = await send("Runtime.evaluate", {
        expression: "document.documentElement.outerHTML",
        returnByValue: true,
      });
      const html = htmlRes.result?.result?.value ?? "";
      const file = path.join(outDir, `page-${index}.html`);
      fs.writeFileSync(file, html);
      console.log(`[${index}] OK ${info.len}B title=${JSON.stringify(info.title)} → ${file}`);
      return true;
    }
    if (!hinted && bad) {
      console.error(`[${index}] 等待验证：若 Chrome 窗口里出现「验证你是人类」，请点一下复选框`);
      hinted = true;
    }
  }
  console.log(`[${index}] TIMEOUT ${url}`);
  return false;
}

let ok = 0;
for (let i = 0; i < urls.length; i++) {
  if (await grab(urls[i], i + 1)) ok++;
  await sleep(2000);
}
console.log(`完成 ${ok}/${urls.length}`);
ws.close();
chrome.kill();
process.exit(ok === urls.length ? 0 : 2);

// javdb 磁力链接采集流水线
// 用法：node src/index.ts <命令> [参数]
//
// 命令：
//   list <url> [tag]      抓一个 javdb 片单（/lists/xxx?f=download 或 ?f=playable）
//   codes <file> [tag]    按番号清单抓（每行一个番号）
//   check <code...>       只查本机有没有这些番号，不抓磁链
//
// 输出：
//   output/magnets-<tag>.txt      一行一条磁链，可直接粘贴进迅雷
//   output/list-<tag>.csv         番号/标题/大小/字幕/状态/磁链/详情页
//
// 环境：
//   JAVDB_COOKIES   Firefox cookies.sqlite 路径（默认自动找）
//   THUNDER_DB      迅雷 TaskDb.dat 路径（默认 E:\Thunder\profiles\TaskDb.dat）
//   LOCAL_DIRS      本机媒体目录，分号分隔（默认 J:\_01_FC2PPV;K:\媒体\视频;K:\迅雷下载;H:\迅雷下载;I:\迅雷下载）
//   OUT_DIR         输出目录（默认 ./output）
//   DELAY_MS        请求间隔毫秒（默认 7000）

import sqlite3 from "node:sqlite";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { firefoxCookies } from "./cookies.ts";
import { thunderHashes, localCodes } from "./local.ts";
import { fetchList, fetchByCode, bestMagnet } from "./javdb.ts";

const OUT = resolve(process.env.OUT_DIR ?? "./output");
const DELAY = Number(process.env.DELAY_MS ?? 7000);

function usage() {
  console.log(`用法：node src/index.ts <list|codes|check> ...`);
  process.exit(1);
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmd) usage();

  const cookies = firefoxCookies();
  const th = thunderHashes();
  const local = localCodes();

  if (cmd === "check") {
    const codes = args.flatMap((a) => a.split(/[\s,]+/)).filter(Boolean);
    for (const c of codes) {
      const hit = local.has(c) ? "✅ 本机已有" : th.has(c) ? "✅ 迅雷下过" : "❌ 缺";
      console.log(`${c}\t${hit}`);
    }
    return;
  }

  let items: { href: string; code: string; title: string }[] = [];
  let tag = "list";

  if (cmd === "list") {
    const url = args[0];
    if (!url) usage();
    tag = args[1] ?? url.match(/lists\/([^/?]+)/)?.[1] ?? "list";
    items = await fetchList(url, cookies, DELAY);
  } else if (cmd === "codes") {
    const file = args[0];
    if (!file) usage();
    tag = args[1] ?? "codes";
    const codes = readFileSync(file, "utf8")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    items = await fetchByCode(codes, cookies, DELAY);
  } else {
    usage();
  }

  console.log(`共 ${items.length} 条，本机已有 ${items.filter((i) => local.has(i.code)).length} 条`);

  const results: any[] = [];
  for (const it of items) {
    if (!it.code) continue;
    if (local.has(it.code)) {
      results.push({ ...it, status: "本机已有", size: "", sub: false, magnet: "" });
      continue;
    }
    await delay(DELAY);
    const magnet = await bestMagnet(it.href, cookies, th);
    results.push({
      ...it,
      status: magnet ? "有磁链" : "无磁链",
      size: magnet?.size ?? "",
      sub: magnet?.sub ?? false,
      magnet: magnet?.magnet ?? "",
    });
    console.log(`${it.code}\t${magnet ? magnet.size : "无磁链"}\t${it.title.slice(0, 40)}`);
  }

  mkdirSync(OUT, { recursive: true });
  const txt = join(OUT, `magnets-${tag}.txt`);
  const csv = join(OUT, `list-${tag}.csv`);
  writeFileSync(
    txt,
    results
      .filter((r) => r.magnet)
      .map((r) => r.magnet)
      .join("\n") + "\n",
  );
  const header = "番号,标题,大小,字幕,状态,磁链,详情页";
  const rows = results.map((r) =>
    [r.code, r.title, r.size, r.sub ? "是" : "", r.status, r.magnet, `https://javdb.com${r.href}`]
      .map((c) => `"${String(c).replace(/"/g, '""')}"`)
      .join(","),
  );
  writeFileSync(csv, [header, ...rows].join("\n"), "utf8");
  console.log(`\n已写出：${txt}（${results.filter((r) => r.magnet).length} 条）`);
  console.log(`已写出：${csv}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

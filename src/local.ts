// 本机已有资源去重：迅雷 TaskDb + 本地媒体目录。
import { existsSync, readdirSync } from "node:fs";
import { withTempSqlite } from "./browsers/sqlite-utils.ts";

const DEFAULT_THUNDER = "E:\\Thunder\\profiles\\TaskDb.dat";
const DEFAULT_DIRS = [
  "J:\\_01_FC2PPV",
  "K:\\媒体\\视频",
  "K:\\迅雷下载",
  "H:\\迅雷下载",
  "I:\\迅雷下载",
];

const FC2_RE = /FC2[-_ ]?(?:PPV[-_ ]?)?(\d{5,8})/i;
const STD_CODE_RE = /\b([A-Z]{2,8})[-_ ]?(\d{2,6})\b/i;

/**
 * 从文件名或标题中提取标准化的番号集合（同时兼容纯数字 FC2 编号与常规番号）。
 */
export function extractCodes(text: string): string[] {
  const found = new Set<string>();
  const fc2 = text.match(FC2_RE);
  if (fc2) {
    found.add(fc2[1]);
    found.add(`FC2-${fc2[1]}`);
  }
  const std = text.match(STD_CODE_RE);
  if (std && std[1].toUpperCase() !== "FC2") {
    found.add(`${std[1].toUpperCase()}-${std[2]}`);
  }
  return [...found];
}

export function normalizeCodeInput(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{5,8}$/.test(trimmed)) return trimmed;
  const fc2 = trimmed.match(FC2_RE);
  if (fc2) return fc2[1];
  const std = trimmed.match(STD_CODE_RE);
  if (std) return `${std[1].toUpperCase()}-${std[2]}`;
  return trimmed.toUpperCase();
}

export function thunderHashes(): Set<string> {
  const dbPath = process.env.THUNDER_DB ?? DEFAULT_THUNDER;
  const hashes = new Set<string>();
  if (!existsSync(dbPath)) return hashes;
  return withTempSqlite(dbPath, "thunder-hash", (db) => {
    const rows = db.prepare("SELECT InfoId FROM BtTask").all() as { InfoId: Buffer | string }[];
    for (const r of rows) {
      const h = typeof r.InfoId === "string" ? r.InfoId.toLowerCase() : r.InfoId?.toString("hex");
      if (h && /^[0-9a-f]{40}$/.test(h)) hashes.add(h);
    }
    return hashes;
  });
}

export function localCodes(): Set<string> {
  const dirs = (process.env.LOCAL_DIRS ?? DEFAULT_DIRS.join(";")).split(";").filter(Boolean);
  const codes = new Set<string>();
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    try {
      for (const name of readdirSync(d)) {
        for (const c of extractCodes(name)) codes.add(c);
      }
    } catch {
      // ignore
    }
  }
  // 也把迅雷任务名加进来
  const dbPath = process.env.THUNDER_DB ?? DEFAULT_THUNDER;
  if (existsSync(dbPath)) {
    withTempSqlite(dbPath, "thunder-names", (db) => {
      const rows = db.prepare("SELECT Name FROM TaskBase").all() as { Name: string }[];
      for (const r of rows) {
        for (const c of extractCodes(r.Name ?? "")) codes.add(c);
      }
    });
  }
  return codes;
}

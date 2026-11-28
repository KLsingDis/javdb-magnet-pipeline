// 本机已有资源去重：迅雷 TaskDb + 本地媒体目录。
import { copyFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_THUNDER = "E:\\Thunder\\profiles\\TaskDb.dat";
const DEFAULT_DIRS = [
  "J:\\_01_FC2PPV",
  "K:\\媒体\\视频",
  "K:\\迅雷下载",
  "H:\\迅雷下载",
  "I:\\迅雷下载",
];

function normalize(s: string) {
  return s.replace(/[^0-9a-zA-Z]/g, "").toUpperCase();
}

export function thunderHashes(): Set<string> {
  const dbPath = process.env.THUNDER_DB ?? DEFAULT_THUNDER;
  const hashes = new Set<string>();
  if (!existsSync(dbPath)) return hashes;
  const tmp = join(process.env.TEMP ?? "/tmp", `thunder-${Date.now()}.sqlite`);
  copyFileSync(dbPath, tmp);
  for (const suf of ["-wal", "-shm"]) {
    try {
      copyFileSync(dbPath + suf, tmp + suf);
    } catch {}
  }
  const db = new DatabaseSync(tmp);
  const rows = db.prepare("SELECT InfoId FROM BtTask").all() as { InfoId: Buffer | string }[];
  db.close();
  for (const r of rows) {
    const h = typeof r.InfoId === "string" ? r.InfoId.toLowerCase() : r.InfoId?.toString("hex");
    if (h && /^[0-9a-f]{40}$/.test(h)) hashes.add(h);
  }
  return hashes;
}

export function localCodes(): Set<string> {
  const dirs = (process.env.LOCAL_DIRS ?? DEFAULT_DIRS.join(";")).split(";").filter(Boolean);
  const codes = new Set<string>();
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    try {
      for (const name of readdirSync(d)) {
        const m = name.match(/FC2[-_ ]?(?:PPV[-_ ]?)?(\d{5,8})/i);
        if (m) codes.add(m[1]);
      }
    } catch {}
  }
  // 也把迅雷任务名加进来
  const dbPath = process.env.THUNDER_DB ?? DEFAULT_THUNDER;
  if (existsSync(dbPath)) {
    const tmp = join(process.env.TEMP ?? "/tmp", `thunder-names-${Date.now()}.sqlite`);
    copyFileSync(dbPath, tmp);
    for (const suf of ["-wal", "-shm"]) {
      try {
        copyFileSync(dbPath + suf, tmp + suf);
      } catch {}
    }
    const db = new DatabaseSync(tmp);
    const rows = db.prepare("SELECT Name FROM TaskBase").all() as { Name: string }[];
    db.close();
    for (const r of rows) {
      const m = (r.Name ?? "").match(/FC2[-_ ]?(?:PPV[-_ ]?)?(\d{5,8})/i);
      if (m) codes.add(m[1]);
    }
  }
  return codes;
}

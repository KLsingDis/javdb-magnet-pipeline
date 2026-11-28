// 读取 Firefox 的 cookies.sqlite，返回 javdb 域下的 cookie 对象。
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_PROFILES = [
  join(process.env.APPDATA ?? "", "Mozilla", "Firefox", "Profiles"),
  join(process.env.HOME ?? "", ".mozilla", "firefox"),
];

export function firefoxCookies(): Record<string, string> {
  const dbPath = process.env.JAVDB_COOKIES ?? findCookiesDb();
  if (!dbPath || !existsSync(dbPath)) {
    throw new Error("找不到 Firefox cookies.sqlite，请设置 JAVDB_COOKIES 环境变量");
  }
  // 复制一份，避免锁库
  const tmp = join(process.env.TEMP ?? "/tmp", `javdb-cookies-${Date.now()}.sqlite`);
  copyFileSync(dbPath, tmp);
  for (const suf of ["-wal", "-shm"]) {
    try {
      copyFileSync(dbPath + suf, tmp + suf);
    } catch {}
  }
  const db = new DatabaseSync(tmp);
  const rows = db.prepare("SELECT name, value FROM moz_cookies WHERE host LIKE '%javdb%'").all() as {
    name: string;
    value: string;
  }[];
  db.close();
  return Object.fromEntries(rows.map((r) => [r.name, r.value]));
}

function findCookiesDb(): string | null {
  for (const root of DEFAULT_PROFILES) {
    if (!existsSync(root)) continue;
    // 简单遍历一层 Profiles/*.default-release/cookies.sqlite
    try {
      const { readdirSync } = require("node:fs");
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const p = join(root, entry.name, "cookies.sqlite");
        if (existsSync(p)) return p;
      }
    } catch {}
  }
  return null;
}

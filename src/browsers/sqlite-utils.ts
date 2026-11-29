import { copyFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * 复制 SQLite 数据库到临时目录后执行只读查询，并在结束后清理临时文件，避免锁定正在运行的浏览器/迅雷库。
 */
export function withTempSqlite<T>(dbPath: string, prefix: string, fn: (db: DatabaseSync) => T): T {
  const stamp = `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmp = join(tmpdir(), `${stamp}.sqlite`);
  const copied = [tmp];

  copyFileSync(dbPath, tmp);
  for (const suf of ["-wal", "-shm"]) {
    const src = dbPath + suf;
    if (existsSync(src)) {
      try {
        copyFileSync(src, tmp + suf);
        copied.push(tmp + suf);
      } catch {
        // 忽略 WAL/SHM 复制失败
      }
    }
  }

  const db = new DatabaseSync(tmp);
  try {
    return fn(db);
  } finally {
    try {
      db.close();
    } catch {
      // ignore
    }
    for (const file of copied) {
      try {
        rmSync(file, { force: true });
      } catch {
        // ignore
      }
    }
  }
}

export function domainMatches(host: string, domains: string[]): boolean {
  const cleanHost = host.trim().toLowerCase().replace(/^\./, "");
  if (!cleanHost) return false;
  return domains.some((d) => {
    const cleanDomain = d.trim().toLowerCase().replace(/^\./, "");
    return cleanHost === cleanDomain || cleanHost.endsWith(`.${cleanDomain}`);
  });
}

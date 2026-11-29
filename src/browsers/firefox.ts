import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { domainMatches, withTempSqlite } from "./sqlite-utils.ts";
import type { BrowserCandidate } from "./types.ts";

function firefoxRoots(browser: "firefox" | "librewolf"): string[] {
  const appData = process.env.APPDATA ?? "";
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";
  if (browser === "librewolf") {
    return [
      join(appData, "librewolf", "Profiles"),
      join(home, ".librewolf"),
    ];
  }
  return [
    join(appData, "Mozilla", "Firefox", "Profiles"),
    join(home, ".mozilla", "firefox"),
    join(home, "Library", "Application Support", "Firefox", "Profiles"),
  ];
}

export function findFirefoxCandidates(browser: "firefox" | "librewolf" = "firefox"): BrowserCandidate[] {
  const results: BrowserCandidate[] = [];
  for (const root of firefoxRoots(browser)) {
    if (!root || !existsSync(root)) continue;
    try {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dbPath = join(root, entry.name, "cookies.sqlite");
        if (existsSync(dbPath)) {
          results.push({ browser, profileName: entry.name, dbPath });
        }
      }
    } catch {
      // ignore
    }
  }
  // 优先 default-release / default 配置
  results.sort((a, b) => {
    const score = (name: string) => (name.includes("default-release") ? 2 : name.includes("default") ? 1 : 0);
    return score(b.profileName) - score(a.profileName);
  });
  return results;
}

export function readFirefoxCookies(dbPath: string, domains: string[]): Record<string, string> {
  return withTempSqlite(dbPath, "ff-cookies", (db) => {
    const rows = db.prepare("SELECT host, name, value FROM moz_cookies").all() as {
      host: string;
      name: string;
      value: string;
    }[];
    const cookies: Record<string, string> = {};
    for (const r of rows) {
      if (domains.length === 0 || domainMatches(r.host ?? "", domains)) {
        cookies[r.name] = r.value ?? "";
      }
    }
    return cookies;
  });
}

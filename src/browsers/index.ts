import { existsSync } from "node:fs";
import { findChromiumCandidates, readChromiumCookies } from "./chromium.ts";
import { parseCookieFile } from "./cookie-file.ts";
import { findFirefoxCandidates, readFirefoxCookies } from "./firefox.ts";
import type { BrowserCandidate, BrowserName, CookieLoadResult, CookieOptions } from "./types.ts";

export type { BrowserCandidate, BrowserName, CookieLoadResult, CookieOptions } from "./types.ts";

export const SUPPORTED_BROWSERS: BrowserName[] = [
  "auto",
  "firefox",
  "librewolf",
  "chrome",
  "edge",
  "brave",
  "opera",
  "file",
];

/**
 * 探测本机已安装的浏览器 Cookie 数据库。
 */
export function detectBrowsers(): BrowserCandidate[] {
  return [
    ...findFirefoxCandidates("firefox"),
    ...findFirefoxCandidates("librewolf"),
    ...findChromiumCandidates("edge"),
    ...findChromiumCandidates("chrome"),
    ...findChromiumCandidates("brave"),
    ...findChromiumCandidates("opera"),
  ];
}

function loadFromCandidate(
  candidate: BrowserCandidate,
  domains: string[],
): CookieLoadResult {
  if (candidate.browser === "firefox" || candidate.browser === "librewolf") {
    return {
      browser: candidate.browser,
      cookies: readFirefoxCookies(candidate.dbPath, domains),
      sourcePath: candidate.dbPath,
      warnings: [],
    };
  }
  const { cookies, warnings } = readChromiumCookies(candidate.dbPath, domains);
  return {
    browser: candidate.browser,
    cookies,
    sourcePath: candidate.dbPath,
    warnings,
  };
}

/**
 * 按指定浏览器或自动探测策略加载目标域名的 Cookies。
 * 兼容旧版环境变量 JAVDB_COOKIES，同时支持 BROWSER / COOKIES_FILE。
 */
export function loadCookies(options: CookieOptions): CookieLoadResult {
  const browser = (options.browser ?? (process.env.BROWSER as BrowserName | undefined) ?? "auto").toLowerCase() as BrowserName;
  const explicitPath = options.cookiesPath ?? process.env.COOKIES_FILE ?? process.env.JAVDB_COOKIES;

  if (explicitPath) {
    if (!existsSync(explicitPath)) {
      throw new Error(`指定的 Cookie 路径不存在: ${explicitPath}`);
    }
    if (explicitPath.endsWith(".sqlite") || explicitPath.endsWith("Cookies")) {
      const isFirefox = explicitPath.endsWith(".sqlite");
      if (isFirefox) {
        return {
          browser: "firefox",
          cookies: readFirefoxCookies(explicitPath, options.domains),
          sourcePath: explicitPath,
          warnings: [],
        };
      }
      const { cookies, warnings } = readChromiumCookies(explicitPath, options.domains);
      return {
        browser: "chromium",
        cookies,
        sourcePath: explicitPath,
        warnings,
      };
    }
    return {
      browser: "file",
      cookies: parseCookieFile(explicitPath, options.domains),
      sourcePath: explicitPath,
      warnings: [],
    };
  }

  if (browser === "file") {
    throw new Error("使用 --browser file 时必须提供 --cookies <path> 或设置 COOKIES_FILE");
  }

  const allCandidates = detectBrowsers();
  const filtered =
    browser === "auto"
      ? allCandidates
      : allCandidates.filter((c) => c.browser === browser);

  if (filtered.length === 0) {
    return {
      browser: browser === "auto" ? "none" : browser,
      cookies: {},
      sourcePath: "",
      warnings: [`未在本机找到 ${browser === "auto" ? "任何受支持的浏览器" : browser} 的 Cookie 数据库，将尝试无 Cookie 请求`],
    };
  }

  const collectedWarnings: string[] = [];
  let fallbackResult: CookieLoadResult | null = null;

  for (const cand of filtered) {
    try {
      const res = loadFromCandidate(cand, options.domains);
      collectedWarnings.push(...res.warnings);
      if (!fallbackResult) fallbackResult = res;
      if (Object.keys(res.cookies).length > 0) {
        return {
          ...res,
          warnings: collectedWarnings,
        };
      }
    } catch (err) {
      collectedWarnings.push(`${cand.browser} (${cand.profileName}) 读取失败: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return (
    fallbackResult ?? {
      browser: browser === "auto" ? "none" : browser,
      cookies: {},
      sourcePath: "",
      warnings: collectedWarnings,
    }
  );
}

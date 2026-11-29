import { existsSync, readFileSync } from "node:fs";
import { domainMatches } from "./sqlite-utils.ts";

/**
 * 解析 Netscape cookies.txt 或 JSON 格式的 Cookie 文件。
 */
export function parseCookieFile(filePath: string, domains: string[]): Record<string, string> {
  if (!existsSync(filePath)) {
    throw new Error(`找不到 Cookie 文件: ${filePath}`);
  }
  const raw = readFileSync(filePath, "utf8").trim();
  if (!raw) return {};

  // JSON 格式: [{ name, value, domain }] 或 { name: value }
  if (raw.startsWith("[") || raw.startsWith("{")) {
    const parsed = JSON.parse(raw) as unknown;
    const cookies: Record<string, string> = {};
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        const name = typeof rec.name === "string" ? rec.name : "";
        const value = typeof rec.value === "string" ? rec.value : "";
        const domain = typeof rec.domain === "string" ? rec.domain : "";
        if (!name) continue;
        if (!domain || domains.length === 0 || domainMatches(domain, domains)) {
          cookies[name] = value;
        }
      }
      return cookies;
    }
    if (parsed && typeof parsed === "object") {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof v === "string") cookies[k] = v;
      }
      return cookies;
    }
  }

  // Netscape cookies.txt 格式: domain \t flag \t path \t secure \t expiration \t name \t value
  const cookies: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const parts = trimmed.split("\t");
    if (parts.length < 7) continue;
    const [domain, , , , , name, value] = parts;
    if (!name) continue;
    if (domains.length === 0 || domainMatches(domain, domains)) {
      cookies[name] = value ?? "";
    }
  }
  return cookies;
}

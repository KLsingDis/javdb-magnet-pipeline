import { bitsearchSite } from "./bitsearch.ts";
import { javbusSite } from "./javbus.ts";
import { javdbSite } from "./javdb.ts";
import { nyaaSite, sukebeiSite } from "./sukebei.ts";
import type { SiteAdapter } from "./types.ts";

export type { MagnetCandidate, SiteAdapter, SiteContext, VideoItem } from "./types.ts";
export { pickBestMagnet, extractInfohash, parseSizeToMb } from "./http.ts";

const SITES: SiteAdapter[] = [javdbSite, javbusSite, sukebeiSite, nyaaSite, bitsearchSite];

export function listSites(): SiteAdapter[] {
  return [...SITES];
}

export function getSite(id: string): SiteAdapter | undefined {
  return SITES.find((s) => s.id.toLowerCase() === id.toLowerCase());
}

export function resolveSiteForUrl(url: string, explicitSite?: string): SiteAdapter {
  if (explicitSite && explicitSite !== "auto" && explicitSite !== "all") {
    const site = getSite(explicitSite);
    if (!site) {
      throw new Error(`未知站点: ${explicitSite}（可选: ${SITES.map((s) => s.id).join(", ")}）`);
    }
    return site;
  }
  const matched = SITES.find((s) => s.matchesUrl(url));
  if (!matched) {
    throw new Error(`无法从 URL 识别站点: ${url}，请使用 --site <${SITES.map((s) => s.id).join("|")}> 指定`);
  }
  return matched;
}

/**
 * 解析站点列表参数：支持 "javdb"、"javdb,sukebei" 或 "all"。
 */
export function resolveSites(siteArg?: string): SiteAdapter[] {
  const raw = (siteArg ?? process.env.SITE ?? "javdb").trim().toLowerCase();
  if (raw === "all") return [...SITES];
  const ids = raw.split(/[\s,]+/).filter(Boolean);
  const resolved: SiteAdapter[] = [];
  for (const id of ids) {
    const site = getSite(id);
    if (!site) {
      throw new Error(`未知站点: ${id}（可选: ${SITES.map((s) => s.id).join(", ")}, all）`);
    }
    if (!resolved.includes(site)) resolved.push(site);
  }
  return resolved.length > 0 ? resolved : [javdbSite];
}

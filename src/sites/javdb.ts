import { extractCodes, normalizeCodeInput } from "../local.ts";
import { extractInfohash, parseSizeToMb, siteGet } from "./http.ts";
import type { MagnetCandidate, SiteAdapter, SiteContext, VideoItem } from "./types.ts";

const DOMAINS = ["javdb.com", "javdb5.com", "javdb008.com", "javdb009.com"];
const DEFAULT_BASE = "https://javdb.com";

function originOf(url: string, fallback = DEFAULT_BASE): string {
  try {
    return new URL(url).origin;
  } catch {
    return fallback;
  }
}

async function getJavdb(url: string, ctx: SiteContext): Promise<string> {
  const { text, finalUrl } = await siteGet(url, ctx);
  if (finalUrl.includes("/login")) {
    throw new Error("javdb 跳登录，请检查浏览器 cookies 是否有效");
  }
  return text;
}

export function parseJavdbListHtml(html: string, baseUrl: string): { items: VideoItem[]; hasNext: boolean } {
  const items: VideoItem[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a href="(\/v\/[^"]+)"[^>]*class="box"[^>]*>(.*?)<\/a>/gs)) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    const body = m[2];
    const titleMatch = body.match(/<div class="video-title[^"]*">\s*<strong>(.*?)<\/strong>/s);
    const rawTitle = titleMatch ? titleMatch[1] : body;
    const title = rawTitle.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const codes = extractCodes(title);
    items.push({
      site: "javdb",
      href,
      detailUrl: `${baseUrl}${href}`,
      code: codes[0] ?? "",
      title,
    });
  }
  const hasNext = /[?&]page=\d+\b/.test(html);
  return { items, hasNext };
}

export function parseJavdbMagnetsHtml(html: string): MagnetCandidate[] {
  const candidates: MagnetCandidate[] = [];
  const seen = new Set<string>();
  for (const part of html.split(/(?=<div class="item )/)) {
    const m = part.match(/data-clipboard-text="(magnet:[^"]+)"/);
    if (!m) continue;
    const magnet = m[1].replace(/&amp;/g, "&");
    const ih = extractInfohash(magnet);
    if (!ih || seen.has(ih)) continue;
    seen.add(ih);
    const sizeMatch = part.match(/<span class="meta">\s*([0-9.]+\s*[KMGT]i?B)/i);
    const size = sizeMatch ? sizeMatch[1].trim() : "";
    const tags = [...part.matchAll(/<span class="tag[^"]*">(.*?)<\/span>/gs)].map((t) =>
      t[1].replace(/<[^>]+>/g, "").trim(),
    );
    const sub = tags.some((t) => t.includes("字幕") || /中字|CHS|CHT|SUB/i.test(t));
    candidates.push({
      magnet,
      infohash: ih,
      size,
      sizeMb: parseSizeToMb(size),
      sub,
      sourceSite: "javdb",
    });
  }
  return candidates;
}

export const javdbSite: SiteAdapter = {
  id: "javdb",
  name: "JavDB",
  domains: DOMAINS,
  defaultBaseUrl: DEFAULT_BASE,
  requiresCookies: true,

  matchesUrl(url: string): boolean {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) || /javdb/i.test(host);
    } catch {
      return false;
    }
  },

  async fetchList(url: string, ctx: SiteContext): Promise<VideoItem[]> {
    const baseUrl = originOf(url, ctx.baseUrl ?? DEFAULT_BASE);
    const items: VideoItem[] = [];
    const seen = new Set<string>();
    let page = 1;
    while (page <= 40) {
      const pageUrl = page === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}page=${page}`;
      const html = await getJavdb(pageUrl, ctx);
      const parsed = parseJavdbListHtml(html, baseUrl);
      let newCount = 0;
      for (const it of parsed.items) {
        if (seen.has(it.href)) continue;
        seen.add(it.href);
        items.push(it);
        newCount++;
      }
      const hasNext = new RegExp(`[?&]page=${page + 1}\\b`).test(html);
      console.error(`[javdb] page${page} 新增 ${newCount} 累计 ${items.length} 下一页=${hasNext}`);
      if (newCount === 0 || !hasNext) break;
      page++;
    }
    return items;
  },

  async searchByCode(code: string, ctx: SiteContext): Promise<VideoItem | null> {
    const baseUrl = ctx.baseUrl ?? DEFAULT_BASE;
    const norm = normalizeCodeInput(code);
    const query = /^\d{5,8}$/.test(norm) ? `FC2-${norm}` : norm;
    const html = await getJavdb(`${baseUrl}/search?q=${encodeURIComponent(query)}&f=all`, ctx);
    const compactTarget = norm.replace(/[-_]/g, "").toUpperCase();
    for (const m of html.matchAll(/<a href="(\/v\/[^"]+)"[^>]*class="box"[^>]*>(.*?)<\/a>/gs)) {
      const body = m[2];
      const titleMatch = body.match(/<div class="video-title[^"]*">\s*<strong>(.*?)<\/strong>/s);
      const title = (titleMatch ? titleMatch[1] : body).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
      if (title.replace(/[-_]/g, "").toUpperCase().includes(compactTarget)) {
        const href = m[1];
        return {
          site: "javdb",
          href,
          detailUrl: `${baseUrl}${href}`,
          code: norm,
          title,
        };
      }
    }
    return null;
  },

  async fetchMagnets(item: VideoItem, ctx: SiteContext): Promise<MagnetCandidate[]> {
    const html = await getJavdb(item.detailUrl, ctx);
    return parseJavdbMagnetsHtml(html);
  },
};

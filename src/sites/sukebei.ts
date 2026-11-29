import { extractCodes, normalizeCodeInput } from "../local.ts";
import { extractInfohash, parseSizeToMb, siteGet } from "./http.ts";
import type { MagnetCandidate, SiteAdapter, SiteContext, VideoItem } from "./types.ts";

export function parseNyaaRows(html: string, baseUrl: string, siteId: string): VideoItem[] {
  const items: VideoItem[] = [];
  for (const row of html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)) {
    const tr = row[1];
    const viewMatch = tr.match(/href="(\/view\/\d+)"[^>]*title="([^"]*)"/i) ?? tr.match(/href="(\/view\/\d+)"[^>]*>(.*?)<\/a>/is);
    if (!viewMatch) continue;
    const href = viewMatch[1];
    const title = viewMatch[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const magMatch = tr.match(/href="(magnet:[^"]+)"/i);
    const sizeMatch = tr.match(/<td[^>]*class="text-center"[^>]*>([0-9.]+\s*[KMGT]i?B)<\/td>/i);
    const tdNums = [...tr.matchAll(/<td[^>]*class="text-center"[^>]*>(\d+)<\/td>/gi)].map((m) => Number(m[1]));
    const seeders = tdNums.length >= 1 ? tdNums[0] : 0;

    const codes = extractCodes(title);
    const code = codes[0] ?? "";
    const magnets: MagnetCandidate[] = [];
    if (magMatch) {
      const magnet = magMatch[1].replace(/&amp;/g, "&");
      const ih = extractInfohash(magnet);
      if (ih) {
        const size = sizeMatch ? sizeMatch[1].trim() : "";
        magnets.push({
          magnet,
          infohash: ih,
          size,
          sizeMb: parseSizeToMb(size),
          sub: /字幕|中字|CHS|CHT|SUB|中文/i.test(title),
          seeders,
          sourceSite: siteId,
        });
      }
    }

    items.push({
      site: siteId,
      href,
      detailUrl: `${baseUrl}${href}`,
      code,
      title,
      magnets,
    });
  }
  return items;
}

function createNyaaSite(config: {
  id: string;
  name: string;
  domains: string[];
  defaultBaseUrl: string;
}): SiteAdapter {
  return {
    id: config.id,
    name: config.name,
    domains: config.domains,
    defaultBaseUrl: config.defaultBaseUrl,
    requiresCookies: false,

    matchesUrl(url: string): boolean {
      try {
        const host = new URL(url).hostname.toLowerCase();
        return config.domains.some((d) => host === d || host.endsWith(`.${d}`));
      } catch {
        return false;
      }
    },

    async fetchList(url: string, ctx: SiteContext): Promise<VideoItem[]> {
      let baseUrl = config.defaultBaseUrl;
      try {
        baseUrl = new URL(url).origin;
      } catch {
        // ignore
      }
      const items: VideoItem[] = [];
      const seen = new Set<string>();
      let page = 1;
      while (page <= 20) {
        const pageUrl = page === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}p=${page}`;
        const { text: html } = await siteGet(pageUrl, ctx);
        const parsed = parseNyaaRows(html, baseUrl, config.id);
        let newCount = 0;
        for (const it of parsed) {
          if (seen.has(it.href)) continue;
          seen.add(it.href);
          items.push(it);
          newCount++;
        }
        const hasNext = new RegExp(`[?&]p=${page + 1}\\b`).test(html);
        console.error(`[${config.id}] page${page} 新增 ${newCount} 累计 ${items.length} 下一页=${hasNext}`);
        if (newCount === 0 || !hasNext) break;
        page++;
      }
      return items;
    },

    async searchByCode(code: string, ctx: SiteContext): Promise<VideoItem | null> {
      const baseUrl = ctx.baseUrl ?? config.defaultBaseUrl;
      const norm = normalizeCodeInput(code);
      const query = /^\d{5,8}$/.test(norm) ? `FC2 ${norm}` : norm;
      const searchUrl = `${baseUrl}/?f=0&c=0_0&q=${encodeURIComponent(query)}&s=seeders&o=desc`;
      const { text: html } = await siteGet(searchUrl, ctx);
      const rows = parseNyaaRows(html, baseUrl, config.id);
      if (rows.length === 0) return null;

      // 合并同一番号的所有搜索结果磁链，方便 pickBestMagnet 统一优选
      const mergedMagnets: MagnetCandidate[] = [];
      for (const r of rows) {
        if (r.magnets) mergedMagnets.push(...r.magnets);
      }
      return {
        ...rows[0],
        code: rows[0].code || norm,
        magnets: mergedMagnets,
      };
    },

    async fetchMagnets(item: VideoItem, ctx: SiteContext): Promise<MagnetCandidate[]> {
      if (item.magnets && item.magnets.length > 0) {
        return item.magnets;
      }
      const { text: html } = await siteGet(item.detailUrl, ctx);
      const magMatch = html.match(/href="(magnet:[^"]+)"/i);
      if (!magMatch) return [];
      const magnet = magMatch[1].replace(/&amp;/g, "&");
      const ih = extractInfohash(magnet);
      if (!ih) return [];
      const sizeMatch = html.match(/File size:.*?<div[^>]*>([^<]+)<\/div>/is);
      const size = sizeMatch ? sizeMatch[1].trim() : "";
      return [
        {
          magnet,
          infohash: ih,
          size,
          sizeMb: parseSizeToMb(size),
          sub: /字幕|中字|CHS|CHT|SUB|中文/i.test(item.title),
          sourceSite: config.id,
        },
      ];
    },
  };
}

export const sukebeiSite = createNyaaSite({
  id: "sukebei",
  name: "Sukebei Nyaa",
  domains: ["sukebei.nyaa.si"],
  defaultBaseUrl: "https://sukebei.nyaa.si",
});

export const nyaaSite = createNyaaSite({
  id: "nyaa",
  name: "Nyaa",
  domains: ["nyaa.si"],
  defaultBaseUrl: "https://nyaa.si",
});

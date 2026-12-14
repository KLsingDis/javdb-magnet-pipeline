import { extractCodes, normalizeCodeInput } from "../local.ts";
import { extractInfohash, parseSizeToMb, siteGet } from "./http.ts";
import type { MagnetCandidate, SiteAdapter, SiteContext, VideoItem } from "./types.ts";

/** bitsearch 把 `=` 写成 `&#x3D;`、`&` 写成 `&amp;`，先还原再解析磁链。 */
export function unescapeHtml(text: string): string {
  return text
    .replace(/&#x3D;/gi, "=")
    .replace(/&#x26;/gi, "&")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

/**
 * bitsearch / solidtorrents 的结果页解析。
 * 每个结果卡片里都有：seeders（data-swarm-field="seeders"）、大小（fa-download 后面的 span）、
 * 以及下载按钮上的 `?title=<番号>` 和 magnet 链接。
 */
export function parseBitsearchRows(html: string, baseUrl: string, siteId: string): VideoItem[] {
  const text = unescapeHtml(html);
  const items: VideoItem[] = [];
  const seen = new Set<string>();

  for (const m of text.matchAll(/href="(magnet:\?xt=urn:btih:[^"]+)"/gi)) {
    const magnet = m[1];
    const ih = extractInfohash(magnet);
    if (!ih || seen.has(ih)) continue;
    seen.add(ih);

    // 卡片内容在磁链前面，截一段往回找标题/大小/做种数
    const before = text.slice(Math.max(0, (m.index ?? 0) - 4000), m.index ?? 0);
    const titleMatch =
      before.match(/[?&]title=([^"&]+)/) ?? before.match(/<a[^>]+href="\/torrent\/[^"]+"[^>]*>([^<]{3,200})<\/a>/i);
    const title = titleMatch ? decodeURIComponent(titleMatch[1]).replace(/\s+/g, " ").trim() : "";
    const sizeMatches = [...before.matchAll(/fa-download"><\/i>\s*<span>([^<]+)<\/span>/gi)];
    const size = sizeMatches.length ? sizeMatches[sizeMatches.length - 1][1].trim() : "";
    const seedMatches = [...before.matchAll(/data-swarm-field="seeders">(\d+)</gi)];
    const seeders = seedMatches.length ? Number(seedMatches[seedMatches.length - 1][1]) : 0;

    const codes = extractCodes(title);
    const candidates: MagnetCandidate[] = [
      {
        magnet,
        infohash: ih,
        size,
        sizeMb: parseSizeToMb(size),
        sub: /字幕|中字|CHS|CHT|SUB|中文/i.test(title),
        seeders,
        sourceSite: siteId,
      },
    ];

    items.push({
      site: siteId,
      href: `/magnet/${ih}`,
      detailUrl: `${baseUrl}/search?q=${encodeURIComponent(title || ih)}`,
      code: codes[0] ?? "",
      title,
      magnets: candidates,
    });
  }
  return items;
}

export function createBitsearchSite(config: {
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

    /** 结果页就是搜索页；翻页参数是 &page=N。 */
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
        const pageUrl = page === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}page=${page}`;
        const { text: html } = await siteGet(pageUrl, ctx);
        const parsed = parseBitsearchRows(html, baseUrl, config.id);
        let newCount = 0;
        for (const it of parsed) {
          if (seen.has(it.href)) continue;
          seen.add(it.href);
          items.push(it);
          newCount++;
        }
        console.error(`[${config.id}] page${page} 新增 ${newCount} 累计 ${items.length}`);
        if (newCount === 0) break;
        page++;
      }
      return items;
    },

    async searchByCode(code: string, ctx: SiteContext): Promise<VideoItem | null> {
      const baseUrl = ctx.baseUrl ?? config.defaultBaseUrl;
      const norm = normalizeCodeInput(code);
      const queries = /^\d{5,8}$/.test(norm) ? [`FC2-PPV-${norm}`, norm] : [norm];
      for (const q of queries) {
        const { text: html } = await siteGet(`${baseUrl}/search?q=${encodeURIComponent(q)}`, ctx);
        const rows = parseBitsearchRows(html, baseUrl, config.id).filter(
          (r) => !r.code || r.code.replace(/\D/g, "") === norm.replace(/\D/g, "") || r.title.includes(norm),
        );
        if (rows.length === 0) continue;
        const merged = rows.flatMap((r) => r.magnets ?? []);
        return { ...rows[0], code: rows[0].code || norm, magnets: merged };
      }
      return null;
    },

    async fetchMagnets(item: VideoItem, ctx: SiteContext): Promise<MagnetCandidate[]> {
      if (item.magnets && item.magnets.length > 0) return item.magnets;
      const { text: html } = await siteGet(item.detailUrl, ctx);
      return parseBitsearchRows(html, config.defaultBaseUrl, config.id).flatMap((r) => r.magnets ?? []);
    },
  };
}

export const bitsearchSite = createBitsearchSite({
  id: "bitsearch",
  name: "BitSearch",
  domains: ["bitsearch.to", "solidtorrents.to"],
  defaultBaseUrl: "https://bitsearch.to",
});

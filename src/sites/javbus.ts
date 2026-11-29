import { extractCodes, normalizeCodeInput } from "../local.ts";
import { extractInfohash, parseSizeToMb, siteGet } from "./http.ts";
import type { MagnetCandidate, SiteAdapter, SiteContext, VideoItem } from "./types.ts";

const DOMAINS = ["javbus.com", "javbus.org", "javsee.bar", "busjav.cam"];
const DEFAULT_BASE = "https://www.javbus.com";

function originOf(url: string, fallback = DEFAULT_BASE): string {
  try {
    return new URL(url).origin;
  } catch {
    return fallback;
  }
}

export function parseJavbusListHtml(html: string, baseUrl: string): VideoItem[] {
  const items: VideoItem[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a[^>]*class="movie-box"[^>]*href="([^"]+)"[^>]*>(.*?)<\/a>/gs)) {
    const rawHref = m[1];
    const detailUrl = rawHref.startsWith("http") ? rawHref : `${baseUrl}${rawHref.startsWith("/") ? "" : "/"}${rawHref}`;
    const href = rawHref.startsWith("http") ? new URL(rawHref).pathname : rawHref;
    if (seen.has(detailUrl)) continue;
    seen.add(detailUrl);

    const body = m[2];
    const titleMatch = body.match(/title="([^"]+)"/) ?? body.match(/<span>(.*?)<br/s);
    const title = (titleMatch ? titleMatch[1] : body).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const dateMatch = body.match(/<date>([^<]+)<\/date>/i);
    const rawCode = dateMatch ? dateMatch[1].trim() : "";
    const codes = extractCodes(rawCode || title);

    items.push({
      site: "javbus",
      href,
      detailUrl,
      code: codes[0] ?? normalizeCodeInput(rawCode || href.split("/").pop() || ""),
      title,
    });
  }
  return items;
}

export function parseJavbusAjaxParams(html: string): { gid: string; uc: string; img: string } | null {
  const gid = html.match(/var\s+gid\s*=\s*(\d+)/)?.[1];
  const uc = html.match(/var\s+uc\s*=\s*(\d+)/)?.[1] ?? "0";
  const img = html.match(/var\s+img\s*=\s*'([^']*)'/)?.[1] ?? "";
  if (!gid) return null;
  return { gid, uc, img };
}

export function parseJavbusMagnetRows(html: string): MagnetCandidate[] {
  const candidates: MagnetCandidate[] = [];
  const seen = new Set<string>();
  for (const row of html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)) {
    const tr = row[1];
    const magMatch = tr.match(/href="(magnet:[^"]+)"/i);
    if (!magMatch) continue;
    const magnet = magMatch[1].replace(/&amp;/g, "&");
    const ih = extractInfohash(magnet);
    if (!ih || seen.has(ih)) continue;
    seen.add(ih);

    const sizeMatch = tr.match(/([0-9.]+\s*(?:GB|MB|KB|TB|GiB|MiB))/i);
    const size = sizeMatch ? sizeMatch[1].trim() : "";
    const sub = /字幕|中字|CHS|CHT|SUB/i.test(tr);
    candidates.push({
      magnet,
      infohash: ih,
      size,
      sizeMb: parseSizeToMb(size),
      sub,
      sourceSite: "javbus",
    });
  }
  return candidates;
}

export const javbusSite: SiteAdapter = {
  id: "javbus",
  name: "JavBus",
  domains: DOMAINS,
  defaultBaseUrl: DEFAULT_BASE,
  requiresCookies: false,

  matchesUrl(url: string): boolean {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return DOMAINS.some((d) => host === d || host.endsWith(`.${d}`)) || /javbus/i.test(host);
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
      const pageUrl =
        page === 1
          ? url
          : `${url.replace(/\/+$/, "")}/page/${page}`;
      const { text: html } = await siteGet(pageUrl, ctx);
      const parsed = parseJavbusListHtml(html, baseUrl);
      let newCount = 0;
      for (const it of parsed) {
        if (seen.has(it.detailUrl)) continue;
        seen.add(it.detailUrl);
        items.push(it);
        newCount++;
      }
      const hasNext = new RegExp(`id="next"|/page/${page + 1}\\b`).test(html);
      console.error(`[javbus] page${page} 新增 ${newCount} 累计 ${items.length} 下一页=${hasNext}`);
      if (newCount === 0 || !hasNext) break;
      page++;
    }
    return items;
  },

  async searchByCode(code: string, ctx: SiteContext): Promise<VideoItem | null> {
    const baseUrl = ctx.baseUrl ?? DEFAULT_BASE;
    const norm = normalizeCodeInput(code);
    const query = /^\d{5,8}$/.test(norm) ? `FC2-${norm}` : norm;
    const { text: html } = await siteGet(`${baseUrl}/search/${encodeURIComponent(query)}`, ctx);
    const list = parseJavbusListHtml(html, baseUrl);
    if (list.length === 0) return null;
    const compact = norm.replace(/[-_]/g, "").toUpperCase();
    return (
      list.find((it) => `${it.code} ${it.title}`.replace(/[-_]/g, "").toUpperCase().includes(compact)) ?? list[0]
    );
  },

  async fetchMagnets(item: VideoItem, ctx: SiteContext): Promise<MagnetCandidate[]> {
    const baseUrl = originOf(item.detailUrl, ctx.baseUrl ?? DEFAULT_BASE);
    const { text: detailHtml } = await siteGet(item.detailUrl, ctx);
    // 先尝试直接从页面提取（部分镜像直接内嵌）
    const direct = parseJavbusMagnetRows(detailHtml);
    if (direct.length > 0) return direct;

    const params = parseJavbusAjaxParams(detailHtml);
    if (!params) return [];

    const ajaxUrl = `${baseUrl}/ajax/uncledatoolsbyajax.php?gid=${params.gid}&lang=zh&img=${encodeURIComponent(params.img)}&uc=${params.uc}&floor=${Math.floor(Math.random() * 1000)}`;
    const { text: ajaxHtml } = await siteGet(ajaxUrl, ctx, {
      Referer: item.detailUrl,
      "X-Requested-With": "XMLHttpRequest",
    });
    return parseJavbusMagnetRows(ajaxHtml);
  },
};

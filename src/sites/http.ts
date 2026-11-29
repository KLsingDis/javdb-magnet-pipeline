import type { MagnetCandidate, SiteContext } from "./types.ts";

export function buildHeaders(cookies: Record<string, string>, extra: Record<string, string> = {}): Record<string, string> {
  const cookieHeader = Object.entries(cookies)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

  return {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    ...(cookieHeader ? { Cookie: cookieHeader } : {}),
    ...extra,
  };
}

export async function siteGet(
  url: string,
  ctx: SiteContext,
  extraHeaders: Record<string, string> = {},
): Promise<{ text: string; finalUrl: string }> {
  const host = new URL(url).hostname;
  if (ctx.waitForRateLimit) {
    await ctx.waitForRateLimit(host);
  }
  const doFetch = ctx.fetchImpl ?? fetch;
  const r = await doFetch(url, {
    headers: buildHeaders(ctx.cookies, extraHeaders),
    redirect: "follow",
  });
  if (!r.ok) {
    throw new Error(`HTTP ${r.status} ${url}`);
  }
  const text = await r.text();
  return { text, finalUrl: r.url || url };
}

export function extractInfohash(magnet: string): string | null {
  const m = magnet.match(/btih:([0-9a-zA-Z]{32,40})/i);
  return m ? m[1].toLowerCase() : null;
}

export function parseSizeToMb(sizeText: string): number {
  const m = sizeText.match(/([\d.]+)\s*(TB|TiB|GB|GiB|MB|MiB|KB|KiB|B)/i);
  if (!m) return 0;
  const val = parseFloat(m[1]) || 0;
  const unit = m[2].toUpperCase();
  if (unit.startsWith("T")) return val * 1024 * 1024;
  if (unit.startsWith("G")) return val * 1024;
  if (unit.startsWith("M")) return val;
  if (unit.startsWith("K")) return val / 1024;
  return val / (1024 * 1024);
}

export function pickBestMagnet(
  candidates: MagnetCandidate[],
  thunderHashes: Set<string>,
): MagnetCandidate | null {
  const seen = new Set<string>();
  const filtered: MagnetCandidate[] = [];
  for (const c of candidates) {
    const ih = c.infohash.toLowerCase();
    if (!ih || seen.has(ih) || thunderHashes.has(ih)) continue;
    seen.add(ih);
    filtered.push(c);
  }
  if (filtered.length === 0) return null;
  filtered.sort(
    (a, b) =>
      (b.sub ? 1 : 0) - (a.sub ? 1 : 0) ||
      b.sizeMb - a.sizeMb ||
      (b.seeders ?? 0) - (a.seeders ?? 0),
  );
  return filtered[0];
}

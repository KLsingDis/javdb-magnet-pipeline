// 兼容层：保留原有 fetchList / fetchByCode / bestMagnet 导出，内部委托给 src/sites/javdb.ts。
import { setTimeout as delay } from "node:timers/promises";
import { javdbSite } from "./sites/javdb.ts";
import { pickBestMagnet } from "./sites/http.ts";
import type { SiteContext } from "./sites/types.ts";

function makeCtx(cookies: Record<string, string>, delayMs: number): SiteContext {
  let last = 0;
  return {
    cookies,
    delayMs,
    waitForRateLimit: async () => {
      const wait = last + delayMs - Date.now();
      if (wait > 0) await delay(wait);
      last = Date.now();
    },
  };
}

export async function fetchList(
  url: string,
  cookies: Record<string, string>,
  delayMs: number,
): Promise<{ href: string; code: string; title: string }[]> {
  const items = await javdbSite.fetchList(url, makeCtx(cookies, delayMs));
  return items.map((it) => ({ href: it.href, code: it.code, title: it.title }));
}

export async function fetchByCode(
  codes: string[],
  cookies: Record<string, string>,
  delayMs: number,
): Promise<{ href: string; code: string; title: string }[]> {
  const ctx = makeCtx(cookies, delayMs);
  const out: { href: string; code: string; title: string }[] = [];
  for (const c of codes) {
    const item = await javdbSite.searchByCode(c, ctx);
    if (item) out.push({ href: item.href, code: item.code, title: item.title });
  }
  return out;
}

export async function bestMagnet(
  href: string,
  cookies: Record<string, string>,
  thunderHashes: Set<string>,
): Promise<{ magnet: string; size: string; sub: boolean } | null> {
  const candidates = await javdbSite.fetchMagnets(
    {
      site: "javdb",
      href,
      detailUrl: href.startsWith("http") ? href : `${javdbSite.defaultBaseUrl}${href}`,
      code: "",
      title: "",
    },
    makeCtx(cookies, 0),
  );
  const best = pickBestMagnet(candidates, thunderHashes);
  return best ? { magnet: best.magnet, size: best.size, sub: best.sub } : null;
}

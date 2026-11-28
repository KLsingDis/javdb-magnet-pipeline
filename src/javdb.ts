// javdb 页面抓取：片单、搜索、详情页磁链提取。
import { setTimeout as delay } from "node:timers/promises";

const BASE = "https://javdb.com";
const CODE_RE = /FC2[-_ ]?(?:PPV[-_ ]?)?(\d{5,8})/i;

function headers(cookies: Record<string, string>) {
  return {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0",
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.7",
    Cookie: Object.entries(cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join("; "),
  };
}

async function get(url: string, cookies: Record<string, string>) {
  const r = await fetch(url, { headers: headers(cookies), redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  const text = await r.text();
  if (r.url.includes("/login")) throw new Error("javdb 跳登录，请检查 cookies 是否有效");
  return text;
}

export async function fetchList(
  url: string,
  cookies: Record<string, string>,
  delayMs: number,
): Promise<{ href: string; code: string; title: string }[]> {
  const items: { href: string; code: string; title: string }[] = [];
  const seen = new Set<string>();
  let page = 1;
  while (page <= 40) {
    const pageUrl = page === 1 ? url : `${url}${url.includes("?") ? "&" : "?"}page=${page}`;
    if (page > 1) await delay(delayMs);
    const html = await get(pageUrl, cookies);
    let newCount = 0;
    for (const m of html.matchAll(/<a href="(\/v\/[^"]+)"[^>]*class="box"[^>]*>(.*?)<\/a>/gs)) {
      const href = m[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const body = m[2];
      const titleMatch = body.match(/<div class="video-title[^"]*">\s*<strong>(.*?)<\/strong>/s);
      const title = titleMatch ? titleMatch[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim() : "";
      const codeMatch = title.match(CODE_RE);
      items.push({ href, code: codeMatch ? codeMatch[1] : "", title });
      newCount++;
    }
    const hasNext = new RegExp(`[?&]page=${page + 1}\\b`).test(html);
    console.log(`page${page} 新增 ${newCount} 累计 ${items.length} 下一页=${hasNext}`);
    if (newCount === 0 || !hasNext) break;
    page++;
  }
  return items;
}

export async function fetchByCode(
  codes: string[],
  cookies: Record<string, string>,
  delayMs: number,
): Promise<{ href: string; code: string; title: string }[]> {
  const items: { href: string; code: string; title: string }[] = [];
  for (const code of codes) {
    await delay(delayMs);
    const html = await get(`${BASE}/search?q=FC2-${code}&f=all`, cookies);
    let href = "";
    for (const m of html.matchAll(/<a href="(\/v\/[^"]+)"[^>]*class="box"[^>]*>(.*?)<\/a>/gs)) {
      const body = m[2];
      const title = body.replace(/<[^>]+>/g, "");
      if (title.replace(/[-_]/g, "").includes(code)) {
        href = m[1];
        break;
      }
    }
    if (!href) {
      console.log(`${code} 搜不到条目`);
      continue;
    }
    const titleMatch = html.match(/<title>(.*?)<\/title>/s);
    const title = titleMatch ? titleMatch[1].split("|")[0].trim() : "";
    items.push({ href, code, title });
  }
  return items;
}

export async function bestMagnet(
  href: string,
  cookies: Record<string, string>,
  thunderHashes: Set<string>,
): Promise<{ magnet: string; size: string; sub: boolean } | null> {
  const html = await get(`${BASE}${href}`, cookies);
  const candidates: { magnet: string; size: string; sub: boolean; val: number }[] = [];
  const seen = new Set<string>();
  for (const part of html.split(/(?=<div class="item )/)) {
    const m = part.match(/data-clipboard-text="(magnet:[^"]+)"/);
    if (!m) continue;
    const magnet = m[1].replace(/&amp;/g, "&");
    const ih = (magnet.match(/btih:([0-9a-zA-Z]{32,40})/) ?? [])[1]?.toLowerCase();
    if (!ih || seen.has(ih) || thunderHashes.has(ih)) continue;
    seen.add(ih);
    const sizeMatch = part.match(/<span class="meta">\s*([0-9.]+\s*[KMGT]B)/);
    const size = sizeMatch ? sizeMatch[1].trim() : "";
    const tags = [...part.matchAll(/<span class="tag[^"]*">(.*?)<\/span>/gs)].map((t) =>
      t[1].replace(/<[^>]+>/g, "").trim(),
    );
    const sub = tags.some((t) => t.includes("字幕"));
    const val = (parseFloat(size.replace(/[^\d.]/g, "")) || 0) * (size.includes("GB") ? 1024 : 1);
    candidates.push({ magnet, size, sub, val });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => (b.sub ? 1 : 0) - (a.sub ? 1 : 0) || b.val - a.val);
  return candidates[0];
}

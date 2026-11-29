import { setTimeout as delay } from "node:timers/promises";
import { loadCookies, type BrowserName } from "../browsers/index.ts";
import { localCodes, normalizeCodeInput, thunderHashes } from "../local.ts";
import {
  getSite,
  pickBestMagnet,
  resolveSiteForUrl,
  resolveSites,
  type MagnetCandidate,
  type SiteAdapter,
  type SiteContext,
  type VideoItem,
} from "../sites/index.ts";

export interface PipelineItemResult {
  code: string;
  title: string;
  site: string;
  detailUrl: string;
  status: "本机已有" | "有磁链" | "无磁链" | "未找到" | "抓取失败";
  size: string;
  sub: boolean;
  magnet: string;
  error?: string;
}

export interface PipelineOptions {
  mode: "list" | "codes";
  url?: string;
  codes?: string[];
  siteArg?: string;
  browser?: BrowserName;
  cookiesPath?: string;
  delayMs?: number;
  agents?: number;
  fetchImpl?: typeof fetch;
  onLog?: (msg: string) => void;
}

export interface PipelineSummary {
  results: PipelineItemResult[];
  total: number;
  skippedLocal: number;
  foundMagnets: number;
  agentsUsed: number;
  sitesUsed: string[];
  browserUsed: string;
  warnings: string[];
}

/**
 * 按域名限制请求频率，确保多 Agent 并发时同一站点仍遵守 delayMs，而不同站点可真正并行。
 */
export class DomainRateLimiter {
  private readonly delayMs: number;
  private readonly queues = new Map<string, Promise<void>>();
  private readonly lastRun = new Map<string, number>();

  constructor(delayMs: number) {
    this.delayMs = Math.max(0, delayMs);
  }

  async wait(domain: string): Promise<void> {
    if (this.delayMs <= 0) return;
    const prev = this.queues.get(domain) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((res) => {
      release = res;
    });
    this.queues.set(domain, prev.then(() => next));

    await prev;
    try {
      const last = this.lastRun.get(domain) ?? 0;
      const waitMs = last + this.delayMs - Date.now();
      if (waitMs > 0) {
        await delay(waitMs);
      }
      this.lastRun.set(domain, Date.now());
    } finally {
      release();
    }
  }
}

/**
 * 并发多 Agent 任务池，保持结果顺序与输入一致。
 */
export async function runAgentPool<T, R>(
  items: T[],
  agentCount: number,
  worker: (item: T, index: number, agentId: string) => Promise<R>,
): Promise<R[]> {
  const count = Math.max(1, Math.min(agentCount, Math.max(1, items.length)));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runOne(workerIdx: number) {
    const agentId = `agent-${workerIdx + 1}`;
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx, agentId);
    }
  }

  await Promise.all(Array.from({ length: count }, (_, i) => runOne(i)));
  return results;
}

function isLocalOwned(code: string, local: Set<string>): boolean {
  if (!code) return false;
  if (local.has(code)) return true;
  const norm = normalizeCodeInput(code);
  return local.has(norm) || local.has(`FC2-${norm}`);
}

export async function executePipeline(opts: PipelineOptions): Promise<PipelineSummary> {
  const delayMs = opts.delayMs ?? Number(process.env.DELAY_MS ?? 7000);
  const agentCount = Math.max(1, opts.agents ?? Number(process.env.AGENTS ?? 2));
  const log = opts.onLog ?? ((m: string) => console.error(m));

  const th = thunderHashes();
  const local = localCodes();
  const limiter = new DomainRateLimiter(delayMs);

  let targetSites: SiteAdapter[];
  if (opts.mode === "list") {
    if (!opts.url) throw new Error("list 模式必须提供 url");
    targetSites = [resolveSiteForUrl(opts.url, opts.siteArg)];
  } else {
    targetSites = resolveSites(opts.siteArg);
  }

  const allDomains = [...new Set(targetSites.flatMap((s) => s.domains))];
  const cookieRes = loadCookies({
    browser: opts.browser,
    domains: allDomains,
    cookiesPath: opts.cookiesPath,
  });

  for (const w of cookieRes.warnings) {
    log(`[cookie-warn] ${w}`);
  }
  log(
    `[init] 站点=${targetSites.map((s) => s.id).join(",")} 浏览器=${cookieRes.browser} (${Object.keys(cookieRes.cookies).length} cookies) 并发Agents=${agentCount}`,
  );

  const ctx: SiteContext = {
    cookies: cookieRes.cookies,
    delayMs,
    fetchImpl: opts.fetchImpl,
    waitForRateLimit: (domain) => limiter.wait(domain),
  };

  // 阶段 1: Scout Agents 采集条目
  let discovered: VideoItem[] = [];
  if (opts.mode === "list" && opts.url) {
    discovered = await targetSites[0].fetchList(opts.url, ctx);
  } else {
    const rawCodes = (opts.codes ?? []).map((c) => c.trim()).filter(Boolean);
    const scoutResults = await runAgentPool(rawCodes, agentCount, async (rawCode, _idx, agentId) => {
      const norm = normalizeCodeInput(rawCode);
      if (isLocalOwned(norm, local)) {
        return {
          site: targetSites[0].id,
          href: "",
          detailUrl: "",
          code: norm,
          title: norm,
          magnets: [],
        } satisfies VideoItem;
      }
      for (const site of targetSites) {
        try {
          const hit = await site.searchByCode(norm, ctx);
          if (hit) {
            log(`[${agentId}] ${norm} 命中 ${site.id}: ${hit.title.slice(0, 40)}`);
            return hit;
          }
        } catch (err) {
          log(`[${agentId}] ${site.id} 搜索 ${norm} 失败: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      log(`[${agentId}] ${norm} 所有站点均未找到`);
      return {
        site: targetSites[0].id,
        href: "",
        detailUrl: "",
        code: norm,
        title: "",
      } satisfies VideoItem;
    });
    discovered = scoutResults;
  }

  // 阶段 2 & 3: Dedupe + Magnet Resolver Agents 并发解析最佳磁链
  const results = await runAgentPool(discovered, agentCount, async (item, _idx, agentId): Promise<PipelineItemResult> => {
    const code = item.code || normalizeCodeInput(item.title);
    if (isLocalOwned(code, local)) {
      return {
        code,
        title: item.title || code,
        site: item.site,
        detailUrl: item.detailUrl,
        status: "本机已有",
        size: "",
        sub: false,
        magnet: "",
      };
    }

    if (!item.detailUrl) {
      return {
        code,
        title: item.title,
        site: item.site,
        detailUrl: "",
        status: "未找到",
        size: "",
        sub: false,
        magnet: "",
      };
    }

    try {
      const site = getSite(item.site) ?? targetSites[0];
      let candidates: MagnetCandidate[] = await site.fetchMagnets(item, ctx);

      // 多站点回退：若主站点无有效磁链且配置了多个站点，尝试其余站点搜索补充
      if (candidates.length === 0 && targetSites.length > 1 && code) {
        for (const fallbackSite of targetSites) {
          if (fallbackSite.id === site.id) continue;
          const altItem = await fallbackSite.searchByCode(code, ctx).catch(() => null);
          if (altItem) {
            const altMagnets = await fallbackSite.fetchMagnets(altItem, ctx).catch(() => []);
            candidates = candidates.concat(altMagnets);
            if (candidates.length > 0) break;
          }
        }
      }

      const best = pickBestMagnet(candidates, th);
      log(`[${agentId}] ${code || item.href}\t${best ? `${best.size} (${best.sourceSite})` : "无磁链"}\t${item.title.slice(0, 36)}`);
      return {
        code,
        title: item.title,
        site: best?.sourceSite ?? item.site,
        detailUrl: item.detailUrl,
        status: best ? "有磁链" : "无磁链",
        size: best?.size ?? "",
        sub: best?.sub ?? false,
        magnet: best?.magnet ?? "",
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      log(`[${agentId}] ${code} 抓取失败: ${msg}`);
      return {
        code,
        title: item.title,
        site: item.site,
        detailUrl: item.detailUrl,
        status: "抓取失败",
        size: "",
        sub: false,
        magnet: "",
        error: msg,
      };
    }
  });

  return {
    results,
    total: results.length,
    skippedLocal: results.filter((r) => r.status === "本机已有").length,
    foundMagnets: results.filter((r) => Boolean(r.magnet)).length,
    agentsUsed: agentCount,
    sitesUsed: targetSites.map((s) => s.id),
    browserUsed: cookieRes.browser,
    warnings: cookieRes.warnings,
  };
}

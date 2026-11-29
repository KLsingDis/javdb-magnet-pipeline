export interface MagnetCandidate {
  magnet: string;
  infohash: string;
  size: string;
  sizeMb: number;
  sub: boolean;
  seeders?: number;
  sourceSite: string;
}

export interface VideoItem {
  site: string;
  href: string;
  detailUrl: string;
  code: string;
  title: string;
  /** 若列表/搜索页已直接包含磁链（如 sukebei/nyaa），可预先填充以跳过详情页请求 */
  magnets?: MagnetCandidate[];
}

export interface SiteContext {
  cookies: Record<string, string>;
  delayMs: number;
  fetchImpl?: typeof fetch;
  waitForRateLimit?: (domain: string) => Promise<void>;
  baseUrl?: string;
}

export interface SiteAdapter {
  id: string;
  name: string;
  domains: string[];
  defaultBaseUrl: string;
  requiresCookies: boolean;
  matchesUrl(url: string): boolean;
  fetchList(url: string, ctx: SiteContext): Promise<VideoItem[]>;
  searchByCode(code: string, ctx: SiteContext): Promise<VideoItem | null>;
  fetchMagnets(item: VideoItem, ctx: SiteContext): Promise<MagnetCandidate[]>;
}

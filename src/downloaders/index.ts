import { aria2Downloader, motrixDownloader } from "./aria2.ts";
import { qbittorrentDownloader } from "./qbittorrent.ts";
import { transmissionDownloader } from "./transmission.ts";
import type {
  DownloaderAdapter,
  DownloaderConfig,
  DownloaderId,
  DownloadPushItem,
  DownloadPushResult,
} from "./types.ts";

export type {
  DownloaderAdapter,
  DownloaderConfig,
  DownloaderId,
  DownloadPushItem,
  DownloadPushResult,
} from "./types.ts";

const DOWNLOADERS: DownloaderAdapter[] = [
  motrixDownloader,
  aria2Downloader,
  qbittorrentDownloader,
  transmissionDownloader,
];

export function listDownloaders(): DownloaderAdapter[] {
  return [...DOWNLOADERS];
}

export function getDownloader(id: string): DownloaderAdapter | undefined {
  return DOWNLOADERS.find((d) => d.id.toLowerCase() === id.toLowerCase());
}

export async function pushMagnetsToDownloader(
  items: DownloadPushItem[],
  cfg: DownloaderConfig,
): Promise<{
  downloader: DownloaderId;
  total: number;
  succeeded: number;
  failed: number;
  results: DownloadPushResult[];
}> {
  if (cfg.id === "none" || items.length === 0) {
    return {
      downloader: cfg.id,
      total: items.length,
      succeeded: 0,
      failed: 0,
      results: [],
    };
  }
  const adapter = getDownloader(cfg.id);
  if (!adapter) {
    throw new Error(
      `未知下载器: ${cfg.id}（可选: ${DOWNLOADERS.map((d) => d.id).join(", ")}, none）`,
    );
  }
  const results = await adapter.pushBatch(items, cfg);
  const succeeded = results.filter((r) => r.ok).length;
  return {
    downloader: cfg.id,
    total: results.length,
    succeeded,
    failed: results.length - succeeded,
    results,
  };
}

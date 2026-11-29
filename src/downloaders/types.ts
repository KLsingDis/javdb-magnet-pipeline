export type DownloaderId = "none" | "motrix" | "aria2" | "qbittorrent" | "transmission";

export interface DownloaderConfig {
  id: DownloaderId;
  rpcUrl?: string;
  secret?: string;
  username?: string;
  password?: string;
  saveDir?: string;
  category?: string;
  fetchImpl?: typeof fetch;
}

export interface DownloadPushItem {
  code: string;
  title: string;
  magnet: string;
}

export interface DownloadPushResult {
  code: string;
  magnet: string;
  ok: boolean;
  taskId?: string;
  error?: string;
}

export interface DownloaderAdapter {
  id: Exclude<DownloaderId, "none">;
  name: string;
  defaultUrl: string;
  description: string;
  pushBatch(items: DownloadPushItem[], cfg: DownloaderConfig): Promise<DownloadPushResult[]>;
}

import type {
  DownloaderAdapter,
  DownloaderConfig,
  DownloadPushItem,
  DownloadPushResult,
} from "./types.ts";

interface Aria2RpcResponse {
  id?: string | number;
  result?: unknown;
  error?: { code: number; message: string };
}

function createAria2Adapter(opts: {
  id: "motrix" | "aria2";
  name: string;
  defaultUrl: string;
  description: string;
}): DownloaderAdapter {
  return {
    id: opts.id,
    name: opts.name,
    defaultUrl: opts.defaultUrl,
    description: opts.description,

    async pushBatch(items: DownloadPushItem[], cfg: DownloaderConfig): Promise<DownloadPushResult[]> {
      const rpcUrl = cfg.rpcUrl || opts.defaultUrl;
      const doFetch = cfg.fetchImpl ?? fetch;
      const results: DownloadPushResult[] = [];

      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const params: unknown[] = [];
        if (cfg.secret) {
          params.push(`token:${cfg.secret}`);
        }
        params.push([it.magnet]);
        const ariaOpts: Record<string, string> = {};
        if (cfg.saveDir) ariaOpts.dir = cfg.saveDir;
        if (Object.keys(ariaOpts).length > 0) {
          params.push(ariaOpts);
        }

        try {
          const resp = await doFetch(rpcUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: `jmp-${i + 1}`,
              method: "aria2.addUri",
              params,
            }),
          });
          if (!resp.ok) {
            throw new Error(`HTTP ${resp.status}`);
          }
          const data = (await resp.json()) as Aria2RpcResponse;
          if (data.error) {
            throw new Error(`${data.error.code}: ${data.error.message}`);
          }
          results.push({
            code: it.code,
            magnet: it.magnet,
            ok: true,
            taskId: String(data.result ?? ""),
          });
        } catch (err) {
          results.push({
            code: it.code,
            magnet: it.magnet,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      return results;
    },
  };
}

export const motrixDownloader = createAria2Adapter({
  id: "motrix",
  name: "Motrix",
  defaultUrl: "http://127.0.0.1:16800/jsonrpc",
  description: "Motrix 内置 Aria2 JSON-RPC (默认端口 16800)",
});

export const aria2Downloader = createAria2Adapter({
  id: "aria2",
  name: "Aria2",
  defaultUrl: "http://127.0.0.1:6800/jsonrpc",
  description: "标准 Aria2 JSON-RPC (默认端口 6800)",
});

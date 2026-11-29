import type {
  DownloaderAdapter,
  DownloaderConfig,
  DownloadPushItem,
  DownloadPushResult,
} from "./types.ts";

export const transmissionDownloader: DownloaderAdapter = {
  id: "transmission",
  name: "Transmission",
  defaultUrl: "http://127.0.0.1:9091/transmission/rpc",
  description: "Transmission JSON-RPC (默认端口 9091)",

  async pushBatch(items: DownloadPushItem[], cfg: DownloaderConfig): Promise<DownloadPushResult[]> {
    const rpcUrl = cfg.rpcUrl || this.defaultUrl;
    const doFetch = cfg.fetchImpl ?? fetch;
    let sessionId = "";

    const authHeader =
      cfg.username || cfg.password
        ? `Basic ${Buffer.from(`${cfg.username ?? ""}:${cfg.password ?? ""}`).toString("base64")}`
        : "";

    async function rpcCall(payload: Record<string, unknown>) {
      const makeHeaders = () => ({
        "Content-Type": "application/json",
        ...(sessionId ? { "X-Transmission-Session-Id": sessionId } : {}),
        ...(authHeader ? { Authorization: authHeader } : {}),
      });

      let resp = await doFetch(rpcUrl, {
        method: "POST",
        headers: makeHeaders(),
        body: JSON.stringify(payload),
      });

      if (resp.status === 409) {
        sessionId = resp.headers.get("x-transmission-session-id") ?? "";
        resp = await doFetch(rpcUrl, {
          method: "POST",
          headers: makeHeaders(),
          body: JSON.stringify(payload),
        });
      }
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      return (await resp.json()) as { result?: string; arguments?: Record<string, unknown> };
    }

    const results: DownloadPushResult[] = [];
    for (const it of items) {
      try {
        const args: Record<string, unknown> = { filename: it.magnet };
        if (cfg.saveDir) args["download-dir"] = cfg.saveDir;
        const data = await rpcCall({ method: "torrent-add", arguments: args });
        if (data.result !== "success") {
          throw new Error(data.result ?? "unknown error");
        }
        const added = (data.arguments?.["torrent-added"] ?? data.arguments?.["torrent-duplicate"]) as
          | { id?: number; hashString?: string }
          | undefined;
        results.push({
          code: it.code,
          magnet: it.magnet,
          ok: true,
          taskId: added?.id !== undefined ? String(added.id) : added?.hashString,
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

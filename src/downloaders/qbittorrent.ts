import type {
  DownloaderAdapter,
  DownloaderConfig,
  DownloadPushItem,
  DownloadPushResult,
} from "./types.ts";

export const qbittorrentDownloader: DownloaderAdapter = {
  id: "qbittorrent",
  name: "qBittorrent",
  defaultUrl: "http://127.0.0.1:8080",
  description: "qBittorrent WebUI API v2 (默认端口 8080)",

  async pushBatch(items: DownloadPushItem[], cfg: DownloaderConfig): Promise<DownloadPushResult[]> {
    const baseUrl = (cfg.rpcUrl || this.defaultUrl).replace(/\/+$/, "");
    const doFetch = cfg.fetchImpl ?? fetch;
    let cookieHeader = "";

    if (cfg.username || cfg.password) {
      const loginBody = new URLSearchParams({
        username: cfg.username ?? "",
        password: cfg.password ?? "",
      });
      const loginResp = await doFetch(`${baseUrl}/api/v2/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Referer: baseUrl,
        },
        body: loginBody.toString(),
      });
      if (!loginResp.ok) {
        throw new Error(`qBittorrent 登录失败: HTTP ${loginResp.status}`);
      }
      const loginText = await loginResp.text();
      if (loginText.trim() !== "Ok.") {
        throw new Error(`qBittorrent 登录被拒绝: ${loginText}`);
      }
      const setCookie = loginResp.headers.get("set-cookie");
      if (setCookie) {
        cookieHeader = setCookie.split(";")[0];
      }
    }

    const results: DownloadPushResult[] = [];
    for (const it of items) {
      try {
        const form = new URLSearchParams({ urls: it.magnet });
        if (cfg.saveDir) form.set("savepath", cfg.saveDir);
        if (cfg.category) form.set("category", cfg.category);

        const resp = await doFetch(`${baseUrl}/api/v2/torrents/add`, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Referer: baseUrl,
            ...(cookieHeader ? { Cookie: cookieHeader } : {}),
          },
          body: form.toString(),
        });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const text = (await resp.text()).trim();
        if (text && text !== "Ok.") {
          throw new Error(text);
        }
        results.push({ code: it.code, magnet: it.magnet, ok: true });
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

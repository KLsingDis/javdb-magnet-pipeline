import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { executePipeline, runAgentPool } from "../src/agents/orchestrator.ts";
import { parseCookieFile } from "../src/browsers/cookie-file.ts";
import { readFirefoxCookies } from "../src/browsers/firefox.ts";
import { pushMagnetsToDownloader } from "../src/downloaders/index.ts";
import { extractCodes, normalizeCodeInput } from "../src/local.ts";
import { pickBestMagnet, resolveSiteForUrl, resolveSites } from "../src/sites/index.ts";
import { parseJavbusAjaxParams, parseJavbusListHtml, parseJavbusMagnetRows } from "../src/sites/javbus.ts";
import { parseJavdbListHtml, parseJavdbMagnetsHtml } from "../src/sites/javdb.ts";
import { parseNyaaRows } from "../src/sites/sukebei.ts";
import { parseBitsearchRows, unescapeHtml } from "../src/sites/bitsearch.ts";

test("番号提取与归一化同时支持 FC2 与标准番号", () => {
  assert.deepEqual(extractCodes("FC2-PPV-4866747 [中文字幕].mp4"), ["4866747", "FC2-4866747"]);
  assert.deepEqual(extractCodes("SSIS-001 4K.mp4"), ["SSIS-001"]);
  assert.equal(normalizeCodeInput("4866747"), "4866747");
  assert.equal(normalizeCodeInput("fc2-ppv-4866747"), "4866747");
  assert.equal(normalizeCodeInput("ssis_001"), "SSIS-001");
});

test("多浏览器 Cookie 读取：Firefox SQLite 与 cookies.txt/JSON", () => {
  const dir = mkdtempSync(join(tmpdir(), "jmp-cookie-test-"));
  try {
    const dbPath = join(dir, "cookies.sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec("CREATE TABLE moz_cookies (host TEXT, name TEXT, value TEXT);");
    db.prepare("INSERT INTO moz_cookies VALUES (?, ?, ?)").run(".javdb.com", "_jdb_session", "abc123");
    db.prepare("INSERT INTO moz_cookies VALUES (?, ?, ?)").run("example.com", "other", "xyz");
    db.close();

    const ff = readFirefoxCookies(dbPath, ["javdb.com"]);
    assert.deepEqual(ff, { _jdb_session: "abc123" });

    const txtPath = join(dir, "cookies.txt");
    writeFileSync(
      txtPath,
      [
        "# Netscape HTTP Cookie File",
        ".javdb.com\tTRUE\t/\tTRUE\t0\tcf_clearance\tval1",
        ".javbus.com\tTRUE\t/\tFALSE\t0\texistmag\tmag",
      ].join("\n"),
      "utf8",
    );
    assert.deepEqual(parseCookieFile(txtPath, ["javbus.com"]), { existmag: "mag" });

    const jsonPath = join(dir, "cookies.json");
    writeFileSync(
      jsonPath,
      JSON.stringify([
        { domain: ".javdb.com", name: "remember_me", value: "yes" },
        { domain: ".other.com", name: "skip", value: "no" },
      ]),
      "utf8",
    );
    assert.deepEqual(parseCookieFile(jsonPath, ["javdb.com"]), { remember_me: "yes" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("多网站 HTML 解析：JavDB / JavBus / Sukebei", () => {
  const javdbHtml = `<a href="/v/abc12" class="box"><div class="video-title"><strong>FC2-4866747 测试标题</strong></div></a>`;
  const jdbList = parseJavdbListHtml(javdbHtml, "https://javdb.com");
  assert.equal(jdbList.items.length, 1);
  assert.equal(jdbList.items[0].code, "4866747");

  const javdbMagHtml = `
    <div class="item columns"><span class="meta">1.2 GB</span><span class="tag">高清</span><button data-clipboard-text="magnet:?xt=urn:btih:1111111111111111111111111111111111111111"></button></div>
    <div class="item columns"><span class="meta">2.4 GB</span><span class="tag">字幕</span><button data-clipboard-text="magnet:?xt=urn:btih:2222222222222222222222222222222222222222"></button></div>
  `;
  const jdbMags = parseJavdbMagnetsHtml(javdbMagHtml);
  assert.equal(jdbMags.length, 2);
  const best = pickBestMagnet(jdbMags, new Set(["2222222222222222222222222222222222222222"]));
  assert.equal(best?.infohash, "1111111111111111111111111111111111111111");

  const javbusHtml = `<a class="movie-box" href="https://www.javbus.com/SSIS-001"><span title="SSIS-001 示例">SSIS-001<br><date>SSIS-001</date></span></a>`;
  const jbusList = parseJavbusListHtml(javbusHtml, "https://www.javbus.com");
  assert.equal(jbusList[0].code, "SSIS-001");
  const ajaxParams = parseJavbusAjaxParams("<script>var gid = 5566; var uc = 0; var img = 'a.jpg';</script>");
  assert.deepEqual(ajaxParams, { gid: "5566", uc: "0", img: "a.jpg" });
  const jbusMags = parseJavbusMagnetRows(
    `<tr><td><a href="magnet:?xt=urn:btih:3333333333333333333333333333333333333333">4.5GB 字幕</a></td></tr>`,
  );
  assert.equal(jbusMags[0].sub, true);
  assert.equal(jbusMags[0].sizeMb, 4.5 * 1024);

  const sukebeiHtml = `
    <tr>
      <td><a href="/view/999" title="SSIS-002 中文字幕">SSIS-002 中文字幕</a></td>
      <td><a href="magnet:?xt=urn:btih:4444444444444444444444444444444444444444">mag</a></td>
      <td class="text-center">3.1 GiB</td>
      <td class="text-center">42</td>
    </tr>
  `;
  const sukRows = parseNyaaRows(sukebeiHtml, "https://sukebei.nyaa.si", "sukebei");
  assert.equal(sukRows.length, 1);
  assert.equal(sukRows[0].code, "SSIS-002");
  assert.equal(sukRows[0].magnets?.[0].seeders, 42);
  assert.equal(sukRows[0].magnets?.[0].sub, true);

  assert.equal(resolveSiteForUrl("https://javdb.com/lists/abc").id, "javdb");
  assert.equal(resolveSiteForUrl("https://www.javbus.com/SSIS-001").id, "javbus");
  assert.equal(resolveSiteForUrl("https://sukebei.nyaa.si/?q=test").id, "sukebei");
  assert.deepEqual(
    resolveSites("javdb,sukebei").map((s) => s.id),
    ["javdb", "sukebei"],
  );
});

test("多 Agent 并发池与跨站点回退流水线", async () => {
  const poolOut = await runAgentPool([1, 2, 3, 4], 3, async (n) => n * 10);
  assert.deepEqual(poolOut, [10, 20, 30, 40]);

  const mockFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.includes("javdb.com/search")) {
      return new Response("<html><body>empty</body></html>", { status: 200 });
    }
    if (url.includes("sukebei.nyaa.si")) {
      const html = `
        <tr>
          <td><a href="/view/777" title="SSIS-888 中文字幕">SSIS-888 中文字幕</a></td>
          <td><a href="magnet:?xt=urn:btih:5555555555555555555555555555555555555555">mag</a></td>
          <td class="text-center">5.0 GiB</td>
          <td class="text-center">15</td>
        </tr>`;
      return new Response(html, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  const summary = await executePipeline({
    mode: "codes",
    codes: ["SSIS-888"],
    siteArg: "javdb,sukebei",
    browser: "auto",
    delayMs: 0,
    agents: 2,
    fetchImpl: mockFetch,
    onLog: () => {},
  });

  assert.equal(summary.foundMagnets, 1);
  assert.equal(summary.results[0].site, "sukebei");
  assert.equal(summary.results[0].status, "有磁链");
  assert.equal(summary.results[0].sub, true);
});

test("MCP stdio JSON-RPC 服务可正常响应 initialize 与 tools/list", () => {
  const input = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "list_sites", arguments: {} } }),
  ].join("\n");

  const proc = spawnSync(process.execPath, ["--experimental-sqlite", "src/index.ts", "mcp"], {
    cwd: join(import.meta.dirname, ".."),
    input,
    encoding: "utf8",
  });
  assert.equal(proc.status, 0, proc.stderr);
  const lines = proc.stdout
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l));
  assert.equal(lines.length, 3);
  assert.equal(lines[0].result.serverInfo.name, "javdb-magnet-pipeline");
  assert.ok(lines[1].result.tools.some((t: { name: string }) => t.name === "search_codes"));
  assert.ok(lines[1].result.tools.some((t: { name: string }) => t.name === "push_to_downloader"));
  assert.ok(lines[2].result.content[0].text.includes("sukebei"));
});

test("自动化下载器推送：Motrix / Aria2 / qBittorrent / Transmission", async () => {
  const item = [{ code: "SSIS-001", title: "test", magnet: "magnet:?xt=urn:btih:1234" }];

  // Motrix (Aria2 JSON-RPC)
  let motrixBody: Record<string, unknown> = {};
  const motrixRes = await pushMagnetsToDownloader(item, {
    id: "motrix",
    secret: "mysecret",
    saveDir: "K:\\Downloads",
    fetchImpl: async (_url, init) => {
      motrixBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: "jmp-1", result: "gid-001" }), { status: 200 });
    },
  });
  assert.equal(motrixRes.succeeded, 1);
  assert.equal(motrixRes.results[0].taskId, "gid-001");
  assert.equal(motrixBody.method, "aria2.addUri");
  assert.deepEqual(motrixBody.params, ["token:mysecret", ["magnet:?xt=urn:btih:1234"], { dir: "K:\\Downloads" }]);

  // qBittorrent WebUI API v2
  const qbRes = await pushMagnetsToDownloader(item, {
    id: "qbittorrent",
    username: "admin",
    password: "pwd",
    category: "av",
    fetchImpl: async (url) => {
      if (String(url).endsWith("/api/v2/auth/login")) {
        return new Response("Ok.", { status: 200, headers: { "set-cookie": "SID=sid123; Path=/" } });
      }
      return new Response("Ok.", { status: 200 });
    },
  });
  assert.equal(qbRes.succeeded, 1);

  // Transmission 409 Session-Id 自动重试
  let trCalls = 0;
  const trRes = await pushMagnetsToDownloader(item, {
    id: "transmission",
    fetchImpl: async () => {
      trCalls++;
      if (trCalls === 1) {
        return new Response("Conflict", { status: 409, headers: { "x-transmission-session-id": "sess-99" } });
      }
      return new Response(JSON.stringify({ result: "success", arguments: { "torrent-added": { id: 7 } } }), {
        status: 200,
      });
    },
  });
  assert.equal(trCalls, 2);
  assert.equal(trRes.succeeded, 1);
  assert.equal(trRes.results[0].taskId, "7");
});

test("bitsearch 结果页：还原 HTML 实体并取出磁链/大小/做种数", () => {
  // 磁链里的 = 和 & 被写成 &#x3D; / &amp;，不还原就会解析出坏 URL
  const html = `
    <div class="torrent-result">
      <a href="/torrent/602ee45d027d568998a48abe">FC2-PPV-1616189 中文字幕</a>
      <div class="torrent-result-meta"><i class="fas fa-download"></i> <span>6.47 GB</span></div>
      <span data-swarm-field="seeders">30</span>
      <a href="/download/torrent/D644B2ADA4DF59CE8D7AF3731B3071603C104C65?title=FC2-PPV-1616189">Torrent</a>
      <a href="magnet:?xt&#x3D;urn:btih:D644B2ADA4DF59CE8D7AF3731B3071603C104C65&amp;dn&#x3D;FC2-PPV-1616189">Magnet</a>
    </div>`;
  assert.equal(unescapeHtml("a&#x3D;b&amp;c"), "a=b&c");
  const rows = parseBitsearchRows(html, "https://bitsearch.to", "bitsearch");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].code, "1616189");
  assert.equal(rows[0].magnets?.length, 1);
  const m = rows[0].magnets![0];
  assert.equal(m.infohash, "d644b2ada4df59ce8d7af3731b3071603c104c65");
  assert.equal(m.size, "6.47 GB");
  assert.equal(m.seeders, 30);
  assert.ok(m.magnet.includes("&dn="), "磁链里的 &amp; 应已还原");
});

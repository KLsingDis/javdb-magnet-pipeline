import { execFileSync } from "node:child_process";
import { createDecipheriv } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { domainMatches, withTempSqlite } from "./sqlite-utils.ts";
import type { BrowserCandidate } from "./types.ts";

export type ChromiumBrowser = "chrome" | "edge" | "brave" | "opera";

function chromiumUserDataRoots(browser: ChromiumBrowser): string[] {
  const localAppData = process.env.LOCALAPPDATA ?? "";
  const appData = process.env.APPDATA ?? "";
  const home = process.env.HOME ?? process.env.USERPROFILE ?? "";

  switch (browser) {
    case "chrome":
      return [
        join(localAppData, "Google", "Chrome", "User Data"),
        join(home, ".config", "google-chrome"),
        join(home, "Library", "Application Support", "Google", "Chrome"),
      ];
    case "edge":
      return [
        join(localAppData, "Microsoft", "Edge", "User Data"),
        join(home, ".config", "microsoft-edge"),
        join(home, "Library", "Application Support", "Microsoft Edge"),
      ];
    case "brave":
      return [
        join(localAppData, "BraveSoftware", "Brave-Browser", "User Data"),
        join(home, ".config", "BraveSoftware", "Brave-Browser"),
        join(home, "Library", "Application Support", "BraveSoftware", "Brave-Browser"),
      ];
    case "opera":
      return [
        join(appData, "Opera Software", "Opera Stable"),
        join(home, ".config", "opera"),
        join(home, "Library", "Application Support", "com.operasoftware.Opera"),
      ];
  }
}

export function findChromiumCandidates(browser: ChromiumBrowser): BrowserCandidate[] {
  const results: BrowserCandidate[] = [];
  for (const root of chromiumUserDataRoots(browser)) {
    if (!root || !existsSync(root)) continue;
    const profileDirs = ["Default"];
    try {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory() && /^Profile \d+$/i.test(entry.name)) {
          profileDirs.push(entry.name);
        }
      }
    } catch {
      // ignore
    }

    // Opera 直接在 root 下放 Network/Cookies
    const checkDirs = browser === "opera" ? [""] : profileDirs;
    for (const prof of checkDirs) {
      const base = prof ? join(root, prof) : root;
      for (const rel of [join("Network", "Cookies"), "Cookies"]) {
        const dbPath = join(base, rel);
        if (existsSync(dbPath)) {
          results.push({
            browser,
            profileName: prof || "Stable",
            dbPath,
          });
          break;
        }
      }
    }
  }
  return results;
}

function findLocalState(cookiesDbPath: string): string | null {
  let cur = dirname(cookiesDbPath);
  for (let i = 0; i < 4; i++) {
    const candidate = join(cur, "Local State");
    if (existsSync(candidate)) return candidate;
    cur = dirname(cur);
  }
  return null;
}

function unprotectWindowsDpapi(encryptedBytes: Buffer): Buffer {
  const b64 = encryptedBytes.toString("base64");
  const psScript = [
    "Add-Type -AssemblyName System.Security;",
    `$enc = [Convert]::FromBase64String('${b64}');`,
    "$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($enc, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser);",
    "[Convert]::ToBase64String($dec)",
  ].join(" ");
  const out = execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  return Buffer.from(out, "base64");
}

function getChromiumMasterKey(cookiesDbPath: string): { key: Buffer | null; warning?: string } {
  const localStatePath = findLocalState(cookiesDbPath);
  if (!localStatePath) {
    return { key: null, warning: "未找到 Chromium Local State 文件，仅能读取未加密 Cookie" };
  }
  try {
    const raw = JSON.parse(readFileSync(localStatePath, "utf8")) as {
      os_crypt?: { encrypted_key?: string };
    };
    const encB64 = raw.os_crypt?.encrypted_key;
    if (!encB64) {
      return { key: null, warning: "Local State 中缺少 os_crypt.encrypted_key" };
    }
    const encBuf = Buffer.from(encB64, "base64");
    // Windows DPAPI 前缀为 "DPAPI" (5 bytes)
    if (encBuf.subarray(0, 5).toString("ascii") === "DPAPI") {
      if (process.platform !== "win32") {
        return { key: null, warning: "DPAPI 密钥解密仅支持 Windows 平台" };
      }
      const key = unprotectWindowsDpapi(encBuf.subarray(5));
      return { key };
    }
    return { key: null, warning: "当前平台的 Chromium 密钥格式暂不支持自动解密，可使用 --cookies 导入 cookies.txt" };
  } catch (err) {
    return {
      key: null,
      warning: `解密 Chromium 主密钥失败: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function decryptChromiumCookieValue(encrypted: Buffer, masterKey: Buffer | null): { value?: string; isV20?: boolean } {
  if (!encrypted || encrypted.length === 0) return {};
  const prefix = encrypted.subarray(0, 3).toString("ascii");
  if (prefix === "v20") {
    return { isV20: true };
  }
  if ((prefix === "v10" || prefix === "v11") && masterKey) {
    // AES-256-GCM: 3-byte prefix + 12-byte nonce + ciphertext + 16-byte authTag
    if (encrypted.length < 31) return {};
    const nonce = encrypted.subarray(3, 15);
    const tag = encrypted.subarray(encrypted.length - 16);
    const ciphertext = encrypted.subarray(15, encrypted.length - 16);
    const decipher = createDecipheriv("aes-256-gcm", masterKey, nonce);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    // 部分新版 Chromium 在明文前附带 32 字节域哈希，若含不可打印控制字符则跳过前 32 字节
    if (plain.length > 32 && plain.subarray(0, 32).some((b) => b < 0x20 || b > 0x7e)) {
      return { value: plain.subarray(32).toString("utf8") };
    }
    return { value: plain.toString("utf8") };
  }
  return {};
}

export function readChromiumCookies(
  dbPath: string,
  domains: string[],
): { cookies: Record<string, string>; warnings: string[] } {
  const warnings: string[] = [];
  const { key: masterKey, warning } = getChromiumMasterKey(dbPath);
  if (warning) warnings.push(warning);

  let v20Count = 0;
  const cookies = withTempSqlite(dbPath, "chromium-cookies", (db) => {
    const rows = db
      .prepare("SELECT host_key, name, value, encrypted_value FROM cookies")
      .all() as {
      host_key: string;
      name: string;
      value: string;
      encrypted_value: Uint8Array | Buffer | null;
    }[];

    const out: Record<string, string> = {};
    for (const r of rows) {
      if (domains.length > 0 && !domainMatches(r.host_key ?? "", domains)) continue;
      if (r.value) {
        out[r.name] = r.value;
        continue;
      }
      if (r.encrypted_value && r.encrypted_value.length > 0) {
        try {
          const buf = Buffer.from(r.encrypted_value);
          const dec = decryptChromiumCookieValue(buf, masterKey);
          if (dec.isV20) {
            v20Count++;
          } else if (dec.value !== undefined) {
            out[r.name] = dec.value;
          }
        } catch {
          // 忽略单条解密失败
        }
      }
    }
    return out;
  });

  if (v20Count > 0) {
    warnings.push(
      `检测到 ${v20Count} 条 Chrome/Edge v20 (App-Bound Encryption) 加密 Cookie 无法离线解密；如登录失效，请改用 Firefox 或导出 cookies.txt (--cookies)`,
    );
  }
  return { cookies, warnings };
}

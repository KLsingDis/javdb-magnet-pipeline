// 兼容层：保留 firefoxCookies() 导出，内部委托给多浏览器 Cookie 模块。
import { loadCookies } from "./browsers/index.ts";

export { detectBrowsers, loadCookies, SUPPORTED_BROWSERS } from "./browsers/index.ts";

export function firefoxCookies(domains: string[] = ["javdb.com"]): Record<string, string> {
  return loadCookies({ browser: "firefox", domains }).cookies;
}

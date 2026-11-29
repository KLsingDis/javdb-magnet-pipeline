export type BrowserName =
  | "auto"
  | "firefox"
  | "librewolf"
  | "chrome"
  | "edge"
  | "brave"
  | "opera"
  | "file";

export interface CookieOptions {
  browser?: BrowserName;
  domains: string[];
  cookiesPath?: string;
}

export interface BrowserCandidate {
  browser: Exclude<BrowserName, "auto">;
  profileName: string;
  dbPath: string;
}

export interface CookieLoadResult {
  browser: string;
  cookies: Record<string, string>;
  sourcePath: string;
  warnings: string[];
}

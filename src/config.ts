import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface LmsConfig {
  baseUrl: string;
  baseOrigin: string;
  profileDir: string;
  stateFile: string;
  downloadsDir: string;
  headless: boolean;
  browserChannel?: string;
  executablePath?: string;
  navigationTimeoutMs: number;
  maxDownloadBytes: number;
}

const DEFAULT_BASE_URL = "https://lms.bennett.edu.in";

/**
 * Loads server configuration from environment variables with safe defaults.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): LmsConfig {
  const rawBaseUrl = (env.LMS_BASE_URL || DEFAULT_BASE_URL).trim();
  const parsedBase = new URL(rawBaseUrl);
  if (parsedBase.username || parsedBase.password) {
    throw new Error("LMS_BASE_URL cannot contain credentials.");
  }
  if (parsedBase.protocol !== "http:" && parsedBase.protocol !== "https:") {
    throw new Error(`LMS_BASE_URL must use http or https protocol, got: ${parsedBase.protocol}`);
  }

  const baseUrl = parsedBase.origin + parsedBase.pathname.replace(/\/+$/, "");
  const dataRoot = path.join(os.homedir(), ".bennett-lms-mcp");

  const rawTimeout = Number.parseInt(env.LMS_TIMEOUT_MS || "30000", 10);
  const navigationTimeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1000 ? rawTimeout : 30000;

  const rawMaxMb = Number.parseFloat(env.LMS_MAX_DOWNLOAD_MB || "100");
  const maxDownloadMb = Number.isFinite(rawMaxMb) && rawMaxMb > 0 ? rawMaxMb : 100;

  const profileDir = path.resolve(env.LMS_PROFILE_DIR || path.join(dataRoot, "profile"));
  const stateFile = path.resolve(
    env.LMS_STATE_FILE || path.join(path.dirname(profileDir), "storage-state.json")
  );

  return {
    baseUrl,
    baseOrigin: parsedBase.origin,
    profileDir,
    stateFile,
    downloadsDir: path.resolve(env.LMS_DOWNLOADS_DIR || path.join(dataRoot, "downloads")),
    headless: env.LMS_HEADLESS !== "false",
    browserChannel: env.LMS_BROWSER_CHANNEL?.trim() || undefined,
    executablePath: env.LMS_EXECUTABLE_PATH?.trim() || undefined,
    navigationTimeoutMs,
    maxDownloadBytes: Math.round(maxDownloadMb * 1024 * 1024),
  };
}

/**
 * Resolves a relative path or full URL and enforces that it stays on the LMS origin.
 */
export function resolveLmsUrl(input: string, baseUrl: string): URL {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("URL or path cannot be empty.");
  }

  const base = new URL(baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`);
  const resolved = new URL(trimmed, base);

  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol: ${resolved.protocol}`);
  }
  if (resolved.username || resolved.password) {
    throw new Error("URLs containing embedded credentials are not allowed.");
  }
  if (resolved.origin !== base.origin) {
    throw new Error(
      `URL origin "${resolved.origin}" does not match configured LMS origin "${base.origin}".`
    );
  }

  if (resolved.searchParams.has("sesskey") || resolved.pathname === "/login/logout.php") {
    throw new Error("Use a read-only LMS link without session actions.");
  }
  return resolved;
}

/**
 * Extracts a numeric Moodle ID from either raw digits or a Moodle URL/path query param.
 */
export function extractMoodleId(input: string, paramName = "id"): string | undefined {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed, "https://placeholder.local/");
    const val = parsed.searchParams.get(paramName);
    if (val && /^\d+$/.test(val)) return val;
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Sanitizes an untrusted filename for safe local saving.
 */
export function sanitizeFilename(rawName: string): string {
  const baseName = path.basename(rawName.replace(/\\/g, "/")).trim();
  const cleaned = baseName
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, "_")
    .replace(/^\.+/, "");

  return cleaned || "download";
}

/**
 * Resolves a destination path inside downloadsDir, preventing path traversal.
 */
export function resolveSafeDownloadPath(downloadsDir: string, filename: string): string {
  const root = path.resolve(downloadsDir);
  const safeName = sanitizeFilename(filename);
  const target = path.resolve(root, safeName);

  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Resolved download path escapes downloads directory: ${target}`);
  }

  return target;
}

/**
 * Resolves a safe download path, suffixing -2, -3, ... when overwrite is false and file exists.
 */
export function resolveUniqueDownloadPath(
  downloadsDir: string,
  filename: string,
  overwrite = false
): string {
  const initial = resolveSafeDownloadPath(downloadsDir, filename);
  if (overwrite || !fs.existsSync(initial)) {
    return initial;
  }

  const ext = path.extname(initial);
  const stem = initial.slice(0, initial.length - ext.length);
  for (let i = 2; i <= 999; i++) {
    const candidate = `${stem}-${i}${ext}`;
    if (!fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return `${stem}-${Date.now()}${ext}`;
}

import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import {
  type LmsConfig,
  resolveLmsUrl,
  resolveUniqueDownloadPath,
} from "./config.js";
import {
  detectSessionInfo,
  parseResourceLinks,
  type SessionInfo,
} from "./parsers.js";

export interface FetchedPage {
  url: string;
  title: string;
  html: string;
  session: SessionInfo;
  coursePages?: { pages: string[]; warning?: string };
}

export interface SessionCheckResult extends SessionInfo {
  loginWindowOpen?: boolean;
}

export interface LoginFlowResult {
  authenticated: boolean;
  loginWindowOpen: boolean;
  timedOut: boolean;
  closedByUser: boolean;
  session?: SessionInfo;
  message: string;
}

export interface DownloadResult {
  url: string;
  resolvedFromUrl?: string;
  savedPath: string;
  filename: string;
  bytes: number;
  contentType: string;
}

export interface DownloadedFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  modifiedAt: string;
}

const SYSTEM_BROWSER_CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

function findSystemBrowser(): string | undefined {
  return SYSTEM_BROWSER_CANDIDATES.find((candidate) => fs.existsSync(candidate));
}

function parseContentDispositionFilename(headerValue: string | undefined): string | undefined {
  if (!headerValue) return undefined;

  const utf8Match = headerValue.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ""));
    } catch {
      return utf8Match[1].trim();
    }
  }

  const basicMatch = headerValue.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const raw = basicMatch?.[1] || basicMatch?.[2];
  return raw ? raw.trim().replace(/^["']|["']$/g, "") : undefined;
}

/**
 * Serializes access to a single Playwright persistent browser profile and session state.
 */
export class LmsBrowserManager {
  private context: BrowserContext | null = null;
  private contextHeadless: boolean | null = null;
  private loginContext: BrowserContext | null = null;
  private loginWatcherTimer: NodeJS.Timeout | null = null;
  private lock: Promise<void> = Promise.resolve();

  constructor(private readonly config: LmsConfig) {}

  private async runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.lock;
    let release!: () => void;
    this.lock = new Promise<void>((resolve) => {
      release = resolve;
    });

    await previous;
    try {
      return await task();
    } finally {
      release();
    }
  }

  private stopLoginWatcher(): void {
    if (this.loginWatcherTimer) {
      clearInterval(this.loginWatcherTimer);
      this.loginWatcherTimer = null;
    }
  }

  private async saveStorageState(context: BrowserContext): Promise<void> {
    const target = this.config.stateFile;
    fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
    const state = await context.storageState();
    const temp = `${target}.${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temp, JSON.stringify(state), { flag: "wx", mode: 0o600 });
      fs.renameSync(temp, target);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }

  private async restoreStorageState(context: BrowserContext): Promise<void> {
    if (!fs.existsSync(this.config.stateFile)) return;
    try {
      await context.setStorageState(this.config.stateFile);
    } catch {
      // Ignore corrupt/stale state files; user can log in again.
    }
  }

  private async launchContext(headless: boolean, restoreState: boolean): Promise<BrowserContext> {
    fs.mkdirSync(this.config.profileDir, { recursive: true, mode: 0o700 });

    const baseOptions = {
      headless,
      acceptDownloads: true,
      viewport: { width: 1280, height: 860 },
    };

    let context: BrowserContext;
    if (this.config.executablePath) {
      context = await chromium.launchPersistentContext(this.config.profileDir, {
        ...baseOptions,
        executablePath: this.config.executablePath,
      });
    } else if (this.config.browserChannel) {
      context = await chromium.launchPersistentContext(this.config.profileDir, {
        ...baseOptions,
        channel: this.config.browserChannel,
      });
    } else {
      try {
        context = await chromium.launchPersistentContext(this.config.profileDir, baseOptions);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/executable doesn't exist|failed to launch/i.test(msg)) {
          const systemBrowser = findSystemBrowser();
          if (systemBrowser) {
            context = await chromium.launchPersistentContext(this.config.profileDir, {
              ...baseOptions,
              executablePath: systemBrowser,
            });
          } else {
            throw new Error(
              `No Chromium executable found for Playwright. Run "npx playwright install chromium" inside the MCP project or set LMS_EXECUTABLE_PATH. Original error: ${msg}`
            );
          }
        } else {
          throw err;
        }
      }
    }

    if (restoreState) {
      await this.restoreStorageState(context);
    }
    return context;
  }

  private async closeContextInternal(): Promise<void> {
    this.stopLoginWatcher();
    if (this.context) {
      const ctx = this.context;
      this.loginContext = null;
      this.context = null;
      this.contextHeadless = null;
      try {
        await ctx.close();
      } catch {
        // Ignore errors if already closed.
      }
    }
  }

  private async inspectOpenContextSession(
    context: BrowserContext
  ): Promise<{ openPages: Page[]; authenticatedPage?: Page; session?: SessionInfo }> {
    const openPages = context.pages().filter((p) => !p.isClosed());
    for (const candidatePage of openPages) {
      try {
        const currentUrl = candidatePage.url();
        if (!currentUrl.startsWith(this.config.baseOrigin)) continue;
        const html = await candidatePage.content();
        const session = detectSessionInfo(currentUrl, html, this.config.baseOrigin);
        if (session.authenticated) {
          return { openPages, authenticatedPage: candidatePage, session };
        }
      } catch {
        // Page may be mid-navigation during redirects.
      }
    }
    return { openPages };
  }

  private async finalizeAuthenticatedLogin(
    context: BrowserContext,
    authenticatedPage: Page
  ): Promise<void> {
    await authenticatedPage.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    await this.saveStorageState(context);
    await this.closeContextInternal();
  }

  private startLoginWatcher(context: BrowserContext): void {
    this.stopLoginWatcher();
    const maxLoginWindowMs = 10 * 60 * 1000;
    const startedAt = Date.now();
    let checking = false;

    this.loginWatcherTimer = setInterval(() => {
      if (checking || this.context !== context) return;
      checking = true;

      void (async () => {
        try {
          if (Date.now() - startedAt > maxLoginWindowMs) {
            await this.runExclusive(async () => {
              if (this.context === context) {
                await this.closeContextInternal();
              }
            });
            return;
          }

          const { openPages, authenticatedPage, session } =
            await this.inspectOpenContextSession(context);

          if (session?.authenticated && authenticatedPage) {
            await this.runExclusive(async () => {
              if (this.context === context) {
                await this.finalizeAuthenticatedLogin(context, authenticatedPage);
              }
            });
          } else if (openPages.length === 0) {
            await this.runExclusive(async () => {
              if (this.context === context) {
                await this.closeContextInternal();
              }
            });
          }
        } catch {
          // Context may have been closed concurrently.
        } finally {
          checking = false;
        }
      })();
    }, 1000);

    this.loginWatcherTimer.unref?.();
  }

  private async ensureHeadlessOrActiveContext(): Promise<BrowserContext> {
    if (this.context && this.context === this.loginContext) {
      const { authenticatedPage, session } = await this.inspectOpenContextSession(this.context);
      if (!session?.authenticated || !authenticatedPage) {
        throw new Error(
          "A login browser window is currently open and not yet authenticated. Finish signing in inside that window, then try again."
        );
      }
      await this.finalizeAuthenticatedLogin(this.context, authenticatedPage);
    }

    if (this.context && this.contextHeadless === this.config.headless) {
      return this.context;
    }

    await this.closeContextInternal();
    this.context = await this.launchContext(this.config.headless, true);
    this.contextHeadless = this.config.headless;
    const active = this.context;
    active.on("close", () => {
      if (this.context === active) {
        this.context = null;
        this.contextHeadless = null;
      }
    });
    return this.context;
  }

  private async getWorkingPage(context: BrowserContext): Promise<Page> {
    const existing = context.pages().find((p) => !p.isClosed());
    const page = existing ?? (await context.newPage());
    page.setDefaultTimeout(this.config.navigationTimeoutMs);
    page.setDefaultNavigationTimeout(this.config.navigationTimeoutMs);
    return page;
  }

  /**
   * Checks whether the saved persistent profile/storage state has an active LMS session.
   */
  async checkSession(): Promise<SessionCheckResult> {
    return this.runExclusive(async () => {
      if (this.context && this.context === this.loginContext) {
        const { openPages, authenticatedPage, session } =
          await this.inspectOpenContextSession(this.context);
        if (session?.authenticated && authenticatedPage) {
          await this.finalizeAuthenticatedLogin(this.context, authenticatedPage);
          return { ...session, loginWindowOpen: false };
        }
        if (openPages.length > 0) {
          const activePage = openPages[0];
          let currentUrl = "";
          let title = "";
          try {
            currentUrl = new URL(activePage.url()).origin;
            title = await activePage.title();
          } catch {
            // Mid-navigation
          }
          return {
            authenticated: false,
            loginWindowOpen: true,
            url: currentUrl,
            title,
          };
        }
        await this.closeContextInternal();
      }

      const context = await this.ensureHeadlessOrActiveContext();
      const page = await this.getWorkingPage(context);
      const targetUrl = resolveLmsUrl("/my/", this.config.baseUrl).toString();
      await page.goto(targetUrl, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 3500 }).catch(() => {});

      const html = await page.content();
      const session = detectSessionInfo(page.url(), html, this.config.baseOrigin);
      if (session.authenticated) {
        await this.saveStorageState(context);
      }

      return {
        ...session,
        loginWindowOpen: false,
      };
    });
  }

  /**
   * Opens a visible browser window so the user can manually complete login/SSO/2FA.
   */
  async openLogin(waitSeconds = 0): Promise<LoginFlowResult> {
    const clampedWaitSeconds = Math.max(0, Math.min(waitSeconds, 45));

    return this.runExclusive(async () => {
      await this.closeContextInternal();
      const context = await this.launchContext(false, false);
      this.context = context;
      this.contextHeadless = false;
      this.loginContext = context;

      let closedByUser = false;
      context.on("close", () => {
        closedByUser = true;
        if (this.context === context) {
          this.stopLoginWatcher();
          this.loginContext = null;
          this.context = null;
          this.contextHeadless = null;
        }
      });

      const page = await this.getWorkingPage(context);
      const loginUrl = resolveLmsUrl("/login/index.php", this.config.baseUrl).toString();
      await page.goto(loginUrl, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
      await page.bringToFront().catch(() => {});

      const deadline = Date.now() + clampedWaitSeconds * 1000;
      do {
        const { openPages, authenticatedPage, session } =
          await this.inspectOpenContextSession(context);
        if (session?.authenticated && authenticatedPage) {
          await this.finalizeAuthenticatedLogin(context, authenticatedPage);
          return {
            authenticated: true,
            loginWindowOpen: false,
            timedOut: false,
            closedByUser: false,
            session,
            message: session.userName
              ? `Logged in as ${session.userName}. Session saved locally.`
              : "Logged in successfully. Session saved locally.",
          };
        }

        if (closedByUser || openPages.length === 0) {
          await this.closeContextInternal();
          return {
            authenticated: false,
            loginWindowOpen: false,
            timedOut: false,
            closedByUser: true,
            message: "Login window was closed before authentication completed.",
          };
        }

        if (Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } while (Date.now() < deadline);

      this.startLoginWatcher(context);

      return {
        authenticated: false,
        loginWindowOpen: true,
        timedOut: clampedWaitSeconds > 0,
        closedByUser: false,
        message:
          "Browser login window is open. Complete sign-in in that window (it will close automatically once authenticated), then run lms_check_session or any LMS tool.",
      };
    });
  }

  /**
   * Clears saved session cookies and storage state.
   */
  async logout(): Promise<{ loggedOut: boolean; message: string }> {
    return this.runExclusive(async () => {
      if (this.context) {
        try {
          await this.context.clearCookies();
        } catch {
          // Ignore if closing.
        }
        await this.closeContextInternal();
      }

      for (const filePath of [
        path.join(this.config.profileDir, "Default", "Network", "Cookies"),
        path.join(this.config.profileDir, "Default", "Network", "Cookies-journal"),
        this.config.stateFile,
        path.join(this.config.profileDir, "Default", "Cookies"),
        path.join(this.config.profileDir, "Default", "Cookies-journal"),
      ]) {
        if (fs.existsSync(filePath)) {
          fs.rmSync(filePath, { force: true });
        }
      }

      return {
        loggedOut: true,
        message: "Cleared saved Bennett LMS session cookies and storage state.",
      };
    });
  }

  private async coursePages(page: Page) {
    const pages: string[] = [];
    const seen = new Set<string>();
    const selector = 'a[href*="course/view.php"]';
    const incomplete = () => ({
      pages, warning: "Course pagination stopped early. Check My courses for additional results.",
    });
    const started = Date.now();
    while (true) {
      const signature = await page.locator(selector).evaluateAll(links =>
        links.map(link => link.getAttribute("href")).join("|"));
      if (!signature || seen.has(signature)) return incomplete();
      seen.add(signature);
      const next = page.locator([
        '.pagination a[rel="next"]', '.pagination [data-control="next"]',
        '.pagination a[aria-label="Next"]', '.pagination button[aria-label="Next"]',
        '.paging a[rel="next"]',
      ].join(", ")).first();
      if (!(await next.isVisible()) || await next.isDisabled() ||
          await next.evaluate(el => !!el.closest('.disabled, [aria-disabled="true"]'))) return { pages };
      if (pages.length >= 19 || Date.now() - started > 15000) return incomplete();
      try {
        const href = await next.getAttribute("href");
        if (href && !href.startsWith("#")) {
          const url = resolveLmsUrl(new URL(href, page.url()).href, this.config.baseUrl);
          if (url.pathname !== "/my/courses.php") return incomplete();
          const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: 5000 });
          if (!response?.ok()) return incomplete();
        } else {
          await next.click({ timeout: 2500 });
        }
        await page.waitForFunction(({ selector, signature }) => {
          const links = Array.from(document.querySelectorAll(selector));
          return links.length > 0 && links.map(link => link.getAttribute("href")).join("|") !== signature;
        }, { selector, signature }, { timeout: 3000 });
        const current = resolveLmsUrl(page.url(), this.config.baseUrl);
        if (current.pathname !== "/my/courses.php") return incomplete();
        const html = await page.content();
        if (!detectSessionInfo(page.url(), html, this.config.baseOrigin).authenticated) return incomplete();
        pages.push(html);
      } catch {
        return incomplete();
      }
    }
  }

  /**
   * Navigates to an LMS-origin URL/path in Playwright and returns rendered HTML plus session info.
   */
  async fetchPage(
    urlOrPath: string,
    options?: { waitForSelector?: string; paginateCourses?: boolean }
  ): Promise<FetchedPage> {
    const resolved = resolveLmsUrl(urlOrPath, this.config.baseUrl);

    return this.runExclusive(async () => {
      const context = await this.ensureHeadlessOrActiveContext();
      const page = await this.getWorkingPage(context);

      const response = await page.goto(resolved.toString(), { waitUntil: "domcontentloaded" });
      if (response && !response.ok()) throw new Error(`LMS page returned HTTP ${response.status()}.`);
      if (!options?.waitForSelector) {
        await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
      }

      if (options?.waitForSelector) {
        await page
          .waitForSelector(options.waitForSelector, { timeout: 4500 })
          .catch(() => {});
      }

      const finalUrl = page.url();
      const title = await page.title();
      const html = await page.content();
      const session = detectSessionInfo(finalUrl, html, this.config.baseOrigin);
      if (session.authenticated) {
        await this.saveStorageState(context);
      }

      const coursePages = options?.paginateCourses && session.authenticated &&
        new URL(finalUrl).pathname === "/my/courses.php" ? await this.coursePages(page) : undefined;
      return {
        coursePages,
        url: finalUrl,
        title,
        html,
        session,
      };
    });
  }

  /**
   * Fetches server-rendered LMS pages via authenticated HTTP requests (fast batch scanning).
   */
  async fetchPagesFast(urlsOrPaths: string[]): Promise<FetchedPage[]> {
    const results = await this.fetchPageResults(urlsOrPaths);
    return results.map(result => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
  }

  async fetchPageResults(urlsOrPaths: string[]): Promise<PromiseSettledResult<FetchedPage>[]> {
    const resolvedUrls = urlsOrPaths.map((u) => resolveLmsUrl(u, this.config.baseUrl).toString());

    return this.runExclusive(async () => {
      const context = await this.ensureHeadlessOrActiveContext();
      const results: PromiseSettledResult<FetchedPage>[] = [];
      const concurrency = 4;

      for (let i = 0; i < resolvedUrls.length; i += concurrency) {
        const batch = resolvedUrls.slice(i, i + concurrency);
        // Settle every request before releasing the browser lock, even on failure.
        const batchResults = await Promise.allSettled(
          batch.map(async (targetUrl) => {
            const response = await this.requestOnOrigin(context, new URL(targetUrl));
            try {
              if (!response.ok()) throw new Error(`Course request returned HTTP ${response.status()}.`);
              const url = response.url();
              const html = await response.text();
              const session = detectSessionInfo(url, html, this.config.baseOrigin);
              return { url, title: session.title, html, session };
            } finally {
              await response.dispose();
            }
          })
        );
        results.push(...batchResults);
      }

      return results;
    });
  }

  private async requestOnOrigin(context: BrowserContext, target: URL) {
    // Check each Location before Playwright sends the next request.
    let url = target;
    for (let hop = 0; hop <= 10; hop++) {
      const response = await context.request.get(url.href, {
        timeout: this.config.navigationTimeoutMs,
        maxRedirects: 0,
      });
      if (![301, 302, 303, 307, 308].includes(response.status())) return response;
      const location = response.headers().location;
      await response.dispose();
      if (!location) throw new Error("LMS redirect missing Location header.");
      url = resolveLmsUrl(new URL(location, url).href, this.config.baseUrl);
    }
    throw new Error("Too many LMS redirects.");
  }

  private async fetchBinaryOrUnwrap(
    context: BrowserContext,
    targetUrl: URL,
    allowUnwrap: boolean
  ): Promise<{
    finalUrl: string;
    resolvedFromUrl?: string;
    contentType: string;
    body: Buffer;
    headerFilename?: string;
  }> {
    const response = await this.requestOnOrigin(context, targetUrl);
    const headers = response.headers();
    const finalUrl = response.url();
    const contentType = headers["content-type"] || "application/octet-stream";
    let body: Buffer;
    try {
      if (!response.ok()) {
        throw new Error(`Download failed with HTTP ${response.status()} ${response.statusText()} for ${finalUrl}`);
      }
      const declaredBytes = Number.parseInt(headers["content-length"], 10);
      if (declaredBytes > this.config.maxDownloadBytes) {
        throw new Error(
          `File size (${declaredBytes} bytes) exceeds max allowed download limit (${this.config.maxDownloadBytes} bytes).`
        );
      }
      body = await response.body();
    } finally {
      await response.dispose();
    }

    if (body.byteLength > this.config.maxDownloadBytes) {
      throw new Error(
        `Downloaded payload (${body.byteLength} bytes) exceeds max allowed limit (${this.config.maxDownloadBytes} bytes).`
      );
    }

    if (contentType.includes("text/html")) {
      const html = body.toString("utf8");
      const session = detectSessionInfo(finalUrl, html, this.config.baseOrigin);
      if (!session.authenticated) {
        throw new Error(
          "LMS session is not authenticated (redirected to login). Run lms_open_login first."
        );
      }

      if (allowUnwrap) {
        const { files, externalUrls } = parseResourceLinks(html, finalUrl);
        if (/\/mod\/folder\//i.test(finalUrl) && files.length > 1) {
          const listing = files.map((f) => `- ${f.name}: ${f.url}`).join("\n");
          throw new Error(
            `URL points to a Moodle folder with ${files.length} files. Pick a specific file URL to download:\n${listing}`
          );
        }
        if (files.length > 0) {
          const unwrappedUrl = resolveLmsUrl(files[0].url, this.config.baseUrl);
          const unwrapped = await this.fetchBinaryOrUnwrap(context, unwrappedUrl, false);
          return {
            ...unwrapped,
            resolvedFromUrl: finalUrl,
          };
        }
        if (externalUrls.length > 0) {
          throw new Error(
            `This LMS link points to an external URL rather than a hosted file: ${externalUrls[0]}`
          );
        }
      }
    }

    return {
      finalUrl,
      contentType,
      body,
      headerFilename: parseContentDispositionFilename(
        headers["content-disposition"]
      ),
    };
  }

  /**
   * Downloads a file (including Moodle /mod/resource/view.php wrappers) using the authenticated session.
   */
  async downloadFile(
    urlOrPath: string,
    options?: { filename?: string; overwrite?: boolean }
  ): Promise<DownloadResult> {
    const resolved = resolveLmsUrl(urlOrPath, this.config.baseUrl);

    return this.runExclusive(async () => {
      const context = await this.ensureHeadlessOrActiveContext();
      const fetched = await this.fetchBinaryOrUnwrap(context, resolved, true);

      const rawUrlBasename = path.basename(new URL(fetched.finalUrl).pathname) || "download";
      let urlFilename = rawUrlBasename;
      try {
        urlFilename = decodeURIComponent(rawUrlBasename);
      } catch {
        // Keep raw basename if malformed percent-encoding.
      }
      const targetName = options?.filename?.trim() || fetched.headerFilename || urlFilename;

      fs.mkdirSync(this.config.downloadsDir, { recursive: true, mode: 0o700 });
      const savedPath = resolveUniqueDownloadPath(
        this.config.downloadsDir,
        targetName,
        Boolean(options?.overwrite)
      );
      if (options?.overwrite) {
        // Rename replaces a symlink itself, without writing through it.
        const temp = path.join(this.config.downloadsDir, `.${randomUUID()}.tmp`);
        try {
          fs.writeFileSync(temp, fetched.body, { flag: "wx", mode: 0o600 });
          fs.renameSync(temp, savedPath);
        } finally {
          fs.rmSync(temp, { force: true });
        }
      } else {
        fs.writeFileSync(savedPath, fetched.body, { flag: "wx", mode: 0o600 });
      }

      return {
        url: fetched.finalUrl,
        ...(fetched.resolvedFromUrl ? { resolvedFromUrl: fetched.resolvedFromUrl } : {}),
        savedPath,
        filename: path.basename(savedPath),
        bytes: fetched.body.byteLength,
        contentType: fetched.contentType,
      };
    });
  }

  /**
   * Lists locally downloaded LMS files in the configured downloads directory.
   */
  listDownloads(): DownloadedFileInfo[] {
    if (!fs.existsSync(this.config.downloadsDir)) {
      return [];
    }

    const entries = fs.readdirSync(this.config.downloadsDir, { withFileTypes: true });
    const files: DownloadedFileInfo[] = [];

    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      const fullPath = path.join(this.config.downloadsDir, entry.name);
      const stat = fs.statSync(fullPath);
      files.push({
        name: entry.name,
        path: fullPath,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    }

    files.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return files;
  }

  async checkBrowser(): Promise<void> {
    await this.runExclusive(async () => {
      const context = await this.launchContext(true, false);
      await context.close();
    });
  }

  async close(): Promise<void> {
    return this.runExclusive(async () => {
      await this.closeContextInternal();
    });
  }
}

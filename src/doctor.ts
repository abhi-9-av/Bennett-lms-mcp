import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LmsBrowserManager } from "./browser.js";
import type { LmsConfig } from "./config.js";

// Exercise the actual launcher with an isolated profile and no LMS navigation.
export async function checkBrowser(config: LmsConfig) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bennett-check-"));
  const manager = new LmsBrowserManager({
    ...config, headless: true, profileDir: path.join(root, "profile"),
    stateFile: path.join(root, "state.json"), downloadsDir: path.join(root, "downloads"),
  });
  try {
    await manager.checkBrowser();
    console.error("Chromium launched successfully. No LMS login was attempted.");
  } catch {
    console.error("Chromium launch failed. Run npx playwright install chromium or configure LMS_EXECUTABLE_PATH.");
    process.exitCode = 1;
  } finally {
    await manager.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

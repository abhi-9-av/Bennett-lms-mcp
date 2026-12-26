import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  extractMoodleId,
  loadConfig,
  resolveLmsUrl,
  resolveSafeDownloadPath,
  resolveUniqueDownloadPath,
  sanitizeFilename,
} from "../src/config.js";

test("loadConfig provides expected defaults for Bennett LMS", () => {
  const cfg = loadConfig({});
  assert.equal(cfg.baseUrl, "https://lms.bennett.edu.in");
  assert.equal(cfg.baseOrigin, "https://lms.bennett.edu.in");
  assert.equal(cfg.headless, true);
  assert.equal(cfg.navigationTimeoutMs, 30000);
  assert.equal(cfg.maxDownloadBytes, 100 * 1024 * 1024);
});

test("loadConfig respects overrides and rejects non-http protocols", () => {
  const cfg = loadConfig({
    LMS_BASE_URL: "https://lms.bennett.edu.in/",
    LMS_HEADLESS: "false",
    LMS_TIMEOUT_MS: "15000",
    LMS_MAX_DOWNLOAD_MB: "25",
    LMS_PROFILE_DIR: "/tmp/custom-profile",
  });
  assert.equal(cfg.baseUrl, "https://lms.bennett.edu.in");
  assert.equal(cfg.headless, false);
  assert.equal(cfg.navigationTimeoutMs, 15000);
  assert.equal(cfg.maxDownloadBytes, 25 * 1024 * 1024);
  assert.equal(cfg.profileDir, path.resolve("/tmp/custom-profile"));
  assert.equal(cfg.stateFile, path.resolve("/tmp/storage-state.json"));

  assert.throws(() => loadConfig({ LMS_BASE_URL: "file:///etc/passwd" }), /protocol/i);
});

test("resolveLmsUrl allows relative and same-origin LMS URLs and blocks external origins", () => {
  const base = "https://lms.bennett.edu.in";

  assert.equal(
    resolveLmsUrl("/course/view.php?id=101", base).toString(),
    "https://lms.bennett.edu.in/course/view.php?id=101"
  );
  assert.equal(
    resolveLmsUrl("https://lms.bennett.edu.in/my/", base).toString(),
    "https://lms.bennett.edu.in/my/"
  );

  assert.throws(
    () => resolveLmsUrl("https://evil.example.com/steal", base),
    /does not match/i
  );
  assert.throws(
    () => resolveLmsUrl("javascript:alert(1)", base),
    /Unsupported URL protocol/i
  );
  assert.throws(
    () => resolveLmsUrl("https://user:pass@lms.bennett.edu.in/my/", base),
    /embedded credentials/i
  );
});

test("extractMoodleId parses raw numeric IDs and Moodle URLs", () => {
  assert.equal(extractMoodleId("17251"), "17251");
  assert.equal(extractMoodleId("https://lms.bennett.edu.in/course/view.php?id=17251"), "17251");
  assert.equal(extractMoodleId("/mod/forum/discuss.php?d=889", "d"), "889");
  assert.equal(extractMoodleId("not-an-id"), undefined);
});

test("sanitizeFilename, resolveSafeDownloadPath, and resolveUniqueDownloadPath prevent traversal and clobbering", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFilename(".."), "download");
  assert.equal(sanitizeFilename("Lecture 1: Intro?.pdf"), "Lecture 1_ Intro_.pdf");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "lms-dl-test-"));
  try {
    const first = resolveSafeDownloadPath(tmpDir, "../secret/syllabus.pdf");
    assert.equal(first, path.resolve(tmpDir, "syllabus.pdf"));

    fs.writeFileSync(first, "existing");
    const unique = resolveUniqueDownloadPath(tmpDir, "syllabus.pdf", false);
    assert.equal(unique, path.resolve(tmpDir, "syllabus-2.pdf"));

    const overwritten = resolveUniqueDownloadPath(tmpDir, "syllabus.pdf", true);
    assert.equal(overwritten, first);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("rejects credentials in configuration and session actions in tool URLs", () => {
  assert.throws(() => loadConfig({ LMS_BASE_URL: "https://user@example.org" }), /credentials/);
  for (const link of ["/login/logout.php", "/course/view.php?sesskey=example"]) {
    assert.throws(() => resolveLmsUrl(link, "https://example.org"), /read-only/);
  }
});

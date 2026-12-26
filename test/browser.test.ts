import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { LmsBrowserManager } from "../src/browser.js";
import { loadConfig } from "../src/config.js";

function startFakeMoodleServer() {
  const pdfBytes = Buffer.from("%PDF-1.4\n%fake-pdf\n");
  const bigBytes = Buffer.alloc(2 * 1024 * 1024, "A");

  const server = http.createServer((req, res) => {
    const url = req.url || "/";
    const cookie = req.headers.cookie || "";
    const authed = cookie.includes("MoodleSession=valid_session");

    if (!authed && !url.startsWith("/login/")) {
      res.writeHead(302, { Location: "/login/index.php" });
      res.end();
      return;
    }

    if (url.startsWith("/redirect/")) {
      const location = url === "/redirect/local" ? "../pluginfile.php/1/mod_resource/content/1/slides.pdf"
        : url === "/redirect/loop" ? "/redirect/loop" : "https://example.invalid/file.pdf";
      res.writeHead(302, { Location: location });
      res.end();
      return;
    }

    if (url.startsWith("/login/index.php")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<body id="page-login-index"><form id="login"><input name="password"/></form></body>`);
      return;
    }

    if (url.startsWith("/my/courses.php")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(url.includes("page=2")
        ? `<body data-userid="42"><a href="/course/view.php?id=2">Second</a>
           <nav class="pagination"><button data-control="next"
           onclick="document.querySelector('a').href='/course/view.php?id=3'; this.disabled=true">Next</button></nav></body>`
        : `<body data-userid="42"><a href="/course/view.php?id=1">First</a>
           <nav class="pagination"><a rel="next" href="?page=2">Next</a></nav></body>`);
      return;
    }

    if (url === "/my/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<body id="page-my-index" data-userid="42"><div class="usermenu"><span class="usertext">Test User</span><a href="/login/logout.php">Logout</a></div></body>`);
      return;
    }

    if (url.startsWith("/course/view.php?id=101")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<body data-userid="42"><h1>Course 101</h1><div class="course-content"><li class="section main"><h3 class="sectionname">Week 1</h3><ul><li class="activity modtype_resource"><a class="aalink" href="/mod/resource/view.php?id=10"><span class="instancename">Lecture 1</span></a></li></ul></li></div></body>`);
      return;
    }

    if (url.startsWith("/mod/resource/view.php?id=10")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<body data-userid="42"><div id="region-main"><div class="resourceworkaround"><a href="/pluginfile.php/1/mod_resource/content/1/slides.pdf">slides.pdf</a></div></div></body>`);
      return;
    }

    if (url.startsWith("/mod/folder/view.php?id=20")) {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`<body data-userid="42"><div id="region-main"><a href="/pluginfile.php/1/a.pdf">a.pdf</a><a href="/pluginfile.php/1/b.pdf">b.pdf</a></div></body>`);
      return;
    }

    if (url.startsWith("/pluginfile.php/1/mod_resource/content/1/slides.pdf")) {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="slides.pdf"',
      });
      res.end(pdfBytes);
      return;
    }

    if (url.startsWith("/pluginfile.php/1/huge.bin")) {
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bigBytes.byteLength),
      });
      res.end(bigBytes);
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as { port: number };
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

test("LmsBrowserManager restores session state, unwraps Moodle resources, enforces size limits, and logs out", async () => {
  const { server, baseUrl } = await startFakeMoodleServer();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bennett-lms-e2e-"));
  const profileDir = path.join(tmpRoot, "profile");
  const stateFile = path.join(tmpRoot, "storage-state.json");
  const downloadsDir = path.join(tmpRoot, "downloads");

  const parsedUrl = new URL(baseUrl);
  fs.writeFileSync(
    stateFile,
    JSON.stringify({
      cookies: [
        {
          name: "MoodleSession",
          value: "valid_session",
          domain: parsedUrl.hostname,
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    })
  );

  const cfg = loadConfig({
    LMS_BASE_URL: baseUrl,
    LMS_PROFILE_DIR: profileDir,
    LMS_STATE_FILE: stateFile,
    LMS_DOWNLOADS_DIR: downloadsDir,
    LMS_MAX_DOWNLOAD_MB: "1",
  });
  const mgr = new LmsBrowserManager(cfg);

  try {
    const session = await mgr.checkSession();
    assert.equal(session.authenticated, true);
    assert.equal(session.userName, "Test User");

    const courses = await mgr.fetchPage("/my/courses.php", {
      paginateCourses: true, waitForSelector: "a",
    });
    assert.equal(courses.coursePages?.warning, undefined);
    assert.equal(courses.coursePages?.pages.length, 2);
    assert.match(courses.coursePages!.pages[1], /view.php\?id=3/);
    await assert.rejects(mgr.fetchPage("/missing"), /HTTP 404/);

    const fastPages = await mgr.fetchPagesFast(["/course/view.php?id=101"]);
    assert.equal(fastPages.length, 1);
    assert.equal(fastPages[0].session.authenticated, true);
    assert.match(fastPages[0].html, /Lecture 1/);

    // Download via /mod/resource/view.php wrapper -> automatically unwraps to slides.pdf
    const dl1 = await mgr.downloadFile("/mod/resource/view.php?id=10");
    assert.equal(dl1.filename, "slides.pdf");
    assert.equal(dl1.resolvedFromUrl, `${baseUrl}/mod/resource/view.php?id=10`);
    assert.equal(fs.readFileSync(dl1.savedPath, "utf8"), "%PDF-1.4\n%fake-pdf\n");

    // Second download without overwrite auto-suffixes -2
    const dl2 = await mgr.downloadFile("/pluginfile.php/1/mod_resource/content/1/slides.pdf");
    assert.equal(dl2.filename, "slides-2.pdf");

    const listed = mgr.listDownloads();
    assert.equal(listed.length, 2);

    await assert.rejects(mgr.downloadFile("/redirect/external"), /does not match configured LMS origin/);
    await assert.rejects(mgr.downloadFile("/redirect/loop"), /too many LMS redirects/i);
    assert.equal(mgr.listDownloads().length, 2);
    const redirected = await mgr.downloadFile("/redirect/local");
    assert.equal(redirected.filename, "slides-3.pdf");

    // Multi-file folder gives helpful error listing files
    await assert.rejects(
      () => mgr.downloadFile("/mod/folder/view.php?id=20"),
      /folder with 2 files/i
    );

    // Size limit enforcement
    await assert.rejects(
      () => mgr.downloadFile("/pluginfile.php/1/huge.bin"),
      /exceeds max allowed/i
    );

    await assert.rejects(mgr.fetchPagesFast(["/redirect/external"]), /does not match configured LMS origin/);
    await assert.rejects(mgr.fetchPagesFast(["/missing"]), /HTTP 404/);
    if (process.platform !== "win32") {
      assert.equal(fs.statSync(stateFile).mode & 0o777, 0o600);
      const outside = path.join(tmpRoot, "outside.txt");
      fs.writeFileSync(outside, "original");
      fs.symlinkSync(outside, path.join(downloadsDir, "shortcut.pdf"));
      await mgr.downloadFile("/redirect/local", { filename: "shortcut.pdf", overwrite: true });
      assert.equal(fs.readFileSync(outside, "utf8"), "original");
    }

    // Logout clears state and next checkSession is unauthenticated
    const out = await mgr.logout();
    assert.equal(out.loggedOut, true);
    assert.equal(fs.existsSync(stateFile), false);

    const afterLogout = await mgr.checkSession();
    assert.equal(afterLogout.authenticated, false);
  } finally {
    await mgr.close();
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

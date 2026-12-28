import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function startRealisticBennettMoodleMock() {
  const pdfBytes = Buffer.from("%PDF-1.4\n%Bennett-Lecture-1\n");

  let planFixture = false;
  const future = new Date(Date.now() + 86400000).toISOString();
  const server = http.createServer((req, res) => {
    const reqUrl = req.url || "/";
    const authed = (req.headers.cookie || "").includes("MoodleSession=live_token");
    const htmlHeaders = { "Content-Type": "text/html; charset=utf-8" };

    if (!authed && !reqUrl.startsWith("/login/")) {
      res.writeHead(302, { Location: "/login/index.php" });
      res.end();
      return;
    }

    if (reqUrl.startsWith("/login/index.php")) {
      res.writeHead(200, htmlHeaders);
      res.end(
        `<html lang="en"><head><title>BennettTech: Log in to the site</title></head><body id="page-login-index"><form id="login"><input name="username"/><input name="password"/></form></body></html>`
      );
      return;
    }

    if (reqUrl === "/my/") {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><head><title>Dashboard</title></head>
        <body id="page-my-index" data-userid="42">
          <div class="usermenu"><span class="usertext">Test Student</span><a href="/login/logout.php">Log out</a></div>
          <div data-region="timeline-view">
            <div data-region="event-list-content-date" data-timestamp="1796083200">
              <h5>Tuesday, 1 December 2026</h5>
              <div class="list-group-item" data-region="event-list-item">
                <div class="event-name-container">
                  <a href="/mod/assign/view.php?id=192812">Springboard Python Certificate Submission is due</a>
                </div>
                <small class="mb-0">2026CSAE100: Computational Thinking · Assignment</small>
                <small class="text-right">23:59</small>
                <a class="btn btn-outline-secondary" data-action="add-submission" href="/mod/assign/view.php?id=192812&action=editsubmission">Add submission</a>
              </div>
            </div>
          </div>
        </body></html>
      `);
      return;
    }

    if (reqUrl === "/my/courses.php") {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><head><title>My courses</title></head>
        <body data-userid="42">
          <div class="usermenu"><span class="usertext">Test Student</span><a href="/login/logout.php">Log out</a></div>
          <div class="dashboard-card">
            <a href="/course/view.php?id=17251"><span class="multiline">2026CSAE100: Computational Thinking and ...</span></a>
            <div class="coursecategory">Semester-I Cohort 2026-30</div>
          </div>
          <div class="dashboard-card">
            <a href="/course/view.php?id=17543"><span class="multiline">2026FSWD100: Web Development</span></a>
          </div>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/grade/report/overview/index.php")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><head><title>Grades overview</title></head>
        <body data-userid="42">
          <div class="usermenu"><span class="usertext">Test Student</span><a href="/login/logout.php">Log out</a></div>
          <table id="overview-grade" class="generaltable">
            <thead><tr><th>Course name</th><th>Grade</th></tr></thead>
            <tbody>
              <tr><td><a href="/course/user.php?mode=grade&id=17251&user=42">2026CSAE100: Computational Thinking and Programming (ODD Sem 2026-27) AB</a></td><td>-</td></tr>
              <tr><td><a href="/course/user.php?mode=grade&id=17543&user=42">2026FSWD100: Web Development</a></td><td>85.00</td></tr>
            </tbody>
          </table>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/course/view.php?id=17251")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><head><title>Course: 2026CSAE100</title></head>
        <body data-userid="42">
          <div class="usermenu"><span class="usertext">Test Student</span><a href="/login/logout.php">Log out</a></div>
          <div class="page-header-headings"><h1>Course: 2026CSAE100: Computational Thinking and Programming</h1></div>
          <div class="course-content">
            <ul class="topics">
              <li class="section main">
                <h3 class="sectionname">General</h3>
                <ul>
                  <li class="activity modtype_forum"><a class="aalink" href="/mod/forum/view.php?id=183574"><span class="instancename">GFG &amp; Certifications</span></a></li>
                </ul>
              </li>
              <li class="section main">
                <h3 class="sectionname">Week 1</h3>
                <ul>
                  <li class="activity modtype_resource"><a class="aalink" href="/mod/resource/view.php?id=183940"><span class="instancename">Lecture 1</span></a></li>
                  <li class="activity modtype_assign"><a class="aalink" href="/mod/assign/view.php?id=192812"><span class="instancename">Springboard Python Certificate Submission</span></a></li>
                </ul>
              </li>
              <li class="section main"><h3 class="sectionname">Future Empty Week</h3><ul></ul></li>
            </ul>
          </div>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/course/view.php?id=17543")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><body data-userid="42">
          <div class="usermenu"><span class="usertext">Test Student</span><a href="/login/logout.php">Log out</a></div>
          <div class="page-header-headings"><h1>2026FSWD100: Web Development</h1></div>
          <div class="course-content"><ul class="topics"><li class="section main"><h3 class="sectionname">HTML &amp; CSS</h3><ul><li class="activity modtype_resource"><a class="aalink" href="/mod/resource/view.php?id=183940"><span class="instancename">CSS Grid Slides</span></a></li></ul></li></ul></div>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/calendar/view.php")) {
      res.writeHead(200, htmlHeaders);
      res.end(`<body data-userid="42"><div class="usermenu"><a href="/login/logout.php">Log out</a></div><div class="eventlist">
          ${planFixture ? `<div class="event"><h3 class="name">Project</h3><span class="course-name">Demo</span>
          <time datetime="${future}">Tomorrow</time><a href="/mod/assign/view.php?id=192812">Open</a></div>
          <div class="event"><h3 class="name">Unverified</h3><span class="course-name">Demo</span>
          <time datetime="${future}">Tomorrow</time><a href="/mod/assign/view.php?id=900">Open</a></div>` : ""}
        </div></body>`);
      planFixture = true;
      return;
    }

    if (reqUrl.startsWith("/mod/assign/view.php?id=192812")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><body data-userid="42">
          <div class="usermenu"><a href="/login/logout.php">Log out</a></div>
          <div class="breadcrumb"><a href="/course/view.php?id=17251">2026CSAE100</a></div>
          <div class="page-header-headings"><h1>Springboard Python Certificate Submission</h1></div>
          <div id="region-main">
            <div class="activity-dates"><div data-region="activity-date"><strong>Due:</strong> Tuesday, 1 December 2026, 11:59 PM</div></div>
            <div id="intro"><p>Rename the PDF using your Roll Number.</p></div>
            <div class="submissionstatustable"><table><tr><th>Submission status</th><td>No submissions have been made yet</td></tr><tr><th>Grading status</th><td>Not graded</td></tr></table></div>
          </div>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/mod/forum/view.php?id=183574")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><body data-userid="42">
          <div class="usermenu"><a href="/login/logout.php">Log out</a></div>
          <div class="page-header-headings"><h1>GFG &amp; Certifications</h1></div>
          <table class="discussion-list"><tbody><tr><th><a href="/mod/forum/discuss.php?d=777">Certification Deadline Info</a></th><td class="author">Faculty Lead</td><td class="replies">1</td></tr></tbody></table>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/mod/forum/discuss.php?d=777")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><body data-userid="42">
          <div class="usermenu"><a href="/login/logout.php">Log out</a></div>
          <article class="forumpost" data-post-id="1">
            <h3 class="h6">Certification Deadline Info</h3>
            <div class="author"><a>Faculty Lead</a> <time>10 Dec</time></div>
            <div class="post-content-container"><p>Upload PDF before deadline.</p></div>
          </article>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/mod/resource/view.php?id=183940")) {
      res.writeHead(200, htmlHeaders);
      res.end(`
        <html><body data-userid="42">
          <div class="usermenu"><a href="/login/logout.php">Log out</a></div>
          <div id="region-main"><div class="resourceworkaround"><a href="/pluginfile.php/10/mod_resource/content/1/Lecture%201.pdf">Lecture 1.pdf</a></div></div>
        </body></html>
      `);
      return;
    }

    if (reqUrl.startsWith("/pluginfile.php/10/mod_resource/content/1/Lecture%201.pdf")) {
      res.writeHead(200, { "Content-Type": "application/pdf" });
      res.end(pdfBytes);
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

async function callJson(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = await client.callTool({ name, arguments: args });
  const content = res.content as Array<{ type: string; text: string }>;
  assert.equal(res.isError, undefined, `${name} failed: ${content?.[0]?.text}`);
  return JSON.parse(content[0].text);
}

test("Full stdio MCP server E2E against realistic Bennett Moodle mock", async () => {
  const { server, baseUrl } = await startRealisticBennettMoodleMock();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bennett-full-e2e-"));
  const profileDir = path.join(tmpRoot, "profile");
  const stateFile = path.join(tmpRoot, "storage-state.json");
  const downloadsDir = path.join(tmpRoot, "downloads");

  const parsedBase = new URL(baseUrl);
  fs.writeFileSync(
    stateFile,
    JSON.stringify({
      cookies: [
        {
          name: "MoodleSession",
          value: "live_token",
          domain: parsedBase.hostname,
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

  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const serverPath = path.resolve(testDir, "..", "src", "index.js");

  const client = new Client({ name: "full-e2e-client", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    env: {
      ...process.env,
      LMS_BASE_URL: baseUrl,
      LMS_PROFILE_DIR: profileDir,
      LMS_STATE_FILE: stateFile,
      LMS_DOWNLOADS_DIR: downloadsDir,
    },
    stderr: "pipe",
  });

  await client.connect(transport);
  try {
    const session = await callJson(client, "lms_check_session");
    assert.equal(session.authenticated, true);
    assert.equal(session.userName, "Test Student");

    // Truncated course name enriched automatically via grade overview
    const courses = await callJson(client, "lms_list_courses");
    assert.equal(courses.count, 2);
    assert.equal(
      courses.courses[0].name,
      "2026CSAE100: Computational Thinking and Programming (ODD Sem 2026-27) AB"
    );

    const content = await callJson(client, "lms_get_course_content", { courseId: "17251" });
    assert.equal(content.sections.length, 2);
    assert.equal(content.omittedEmptySections, 1);

    const search = await callJson(client, "lms_search_courses", {
      query: "Springboard",
      typeFilter: "assign",
    });
    assert.equal(search.coursesScanned, 2);
    assert.equal(search.matchCount, 1);
    assert.equal(search.matches[0].courseId, "17251");

    const deadlines = await callJson(client, "lms_get_upcoming_deadlines");
    assert.equal(deadlines.count, 1);
    assert.equal(deadlines.deadlines[0].title, "Springboard Python Certificate Submission is due");
    assert.equal(deadlines.deadlines[0].dueText, "Tuesday, 1 December 2026 · 23:59");
    assert.equal(deadlines.deadlines[0].course, "2026CSAE100: Computational Thinking");

    const grades = await callJson(client, "lms_get_grades");
    assert.equal(grades.count, 2);
    assert.equal(grades.grades[1].grade, "85.00");

    const assign = await callJson(client, "lms_get_assignment", { assignmentId: "192812" });
    assert.equal(assign.submissionStatus["Grading status"], "Not graded");

    const tracker = await callJson(client, "lms_track_assignments", { courseId: "17251" });
    assert.equal(tracker.totalVisible, 1);
    assert.equal(tracker.assignments[0].state, "pending");
    assert.match(tracker.assignments[0].due, /December/);
    assert.equal(tracker.nextOffset, null);

    const forum = await callJson(client, "lms_get_forum", { forumId: "183574" });
    assert.equal(forum.mode, "forum");
    const thread = await callJson(client, "lms_get_forum", { url: forum.discussions[0].url });
    assert.equal(thread.mode, "discussion");
    assert.match(thread.posts[0].body, /Upload PDF before deadline/);

    const page = await callJson(client, "lms_read_page", { urlOrPath: "/mod/resource/view.php?id=183940" });
    assert.equal(page.resourceFiles?.[0].name, "Lecture 1.pdf");

    const downloaded = await callJson(client, "lms_download_file", {
      urlOrPath: "/mod/resource/view.php?id=183940",
    });
    assert.equal(downloaded.filename, "Lecture 1.pdf");
    assert.equal(fs.readFileSync(downloaded.savedPath, "utf8"), "%PDF-1.4\n%Bennett-Lecture-1\n");

    const listedDl = await callJson(client, "lms_list_downloads");
    assert.equal(listedDl.count, 1);

    const resource = "/mod/resource/view.php?id=183940";
    const batch = await callJson(client, "lms_download_files", {
      urls: [resource, resource, "/pluginfile.php/missing.pdf"],
    });
    assert.equal(batch.saved, 1);
    assert.equal(batch.failed, 1);
    assert.equal(batch.duplicates, 1);
    assert.equal(batch.results[0].filename, "Lecture 1-2.pdf");

    const plan = await callJson(client, "lms_study_plan", { course: "demo" });
    assert.equal(plan.agenda.length, 2);
    assert.equal(plan.agenda[0].state, "pending");
    assert.equal(plan.agenda[1].state, "unknown");
    assert.equal(plan.warnings.length, 1);
    const snapshot = await callJson(client, "lms_export_calendar", { course: "demo" });
    assert.equal(snapshot.exported, 2);
    const calendar = fs.readFileSync(path.join(downloadsDir, snapshot.filename), "utf8");
    assert.equal(calendar.match(/BEGIN:VEVENT/g)?.length, 2);
    assert.doesNotMatch(calendar, /MoodleSession|Test Student|https?:/);
    const invalid = await client.callTool({ name: "lms_study_plan", arguments: { days: 32 } });
    assert.equal(invalid.isError, true);

    const statusRes = await client.readResource({ uri: "bennett-lms://status" });
    assert.match((statusRes.contents[0] as { text: string }).text, /Test Student/);
    const dlRes = await client.readResource({ uri: "bennett-lms://downloads" });
    assert.match((dlRes.contents[0] as { text: string }).text, /Lecture 1\.pdf/);
    const promptRes = await client.getPrompt({ name: "weekly-study-briefing" });
    assert.equal(promptRes.messages.length, 1);

    const loggedOut = await callJson(client, "lms_logout");
    assert.equal(loggedOut.loggedOut, true);
    const postLogoutSession = await callJson(client, "lms_check_session");
    assert.equal(postLogoutSession.authenticated, false);
  } finally {
    await client.close();
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

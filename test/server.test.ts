import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  type DownloadedFileInfo,
  type DownloadResult,
  type FetchedPage,
  type LoginFlowResult,
  type SessionCheckResult,
} from "../src/browser.js";
import { loadConfig } from "../src/config.js";
import { createBennettLmsServer, type LmsClient } from "../src/server.js";

const BASE = "https://lms.bennett.edu.in";

class FakeLmsClient implements LmsClient {
  public pages = new Map<string, FetchedPage>();
  public session: SessionCheckResult = {
    authenticated: true,
    loginWindowOpen: false,
    url: `${BASE}/my/`,
    title: "Dashboard",
    userName: "Test Student",
  };
  public downloads: DownloadedFileInfo[] = [
    {
      name: "Lecture1.pdf",
      path: "/tmp/downloads/Lecture1.pdf",
      sizeBytes: 2048,
      modifiedAt: "2026-12-14T10:00:00.000Z",
    },
  ];

  async checkSession(): Promise<SessionCheckResult> {
    return this.session;
  }

  async openLogin(): Promise<LoginFlowResult> {
    return {
      authenticated: true,
      loginWindowOpen: false,
      timedOut: false,
      closedByUser: false,
      session: this.session,
      message: "Logged in",
    };
  }

  async logout(): Promise<{ loggedOut: boolean; message: string }> {
    return { loggedOut: true, message: "Cleared" };
  }

  async fetchPage(urlOrPath: string): Promise<FetchedPage> {
    const key = urlOrPath.startsWith("http")
      ? new URL(urlOrPath).pathname + new URL(urlOrPath).search
      : urlOrPath;
    const found = this.pages.get(key);
    if (!found) {
      throw new Error(`No fixture for ${key}`);
    }
    return found;
  }

  async fetchPagesFast(urlsOrPaths: string[]): Promise<FetchedPage[]> {
    return Promise.all(urlsOrPaths.map((u) => this.fetchPage(u)));
  }

  async downloadFile(urlOrPath: string): Promise<DownloadResult> {
    return {
      url: `${BASE}${urlOrPath}`,
      savedPath: "/tmp/downloads/slides.pdf",
      filename: "slides.pdf",
      bytes: 1024,
      contentType: "application/pdf",
    };
  }

  listDownloads(): DownloadedFileInfo[] {
    return this.downloads;
  }

  async close(): Promise<void> {}
}

function extractFirstText(result: unknown): string {
  assert.ok(result && typeof result === "object" && "content" in result, "expected content field");
  const content = (result as { content?: unknown }).content;
  assert.ok(Array.isArray(content), "expected content array");
  const first = content[0] as { type?: string; text?: string } | undefined;
  assert.equal(first?.type, "text");
  assert.equal(typeof first?.text, "string");
  return first.text!;
}

test("MCP server registers all 17 tools, 2 resources, and 2 prompts", async () => {
  const cfg = loadConfig({ LMS_BASE_URL: BASE });
  const fake = new FakeLmsClient();
  fake.pages.set("/my/courses.php", {
    url: `${BASE}/my/courses.php`,
    title: "My courses",
    html: `
      <a href="/course/view.php?id=101">CSET101 Intro to ...</a>
    `,
    coursePages: {
      pages: ['<a href="/course/view.php?id=102">MATH102 Calculus</a>'],
      warning: "Partial course scan",
    },
    session: fake.session,
  });
  fake.pages.set("/course/view.php?id=101", {
    url: `${BASE}/course/view.php?id=101`,
    title: "CSET101",
    html: `<h1>CSET101</h1><div class="course-content"><li class="section main"><h3 class="sectionname">Week 1</h3><ul><li class="activity modtype_assign"><a class="aalink" href="/mod/assign/view.php?id=7"><span class="instancename">Recursion HW 1</span></a></li></ul></li></div>`,
    session: fake.session,
  });
  fake.pages.set("/course/view.php?id=102", {
    url: `${BASE}/course/view.php?id=102`,
    title: "MATH102",
    html: `<h1>MATH102</h1><div class="course-content"><li class="section main"><h3 class="sectionname">Week 1</h3><ul><li class="activity modtype_resource"><a class="aalink" href="/mod/resource/view.php?id=8"><span class="instancename">Limits Notes</span></a></li></ul></li></div>`,
    session: fake.session,
  });
  fake.pages.set("/calendar/view.php?view=upcoming", {
    url: `${BASE}/calendar/view.php?view=upcoming`,
    title: "Upcoming",
    html: `<div class="eventlist"><div class="event" data-type="event"><h3 class="name">Quiz 1</h3><div class="date">Tomorrow</div></div></div>`,
    session: fake.session,
  });
  fake.pages.set("/my/", {
    url: `${BASE}/my/`,
    title: "Dashboard",
    html: `<html><body id="page-my-index"></body></html>`,
    session: fake.session,
  });
  fake.pages.set("/grade/report/overview/index.php", {
    url: `${BASE}/grade/report/overview/index.php`,
    title: "Grades",
    html: `<table id="overview-grade" class="generaltable"><thead><tr><th>Course</th><th>Grade</th></tr></thead><tbody><tr><td><a href="/course/user.php?mode=grade&id=101&user=1">CSET101 Intro to Programming (Full Name)</a></td><td>95.0</td></tr></tbody></table>`,
    session: fake.session,
  });
  fake.pages.set("/mod/assign/view.php?id=7", {
    url: `${BASE}/mod/assign/view.php?id=7`,
    title: "Recursion HW 1",
    html: `<h1>Recursion HW 1</h1><div id="region-main"><div id="intro"><p>Solve problems 1-3.</p></div><div class="submissionstatustable"><table><tr><th>Submission status</th><td>Submitted</td></tr></table></div></div>`,
    session: fake.session,
  });
  fake.pages.set("/mod/forum/view.php?id=20", {
    url: `${BASE}/mod/forum/view.php?id=20`,
    title: "Announcements",
    html: `<h1>Announcements</h1><table class="discussion-list"><tbody><tr><th><a href="/mod/forum/discuss.php?d=30">Welcome</a></th></tr></tbody></table>`,
    session: fake.session,
  });

  const server = createBennettLmsServer(fake, cfg);
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const manifest = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.equal(client.getServerVersion()?.version, manifest.version);
  const toolsResult = await client.listTools();
  const names = toolsResult.tools.map((t) => t.name).sort();
  assert.deepEqual(names, [
    "lms_check_session",
    "lms_download_file",
    "lms_download_files",
    "lms_export_calendar",
    "lms_get_assignment",
    "lms_get_course_content",
    "lms_get_forum",
    "lms_get_grades",
    "lms_get_upcoming_deadlines",
    "lms_list_courses",
    "lms_list_downloads",
    "lms_logout",
    "lms_open_login",
    "lms_read_page",
    "lms_search_courses",
    "lms_study_plan",
    "lms_track_assignments",
  ]);

  // Test resources & prompts discovery
  const resourcesResult = await client.listResources();
  assert.deepEqual(
    resourcesResult.resources.map((r) => r.uri).sort(),
    ["bennett-lms://downloads", "bennett-lms://status"]
  );
  fake.session.url = BASE + "/my/?code=example-value&token=example-value";
  const statusResource = await client.readResource({ uri: "bennett-lms://status" });
  assert.match((statusResource.contents[0] as { text: string }).text, /Test Student/);

  assert.doesNotMatch(JSON.stringify(statusResource.contents), /example-value/);
  const sessionResult = await client.callTool({ name: "lms_check_session", arguments: {} });
  assert.doesNotMatch(extractFirstText(sessionResult), /example-value|profileDir|stateFile/);

  const promptsResult = await client.listPrompts();
  assert.deepEqual(
    promptsResult.prompts.map((p) => p.name).sort(),
    ["course-deep-dive", "weekly-study-briefing"]
  );
  const promptMsg = await client.getPrompt({
    name: "course-deep-dive",
    arguments: { courseName: "CSET101" },
  });
  assert.match((promptMsg.messages[0].content as { text: string }).text, /CSET101/);

  // Test tools
  assert.equal(JSON.parse(extractFirstText(await client.callTool({ name: "lms_check_session", arguments: {} }))).authenticated, true);
  assert.equal(JSON.parse(extractFirstText(await client.callTool({ name: "lms_logout", arguments: {} }))).loggedOut, true);

  const coursesFiltered = JSON.parse(
    extractFirstText(await client.callTool({ name: "lms_list_courses", arguments: { query: "cset" } }))
  );
  assert.equal(coursesFiltered.warning, "Partial course scan");
  assert.equal(coursesFiltered.totalCourses, 2);
  assert.equal(coursesFiltered.count, 1);
  assert.equal(coursesFiltered.courses[0].id, "101");
  assert.equal(coursesFiltered.courses[0].name, "CSET101 Intro to Programming (Full Name)");

  const searchRes = JSON.parse(
    extractFirstText(await client.callTool({ name: "lms_search_courses", arguments: { query: "recursion" } }))
  );
  assert.equal(searchRes.warning, "Partial course scan");
  assert.equal(searchRes.coursesScanned, 2);
  assert.equal(searchRes.matchCount, 1);
  assert.equal(searchRes.matches[0].activity.name, "Recursion HW 1");

  const assignRes = JSON.parse(
    extractFirstText(await client.callTool({ name: "lms_get_assignment", arguments: { assignmentId: "7" } }))
  );
  assert.equal(assignRes.submissionStatus["Submission status"], "Submitted");

  const forumRes = JSON.parse(
    extractFirstText(await client.callTool({ name: "lms_get_forum", arguments: { forumId: "20" } }))
  );
  assert.equal(forumRes.discussions[0].id, "30");

  const downloadsRes = JSON.parse(
    extractFirstText(await client.callTool({ name: "lms_list_downloads", arguments: {} }))
  );
  assert.equal(downloadsRes.count, 1);

  const blockedRes = await client.callTool({
    name: "lms_read_page",
    arguments: { urlOrPath: "https://example.com/" },
  });
  assert.equal(blockedRes.isError, true);
  assert.match(extractFirstText(blockedRes), /does not match/i);

  // Simulate unauthenticated redirect
  fake.pages.set("/my/courses.php", {
    url: `${BASE}/login/index.php`,
    title: "Log in",
    html: `<form id="login"><input name="password"/></form>`,
    session: { authenticated: false, url: `${BASE}/login/index.php`, title: "Log in" },
  });
  const unauthedRes = await client.callTool({ name: "lms_list_courses", arguments: {} });
  assert.equal(unauthedRes.isError, true);
  assert.match(extractFirstText(unauthedRes), /lms_open_login/);

  await client.close();
  await server.close();
});

test("compiled dist/src/index.js starts over real stdio transport and lists all 17 tools", async () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const serverPath = path.resolve(testDir, "..", "src", "index.js");

  const client = new Client({ name: "stdio-smoke-client", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    stderr: "pipe",
  });

  await client.connect(transport);
  try {
    const listed = await client.listTools();
    assert.equal(listed.tools.length, 17);
  } finally {
    await client.close();
  }
});

test("deadline tool merges duplicates but keeps recurring events and distinct courses", async () => {
  const fake = new FakeLmsClient();
  const event = (date: string, course: string) =>
    `<div class="event"><h3 class="name">Lab</h3><div class="date">${date}</div>
    <span class="course-name">${course}</span><a href="/mod/assign/view.php?id=1">Lab</a></div>`;
  const first = event("Monday", "CS");
  for (const [route, items] of [
    ["/calendar/view.php?view=upcoming", first + event("Tuesday", "CS")],
    ["/my/", first + event("Monday", "Math")],
  ]) {
    fake.pages.set(route, {
      url: BASE + route, title: "Calendar", session: fake.session,
      html: `<div class="eventlist">${items}</div>`,
    });
  }
  const server = createBennettLmsServer(fake, loadConfig({}));
  const client = new Client({ name: "deadline-test", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  try {
    const result = await client.callTool({ name: "lms_get_upcoming_deadlines", arguments: {} });
    const { deadlines } = JSON.parse(extractFirstText(result));
    assert.deepEqual(deadlines.map((d: { dueText: string; course: string }) => [d.dueText, d.course]),
      [["Monday", "CS"], ["Tuesday", "CS"], ["Monday", "Math"]]);
  } finally {
    await client.close();
    await server.close();
  }
});

import assert from "node:assert/strict";
import test from "node:test";
import {
  detectSessionInfo,
  parseAssignmentDetails,
  parseCourseContent,
  parseCourses,
  parseForumPage,
  parseGrades,
  parseReadablePage,
  parseResourceLinks,
  parseUpcomingDeadlines,
} from "../src/parsers.js";

const BASE = "https://lms.bennett.edu.in";

test("detectSessionInfo recognizes login pages and guest prompts as unauthenticated", () => {
  const loginFormHtml = `
    <html><head><title>Log in to iLearn</title></head>
    <body id="page-login-index">
      <form id="login" action="https://lms.bennett.edu.in/login/index.php" method="post">
        <input name="username" type="text" />
        <input name="password" type="password" />
      </form>
    </body></html>
  `;
  assert.equal(detectSessionInfo(`${BASE}/login/index.php`, loginFormHtml, BASE).authenticated, false);

  const guestHomeHtml = `
    <html><head><title>iLearn</title></head>
    <body data-userid="1">
      <div class="usermenu"><span class="login">You are not logged in. (<a href="${BASE}/login/index.php">Log in</a>)</span></div>
    </body></html>
  `;
  assert.equal(detectSessionInfo(`${BASE}/`, guestHomeHtml, BASE).authenticated, false);

  const ssoHtml = `<html><head><title>Sign in</title></head><body>SSO</body></html>`;
  assert.equal(
    detectSessionInfo("https://login.microsoftonline.com/common/oauth2", ssoHtml, BASE).authenticated,
    false
  );
});

test("detectSessionInfo detects authenticated Moodle session and username", () => {
  const authedHtml = `
    <html><head><title>Dashboard | iLearn</title></head>
    <body id="page-my-index" data-userid="42">
      <div class="usermenu">
        <span class="usertext">Test Student</span>
        <a href="${BASE}/login/logout.php?sesskey=abc">Log out</a>
      </div>
    </body></html>
  `;
  const session = detectSessionInfo(`${BASE}/my/`, authedHtml, BASE);
  assert.equal(session.authenticated, true);
  assert.equal(session.userName, "Test Student");
});

test("parseCourses prefers untruncated course names and deduplicates by course ID", () => {
  const html = `
    <div class="dashboard-card">
      <a href="${BASE}/course/view.php?id=42" title="CSET201: Data Structures and Algorithms">
        <span class="multiline">CSET201: Data Structures and ...</span>
      </a>
      <div class="coursecategory">School of Engineering</div>
    </div>
    <div class="course-listitem">
      <a href="/course/view.php?id=99">CSET205 - Operating Systems</a>
    </div>
  `;

  const courses = parseCourses(html, `${BASE}/my/`);
  assert.equal(courses.length, 2);
  assert.deepEqual(courses[0], {
    id: "42",
    name: "CSET201: Data Structures and Algorithms",
    url: `${BASE}/course/view.php?id=42`,
    category: "School of Engineering",
  });
});

test("parseCourseContent filters empty sections, section titles, and activity types", () => {
  const html = `
    <html><body>
      <div class="page-header-headings"><h1>CSET201: Data Structures</h1></div>
      <div class="course-content">
        <ul class="topics">
          <li class="section main">
            <h3 class="sectionname">Week 1: Trees &amp; Graphs</h3>
            <div class="summarytext">Foundational tree traversals</div>
            <ul>
              <li class="activity modtype_resource">
                <a class="aalink" href="/mod/resource/view.php?id=501">
                  <span class="instancename">Lecture 1 Slides<span class="accesshide"> File</span></span>
                </a>
              </li>
              <li class="activity modtype_assign">
                <a class="aalink" href="/mod/assign/view.php?id=502">
                  <span class="instancename">Lab Assignment 1</span>
                </a>
                <div class="availabilityinfo">Due Friday 11:59 PM</div>
              </li>
            </ul>
          </li>
          <li class="section main">
            <h3 class="sectionname">Week 2: Empty</h3>
            <ul></ul>
          </li>
        </ul>
      </div>
    </body></html>
  `;

  const defaultResult = parseCourseContent(html, `${BASE}/course/view.php?id=42`);
  assert.equal(defaultResult.sections.length, 1);
  assert.equal(defaultResult.omittedEmptySections, 1);
  assert.equal(defaultResult.sections[0].activities.length, 2);

  const assignOnly = parseCourseContent(html, `${BASE}/course/view.php?id=42`, {
    typeFilter: "assign",
  });
  assert.equal(assignOnly.sections.length, 1);
  assert.equal(assignOnly.sections[0].activities.length, 1);
  assert.equal(assignOnly.sections[0].activities[0].type, "assign");

  const withEmpty = parseCourseContent(html, `${BASE}/course/view.php?id=42`, {
    includeEmptySections: true,
  });
  assert.equal(withEmpty.sections.length, 2);
});

test("parseUpcomingDeadlines cleans timeline action buttons and combines date heading with time", () => {
  const html = `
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
  `;

  const deadlines = parseUpcomingDeadlines(html, `${BASE}/my/`);
  assert.equal(deadlines.length, 1);
  assert.deepEqual(deadlines[0], {
    title: "Springboard Python Certificate Submission is due",
    dueText: "Tuesday, 1 December 2026 · 23:59",
    course: "2026CSAE100: Computational Thinking",
    url: `${BASE}/mod/assign/view.php?id=192812`,
    eventType: "due",
  });
});

test("parseGrades parses Moodle overview and user grade tables", () => {
  const html = `
    <table id="overview-grade" class="generaltable">
      <thead>
        <tr><th>Course name</th><th>Grade</th><th>Weight</th><th>Feedback</th></tr>
      </thead>
      <tbody>
        <tr>
          <td><a href="/grade/report/user/index.php?id=42">CSET201</a></td>
          <td>92.50</td>
          <td>40%</td>
          <td>Great work</td>
        </tr>
      </tbody>
    </table>
  `;

  const grades = parseGrades(html, `${BASE}/grade/report/overview/index.php`);
  assert.equal(grades.length, 1);
  assert.deepEqual(grades[0], {
    item: "CSET201",
    url: `${BASE}/grade/report/user/index.php?id=42`,
    grade: "92.50",
    weight: "40%",
    feedback: "Great work",
  });
});

test("parseAssignmentDetails extracts instructions, dates, status, and attachments", () => {
  const html = `
    <html><body>
      <div class="breadcrumb"><a href="/course/view.php?id=17251">2026CSAE100</a></div>
      <div class="page-header-headings"><h1>Lab 1 Submission</h1></div>
      <div id="region-main">
        <div class="activity-dates">
          <div data-region="activity-date"><strong>Due:</strong> Friday, 18 December 2026, 11:59 PM</div>
        </div>
        <div id="intro">
          <p>Solve all 5 recursion tasks.</p>
          <a href="/pluginfile.php/99/mod_assign/intro/lab1.pdf">lab1.pdf</a>
        </div>
        <div class="submissionstatustable">
          <table>
            <tr><th>Submission status</th><td>No submissions have been made yet</td></tr>
            <tr><th>Grading status</th><td>Not graded</td></tr>
          </table>
        </div>
      </div>
    </body></html>
  `;

  const details = parseAssignmentDetails(html, `${BASE}/mod/assign/view.php?id=192812`);
  assert.equal(details.title, "Lab 1 Submission");
  assert.equal(details.course, "2026CSAE100");
  assert.match(details.instructions || "", /Solve all 5 recursion tasks/);
  assert.deepEqual(details.dates, [{ label: "Due", value: "Friday, 18 December 2026, 11:59 PM" }]);
  assert.equal(details.submissionStatus["Grading status"], "Not graded");
  assert.deepEqual(details.attachments, [
    { name: "lab1.pdf", url: `${BASE}/pluginfile.php/99/mod_assign/intro/lab1.pdf` },
  ]);
});

test("parseForumPage handles both forum discussion lists and thread posts", () => {
  const forumHtml = `
    <div class="page-header-headings"><h1>Announcements</h1></div>
    <table class="discussion-list">
      <tbody>
        <tr class="pinned">
          <th><a href="/mod/forum/discuss.php?d=555">Midterm Schedule Updated</a></th>
          <td class="author">Test Instructor</td>
          <td class="replies">2</td>
          <td class="lastpost">Mon 14 Dec</td>
        </tr>
      </tbody>
    </table>
  `;

  const forum = parseForumPage(forumHtml, `${BASE}/mod/forum/view.php?id=183574`);
  assert.equal(forum.mode, "forum");
  assert.equal(forum.discussions?.length, 1);
  assert.equal(forum.discussions?.[0].id, "555");
  assert.equal(forum.discussions?.[0].pinned, true);

  const threadHtml = `
    <div class="page-header-headings"><h1>Midterm Schedule Updated</h1></div>
    <article class="forumpost" data-post-id="901">
      <h3 class="h6">Midterm Schedule Updated</h3>
      <div class="author"><a href="/user/view.php?id=10">Test Instructor</a> <time>14 Dec</time></div>
      <div class="post-content-container">
        <p>Exam moved to Room 204.</p>
        <a href="/pluginfile.php/55/mod_forum/attachment/schedule.pdf">schedule.pdf</a>
      </div>
    </article>
  `;

  const thread = parseForumPage(threadHtml, `${BASE}/mod/forum/discuss.php?d=555`);
  assert.equal(thread.mode, "discussion");
  assert.equal(thread.posts?.length, 1);
  assert.equal(thread.posts?.[0].author, "Test Instructor");
  assert.match(thread.posts?.[0].body || "", /Exam moved to Room 204/);
  assert.equal(thread.posts?.[0].attachments[0].name, "schedule.pdf");
});

test("parseResourceLinks and parseReadablePage uncover embedded pluginfile.php and external URLs", () => {
  const resourceHtml = `
    <div id="region-main">
      <h1>Lecture 1</h1>
      <div class="resourceworkaround">
        Click <a href="/pluginfile.php/123/mod_resource/content/1/Lecture1.pdf">Lecture1.pdf</a> to view.
      </div>
    </div>
  `;

  const parsedRes = parseResourceLinks(resourceHtml, `${BASE}/mod/resource/view.php?id=183940`);
  assert.deepEqual(parsedRes.files, [
    { name: "Lecture1.pdf", url: `${BASE}/pluginfile.php/123/mod_resource/content/1/Lecture1.pdf` },
  ]);

  const urlHtml = `
    <div id="region-main">
      <div class="urlworkaround"><a href="https://docs.python.org/3/">Python Docs</a></div>
    </div>
  `;
  const page = parseReadablePage(urlHtml, `${BASE}/mod/url/view.php?id=300`);
  assert.deepEqual(page.externalUrls, ["https://docs.python.org/3/"]);
});

test("deadline timestamp fallback uses the Bennett calendar day at midnight IST", () => {
  const timestamp = Date.parse("2026-12-01T00:00:00+05:30") / 1000;
  const html = `<div data-region="event-list-content-date" data-timestamp="${timestamp}">
    <div data-region="event-list-item"><a href="/mod/assign/view.php?id=1">Lab</a>
    <time>23:59</time></div></div>`;
  assert.equal(parseUpcomingDeadlines(html, BASE)[0].dueText, "2026-12-01 · 23:59");
});

test("course contribution does not replace the student's grade", () => {
  const html = `<table class="user-grade"><thead><tr>
    <th>Grade item</th><th>Grade</th><th>Contribution to course total grade</th>
    </tr></thead><tbody><tr><th>Lab</th><td>85</td><td>17%</td></tr></tbody></table>`;
  assert.deepEqual(parseGrades(html, BASE), [{ item: "Lab", grade: "85", contribution: "17%" }]);
});

test("page links omit login tokens, credentials and active URL schemes", () => {
  const page = parseReadablePage(`<main>
    <a href="/item?id=3&amp;sesskey=sample">Item</a>
    <a href="data:text/plain,hello">Inline</a>
    <a href="https://user@example.org">Credentials</a>
  </main>`, BASE);
  assert.deepEqual(page.links, [{ text: "Item", url: BASE + "/item?id=3" }]);
  assert.deepEqual(parseCourses('<a href="https://example.com/course/view.php?id=3">Other</a>', BASE), []);
});

import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deadlineTime, studyPlan } from "../src/planner.js";
import { calendarText, exportCalendar } from "../src/calendar.js";

const base = "https://example.org";
const now = Date.parse("2027-01-01T00:15:00+05:30");
const page = (html: string, url = base, authenticated = true) => ({
  url, title: "Demo", html, session: { url, authenticated, title: "Demo" },
});
function event(id: number, time: string, course = "Math") {
  return `<div class="event"><h3 class="name">Lab ${id}</h3><span class="course-name">${course}</span>
    <a href="/mod/assign/view.php?id=${id}&amp;action=edit">Open</a><div class="date">${time}</div></div>`;
}
function mock(content: string) {
  return {
    async fetchPage() { return page(`<div class="eventlist">${content}</div>`); },
    async fetchPagesFast([url]: string[]) {
      const state = url.endsWith("1") ? "Submitted for grading" : "Draft";
      return [page(`<table class="generaltable"><tr><th>Submission status</th><td>${state}</td></tr></table>`, url)];
    },
  };
}

test("deadline parsing honors explicit offsets, India midnight, noon and leap days", () => {
  assert.equal(deadlineTime("Friday, 1 January 2027 · 12:15 AM"), now);
  assert.equal(deadlineTime("2027-01-01 · 00:15"), now);
  assert.equal(deadlineTime("2026-12-31T18:45:00Z"), now);
  assert.equal(deadlineTime("2027-01-01T00:15:00+05:30"), now);
  assert.equal(deadlineTime("29 February 2028, 12:00 PM"), Date.parse("2028-02-29T06:30Z"));
  for (const label of ["29 February 2027, 12:00 PM", "2027-04-31 08:00", "Tomorrow", "12:30", "2027-01-01", "2027-01-01 13:99", "01/02/27 12:00"]) {
    assert.equal(deadlineTime(label), null);
  }
});

test("planner filters, sorts, separates submissions, retains ambiguous dates and merges repeated sources", async () => {
  const plan = await studyPlan(mock([
    event(1, "1 January 2027, 7:00 pm"), event(2, "2027-01-01 00:00"),
    event(3, "2027-01-02 00:00"), event(4, "2027-01-03 00:00"),
    event(5, "2027-01-02 00:00", "Biology"), event(6, "Tomorrow"),
    event(3, "Saturday, 2 January 2027 · 00:00"),
  ].join("")), base, { days: 2, course: "MATH" }, now);
  assert.equal(plan.from, "2027-01-01");
  assert.equal(plan.through, "2027-01-02");
  assert.deepEqual(plan.agenda.map(i => [i.title, i.state, i.timing]), [
    ["Lab 2", "draft", "past"], ["Lab 3", "draft", "upcoming"],
  ]);
  assert.equal(plan.submitted[0].title, "Lab 1");
  assert.equal(plan.review[0].title, "Lab 6");
  assert.equal(plan.agenda[0].url, base + "/mod/assign/view.php?id=2");
});

test("partial results warn without exposing errors or silently discarding assignments", async () => {
  const client = mock(event(1, "2027-01-01 08:00") + event(2, "2027-01-01 09:00"));
  const plan = await studyPlan({
    ...client,
    async fetchPage(url) {
      if (url.startsWith("/calendar")) throw new Error("private diagnostic");
      return client.fetchPage();
    },
    async fetchPagesFast([url]) {
      if (url.endsWith("1")) throw new Error("private diagnostic");
      return client.fetchPagesFast([url]);
    },
  }, base, { days: 1 }, now);
  assert.deepEqual(plan.agenda.map(i => i.state), ["unknown", "draft"]);
  assert.equal(plan.warnings.length, 2);
  assert.doesNotMatch(JSON.stringify(plan), /private diagnostic/);
  await assert.rejects(studyPlan({ ...client, async fetchPage() { throw new Error(); } }, base, { days: 1 }, now), /Both deadline sources/);
  await assert.rejects(studyPlan({ ...client, async fetchPage() { return page("", base, false); } }, base, { days: 1 }, now), /lms_open_login/);
});

test("planner caps status lookups and ignores off-site assignment URLs", async () => {
  const content = Array.from({ length: 21 }, (_, i) => event(i, "2027-01-01 09:00")).join("");
  let count = 0;
  const plan = await studyPlan({
    ...mock(content + event(22, "2027-01-01 08:00").replace('href="/', 'href="https://other.example/')),
    async fetchPagesFast([url]) {
      assert.equal(new URL(url).origin, base);
      count++;
      return [page("", url)];
    },
  }, base, { days: 1 }, now);
  assert.equal(count, 20);
  assert.equal(plan.agenda.length, 22);
  assert.equal(plan.agenda[0].state, "not_checked");
  assert.match(plan.warnings[0], /20/);
});

test("calendar uses private, folded UTC events and skips past, unclear and submitted work", async t => {
  const dir = mkdtempSync(join(tmpdir(), "calendar-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plan = await studyPlan(mock(event(1, "2027-01-01 17:00") + event(2, "2027-01-01 00:01") +
    event(3, "2027-01-01 09:00") + event(4, "Friday")), base, { days: 1 }, now);
  plan.agenda[1].title = "工具".repeat(32) + ", review; topics\r\nATTENDEE:example";
  const saved = exportCalendar(plan, dir, now);
  assert.equal(saved.exported, 1);
  assert.equal(saved.skippedPast, 1);
  assert.equal(saved.skippedSubmitted, 1);
  assert.equal(saved.skippedAmbiguous, 1);
  const ics = readFileSync(join(dir, saved.filename!), "utf8");
  assert.equal(ics, calendarText([plan.agenda[1]], now));
  assert.match(ics, /DTSTART:20270101T033000Z/);
  assert.match(ics, /CLASS:PRIVATE/);
  assert.doesNotMatch(ics, /https:|\r\nATTENDEE|Draft|\uFFFD/);
  assert.ok(ics.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
  assert.match(ics.replace(/\r\n /g, ""), /\\, review\\; topics/);
  assert.notEqual(exportCalendar(plan, dir, now).filename, saved.filename);
  assert.equal(exportCalendar(plan, dir, now + 86400000).filename, null);
  assert.equal(readdirSync(dir).length, 2);
});

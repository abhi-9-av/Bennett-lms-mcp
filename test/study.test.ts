import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";
import { downloadBatch, submissionState, trackAssignments } from "../src/study.js";

test("unfamiliar or absent submission statuses never imply submission", () => {
  assert.equal(submissionState(), "unknown");
  assert.equal(submissionState("Not graded"), "unknown");
  assert.equal(submissionState("Draft (not submitted)"), "draft");
  assert.equal(submissionState("Submitted for grading"), "submitted");
  assert.equal(submissionState("Not submitted"), "pending");
});

test("batch validates all origins and resource types before any write", async () => {
  let writes = 0;
  const client = { async downloadFile() { writes++; throw new Error(); } };
  for (const bad of ["https://example.org/pluginfile.php/b", "/login/logout.php", "/mod/resource/view.php"]) {
    await assert.rejects(downloadBatch(client, loadConfig({}), ["/pluginfile.php/a", bad]));
  }
  assert.equal(writes, 0);
});

test("tracker skips duplicates and off-site activities and fetches only the selected page", async () => {
  const base = "https://example.org";
  const links = ["/mod/assign/view.php?id=1", "/mod/assign/view.php?id=1",
    "https://other.example.org/mod/assign/view.php?id=2", "/mod/assign/view.php?id=3"];
  const html = `<div class="course-content"><ul><li class="section main"><ul>${links.map(url =>
    `<li class="activity modtype_assign"><a class="aalink" href="${url}">Lab</a></li>`
  ).join("")}</ul></li></ul></div>`;
  const page = { html, url: base + "/course/view.php?id=9", title: "CS",
    session: { authenticated: true, title: "CS", url: base } };
  const client = {
    async fetchPage() { return page; },
    async fetchPagesFast(urls: string[]) {
      assert.deepEqual(urls, [links[3]]);
      return [{ ...page, html: "", url: base + links[3] }];
    },
  };
  const result = await trackAssignments(client, "9", 1, 1);
  assert.equal(result.totalVisible, 2);
  assert.equal(result.nextOffset, null);
  assert.equal(result.assignments[0].state, "unknown");
});

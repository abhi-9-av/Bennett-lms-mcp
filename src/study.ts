import { resolveLmsUrl, type LmsConfig } from "./config.js";
import { parseAssignmentDetails, parseCourseContent } from "./parsers.js";
import type { LmsClient } from "./server.js";

export function submissionState(status = "") {
  if (/^(no submissions? (?:have|has) been made yet|not submitted|no submission)[.!]?$/i.test(status)) return "pending";
  if (/^draft\b/i.test(status)) return "draft";
  if (/^submitted(?: for grading)?[.!]?$/i.test(status)) return "submitted";
  return "unknown";
}

export async function trackAssignments(
  client: Pick<LmsClient, "fetchPage" | "fetchPagesFast">, courseId: string, offset: number, limit: number
) {
  const course = await client.fetchPage(`/course/view.php?id=${courseId}`, {
    waitForSelector: ".course-content",
  });
  if (!course.session.authenticated) throw new Error("Sign in with lms_open_login.");
  const parsed = parseCourseContent(course.html, course.url, { typeFilter: "assign" });
  const tasks = new Map<string, string>();
  for (const section of parsed.sections) {
    for (const activity of section.activities) {
      if (!activity.url) continue;
      const url = new URL(activity.url);
      const id = url.searchParams.get("id");
      if (url.origin !== new URL(course.url).origin || url.pathname !== "/mod/assign/view.php" ||
          !id || !/^\d+$/.test(id)) continue;
      tasks.set(`/mod/assign/view.php?id=${id}`, activity.name);
    }
  }

  const selected = [...tasks.keys()].slice(offset, offset + limit);
  const pages = selected.length ? await client.fetchPagesFast(selected) : [];
  const assignments = pages.map((page, index) => {
    if (!page.session.authenticated) throw new Error("Session expired. Run lms_open_login.");
    const details = parseAssignmentDetails(page.html, page.url);
    const status = Object.entries(details.submissionStatus)
      .find(([label]) => /^submission status:?$/i.test(label))?.[1];
    return {
      name: tasks.get(selected[index]),
      url: new URL(selected[index], course.url).href,
      due: details.dates.find(d => /^due(?: date)?$/i.test(d.label))?.value ?? null,
      status: status ?? null,
      state: submissionState(status),
    };
  });
  const next = offset + assignments.length;
  return {
    courseId, courseTitle: parsed.courseTitle, totalVisible: tasks.size,
    nextOffset: next < tasks.size ? next : null, assignments,
  };
}

export async function downloadBatch(client: Pick<LmsClient, "downloadFile">, config: LmsConfig, inputs: string[]) {
  // Validate the whole selection before the first local write.
  const urls = new Set(inputs.map(input => {
    const url = resolveLmsUrl(input, config.baseUrl);
    url.hash = "";
    if (url.pathname === "/mod/resource/view.php" && /^\d+$/.test(url.searchParams.get("id") ?? "")) {
      url.search = "?id=" + url.searchParams.get("id");
    } else if (!url.pathname.startsWith("/pluginfile.php/")) {
      throw new Error("Select direct pluginfile.php files or resource links with a numeric id.");
    }
    return url.href;
  }));
  const results = [];
  for (const url of urls) {
    try {
      const file = await client.downloadFile(url, { overwrite: false });
      results.push({ ok: true, filename: file.filename, bytes: file.bytes });
    } catch {
      results.push({ ok: false, error: "Download failed. Check your session or retry this file separately." });
    }
  }
  const saved = results.filter(r => r.ok).length;
  return { saved, failed: results.length - saved, duplicates: inputs.length - urls.size, results };
}

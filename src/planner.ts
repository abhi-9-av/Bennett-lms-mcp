import type { LmsClient } from "./server.js";
import { deadlineKey, parseUpcomingDeadlines, parseAssignmentDetails, type DeadlineItem } from "./parsers.js";
import { submissionState } from "./study.js";

const DAY = 86_400_000;
const IST = 330 * 60_000;
const months = "january february march april may june july august september october november december".split(" ");

// Only accept an explicit calendar date and time. Avoid host-specific Date.parse heuristics.
export function deadlineTime(raw?: string): number | null {
  if (!raw) return null;
  const date = raw.trim().toLowerCase()
    .replace(/^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+/, "")
    .replace(/^(\d{1,2}) ([a-z]+) (\d{4})/, (_, day, month, year) =>
      `${year}-${String(months.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`);
  const match = /^(\d{4})-(\d\d)-(\d\d)(?:t|[, ·]+)(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d{1,9})?)?\s*(am|pm)?\s*(z|ist|[+-]\d\d:\d\d)?$/.exec(date);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "0", period, zone] = match;
  if (+hour > 23 || +minute > 59 || +second > 59 || (period && (+hour < 1 || +hour > 12))) return null;
  const h = period ? +hour % 12 + (period === "pm" ? 12 : 0) : +hour;
  const stamp = Date.UTC(+year, +month - 1, +day, h, +minute, +second);
  if (new Date(stamp).toISOString().slice(0, 10) !== date.slice(0, 10)) return null;
  if (zone && !["ist", "z"].includes(zone)) {
    const [hours, minutes] = zone.slice(1).split(":").map(Number);
    if (hours > 23 || minutes > 59) return null;
    return stamp - (zone.startsWith("-") ? -1 : 1) * (hours * 60 + minutes) * 60_000;
  }
  return stamp - (zone === "z" ? 0 : IST);
}

export async function readDeadlines(client: Pick<LmsClient, "fetchPage">) {
  const sources: string[] = [];
  const warnings: string[] = [];
  const items = new Map<string, DeadlineItem>();
  for (const [name, path, waitForSelector] of [
    ["calendar", "/calendar/view.php?view=upcoming", ".eventlist, [data-region='calendar']"],
    ["dashboard", "/my/", "[data-region='timeline-view'], [data-region='event-list-item']"],
  ]) {
    let page;
    try {
      page = await client.fetchPage(path, { waitForSelector });
    } catch {
      warnings.push(`Could not load the ${name}. Results may be incomplete.`);
      continue;
    }
    if (!page.session.authenticated) throw new Error("Sign in with lms_open_login before reading deadlines.");
    sources.push(page.url);
    for (const item of parseUpcomingDeadlines(page.html, page.url)) items.set(deadlineKey(item), item);
  }
  if (!sources.length) throw new Error("Both deadline sources failed. Check lms_check_session and retry.");
  return { sources, warnings, count: items.size, deadlines: [...items.values()] };
}

function assignmentUrl(raw: string | undefined, origin: string) {
  if (!raw) return;
  const url = new URL(raw, origin);
  const id = url.searchParams.get("id");
  if (url.origin === origin && !url.username && !url.password &&
      url.pathname === "/mod/assign/view.php" && id && /^\d+$/.test(id)) {
    return `${origin}/mod/assign/view.php?id=${id}`;
  }
}

export type PlanOptions = { days: number; course?: string };

export async function studyPlan(
  client: Pick<LmsClient, "fetchPage" | "fetchPagesFast" | "fetchPageResults">,
  origin: string, options: PlanOptions, now = Date.now(),
) {
  const { deadlines, warnings, sources } = await readDeadlines(client);
  const today = Math.floor((now + IST) / DAY) * DAY - IST;
  const end = today + options.days * DAY;
  const course = options.course?.trim().toLowerCase();
  const seen = new Set<string>();
  const review: DeadlineItem[] = [];
  const timed = [];
  for (const item of deadlines) {
    if (course && !item.course?.toLowerCase().includes(course)) continue;
    const time = deadlineTime(item.dateTime) ?? deadlineTime(item.dueText);
    if (time === null) {
      review.push(item);
      continue;
    }
    if (time < today || time >= end) continue;
    const assignment = assignmentUrl(item.url, origin);
    const normalized = { ...item, url: assignment ?? item.url, dueText: String(time), dateTime: undefined };
    const key = deadlineKey(normalized);
    if (seen.has(key)) continue;
    seen.add(key);
    timed.push({ item, assignment, time });
  }
  timed.sort((a, b) => a.time - b.time);
  const targets = [...new Set(timed.flatMap(t => t.assignment ? [t.assignment] : []))];
  if (targets.length > 20) warnings.push("Only the first 20 linked assignments were checked. Narrow the date range or course.");
  const urls = targets.slice(0, 20);
  const states = new Map<string, ReturnType<typeof submissionState>>();
  if (urls.length) {
    const results = client.fetchPageResults
      ? await client.fetchPageResults(urls)
      : await Promise.allSettled(urls.map(async url => (await client.fetchPagesFast([url]))[0]));
    for (const [index, url] of urls.entries()) {
      const result = results[index];
      if (result?.status !== "fulfilled" || !result.value) continue;
      const page = result.value;
      if (!page.session.authenticated) throw new Error("Session expired. Run lms_open_login and retry.");
      if (assignmentUrl(page.url, origin) !== url) continue;
      const details = parseAssignmentDetails(page.html, page.url);
      const status = Object.entries(details.submissionStatus).find(([label]) => /^submission status:?$/i.test(label));
      states.set(url, submissionState(status?.[1]));
    }
  }
  const unknown = urls.filter(url => !states.has(url) || states.get(url) === "unknown").length;
  if (unknown) warnings.push(`Could not verify submission status for ${unknown} linked assignment(s).`);
  const items = timed.map(({ item, assignment, time }) => ({
    ...item, url: assignment ?? item.url,
    dueAt: new Date(time + IST).toISOString().slice(0, 19) + "+05:30",
    timing: time < now ? "past" : time < today + DAY ? "today" : "upcoming",
    state: assignment ? states.get(assignment) ?? "unknown" : "not_checked",
  }));
  return {
    timeZone: "Asia/Kolkata", from: new Date(today + IST).toISOString().slice(0, 10),
    through: new Date(end - DAY + IST).toISOString().slice(0, 10),
    sources, warnings, review,
    agenda: items.filter(i => i.state !== "submitted"),
    submitted: items.filter(i => i.state === "submitted"),
  };
}
